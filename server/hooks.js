'use strict';
// Maneja los eventos que manda Claude Code (hooks) y los eventos genéricos de otros agentes.
// NO controla a Claude Code: solo lo observa.
const path = require('path');
const { assignKey, log, subsOf, upsertAgent } = require('./agents');
const { closeBg, finishByAgent, finishSub, isBgActive, sessionMatch, syncBgSubtasks } = require('./background');
const { scheduleBroadcast } = require('./broadcast');
const { moveCard, syncTodos, upsertCard } = require('./cards');
const { compactGuide, noteTranscript } = require('./context');
const { finishTasks } = require('./flow');
const { createPlanIdea, parsePoPlan, saveIdeas } = require('./ideas');
const { ingestBlocks } = require('./plan');
const par = require('./parallel');
const { projDir } = require('./project');
const { pendingContextFor } = require('./prompt-context');
const { S, save } = require('./state');
const { chatTaskFor, mirrorTodos, saveTasks } = require('./tasks');
const { byCreated, fullOf, isDir, nid, summarize } = require('./utils');

const STATUSES = new Set(['working', 'thinking', 'waiting', 'idle', 'done', 'offline']);
const SPAWN_TOOLS = new Set(['Task', 'Agent']);
// Emparejado solo por orden y nadie lo confirmó: su resumen podría ser el de otra instancia igual
const unsure = (s) => !!s.guess && !s.confirmed;

