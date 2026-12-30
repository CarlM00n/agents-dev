'use strict';
// Limpieza periódica: tarjetas viejas, ideas, agentes que ya no dan señales y tareas en segundo plano olvidadas.
// NO crea tareas nuevas ni borra reportes .md.
const { subsOf } = require('./agents');
const { bgCap, closeBg, finishSub, isBgActive } = require('./background');
const { scheduleBroadcast } = require('./broadcast');
const { colOk } = require('./cards');
const { finishTasks } = require('./flow');
const { saveIdeas } = require('./ideas');
const par = require('./parallel');
const { syncReportFiles } = require('./reports');
const { checkStale } = require('./stale');
const { S, save } = require('./state');
const { saveTasks } = require('./tasks');

// Historial automático: cada 5 min, lo que lleva 5 min sin tocarse en «En revisión» pasa a «Hecho»,
// y lo que ya estaba en «Hecho» o «Descartado» sin tocar se limpia.
const CARD_SWEEP_MS = Number(process.env.OFFICE_CARD_SWEEP_MS) || 5 * 60e3;
const CARD_STALE_MS = Number(process.env.OFFICE_CARD_STALE_MS) || 3600e3;
function sweepCards(now) {
  let changed = false;
  const before = S.cards.length;
  S.cards = S.cards.filter((c) => !((c.col === 'done' || c.col === 'discarded') && now - (c.updatedAt || 0) >= CARD_SWEEP_MS));
  if (S.cards.length !== before) changed = true;
  for (const c of S.cards) if (c.col === 'review' && now - (c.updatedAt || 0) >= CARD_SWEEP_MS) { c.col = colOk('done'); c.updatedAt = now; changed = true; }
  // tarjetas «En curso» del historial automático que nadie toca hace más de 1 h y cuyo agente ya no trabaja → Hecho
  for (const c of S.cards) {
    if (c.col !== 'doing' || (c.source !== 'prompt' && c.source !== 'subagent') || now - (c.updatedAt || 0) < CARD_STALE_MS) continue;
    const ag = S.agents.get(c.agentId);
    if (ag && (ag.status === 'working' || ag.status === 'thinking') && now - (ag.lastSeen || 0) < CARD_STALE_MS) continue;
    c.col = colOk('done'); c.updatedAt = now; changed = true;
  }
  if (changed) save('cards.json', S.cards);
  return changed;
}
// Ideas del PO: se limpian solas del tablero (los reportes .md en disco no se borran). «new» sin entregar nunca.
function cleanIdeas(now) {
  const doneMs = Number(process.env.OFFICE_IDEA_DONE_MS) || 2 * 60e3, anaMs = Number(process.env.OFFICE_IDEA_ANALYZING_MS) || 10 * 60e3;
  const old = (i) => (i.status === 'planned' && now - (i.plannedAt || i.createdAt || now) >= doneMs)
    || (i.status === 'done' && now - (i.doneAt || i.plannedAt || i.createdAt || now) >= doneMs)
    || (i.status === 'analyzing' && now - Math.max(i.deliveredAt || i.createdAt || now, ...(i.opinions || []).map((o) => o.t || 0)) >= anaMs);
  const drop = S.ideas.filter(old);
  if (!drop.length) return false;
  syncReportFiles(); // deja guardado el reporte de la idea antes de quitarla
  for (const dir of new Set(drop.map((i) => i.dir).filter(Boolean))) syncReportFiles(dir); // y en su propio proyecto
  S.ideas = S.ideas.filter((i) => !drop.includes(i)); saveIdeas();
  return true;
}
function cleanup() {
  const now = Date.now();
  let changed = false;
  if (now - S.lastCardSweep >= CARD_SWEEP_MS) { S.lastCardSweep = now; if (sweepCards(now)) changed = true; }
  const cap = bgCap();
  for (const a of [...S.agents.values()]) {
    if (a.kind === 'sub' && a.bg && a.status === 'working' && now - a.lastSeen > cap) { // tope: 30 min sin eventos en segundo plano
      finishSub(a.id, 'Se cerró solo: sin actividad en segundo plano.', 'lost'); changed = true;
      const m = S.agents.get(a.parentId);
      if (m && m.bg && !subsOf(m.id).some(isBgActive)) closeBg(m, 'Se cerró sola: el trabajo en segundo plano dejó de dar señales.');
      continue;
    }
    if (a.source === 'copilot') { const cpMs = Number(process.env.OFFICE_COPILOT_STALE_MS) || 30 * 60000; // sesiones de Copilot (solo se observan): sin señal 30 min → desconectada; desconectada 30 min → se retira
      if (a.status !== 'offline' && now - a.lastSeen > cpMs) { a.status = 'offline'; a.tool = ''; a.detail = ''; a.offlineAt = now; a.stale = true; changed = true; continue; }
      if (a.status === 'offline' && a.stale) { if (now - (a.offlineAt || 0) > cpMs) { S.agents.delete(a.id); changed = true; } continue; }
    }
    if (a.status === 'done' && a.doneAt && now - a.doneAt > 30000) { S.agents.delete(a.id); changed = true; }
    else if (a.orphan && now - a.lastSeen > 90000) { S.agents.delete(a.id); changed = true; }
    else if (a.status === 'offline' && now - (a.offlineAt || 0) > 60000) { S.agents.delete(a.id); changed = true; }
    else if (a.status === 'working' && !a.bg && now - a.lastSeen > 120000) { a.status = 'idle'; a.tool = ''; changed = true; }
    else if (now - a.lastSeen > 6 * 3600e3) { S.agents.delete(a.id); changed = true; }
  }
  if (par.loseMissing()) { saveTasks(); changed = true; } // su instancia desapareció sin avisar: no pasan a Hecho
  // tareas en segundo plano sin ningún subagente vivo (p. ej. tras reiniciar el servidor): no quedan eternas
  for (const t of [...S.tasks]) {
    if (t.status !== 'doing' || t.lost || t.inst || !(t.bg || t.source === 'subagent') || now - (t.updatedAt || 0) <= cap) continue;
    if (t.subId && S.agents.get(t.subId) && now - S.agents.get(t.subId).lastSeen <= cap) continue;
    if (t.bg && [...S.agents.values()].some((a) => a.parentId === t.sessionId && isBgActive(a) && now - a.lastSeen <= cap)) continue;
    if (t.source === 'subagent') { par.markLost(t); saveTasks(); } // «En segundo plano: …» perdida: no pasa a Hecho
    else finishTasks((x) => x === t, 'Se cerró sola: no hubo señales del trabajo en segundo plano.');
    changed = true;
  }
  cleanIdeas(now) && (changed = true);
  if (checkStale(now)) changed = true;
  if (changed) scheduleBroadcast();
}

module.exports = { cleanup };
