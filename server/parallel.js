'use strict';
// Copias en paralelo de un subagente: atar cada tarea a SU instancia (tool_use_id → agent_id), nombre «Clon», sugerencias,
// y aviso si dos instancias editan el mismo archivo. NO lanza ni controla a Claude Code: solo observa y sugiere.
const fs = require('fs');
const path = require('path');
const { hasAgentFile } = require('./agent-files');
const { assignKey, regFor, regKey, roleName, roleOfEntry, subsOf } = require('./agents');
const { EDIT_TOOLS } = require('./constants');
const { fits, projDir } = require('./project');
const { S, eco, save } = require('./state');

const SINGLE_ROLES = new Set(['po', 'scrum', 'sec', 'lead', 'writer']); // puestos que nunca tienen copia
const WARN_MS = 30 * 60e3;
const LOST_NOTE = 'No llegó el aviso de que terminara, así que no se marcó como hecha. Revísala y muévela tú.';
const UNSURE_NOTE = 'No sé qué tarea hizo esta copia (su encargo no llevaba una sola marca [tarea:ID]), así que no la marqué como hecha. Revísala y muévela tú.';
const NOTES = [LOST_NOTE, UNSURE_NOTE];
const MARK_RE = /\[tarea:([^\]\s]+)\]/g;
const mark = (t) => `[tarea:${t.id}]`;
const COST_NOTE = 'Trabajar con dos a la vez gasta más tokens.';
const BASH_NOTE = 'Solo veo los cambios hechos con las herramientas de edición; lo que cambie un comando de terminal (Bash) no se ve.';

