'use strict';
// Tarjetas del historial automático (columnas del tablero): crear, mover y reflejar TodoWrite.
// NO gestiona las tareas de las personas (eso es tasks.js).
const { S, save } = require('./state');
const { nid } = require('./utils');

// ------------------------------------------------------------------ tarjetas
const colOk = (c) => (S.config.columns.some((x) => x.id === c) ? c : S.config.columns[0] && S.config.columns[0].id);
function upsertCard(key, data) {
  let c = key && S.cards.find((x) => x.key === key);
  if (!c) {
    c = { id: nid('c'), key: key || null, createdAt: Date.now(), source: 'manual' };
    S.cards.push(c);
  }
  Object.assign(c, data, { updatedAt: Date.now() });
  c.col = colOk(c.col);
  if (S.cards.length > 400) {
    const old = S.cards.filter((x) => x.col === 'done' || x.col === 'discarded').sort((p, q) => p.updatedAt - q.updatedAt);
    S.cards = S.cards.filter((x) => !old.slice(0, S.cards.length - 400).includes(x));
  }
  save('cards.json', S.cards);
  return c;
}
function moveCard(id, col) {
  const c = S.cards.find((x) => x.id === id);
  if (c) { c.col = colOk(col); c.updatedAt = Date.now(); save('cards.json', S.cards); }
}
function syncTodos(agent, todos) {
  if (!Array.isArray(todos)) return;
  for (const t of todos) {
    if (!t || !t.content) continue;
    const key = `todo:${agent.id}:${t.content}`;
    const existing = S.cards.find((c) => c.key === key);
    if (existing && existing.todoStatus === t.status) continue; // no pisar lo que moviste a mano
    const col = t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'doing' : 'todo';
    upsertCard(key, { title: String(t.content).slice(0, 120), col, agentId: agent.id, agentName: agent.name, source: 'todo', todoStatus: t.status });
  }
}

module.exports = { colOk, moveCard, syncTodos, upsertCard };
