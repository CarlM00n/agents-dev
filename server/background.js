'use strict';
// Trabajo en segundo plano: subagentes que siguen vivos tras el Stop, subtareas y cierre de subagentes.
// NO procesa los eventos de los hooks (hooks.js).
const { assignKey, log, regFor, regKey, roleOfEntry } = require('./agents');
const { scheduleBroadcast } = require('./broadcast');
const { moveCard } = require('./cards');
const { finishTasks } = require('./flow');
const { saveIdeas } = require('./ideas');
const { S, save } = require('./state');
const { pushTask, saveTasks } = require('./tasks');
const { plainText } = require('./utils');

// ---- Segundo plano: un subagente que sigue trabajando cuando Claude ya respondió (Stop) mantiene abierta la tarea de su sesión
const bgCap = () => Number(process.env.OFFICE_BG_CAP_MS) || 30 * 60e3;
const isBgActive = (s) => s.kind === 'sub' && s.source !== 'codex' && s.status === 'working' && (s.bg || !!s.agentId); // Codex solo observa: sus subagentes nunca cuentan como segundo plano
// Una tarea con dueño de sesión (deliveredTo) solo la cierra esa sesión; sin él, se cierra por el nombre del agente como antes
// Un agente de Codex (cx:) nunca cierra tareas de sesiones de Claude: solo las entregadas a su propio id.
const sessionMatch = (main) => (t) => t.source !== 'subagent' && (main.source === 'codex' ? t.deliveredTo === main.id : t.deliveredTo ? t.deliveredTo === main.id : String(t.key).toLowerCase() === main.name.toLowerCase());
function syncBgSubtasks(main, active) {
  if (main.source === 'codex') return; // Codex no crea subtareas ni marca tareas en segundo plano
  active = active.filter((s) => s.source !== 'codex'); if (!active.length) return;
  const now = Date.now(), mine = S.tasks.filter((t) => t.status === 'doing' && t.source !== 'claude' && sessionMatch(main)(t));
  const parent = mine.find((t) => !t.parentId) || mine[0] || null;
  for (const s of active) {
    if (S.tasks.some((t) => t.source === 'subagent' && t.subId === s.id && t.status === 'doing')) continue;
    pushTask({ key: assignKey(s), title: 'En segundo plano: ' + (s.task || s.name), status: 'doing', source: 'subagent', subId: s.id, sessionId: main.id, delivered: true, flowed: true, startedAt: now, parent });
  }
  for (const t of mine) { t.bg = true; t.sessionId = main.id; t.summary = `En segundo plano: esperando a ${active.length} subagente${active.length === 1 ? '' : 's'}.`; t.updatedAt = now; }
  saveTasks(); scheduleBroadcast();
}
// Cierra la tarea de la sesión cuando ya no queda ningún subagente abierto
function closeBg(main, result) {
  main.bg = false;
  finishTasks(sessionMatch(main), result);
}
function finishSub(id, result) {
  const s = S.agents.get(id);
  if (!s || s.status === 'done') return;
  for (const t of S.tasks) if (t.source === 'subagent' && t.subId === id && t.status === 'doing') { t.status = 'done'; t.outcome = 'ok'; t.doneAt = Date.now(); t.updatedAt = t.doneAt; t.summary = plainText(result, 200); }
  if (result) s.result = plainText(result, 240);
  s.status = 'done'; s.tool = ''; s.doneAt = Date.now(); s.pending = false;
  if (s.cardId) {
    moveCard(s.cardId, 'review');
    const c = S.cards.find((x) => x.id === s.cardId);
    if (c && s.result) { c.note = s.result; save('cards.json', S.cards); }
  }
  if (regFor(s)) { finishTasks((t) => { if (s.source === 'codex' && t.deliveredTo !== s.parentId && t.deliveredTo !== s.id) return false; const o = t.deliveredTo && S.agents.get(t.deliveredTo); return t.key.toLowerCase() === assignKey(s).toLowerCase() && !(o && o.kind === 'main' && o.id !== s.parentId); }, result); }
  log(s, 'done', '', s.task || s.name);
  if (s.result) log(s, 'result', '', s.result);
  const reg = regFor(s), open = S.ideas.filter((i) => i.status === 'analyzing');
  const opinion = plainText(result, 420);
  if (reg && opinion && open.length && roleOfEntry(reg) !== 'po' && s.source !== 'codex') { // lo que respondió un integrante del squad (no el PO) queda como su opinión
    open[open.length - 1].opinions.push({ key: regKey(reg), name: reg.name, text: opinion, t: Date.now() });
    saveIdeas();
  }
}

module.exports = { bgCap, closeBg, finishSub, isBgActive, sessionMatch, syncBgSubtasks };
