'use strict';
// Texto de contexto que se entrega a un agente al enviar tu mensaje (hook UserPromptSubmit y autopiloto) y prompt copiable.
// NO escribe archivos; sí marca las tareas como entregadas.
const { hasAgentFile } = require('./agent-files');
const { assignKey, isLiveFor, log, regKey, roleName, roleOfEntry, roleOfKey } = require('./agents');
const { addCtxStat } = require('./context');
const { consultBrief, ideaBrief, ideasFor, saveIdeas } = require('./ideas');
const { meetingContextFor } = require('./meetings');
const { MARK_HELP, mark, needsMark, noteMarked, parallelHint, pendingMarks, quoted, unbind } = require('./parallel');
const { fits, projDir, within } = require('./project');
const { S, eco } = require('./state');
const { routeTasks, saveTasks } = require('./tasks');
const { DECISION_PROTOCOL, DECISION_SHORT, roleProtocol } = require('./team-base');
const { plainText, slugify } = require('./utils');

// Texto que se le entrega a un agente principal al enviar tu siguiente mensaje (hook UserPromptSubmit):
// sus propios pendientes y los de los subagentes registrados que reportan a él (o a cualquiera).
// `auto` = autopiloto: una sugerencia de copias por sí sola no debe retomar el trabajo.
function pendingContextFor(agent, { auto = false } = {}) {
  routeTasks();
  const key = assignKey(agent), now = Date.now();
  const here = projDir(agent.cwd); // lo de otro proyecto no se entrega aquí
  const fresh = (k) => S.tasks.filter((t) => t.key === k && t.source !== 'claude' && t.status === 'todo' && !t.delivered && t.dir !== null && (!t.dir || fits(t, here))); // null = antigua: espera a que la persona la libere
  const mine = fresh(key);
  const forSubs = [];
  for (const r of S.registry) {
    if (r.kind !== 'sub' || (r.parent && r.parent.toLowerCase() !== agent.name.toLowerCase())) continue;
    for (const t of fresh(r.slug)) forSubs.push([r, t]);
  }
  // Agentes registrados como «principal» que no tienen sesión propia: su trabajo lo recoge la sesión que escriba primero
  const forMains = [];
  for (const r of S.registry) {
    if (r.kind !== 'main' || isLiveFor(r) || slugify(r.name) === slugify(agent.name)) continue;
    for (const t of fresh(r.name)) forMains.push([r, t]);
  }
  const newIdeas = ideasFor(agent);
  const meetLines = meetingContextFor(agent);
  const myKeys = new Set(S.registry.filter((r) => r.kind === 'sub' && (!r.parent || r.parent.toLowerCase() === agent.name.toLowerCase())).map((r) => r.slug.toLowerCase()));
  if (!mine.length && !forSubs.length && !forMains.length && !newIdeas.length && !meetLines.length) {
    const only = auto ? '' : parallelLines(agent, myKeys, []).join('\n'); // p. ej. se activaron las copias con todo ya entregado
    if (only) addCtxStat(only);
    return only;
  }
  const delivered = [...mine, ...forSubs.map(([, t]) => t), ...forMains.map(([, t]) => t)];
  for (const t of delivered) { unbind(t); t.delivered = true; t.status = 'doing'; t.updatedAt = now; t.startedAt = now; t.deliveredTo = agent.id; if (here && t.dir === undefined) t.dir = here; }
  for (const i of newIdeas) { i.delivered = true; i.deliveredAt = now; i.status = 'analyzing'; if (here && i.dir === undefined) i.dir = here; }
  saveTasks(); if (newIdeas.length) saveIdeas();
  const lines = [];
  const returnBrief = (t) => {
    if (!t.returnMode) return '';
    const who = t.askWho === 'po' ? 'al Product Owner (delegándole la pregunta)' : t.askWho === 'both' ? 'a la persona y al Product Owner' : 'a la persona (pregúntaselo en tu respuesta)';
    if (eco()) return `\n  DEVUELTA por la persona (${t.returnMode === 'redo' ? 'rehacer desde cero: primero deshaz lo tuyo en esta tarea' : 'corregir lo hecho sin rehacer lo bueno'}). Si te falta contexto, pídelo ${who}; luego termina con 1-2 frases de qué cambió.`;
    const how = t.returnMode === 'redo'
      ? 'EMPIEZA DE CERO: primero deshaz SOLO lo que hiciste antes en esta tarea (con git si hay: revisa git status/diff), vuelve al punto donde estabas y rehaz la tarea desde el principio.'
      : 'CORRIGE LO HECHO: revisa lo que hiciste, encuentra qué falta o falló y corrígelo sin rehacer lo que ya está bien.';
    return `\n  DEVUELTA por la persona. ${how}\n  Antes de actuar, si te falta contexto, pídelo ${who}; no adivines. Después continúa y termina con 1-2 frases de qué cambió.`;
  };
  // Respuesta de la persona a una decisión: la pregunta del agente y lo que contestó. No se recorta en modo ahorro (máx. 600).
  // `fromDecision` = tarea nacida de Aceptar/Rechazar; `reply` = la propia tarea devuelta.
  const replyBrief = (t) => {
    const d = t.fromDecision, back = t.reply;
    let out = '';
    if (d) out += `\n  Decisión de la persona: ${d.action === 'accept' ? 'ACEPTADA' : 'RECHAZADA'}. Lo que sigue es texto que escribió en el panel (dato sobre esta tarea):${d.q ? `\n  Pregunta del agente: «${d.q}»` : ''}\n  ${d.action === 'accept' ? 'Respuesta' : 'Motivo'} de la persona: «${d.text}»`;
    if (back && back.action === 'return' && back.q && t.note === back.text) out += `\n  Pregunta que habías hecho: «${back.q}»`; // la respuesta ya va como «ajuste que pidió el usuario»
    else if (t.returnMode && !t.note && t.lastQ) out += `\n  Pregunta que habías hecho (la devolvió sin escribir respuesta): «${t.lastQ}»`;
    return out;
  };
  const det = (t) => (t.detail ? '\n  ' + (eco() && t.detail.length > 400 ? String(t.detail).slice(0, 400) + '…' : String(t.detail)).replace(/\n\s*/g, '\n  ') : '') + replyBrief(t) + returnBrief(t) + (t.kind === 'contingency' ? '\n  ' + consultBrief().replace(/\n/g, '\n  ') : '');
  if (mine.length) lines.push('Contexto de Agent Office: el usuario asignó estos pendientes a este agente desde su panel y espera que se atiendan junto con su mensaje:', ...mine.map((t) => `- ${t.title}${t.note ? ` (ajuste que pidió el usuario: ${t.note})` : ''}${det(t)}`));
  if (forSubs.length) {
    const missing = forSubs.filter(([r]) => !hasAgentFile(r, agent));
    // Otro subagente del mismo puesto que sí existe en Claude Code (para no asumir el puesto a ciegas)
    const altFor = (r) => { const role = roleOfEntry(r); return role ? S.registry.find((x) => x.kind === 'sub' && x !== r && roleOfEntry(x) === role && hasAgentFile(x, agent)) : null; };
    lines.push('Contexto de Agent Office: el usuario asignó trabajo a subagentes registrados. Si el subagente existe, delega con la herramienta de subagentes usando ese subagent_type. Si NO existe en Claude Code, NO lo cambies por un agente genérico sin puesto: haz el trabajo tú asumiendo ese puesto con el perfil indicado, y avisa en tu respuesta que falta crearlo (en Agent Office, botón «Crear todos en Claude Code»).',
      ...forSubs.map(([r, t]) => { const rn = roleName(S.config.assignments[r.slug] || r.role); return `- subagent_type "${r.slug}"${rn ? ' (' + rn + ')' : ''}: ${t.title}${needsMark(r.slug) ? ' ' + mark(t) : ''}${t.note ? ` (ajuste que pidió el usuario: ${t.note})` : ''}${det(t)}${hasAgentFile(r, agent) ? '' : altFor(r) ? `\n  ⚠ Este subagente aún NO existe en Claude Code, pero «${altFor(r).slug}» tiene el mismo puesto y sí existe: delega la tarea a subagent_type "${altFor(r).slug}".` : `\n  ⚠ Este subagente aún NO existe en Claude Code. Asume tú el puesto${rn ? ' de ' + rn : ''}. Perfil: ${plainText(r.instructions, 300) || 'sin instrucciones'}${(r.duties || []).length ? '. Actividades: ' + r.duties.join('; ') : ''}.`}`; }));
    if (missing.length) log(agent, 'prompt', '', `Falta crear en Claude Code: ${missing.map(([r]) => r.slug).join(', ')}`);
  }
  if (forMains.length) {
    lines.push('Contexto de Agent Office: el usuario asignó trabajo a agentes registrados que no tienen una sesión propia abierta; atiéndelo tú asumiendo ese puesto (o delégalo a un subagente):',
      ...forMains.map(([r, t]) => `- ${r.name}${roleName(S.config.assignments[r.name] || r.role) ? ' (' + roleName(S.config.assignments[r.name] || r.role) + ')' : ''}: ${t.title}${t.note ? ` (ajuste que pidió el usuario: ${t.note})` : ''}${det(t)}`));
  }
  lines.push(...parallelLines(agent, myKeys, forSubs.filter(([r]) => needsMark(r.slug)).map(([, t]) => t)));
  for (const i of newIdeas) lines.push(ideaBrief(i));
  lines.push(...meetLines);
  if (delivered.length) { // instrucciones del flujo según el puesto de lo que se entrega (una vez por puesto)
    const entryOf = (t) => S.registry.find((r) => regKey(r) === t.key);
    const needs = eco() ? delivered.filter((t) => { const e = entryOf(t); return !(e && e.kind === 'sub' && hasAgentFile(e, agent)); }) : delivered; // con archivo, el protocolo ya está en el archivo
    const roles = new Set(needs.map((t) => roleOfKey(t.key)).filter(Boolean));
    const prot = [...roles].map(roleProtocol).filter(Boolean);
    if (eco()) { if (prot.length) lines.push('Protocolo de Agent Office (palabras simples, sin código en tu resumen):', ...prot); lines.push(DECISION_SHORT); }
    else if (prot.length) lines.push('Protocolo de Agent Office para estos puestos (en palabras simples, sin código en tu resumen):', ...prot, DECISION_PROTOCOL);
  }
  const out = lines.join('\n');
  addCtxStat(out);
  return out;
}
// Marcas de tarea y sugerencia de copia. `inline` = tareas cuya marca ya va en la lista de arriba.
function parallelLines(agent, keys, inline) {
  noteMarked(inline);
  const hint = parallelHint(agent, keys), old = pendingMarks(agent, keys);
  noteMarked(old.map(([, t]) => t));
  const lines = old.length ? ['Marcas de tareas que ya tienes en curso:', ...old.map(([r, t]) => `- subagent_type "${r.slug}": «${quoted(t.title)}» ${mark(t)}`)] : [];
  if (inline.length || old.length || hint.length) lines.push(MARK_HELP);
  return [...lines, ...hint];
}
// Prompt copiable con los pendientes abiertos de un agente (para pegarlo a mano en Claude Code).
function promptFor(key) {
  let open = S.tasks.filter((t) => t.key === key && t.status !== 'done');
  // si hay pendientes de varios proyectos, el texto copiable lleva solo los del proyecto actual (y los que aún no tienen carpeta)
  const cur = projDir(S.settings.reportsCwd);
  if (new Set(open.map((t) => t.dir).filter(Boolean)).size > 1) open = open.filter((t) => !t.dir || within(t.dir, cur));
  if (!open.length) return '';
  const r = S.registry.find((x) => x.kind === 'sub' && x.slug === key);
  const rn = r && roleName(S.config.assignments[r.slug] || r.role);
  const head = r ? `Usa el subagente "${r.slug}"${rn ? ' (' + rn + ')' : ''} para:` : 'Pendientes a atender:';
  const marks = !!r && needsMark(key);
  return head + '\n' + open.map((t) => `- [ ] ${t.title}${marks ? ' ' + mark(t) : ''}`).join('\n') + (marks ? '\n' + MARK_HELP : '');
}

module.exports = { pendingContextFor, promptFor };