const low = (t) => String(t || '').toLowerCase();
const keyOf = (a) => low(assignKey(a));
const isTracked = (t) => !['claude', 'chat', 'subagent'].includes(t.source);
const alive = (s) => s.kind === 'sub' && s.status !== 'done' && !s.stopped;
// Título tal cual, sin saltos de línea ni lo que rompa las comillas «» (ni una marca de tarea falsa)
const quoted = (t) => String(t || '').replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/[«»]/g, '').replace(/\[tarea:/gi, '(tarea:').replace(/\s+/g, ' ').trim().slice(0, 160);

// ---------------------------------------------------- tarea ↔ instancia
function unbind(t) { delete t.inst; delete t.agentId; delete t.tu; delete t.lost; delete t.unsure; if (NOTES.includes(t.summary)) t.summary = ''; }
function markLost(t, note = LOST_NOTE) { t.lost = true; t.unsure = note === UNSURE_NOTE; t.bg = false; t.summary = note; t.updatedAt = Date.now(); }
const openFor = (key) => S.tasks.filter((t) => isTracked(t) && (t.status === 'todo' || t.status === 'doing') && low(t.key) === low(key));
// Regla de las marcas: solo con la opción encendida y 2 o más tareas abiertas del mismo subagente. Si no, todo como siempre.
const needsMark = (key) => !!S.settings.parallelCopies && openFor(key).length >= 2;
// Al lanzar un subagente solo se le ata una tarea si su encargo lleva la marca [tarea:ID] de esa y ninguna otra.
// No se interpreta el texto: sin marca, o con varias, no se ata ninguna.
function bindTasks(main, sub, input) {
  if (!sub.subagentType || !needsMark(keyOf(sub))) return;
  sub.strict = true; // aunque luego quede una sola tarea, esta instancia sigue bajo la regla de las marcas
  const ids = new Set([...`${input.description || ''}\n${input.prompt || ''}`.matchAll(MARK_RE)].map((m) => m[1]));
  if (ids.size !== 1) return;
  const t = openFor(keyOf(sub)).find((x) => ids.has(x.id) && x.status === 'doing' && (!x.inst || x.lost) && (!x.deliveredTo || x.deliveredTo === main.id));
  if (!t) return;
  unbind(t); t.inst = sub.id; t.tu = sub.toolUseId || ''; sub.hadTasks = true;
}
// PostToolUse dice qué agent_id corresponde a cada tool_use_id. Si SubagentStart los había emparejado por orden y se
// equivocó, aquí se corrige (intercambio).
function bindAgentId(main, target, agentId) {
  if (target.agentId !== agentId) {
    const holder = subsOf(main.id).find((x) => x !== target && x.agentId === agentId);
    const old = target.agentId || '', oldStop = target.stopped || null;
    if (holder) {
      target.stopped = holder.stopped || null;
      if (holder.orphan) S.agents.delete(holder.id);
      else { holder.agentId = old; holder.stopped = oldStop; holder.pending = !old && holder.status !== 'done'; for (const t of S.tasks) if (t.inst === holder.id) t.agentId = old; }
    } else target.stopped = null;
    target.agentId = agentId;
  }
  target.pending = false; target.confirmed = true;
  for (const t of S.tasks) if (t.inst === target.id) t.agentId = agentId;
}
// Un agent_id que vuelve a dar señales (p. ej. tras reiniciar Agent Office) recupera sus tareas
function reattach(sub) {
  for (const t of S.tasks) if (t.status === 'doing' && t.agentId && t.agentId === sub.agentId && (t.lost || !S.agents.has(t.inst))) {
    t.inst = sub.id; delete t.lost; delete t.unsure; if (NOTES.includes(t.summary)) t.summary = ''; sub.hadTasks = true;
  }
}
// Tareas atadas a una instancia que ya no existe: se quedan «En curso», marcadas; nunca pasan a Hecho solas
function loseMissing() {
  let n = 0;
  for (const t of S.tasks) if (t.status === 'doing' && t.inst && !t.lost && !S.agents.has(t.inst)) { markLost(t); n++; }
  return n;
}

// ---------------------------------------------------- nombre visible «Clon»
// El número se fija al nacer (0 = original): el menor libre entre las instancias vivas del mismo tipo en la sesión.
function setCloneIndex(sub) {
  if (!sub.subagentType) return;
  const used = new Set(subsOf(sub.parentId).filter((x) => x !== sub && alive(x) && keyOf(x) === keyOf(sub)).map((x) => x.cloneN || 0));
  let n = 0; while (used.has(n)) n++;
  sub.cloneN = n;
}
const roleOfKeyEntry = (key) => { const r = S.registry.find((x) => x.kind === 'sub' && low(x.slug) === low(key)); return r ? { r, role: roleOfEntry(r) } : null; };
const canClone = (role) => !!role && !SINGLE_ROLES.has(role);
// Sufijo del nombre («» si no es copia o la opción está apagada)
function cloneSuffix(a) {
  if (!S.settings.parallelCopies || a.kind !== 'sub' || !a.cloneN) return '';
  const e = roleOfKeyEntry(assignKey(a));
  return e && canClone(e.role) ? (a.cloneN > 1 ? ` Clon ${a.cloneN}` : ' Clon') : '';
}

// ---------------------------------------------------- archivos en común y aviso de edición
const shownName = (sub) => ((regFor(sub) || sub).name) + cloneSuffix(sub);
const FILE_RE = /[\w@-][\w.@-]*\.(?:jsx?|tsx?|mjs|cjs|css|scss|html?|json|md|py|java|kt|rb|go|rs|php|cs|swift|vue|svelte|sql|ya?ml|toml|sh|xml)\b/gi;
const filesOf = (t) => new Set([...(`${t.title} ${t.detail || ''}`.match(FILE_RE) || []), ...(t.files || [])].map(low));
// Ruta comparable: en una copia aparte (.claude/worktrees/x/…) el archivo es «el mismo» a la hora de fusionar
const WT_RE = /[\\/]\.claude[\\/]worktrees[\\/][^\\/]+/;
function noteEdit(sub, tool, input) {
  if (!EDIT_TOOLS.has(tool) || sub.kind !== 'sub') return;
  const raw = String((input && (input.file_path || input.notebook_path)) || '');
  if (!raw) return;
  const base = path.basename(raw), file = raw.replace(WT_RE, ''), now = Date.now();
  for (const t of S.tasks) if (t.inst === sub.id && !(t.files || []).includes(base)) t.files = [...(t.files || []), base].slice(-30);
  const other = S.edits.find((e) => e.file === file && e.inst !== sub.id && (!e.until || e.until > sub.createdAt));
  if (other) {
    const names = [other.name, shownName(sub)].sort();
    const worktree = WT_RE.test(raw) || other.worktree;
    if (!S.fileWarnings.some((w) => w.path === file && w.names.join() === names.join())) {
      S.fileWarnings.push({ path: file, file: base, names, worktree, at: now });
      S.fileWarnings = S.fileWarnings.slice(-20);
    }
  }
  if (!S.edits.some((e) => e.file === file && e.inst === sub.id)) {
    S.edits.push({ file, inst: sub.id, name: shownName(sub), worktree: WT_RE.test(raw), until: 0 });
    S.edits = S.edits.slice(-500);
  }
}
const endEdits = (id) => { for (const e of S.edits) if (e.inst === id && !e.until) e.until = Date.now(); };
// Más de original + 1 del mismo subagente: solo se avisa (Agent Office no puede impedirlo)
function crowdWarnings() {
  if (!S.settings.parallelCopies) return [];
  const groups = new Map();
  for (const a of S.agents.values()) if (alive(a) && a.source !== 'codex' && a.subagentType && roleOfKeyEntry(assignKey(a))) groups.set(a.parentId + '|' + keyOf(a), [...(groups.get(a.parentId + '|' + keyOf(a)) || []), a]);
  return [...groups.values()].filter((g) => g.length > 2).map((g) => {
    const name = (regFor(g[0]) || g[0]).name;
    return { title: `Hay ${g.length} a la vez: ${name}`, file: '', agents: [name], at: Date.now(), text: `Claude lanzó ${g.length} instancias de ${name}; lo previsto es como máximo 2 (original y una copia). Agent Office no puede impedirlo, solo observa. Gasta más tokens y es más fácil que se pisen.` };
  });
}
const warnings = () => [...crowdWarnings(), ...S.fileWarnings.filter((w) => Date.now() - w.at < WARN_MS).map((w) => ({
  file: w.file, agents: w.names, at: w.at,
  text: `Ojo: ${w.names[0] === w.names[1] ? `dos instancias de ${w.names[0]}` : w.names.join(' y ')} editaron el mismo archivo (${w.file}). ${w.worktree ? 'Si trabajan en copias aparte, revisa el choque al juntar los cambios.' : 'Revisa que un cambio no haya pisado al otro.'} ${BASH_NOTE}`,
}))];

// ---------------------------------------------------- sugerencias
const isGit = (dir) => {
  if (!dir || !path.isAbsolute(dir)) return false;
  for (let d = dir, i = 0; i < 30; i++) { if (fs.existsSync(path.join(d, '.git'))) return true; const up = path.dirname(d); if (up === d) return false; d = up; }
  return false;
};
const DEPENDS_RE = /\b(depende\w*|despu[eé]s de|una vez que|cuando termine\w*|tras (terminar|que)|continuar)\b/i;
// ¿`a` es madre, abuela… de `b`? (entonces `b` depende de ella). Las hermanas (mismo plan) NO dependen entre sí.
function isAncestor(a, b) {
  const seen = new Set();
  for (let id = b.parentId; id && !seen.has(id); id = (S.tasks.find((t) => t.id === id) || {}).parentId) { if (id === a.id) return true; seen.add(id); }
  return false;
}
// ¿Por qué NO conviene hacerlas a la vez? '' = parecen independientes
function dependency(a, b) {
  if (isAncestor(a, b) || isAncestor(b, a)) return 'una es continuación de la otra';
  const fa = filesOf(a), common = [...filesOf(b)].filter((f) => fa.has(f));
  if (common.length) return `las dos mencionan el mismo archivo (${common.slice(0, 2).join(', ')})`;
  if ([a, b].some((t) => t.kind === 'rollback')) return 'una deshace cambios y puede tocar lo de la otra';
  if ([a, b].some((t) => DEPENDS_RE.test(`${t.title} ${t.detail || ''}`))) return 'una parece depender de que la otra termine antes';
  return '';
}
const liveOfRole = (role) => [...S.agents.values()].filter((a) => { if (!alive(a)) return false; const e = roleOfKeyEntry(assignKey(a)); return e && e.role === role; });
// Una entrada por subagente que tiene una tarea en curso y otra esperando (sin nadie trabajándola).
// Con `sid` (texto para Claude) solo entran tareas de esa sesión o sin entregar: nada de otra sesión o proyecto.
const pairOf = (c) => [c.current.id, c.waiting.id].sort().join('+');
const wasHinted = (c) => (S.settings.parallelHinted || []).includes(pairOf(c));
function candidates(sid) {
  const out = [], seenRole = new Set();
  const open = S.tasks.filter((t) => isTracked(t) && !t.lost && (t.status === 'todo' || t.status === 'doing') && t.kind !== 'decision' && (!sid || (t.deliveredTo ? t.deliveredTo === sid : !t.dir || fits(t, projDir((S.agents.get(sid) || {}).cwd)))));
  for (const r of S.registry) {
    if (r.kind !== 'sub') continue;
    const role = roleOfEntry(r);
    if (!canClone(role) || seenRole.has(role)) continue;
    const mine = open.filter((t) => low(t.key) === low(regKey(r)));
    const doing = mine.filter((t) => t.status === 'doing');
    if (!doing.length || mine.length < 2) continue;
    const taken = (t) => t.inst && S.agents.has(t.inst) && alive(S.agents.get(t.inst));
    const current = doing.find(taken) || doing[0];
    const waiting = mine.filter((t) => t !== current && !taken(t));
    if (!waiting.length || liveOfRole(role).length >= 2) continue;
    const session = S.agents.get(current.deliveredTo);
    const free = waiting.find((t) => !dependency(current, t) && (!t.deliveredTo || !current.deliveredTo || t.deliveredTo === current.deliveredTo));
    let reason = free ? '' : dependency(current, waiting[0]) || 'son de sesiones distintas';
    if (!reason && !hasAgentFile(r, session)) reason = 'ese subagente todavía no existe en Claude Code';
    seenRole.add(role);
    out.push({ r, role, current, waiting: free || waiting[0], session, reason, worktree: isGit((session && session.cwd) || S.settings.reportsCwd) });
  }
  return out;
}
// Lo que ve la página
function parallelState() {
  const enabled = !!S.settings.parallelCopies;
  return {
    enabled, maxPerRole: 2, costNote: COST_NOTE, warnings: warnings(),
    suggestions: candidates().map((c) => ({
      key: c.r.slug, name: c.r.name, role: c.role, taskId: c.waiting.id, taskTitle: c.waiting.title, withTaskId: c.current.id, ok: !c.reason, reason: c.reason, worktree: c.worktree,
      text: c.reason ? `${c.r.name} tiene otra tarea esperando, pero mejor una después de otra: ${c.reason}.`
        : enabled ? `${c.r.name} tiene otra tarea que parece independiente. ${wasHinted(c) ? 'Ya se le sugirió a Claude usar una copia (se sugiere una sola vez).' : 'Se le sugerirá a Claude usar una copia en tu próximo mensaje.'}`
          : `${c.r.name} tiene otra tarea que parece independiente. Puedes activar «Copias en paralelo». ${COST_NOTE}`,
    })),
  };
}
// Texto que se añade al contexto de Claude sobre las marcas y la sugerencia de copia (solo con la opción encendida).
const MARK_HELP = 'Copias en paralelo: lanza un subagente por tarea y copia en su encargo (prompt o description) la marca [tarea:ID] de ESA tarea y ninguna otra. Sin marca, o con varias, Agent Office no la dará por hecha.';
const marked = () => S.settings.parallelMarked || [];
function noteMarked(tasks) {
  const add = tasks.map((t) => t.id).filter((id) => !marked().includes(id));
  if (!add.length) return;
  S.settings.parallelMarked = [...marked(), ...add].slice(-500);
  save('settings.json', S.settings);
}
// Tareas ya entregadas a esta sesión cuya marca todavía no se le ha dicho (p. ej. se activaron las copias después)
function pendingMarks(main, keys) {
  const out = [];
  for (const r of S.registry) {
    if (r.kind !== 'sub' || !keys.has(low(r.slug)) || !needsMark(r.slug)) continue;
    for (const t of openFor(r.slug)) if (t.status === 'doing' && t.deliveredTo === main.id && !t.inst && !marked().includes(t.id)) out.push([r, t]);
  }
  return out;
}
// Una vez por pareja. Es una sugerencia, no una orden.
function parallelHint(main, keys) {
  if (!S.settings.parallelCopies) return [];
  const list = candidates(main.id).filter((c) => !c.reason && keys.has(low(c.r.slug)) && !wasHinted(c));
  if (!list.length) return [];
  S.settings.parallelHinted = [...(S.settings.parallelHinted || []), ...list.map(pairOf)].slice(-200);
  save('settings.json', S.settings);
  noteMarked(list.flatMap((c) => [c.current, c.waiting]));
  return list.map((c) => {
    const git = isGit(main.cwd);
    const titles = `«${quoted(c.current.title)}» ${mark(c.current)} y «${quoted(c.waiting.title)}» ${mark(c.waiting)}`;
    if (eco()) return `Sugerencia (opcional): ${titles} parecen independientes; puedes usar 2 instancias de "${c.r.slug}", cada una con solo la marca de su tarea en el encargo.${git ? ' Con isolation "worktree" (no se fusiona sola).' : ''}`;
    return `Sugerencia de Agent Office (no es una orden; tú decides): las tareas ${titles} parecen independientes. Podrías lanzar una segunda instancia del mismo subagent_type "${c.r.slug}"${roleName(c.role) ? ` (${roleName(c.role)})` : ''} para hacerlas a la vez (máximo 2). Pon en cada encargo la marca de su tarea y ninguna otra. Si ves que tocan lo mismo, hazlas una tras otra.`
      + (git ? ' Como el proyecto usa git, puedes lanzar la segunda con isolation "worktree": trabaja en una copia aparte que parte de la rama base (no ve tus cambios sin commit) y sus cambios no se fusionan solos.' : '');
  });
}

module.exports = { COST_NOTE, LOST_NOTE, MARK_HELP, UNSURE_NOTE, alive, bindAgentId, bindTasks, canClone, cloneSuffix, endEdits, isGit, loseMissing, mark, markLost, needsMark, noteEdit, noteMarked, parallelHint, pendingMarks, quoted, parallelState, reattach, setCloneIndex, unbind };