// Encuentra el personaje de un subagente a partir del agent_id que manda Claude Code.
// 1) si ya lo conocemos, es ese; 2) si hay un lanzamiento pendiente (PreToolUse de la
// herramienta de tareas) del mismo tipo, lo unimos a él (así no se duplica);
// 3) si no, es un subagente que no vimos lanzar (anidado, en segundo plano…) y se crea uno.
function subForAgentId(main, agentId, type, create = true) {
  const mine = [...S.agents.values()].filter((a) => a.sid === main.sid && a.kind === 'sub');
  let s = mine.find((a) => a.agentId === agentId);
  if (s) return s;
  const want = type || 'general-purpose';
  const same = mine.filter((a) => a.pending && (a.subagentType || 'general-purpose') === want).sort(byCreated);
  s = same[0];
  if (same.length > 1) for (const a of same) a.guess = true; // emparejado por orden: PostToolUse lo confirma o lo corrige
  if (s) { s.pending = false; s.agentId = agentId; if (type) s.subagentType = type; return s; }
  if (!create) return null;
  s = upsertAgent(`${main.id}:a:${agentId}`, {
    name: type || 'subagente', kind: 'sub', parentId: main.id, subagentType: type || '', cwd: main.cwd,
    source: main.source || 'claude-code', sid: main.sid, agentId, orphan: true, status: 'working',
  });
  if (main.source !== 'codex') { if (s.cloneN === undefined) par.setCloneIndex(s); par.reattach(s); }
  return s;
}
function handleHook(p) { // devuelve texto de contexto solo para UserPromptSubmit
  const ev = p.hook_event_name;
  if (!ev) return '';
  // Copilot (u otro origen que no sea Codex) NUNCA se procesa como Claude: el hook de Claude lo marca si lo ejecuta Copilot (ver hooks/agent-office-report.js).
  // Sus eventos útiles llegan por /api/copilot/hook; aquí se descartan para no crear agentes cc:, tareas, entregas ni contexto.
  if (p.agent_office_source && p.agent_office_source !== 'codex') return '';
  const sid = p.session_id || 'sin-sesion';
  const cwd = p.cwd || '';
  // Codex (experimental): el hook añade agent_office_source (no `source`, que ya usa SessionStart). Con Codex elegido usa el tablero igual que Claude;
  // lo que Codex no permite: guía al compactar (ignora la salida de PreCompact) y atar copias en paralelo a una instancia (no avisa al lanzarlas).
  const cx = p.agent_office_source === 'codex';
  // Aislamiento de Codex: si la persona usa solo Claude, los eventos de Codex se ignoran del todo (ni agentes cx: ni tareas).
  if (cx && !['codex', 'both'].includes(S.settings.provider)) {
    if (!S.codexIgnoredAt) { S.codexIgnoredAt = Date.now(); scheduleBroadcast(); } // se avisa en el Tablero: llega Codex pero «Tu IA» no lo incluye
    return '';
  }
  if (cx) S.codexIgnoredAt = 0;
  // Un mensaje de verdad desde Codex: queda anotado para que Ajustes diga «funciona» solo cuando se comprobó en este equipo
  if (cx && ev === 'UserPromptSubmit') { S.settings.codexSeenAt = Date.now(); save('settings.json', S.settings); }
  const mainId = (cx ? 'cx:' : 'cc:') + sid;
  // Con «Tu IA» en Codex, una sesión de Claude se ve en la oficina pero NO recibe pendientes (son para Codex)
  const receives = cx || S.settings.provider !== 'codex';
  const main = upsertAgent(mainId, { name: path.basename(cwd) || (cx ? 'codex' : 'claude'), cwd, kind: 'main', source: cx ? 'codex' : 'claude-code', sid });
  if (cwd && S.settings.reportsCwd !== cwd && ev === 'UserPromptSubmit' && isDir(cwd)) { S.settings.reportsCwd = cwd; save('settings.json', S.settings); }
  if (main.status === 'offline') main.status = 'idle';
  if (p.transcript_path || ev === 'PreCompact' || (ev === 'SessionStart' && p.source === 'compact')) {
    const reset = ev === 'PreCompact' || (ev === 'SessionStart' && p.source === 'compact');
    if (noteTranscript(sid, cwd, p.transcript_path, reset)) { save('settings.json', S.settings); scheduleBroadcast(); }
  }

  const tool = p.tool_name || '';
  const input = p.tool_input || {};
  // Si el evento trae agent_id, lo está haciendo un subagente (Claude Code lo documenta así).
  const isSubEvent = !!p.agent_id && ev !== 'SubagentStart' && ev !== 'SubagentStop';
  const actor = isSubEvent ? subForAgentId(main, p.agent_id, p.agent_type) : main;
  if (isSubEvent && actor.status === 'done') { actor.status = 'working'; actor.doneAt = 0; } // evento tardío

  switch (ev) {
    case 'SessionStart':
      main.status = 'idle';
      log(main, 'session', '', 'sesión iniciada');
      break;

    case 'UserPromptSubmit': {
      main.status = 'thinking'; main.autoRounds = 0;
      const poPlanText = parsePoPlan(p.prompt); // /PO-Plan (Claude) o $po-plan (Codex)
      let reuseNote = '';
      if (poPlanText !== null) {
        const r = poPlanText ? createPlanIdea(poPlanText, projDir(cwd)) : null;
        if (r) {
          log(main, 'prompt', '', r.reused ? 'PO-Plan: se reutiliza la idea que ya estaba' : 'PO-Plan: idea enviada al Product Owner', r.idea.title);
          if (r.reused) reuseNote = `Contexto de Agent Office: esa idea de /PO-Plan ya estaba registrada hace poco (id ${r.idea.id}), se reutiliza la misma idea y no se crea otra.` + (r.idea.delivered ? ' Ya se te entregó antes: no repitas el plan.' : '');
        }
      }
      main.task = String(p.prompt || '').replace(/\s+/g, ' ').slice(0, 80);
      if (main.task) log(main, 'prompt', '', main.task, String(p.prompt || '').replace(/\s+/g, ' ').slice(0, 400));
      if (main.task) {
        const c = upsertCard(`prompt:${main.id}:${Date.now()}`, { title: main.task, col: 'doing', agentId: main.id, agentName: main.name, source: 'prompt' });
        main.cardId = c.id;
      }
      // Cada mensaje (con contenido) del chat se vuelve una tarea del tablero, de quien la recibe, ya «En curso»
      const chatTask = chatTaskFor(main, p.prompt, poPlanText);
      if (chatTask && poPlanText && poPlanText !== null) { const ri = S.ideas.find((i) => i.viaCommand && i.text === String(poPlanText).slice(0, 2000) && (i.dir || '') === projDir(cwd)); if (ri && !ri.chatTaskId) { ri.chatTaskId = chatTask.id; saveIdeas(); } }
      scheduleBroadcast();
      { const pc = receives ? pendingContextFor(main) : ''; return reuseNote ? reuseNote + (pc ? '\n' + pc : '') : pc; }
    }

    case 'PreToolUse':
      if (SPAWN_TOOLS.has(tool) && !isSubEvent) {
        const subId = `${mainId}:tu:${p.tool_use_id || nid('s')}`;
        const label = input.description || input.subagent_type || 'subagente';
        const sub = upsertAgent(subId, {
          name: String(label).slice(0, 28), kind: 'sub', parentId: mainId, subagentType: input.subagent_type || '',
          cwd, source: main.source || 'claude-code', status: 'working', task: String(input.description || '').slice(0, 80), tool: 'Task',
          sid, toolUseId: p.tool_use_id || '', pending: true,
        });
        const c = upsertCard('sub:' + subId, { title: sub.task || sub.name, col: 'doing', agentId: subId, agentName: sub.name, source: 'subagent' });
        sub.cardId = c.id;
        if (!cx) { par.setCloneIndex(sub); par.bindTasks(main, sub, input); saveTasks(); }
        log(sub, 'spawn', 'Task', sub.task || sub.name);
        main.status = 'working'; main.tool = 'Task'; main.detail = 'lanzó ' + sub.name;
      } else {
        actor.status = 'working'; actor.tool = tool; actor.detail = summarize(tool, input);
      }
      break;

    case 'PostToolUse':
      if (SPAWN_TOOLS.has(tool) && !isSubEvent) {
        const sub = p.tool_use_id && S.agents.get(`${mainId}:tu:${p.tool_use_id}`);
        const res = p.tool_response && typeof p.tool_response === 'object' ? p.tool_response : {};
        // Claude Code lanza en segundo plano aunque no venga run_in_background: lo dice la respuesta (status async_launched)
        const bgRun = cx ? input.run_in_background === true
          : res.status !== 'completed' && (res.status === 'async_launched' || res.isAsync === true || input.run_in_background === true || input.run_in_background === 'true');
        if (sub && !cx && typeof res.agentId === 'string' && res.agentId) { par.bindAgentId(main, sub, res.agentId); saveTasks(); }
        const ended = sub && sub.stopped;
        const result = ended && !unsure(sub) ? ended.result : undefined;
        if (sub && (!bgRun || (ended && !unsure(sub)))) finishSub(sub.id, result, 'sure');
        else if (sub) sub.bg = true; // en segundo plano: sigue hasta su SubagentStop
        else if (!bgRun) {
          const s = subsOf(mainId).filter((x) => x.status !== 'done').sort(byCreated)[0];
          if (s) finishSub(s.id);
        }
        if (ended && main.bg && !subsOf(mainId).some(isBgActive)) closeBg(main, result);
        main.tool = '';
        break;
      }
      actor.tools++; actor.tool = ''; actor.detail = summarize(tool, input);
      if (actor.status === 'waiting' || actor.status === 'thinking') actor.status = 'working';
      log(actor, 'tool', tool, summarize(tool, input), fullOf(tool, input));
      if (!cx) par.noteEdit(actor, tool, input);
      if (tool === 'TodoWrite') { syncTodos(actor, input.todos); if (!cx) mirrorTodos(actor, input.todos); }
      break;

    case 'SubagentStart': {
      const s = subForAgentId(main, p.agent_id, p.agent_type);
      s.status = 'working';
      if (s.orphan && !s.spawnLogged) { s.spawnLogged = true; log(s, 'spawn', 'Task', s.name); }
      break;
    }

    case 'SubagentStop': {
      // sin agent_id no sabemos cuál terminó; con él, solo cerramos subagentes que ya conocíamos
      const s = p.agent_id ? subForAgentId(main, p.agent_id, p.agent_type, false) : null;
      ingestBlocks(p.last_assistant_message, s ? assignKey(s) : String(p.agent_type || main.name), s ? s.id : '', projDir(main.cwd));
      // si se emparejó por orden entre dos iguales y aún no se confirmó, se espera a PostToolUse para no cerrar la tarea de la otra
      if (s && !cx && s.guess && !s.confirmed && s.status !== 'done') { s.stopped = { result: p.last_assistant_message }; par.endEdits(s.id); }
      else if (s) finishSub(s.id, p.last_assistant_message, 'sure');
      else if (p.agent_id && !cx) finishByAgent(p.agent_id, p.last_assistant_message);
      if (main.bg && !subsOf(mainId).some(isBgActive)) closeBg(main, p.last_assistant_message); // era el último abierto: la tarea de la sesión se cierra
      break;
    }

    case 'Notification':
      main.status = 'waiting';
      main.detail = String(p.message || 'necesita tu atención').slice(0, 80);
      log(main, 'waiting', '', main.detail);
      break;

    case 'Stop':
      main.status = 'idle'; main.tool = ''; main.detail = '';
      if (main.cardId) moveCard(main.cardId, 'review');
      log(main, 'done', '', main.task);
      { const active = cx ? [] : subsOf(mainId).filter(isBgActive); // Codex: nunca segundo plano; los que siguen en segundo plano no se cierran
        const subs = subsOf(mainId);
        // su «fin» puede ser en realidad el de otra igual que aún no dio el suyo: entonces no cuenta como aviso
        const mixed = new Set(subs.filter((s) => unsure(s) && subs.some((x) => x !== s && unsure(x) && !x.stopped && assignKey(x) === assignKey(s))));
        for (const s of subs) if (!active.includes(s)) finishSub(s.id, s.stopped && !unsure(s) ? s.stopped.result : undefined, s.stopped && !active.length && !mixed.has(s) ? 'sure' : 'sweep');
        ingestBlocks(p.last_assistant_message, main.name, '', projDir(main.cwd));
        if (active.length) { active.forEach((s) => { s.bg = true; }); main.bg = true; syncBgSubtasks(main, active); }
        else { main.bg = false; finishTasks(sessionMatch(main), p.last_assistant_message); } }
      // Autopiloto (opcional): si quedan pendientes recién asignados, Claude retoma el trabajo en vez de detenerse.
      // Máximo una vez por mensaje tuyo, y nunca si Claude ya venía continuando por un hook.
      if (receives && S.settings.autopilot && !p.stop_hook_active && !main.autoRounds) {
        const ctx = pendingContextFor(main, { auto: true });
        if (ctx) {
          main.autoRounds = 1; main.status = 'working';
          log(main, 'prompt', '', 'Autopiloto: retomó los pendientes asignados', ctx.slice(0, 400));
          scheduleBroadcast();
          return { decision: 'block', reason: ctx };
        }
      }
      break;

    case 'PreCompact': // la persona (o Claude Code) va a compactar: respondemos con una guía corta de qué conservar
      return cx ? '' : compactGuide(main.cwd);

    case 'SessionEnd':
      if (S.settings.longChat && S.settings.longChat[sid]) { delete S.settings.longChat[sid]; save('settings.json', S.settings); }
      main.status = 'offline'; main.offlineAt = Date.now();
      for (const s of subsOf(mainId)) finishSub(s.id, undefined, isBgActive(s) && !cx ? 'lost' : 'sweep');
      break;
    default:
  }
  scheduleBroadcast();
  return '';
}

