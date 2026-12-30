'use strict';
// Rutas de tareas por agente y decisiones humanas (aceptar, devolver, rechazar).
// NO encadena el flujo por sí sola (flow.js).
const { assignKey, resolveAgent } = require('../agents');
const { scheduleBroadcast } = require('../broadcast');
const { decide } = require('../decisions');
const { onTaskDone } = require('../flow');
const { NEXT, send } = require('../http-util');
const { unbind } = require('../parallel');
const { fits, projDir, withDir } = require('../project');
const { webSrc } = require('../security');
const { load, S, save } = require('../state');
const { pruneTasks, routeTasks, saveTasks } = require('../tasks');
const { isDir, nid } = require('../utils');

const TASK_STATUS = new Set(['todo', 'doing', 'review', 'done']);
module.exports = function (req, res, url, m, p, body) {
  let mm;
  // ---- pendientes por agente (checklist)
  if (m === 'GET' && p === '/api/tasks') return send(res, 200, { tasks: S.tasks });
  if (m === 'POST' && p === '/api/tasks') {
    const title = String(body.title || '').trim().slice(0, 160);
    if (!title) return send(res, 400, { error: 'falta "title"' });
    const a = resolveAgent(String(body.agent || ''));
    const key = a ? assignKey(a) : String(body.key || body.agent || '').trim().slice(0, 80); // vacío = sin asignar
    const now = Date.now();
    const t = { id: nid('t'), key, title, status: 'todo', source: webSrc(req), createdAt: now, updatedAt: now, delivered: false };
    // Los comandos de chat mandan su carpeta: así la tarea no llega a otro proyecto. Una carpeta que no existe se ignora.
    if (typeof body.cwd === 'string' && isDir(body.cwd)) Object.assign(t, withDir(projDir(body.cwd)));
    if (body.detail) t.detail = String(body.detail).slice(0, 2000);
    if (body.needsDecision === true) { t.needsDecision = true; t.decisionQ = String(body.decisionQ || '').trim().slice(0, 200); }
    S.tasks.push(t); routeTasks(); pruneTasks(); saveTasks(); scheduleBroadcast();
    return send(res, 200, { ok: true, task: t });
  }
  // Decisión humana: aceptar, devolver o rechazar (sin importar en qué columna esté la tarea)
  if (m === 'POST' && (mm = p.match(/^\/api\/tasks\/([^/]+)\/decision$/))) {
    const r = decide(decodeURIComponent(mm[1]), body);
    if (r.code === 200) scheduleBroadcast();
    return send(res, r.code, r.body);
  }
  if ((mm = p.match(/^\/api\/tasks\/(.+)$/)) && p !== '/api/tasks/clear' && p !== '/api/tasks/restore') {
    const id = decodeURIComponent(mm[1]);
    const t = S.tasks.find((x) => x.id === id);
    if (!t) return send(res, 404, { error: 'pendiente no encontrado' });
    if (m === 'PATCH') {
      // la persona la mueve o la reasigna: una tarea antigua sin carpeta deja de estar en espera
      if (t.dir === null && (body.status !== undefined || body.agent !== undefined || body.key !== undefined)) delete t.dir;
      if (body.status !== undefined) {
        if (!TASK_STATUS.has(body.status)) return send(res, 400, { error: 'status inválido' });
        const was = t.status; t.status = body.status;
        if (body.status !== 'doing' || was !== 'doing') unbind(t); // la persona la movió: deja de estar atada a una instancia
        if (body.status === 'todo' && t.source !== 'claude') { t.delivered = false; if (was === 'review') { t.note = String(body.note || '').trim().slice(0, 200); t.summary = ''; t.actions = ''; } } // devuelta: vuelve a entregarse
        if (body.status === 'doing' && was !== 'doing') t.startedAt = Date.now();
        if (body.status === 'done') { t.note = ''; t.returnMode = ''; t.outcome = t.outcome || 'ok'; t.doneAt = Date.now(); t.decision = t.decision ? { ...t.decision, status: 'accepted' } : t.decision; }
      }
      if (typeof body.needsDecision === 'boolean') t.needsDecision = body.needsDecision;
      if (typeof body.title === 'string' && body.title.trim()) t.title = body.title.trim().slice(0, 160);
      if (body.agent !== undefined || body.key !== undefined) { // (re)asignar a otro agente, o dejar sin asignar
        const who = body.agent ? resolveAgent(String(body.agent)) : null;
        t.key = who ? assignKey(who) : String(body.key || '').trim().slice(0, 80);
        t.delivered = false; if (t.status === 'doing') t.status = 'todo';
        // moverla a propósito a una sesión abierta en otro proyecto la cambia de carpeta
        const to = who ? projDir(who.cwd) : '';
        if (to && t.dir && !fits(t, to)) delete t.dir;
        unbind(t);
      }
      if (body.status !== undefined || body.alive === true) delete t.ask; // la persona ya contestó
      t.updatedAt = Date.now();
      if (t.status === 'done') onTaskDone(t);
      saveTasks(); scheduleBroadcast();
      return send(res, 200, { ok: true });
    }
    if (m === 'DELETE') { S.tasks = S.tasks.filter((x) => x.id !== id); saveTasks(); scheduleBroadcast(); return send(res, 200, { ok: true }); }
  }
  // Sin «scope» quita solo «Hecho» (como siempre). «all» vacía el tablero (tareas e historial) y guarda una copia para deshacer.
  if (m === 'POST' && p === '/api/tasks/clear') {
    if (body.scope !== 'all') { S.tasks = S.tasks.filter((t) => t.status !== 'done'); saveTasks(); scheduleBroadcast(); return send(res, 200, { ok: true }); }
    const removed = S.tasks.length + S.cards.length;
    if (removed) { S.boardTrash = { tasks: S.tasks, cards: S.cards }; save('tablero-respaldo.json', S.boardTrash); S.tasks = []; S.cards = []; saveTasks(); save('cards.json', S.cards); scheduleBroadcast(); }
    return send(res, 200, { ok: true, removed });
  }
  if (m === 'POST' && p === '/api/tasks/restore') {
    const bak = S.boardTrash || load('tablero-respaldo.json', null);
    if (!bak) return send(res, 404, { error: 'No hay nada que recuperar.' });
    const back = (now, old) => [...now, ...(old || []).filter((x) => !now.some((y) => y.id === x.id))]; // no duplica
    const before = S.tasks.length + S.cards.length;
    S.tasks = back(S.tasks, bak.tasks); S.cards = back(S.cards, bak.cards); saveTasks(); save('cards.json', S.cards); scheduleBroadcast();
    return send(res, 200, { ok: true, restored: S.tasks.length + S.cards.length - before });
  }
  return NEXT;
};
