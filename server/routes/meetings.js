'use strict';
// Rutas de reuniones: agenda, reunión en curso, acuerdos, cierre e historial.
// NO calcula la tabla (meetings.js).
const { assignKey, resolveAgent } = require('../agents');
const { scheduleBroadcast } = require('../broadcast');
const { MEETING_TYPES } = require('../constants');
const { NEXT, send } = require('../http-util');
const { ingestMeetingReport, meetingMd, meetingMdFor, rowsFor, sanitizeSchedule, saveMeetings } = require('../meetings');
const { projDir } = require('../project');
const { webSrc } = require('../security');
const { S } = require('../state');
const { saveTasks } = require('../tasks');
const { nid, num, plainText } = require('../utils');

module.exports = function (req, res, url, m, p, body) {
  let mm;
  // ---- reuniones
  if (m === 'GET' && p === '/api/meetings') return send(res, 200, { schedule: S.meetings.schedule, due: S.meetings.due, active: S.meetings.active, history: S.meetings.history.map(({ rows, ...h }) => h) });
  if (m === 'PUT' && p === '/api/meetings/schedule') {
    const list = sanitizeSchedule(body.schedule);
    if (!list) return send(res, 400, { error: 'schedule debe ser una lista de {type, time "HH:MM", days, enabled}' });
    S.meetings.schedule = list; saveMeetings(); scheduleBroadcast();
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/meetings/dismiss') { S.meetings.due = body.id ? S.meetings.due.filter((d) => d.id !== body.id) : []; saveMeetings(); scheduleBroadcast(); return send(res, 200, { ok: true }); }
  if (m === 'POST' && p === '/api/meetings/start') {
    const type = MEETING_TYPES[body.type] ? body.type : '';
    if (!type) return send(res, 400, { error: 'type debe ser daily, planning, review o retro' });
    if (!S.meetings.active) {
      const last = S.meetings.history.filter((h) => h.type === type).pop();
      const defSince = Date.now() - MEETING_TYPES[type].hours * 3600e3;
      const sched = S.meetings.schedule.find((x) => x.type === type);
      S.meetings.active = {
        id: nid('mt'), type, name: String(body.name || (sched && sched.name) || MEETING_TYPES[type].name).slice(0, 40), startedAt: Date.now(),
        sinceTs: last && Date.now() - last.closedAt < 8 * 86400e3 ? last.closedAt : defSince, notes: MEETING_TYPES[type].tpl, agreements: [], reports: {}, askedAt: 0, askedTo: [],
      };
    }
    if (body.dueId) S.meetings.due = S.meetings.due.filter((d) => d.id !== body.dueId); else S.meetings.due = S.meetings.due.filter((d) => d.type !== type);
    saveMeetings(); scheduleBroadcast();
    return send(res, 200, { ok: true, active: S.meetings.active, rows: rowsFor(S.meetings.active) });
  }
  if (m === 'GET' && p === '/api/meetings/active') return send(res, 200, S.meetings.active ? { active: S.meetings.active, rows: rowsFor(S.meetings.active) } : { active: null, rows: [] });
  if (p === '/api/meetings/active' && m === 'PATCH') {
    const a = S.meetings.active; if (!a) return send(res, 404, { error: 'no hay reunión en curso' });
    if (typeof body.notes === 'string') a.notes = body.notes.slice(0, 10000);
    if (body.sinceHours !== undefined) a.sinceTs = Date.now() - num(body.sinceHours, 1, 24 * 60, 24) * 3600e3;
    saveMeetings();
    return send(res, 200, { ok: true, active: a, rows: rowsFor(a) });
  }
  if (m === 'POST' && p === '/api/meetings/active/ask') { // pedir el reporte a los agentes (les llega con tu siguiente mensaje)
    const a = S.meetings.active; if (!a) return send(res, 404, { error: 'no hay reunión en curso' });
    a.askedAt = Date.now(); a.askedTo = []; saveMeetings(); scheduleBroadcast();
    return send(res, 200, { ok: true, active: a });
  }
  if (m === 'POST' && p === '/api/meetings/active/report') { // reporte escrito a mano (o desde un script) para un agente
    const a = S.meetings.active; if (!a) return send(res, 404, { error: 'no hay reunión en curso' });
    const n = ingestMeetingReport('```agent-office-meeting\n- [' + String(body.agent || '').replace(/[\]\n]/g, ' ') + '] hecho: ' + String(body.done || '').replace(/[|\n]/g, ' ') + ' | sigue: ' + String(body.next || '').replace(/[|\n]/g, ' ') + ' | bloqueos: ' + String(body.blockers || '').replace(/[|\n]/g, ' ') + '\n```');
    return send(res, n ? 200 : 400, n ? { ok: true } : { error: 'falta "agent"' });
  }
  if (m === 'POST' && p === '/api/meetings/active/agreements') {
    const a = S.meetings.active; if (!a) return send(res, 404, { error: 'no hay reunión en curso' });
    const text = String(body.text || '').trim().slice(0, 160);
    if (!text) return send(res, 400, { error: 'falta "text"' });
    const who = body.agent ? resolveAgent(String(body.agent)) : null;
    const key = who ? assignKey(who) : String(body.key || '').trim().slice(0, 80);
    const ag = { id: nid('ac'), text, key, taskId: '' };
    if (key) { const now = Date.now(); const t = { id: nid('t'), key, title: text, status: 'todo', source: webSrc(req), createdAt: now, updatedAt: now, delivered: false }; S.tasks.push(t); saveTasks(); ag.taskId = t.id; }
    a.agreements.push(ag); saveMeetings(); scheduleBroadcast();
    return send(res, 200, { ok: true, agreement: ag });
  }
  if ((mm = p.match(/^\/api\/meetings\/active\/agreements\/(.+)$/)) && m === 'DELETE') {
    const a = S.meetings.active; if (!a) return send(res, 404, { error: 'no hay reunión en curso' });
    const ag = a.agreements.find((x) => x.id === decodeURIComponent(mm[1]));
    if (!ag) return send(res, 404, { error: 'acuerdo no encontrado' });
    a.agreements = a.agreements.filter((x) => x !== ag);
    const t = ag.taskId && S.tasks.find((x) => x.id === ag.taskId);
    if (t && t.status === 'todo' && !t.delivered) { S.tasks = S.tasks.filter((x) => x !== t); saveTasks(); }
    saveMeetings(); scheduleBroadcast();
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/meetings/close') {
    const a = S.meetings.active; if (!a) return send(res, 404, { error: 'no hay reunión en curso' });
    const entry = { ...a, closedAt: Date.now(), rows: rowsFor(a) };
    entry.md = meetingMd(entry);
    // la reunión es del proyecto en el que estabas al cerrarla; su .md de ia-reports lleva solo lo de esa carpeta
    entry.dir = projDir(S.settings.reportsCwd) || null;
    if (entry.dir) entry.mdDir = meetingMdFor(entry, entry.dir);
    // resumen del usuario → se entrega una vez a cada agente (opcional, por defecto sí)
    const summary = String(a.notes || '').trim();
    if (body.share !== false && (summary || a.agreements.length)) {
      S.meetings.brief = { id: a.id, name: a.name, at: Date.now(), deliveredTo: [], dir: entry.dir, text: plainText(summary, 1200) + (a.agreements.length ? '\nAcuerdos: ' + a.agreements.map((g) => g.text + (g.key ? ' → ' + g.key : '')).join('; ') : '') };
      entry.shared = true;
    } else entry.shared = false;
    S.meetings.history.push(entry); if (S.meetings.history.length > 100) S.meetings.history = S.meetings.history.slice(-100);
    S.meetings.active = null; saveMeetings(); scheduleBroadcast();
    return send(res, 200, { ok: true, id: entry.id, md: entry.md });
  }
  if (m === 'POST' && p === '/api/meetings/cancel') { S.meetings.active = null; saveMeetings(); scheduleBroadcast(); return send(res, 200, { ok: true }); }
  if ((mm = p.match(/^\/api\/meetings\/history\/([^/]+)$/))) {
    const h = S.meetings.history.find((x) => x.id === decodeURIComponent(mm[1]));
    if (!h) return send(res, 404, { error: 'reunión no encontrada' });
    if (m === 'GET') return send(res, 200, h);
    if (m === 'DELETE') { S.meetings.history = S.meetings.history.filter((x) => x !== h); saveMeetings(); return send(res, 200, { ok: true }); }
  }
  return NEXT;
};
