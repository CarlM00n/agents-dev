'use strict';
// Rutas de ideas del Product Owner (crear, enviar, plan).
// NO planifica: eso lo hace el Product Owner (un agente).
const { poEntry } = require('../agents');
const { scheduleBroadcast } = require('../broadcast');
const { NEXT, send } = require('../http-util');
const { ideaBrief, saveIdeas } = require('../ideas');
const { ingestPlan } = require('../plan');
const { S } = require('../state');
const { saveTasks } = require('../tasks');
const { nid } = require('../utils');

module.exports = function (req, res, url, m, p, body) {
  let mm;
  // ---- ideas para el Product Owner
  if (m === 'GET' && p === '/api/ideas') return send(res, 200, { ideas: S.ideas, po: poEntry() });
  if (m === 'POST' && p === '/api/ideas') {
    let title = String(body.title || '').trim().slice(0, 160), text = String(body.text || '').trim().slice(0, 2000);
    if (body.fromTask) { // convierte una tarea suelta en idea para que el PO la planifique
      const t = S.tasks.find((x) => x.id === body.fromTask);
      if (!t) return send(res, 404, { error: 'tarea no encontrada' });
      title = title || t.title; S.tasks = S.tasks.filter((x) => x !== t); saveTasks();
    }
    if (!title) return send(res, 400, { error: 'falta "title"' });
    const idea = { id: nid('i'), title, text, status: 'new', delivered: false, createdAt: Date.now(), opinions: [], plan: '', taskIds: [] };
    S.ideas.push(idea); if (S.ideas.length > 100) S.ideas = S.ideas.slice(-100);
    saveIdeas(); scheduleBroadcast();
    return send(res, 200, { ok: true, idea, hasPO: !!poEntry() });
  }
  if ((mm = p.match(/^\/api\/ideas\/([^/]+)$/))) {
    const idea = S.ideas.find((x) => x.id === decodeURIComponent(mm[1]));
    if (!idea) return send(res, 404, { error: 'idea no encontrada' });
    if (m === 'PATCH') {
      if (body.status === 'new') { idea.status = 'new'; idea.delivered = false; if (idea.dir === null) delete idea.dir; } // volver a enviarla
      else if (body.status === 'done') { idea.status = 'done'; idea.doneAt = Date.now(); }
      else if (body.status !== undefined) return send(res, 400, { error: 'status debe ser "new" o "done"' });
      saveIdeas(); scheduleBroadcast();
      return send(res, 200, { ok: true });
    }
    if (m === 'DELETE') { S.ideas = S.ideas.filter((x) => x !== idea); saveIdeas(); scheduleBroadcast(); return send(res, 200, { ok: true }); }
  }
  if ((mm = p.match(/^\/api\/ideas\/([^/]+)\/(prompt|plan)$/))) {
    const idea = S.ideas.find((x) => x.id === decodeURIComponent(mm[1]));
    if (!idea) return send(res, 404, { error: 'idea no encontrada' });
    if (m === 'GET' && mm[2] === 'prompt') return send(res, 200, { prompt: ideaBrief(idea) });
    if (m === 'POST' && mm[2] === 'plan') { // pegar a mano la respuesta de Claude con el bloque del plan
      const created = ingestPlan(String(body.text || ''), idea.id);
      return created ? send(res, 200, { ok: true, created }) : send(res, 400, { error: 'no encontré un bloque ```agent-office-plan con líneas "- [agente] tarea"' });
    }
  }
  return NEXT;
};
