'use strict';
// Revisión de confirmación: si una tarea «En curso» lleva rato sin señales, la tarjeta pregunta «¿Ya terminó?».
// NO la cierra ni la mueve (eso lo decide la persona) y NO puede preguntarle a la IA: Agent Office solo observa.
const { S } = require('./state');
const { saveTasks } = require('./tasks');

const askMs = () => Number(process.env.OFFICE_ASK_MS) || 10 * 60e3;
const working = (a) => a.status === 'working' || a.status === 'thinking';
function ownerAlive(t, now) {
  return [...S.agents.values()].some((a) => (a.id === t.subId || a.id === t.inst || a.id === t.deliveredTo
    || (!t.subId && !t.deliveredTo && String(a.name).toLowerCase() === String(t.key).toLowerCase()))
    && working(a) && now - a.lastSeen <= askMs());
}
// Se repite en cada ciclo de limpieza: si vuelven las señales, la pregunta se retira sola.
function checkStale(now) {
  let changed = false;
  for (const t of S.tasks) {
    const ask = t.status === 'doing' && !t.lost && now - Math.max(t.updatedAt || 0, t.startedAt || 0) > askMs() && !ownerAlive(t, now);
    if (ask === !!t.ask) continue;
    if (ask) t.ask = true; else delete t.ask;
    changed = true;
  }
  if (changed) saveTasks();
  return changed;
}

module.exports = { checkStale };