// ---------------------------------------------------- API genérica (otros agentes)
function handleGeneric(p) {
  const name = String(p.agent || '').slice(0, 40);
  if (!name) return false;
  const pre = p.source === 'demo' ? 'demo:' : 'api:'; // los agentes de la demo tienen su propio prefijo: nunca se mezclan con los reales
  const id = pre + (p.id || name);
  const parent = p.parent ? pre + p.parent : null;
  if (parent && !S.agents.has(parent)) upsertAgent(parent, { name: String(p.parent).slice(0, 40), kind: 'main', source: p.source || 'api' });
  const a = upsertAgent(id, { name, kind: parent ? 'sub' : 'main', parentId: parent, source: p.source || 'api', cwd: isDir(p.cwd) ? p.cwd : '', subagentType: p.subagentType || '' });
  if (p.role) a.hintRole = String(p.role).slice(0, 40);
  if (p.team) a.hintTeam = String(p.team);
  if (STATUSES.has(p.status)) {
    a.status = p.status;
    if (p.status === 'done') a.doneAt = Date.now();
    if (p.status === 'offline') a.offlineAt = Date.now();
  }
  if (p.tool !== undefined) a.tool = String(p.tool).slice(0, 30);
  if (p.detail !== undefined) a.detail = String(p.detail).slice(0, 80);
  if (p.task) {
    a.task = String(p.task).slice(0, 80);
    const col = a.status === 'done' ? 'review' : 'doing';
    upsertCard(`api:${id}:${a.task}`, { title: a.task, col, agentId: id, agentName: a.name, source: p.source === 'demo' ? 'demo' : 'api' });
  }
  if (p.tool) { a.tools++; log(a, 'tool', String(p.tool), String(p.detail || '')); }
  if (a.status === 'done') log(a, 'done', '', a.task);
  if (a.status === 'waiting') log(a, 'waiting', '', a.detail);
  scheduleBroadcast();
  return true;
}

module.exports = { handleGeneric, handleHook };
