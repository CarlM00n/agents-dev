'use strict';
// Reuniones: agenda, aviso, tabla por agente, reportes de cada agente y el .md de la reunión.
// NO atiende rutas HTTP (están en routes/meetings.js).
const { assignKey, regFor, regKey, resolveAssignee, roleFor, roleName, teamFor } = require('./agents');
const { scheduleBroadcast } = require('./broadcast');
const { EDIT_TOOLS, MEETING_TYPES } = require('./constants');
const { fits, projDir, withDir, within } = require('./project');
const { scheduleReportSync } = require('./reports');
const { S, save } = require('./state');
const { mdCell, nid, plainText, slugify } = require('./utils');

const DEFAULT_SCHEDULE = [
  { id: 'm-daily', type: 'daily', name: 'Daily', days: [1, 2, 3, 4, 5], time: '09:30', enabled: false, lastRun: '' },
  { id: 'm-planning', type: 'planning', name: 'Planificación', days: [1], time: '10:00', enabled: false, lastRun: '' },
  { id: 'm-review', type: 'review', name: 'Revisión', days: [5], time: '16:00', enabled: false, lastRun: '' },
  { id: 'm-retro', type: 'retro', name: 'Retrospectiva', days: [5], time: '16:30', enabled: false, lastRun: '' },
];
const saveMeetings = () => { save('meetings.json', S.meetings); scheduleReportSync(); };
function sanitizeSchedule(list) {
  if (!Array.isArray(list)) return null;
  return list.slice(0, 30).filter((m) => m && MEETING_TYPES[m.type] && /^([01]\d|2[0-3]):[0-5]\d$/.test(m.time || '')).map((m) => ({
    id: String(m.id || nid('m')).slice(0, 40), type: m.type, name: String(m.name || MEETING_TYPES[m.type].name).slice(0, 40),
    days: [...new Set((Array.isArray(m.days) ? m.days : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort(),
    time: m.time, enabled: !!m.enabled, lastRun: String(m.lastRun || ''),
  }));
}
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// Cada ~20 s mira si toca alguna reunión. Si el servidor estuvo apagado más de 2 h pasada la hora, no avisa.
function meetingTick(now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes(), today = ymd(now);
  let changed = false;
  const before = S.meetings.due.length;
  S.meetings.due = S.meetings.due.filter((d) => Date.now() - d.at < 4 * 3600e3);
  if (S.meetings.due.length !== before) changed = true;
  for (const m of S.meetings.schedule) {
    if (!m.enabled || !m.days.includes(now.getDay()) || m.lastRun === today) continue;
    const [h, mi] = m.time.split(':').map(Number);
    if (mins < h * 60 + mi) continue;
    m.lastRun = today; changed = true;
    if (mins - (h * 60 + mi) <= 120 && !S.meetings.due.some((d) => d.scheduleId === m.id)) S.meetings.due.push({ id: nid('d'), scheduleId: m.id, type: m.type, name: m.name, at: Date.now() });
  }
  if (changed) { saveMeetings(); scheduleBroadcast(); }
}
// Tabla de la reunión: una fila por agente/subagente con lo hecho, en curso, pendiente y bloqueos desde `since`.
// ---- Reporte propio de cada agente en la reunión (lo escriben ellos mismos en un bloque ```agent-office-meeting)
const MT_FIELDS = { hecho: 'done', sigue: 'next', bloqueos: 'blockers', bloqueo: 'blockers' };
function ingestMeetingReport(text, dir) {
  const a = S.meetings.active;
  if (!a) return 0;
  const m = /```agent-office-meeting[^\n]*\n([\s\S]*?)```/i.exec(String(text || ''));
  if (!m) return 0;
  a.reports = a.reports || {};
  let n = 0;
  for (const l of m[1].split('\n')) {
    const t = /^\s*[-*]\s*\[([^\]]*)\]\s*(.+?)\s*$/.exec(l);
    if (!t) continue;
    const key = resolveAssignee(t[1]) || slugify(t[1]) || t[1].trim();
    if (!key) continue;
    const rep = { done: '', next: '', blockers: '', at: Date.now(), ...withDir(dir) };
    for (const part of t[2].split('|')) {
      const f = /^\s*(hecho|sigue|bloqueos?)\s*:\s*(.*)$/i.exec(part);
      if (f) rep[MT_FIELDS[f[1].toLowerCase()]] = plainText(f[2], 240);
    }
    if (!rep.done && !rep.next && !rep.blockers) rep.done = plainText(t[2], 240);
    a.reports[String(key).toLowerCase()] = rep; n++;
  }
  if (n) { saveMeetings(); scheduleBroadcast(); }
  return n;
}
const rowsFor = (a, root) => meetingRows(a.sinceTs, root).map((r) => ({ ...r, report: (a.reports || {})[String(r.key).toLowerCase()] || null }));
// Lo que se le entrega a un agente principal cuando hay reunión con reporte pedido, o un resumen compartido
function meetingContextFor(agent) {
  const lines = [], a = S.meetings.active;
  if (a && a.askedAt && !(a.askedTo || []).includes(agent.id)) {
    a.askedTo = [...(a.askedTo || []), agent.id];
    const subs = S.registry.filter((r) => r.kind === 'sub' && (!r.parent || r.parent.toLowerCase() === agent.name.toLowerCase())).map((r) => r.slug);
    lines.push(`Contexto de Agent Office: el usuario inició la reunión «${a.name}» y pide el reporte de cada agente. Al final de tu respuesta añade este bloque, con una línea por cada agente que trabajó (tú: «${agent.name}»${subs.length ? '; subagentes registrados: ' + subs.join(', ') : ''}), en frases cortas y sencillas, sin código:`,
      '```agent-office-meeting', `- [${agent.name}] hecho: <qué se terminó> | sigue: <qué sigue> | bloqueos: <qué te frena, o ninguno>`, '```');
    saveMeetings();
  }
  const b = S.meetings.brief;
  if (b && (!b.dir || fits(b, projDir(agent.cwd))) && Date.now() - b.at < 3 * 86400e3 && !(b.deliveredTo || []).includes(agent.id)) {
    b.deliveredTo = [...(b.deliveredTo || []), agent.id];
    lines.push(`Contexto de Agent Office: resumen de la reunión «${b.name}» escrito por el usuario (tenlo en cuenta en tus decisiones):`, b.text);
    saveMeetings();
  }
  return lines;
}
// `root` = carpeta de un proyecto: solo entra lo suyo (para el .md de ia-reports). Sin `root`, toda la oficina (la pantalla).
function meetingRows(since, root) {
  const mineOnly = (x) => !root || within(x.dir, root);
  const tasks = S.tasks.filter(mineOnly), doneLog = S.doneLog.filter(mineOnly), events = S.events.filter(mineOnly);
  const people = new Map(), byKey = new Map();
  const add = (key, kind, name) => {
    const k = String(key).toLowerCase();
    let p = byKey.get(k);
    if (!p) {
      p = { key, kind, name: name || 'Sin asignar', status: 'offline', detail: '', done: [], doing: [], todo: [], actions: 0, files: [], results: [], waits: 0, live: false, registered: false };
      byKey.set(k, p); people.set(k + '|' + kind, p);
    }
    return p;
  };
  for (const r of S.registry) { const p = add(regKey(r), r.kind, r.name); p.registered = true; p.kind = r.kind; p.name = r.name; }
  for (const a of S.agents.values()) {
    if (root && !within(projDir(a.cwd), root)) continue;
    const reg = regFor(a), p = add(assignKey(a), a.kind, reg ? reg.name : (a.kind === 'sub' ? a.subagentType || a.name : a.name));
    p.live = true; p.status = a.status; p.detail = a.detail || '';
  }
  for (const d of doneLog) if (d.at >= since) add(d.key, 'main', d.key);
  for (const t of tasks) if (t.status !== 'done' || t.updatedAt >= since) add(t.key, 'main', t.key);
  for (const e of events) if (e.t >= since) add(e.key || e.agent, 'main', e.agent);
  for (const t of tasks) {
    const p = byKey.get(String(t.key).toLowerCase());
    if (t.status === 'done') { if (t.updatedAt >= since) p.done.push(t.title); } else if (t.status === 'doing') p.doing.push(t.title); else p.todo.push(t.title);
  }
  for (const d of doneLog) if (d.at >= since) byKey.get(String(d.key).toLowerCase()).done.push(d.title);
  for (const e of events) {
    if (e.t < since) continue;
    const p = byKey.get(String(e.key || e.agent).toLowerCase());
    if (e.type === 'tool') { p.actions++; if (EDIT_TOOLS.has(e.tool) && e.detail && !p.files.includes(e.detail)) p.files.push(e.detail); }
    if (e.type === 'result' && e.detail) p.results.push(e.detail);
    if (e.type === 'waiting') p.waits++;
  }
  return [...people.values()].map((p) => {
    const like = { name: p.key, kind: p.kind, subagentType: p.kind === 'sub' ? p.key : '', cwd: '' };
    const role = roleFor(like);
    return { ...p, files: p.files.slice(0, 8), results: p.results.slice(-2), role, roleName: roleName(role), team: teamFor(like), blocked: p.status === 'waiting' };
  }).filter((p) => (p.registered && !root) || p.live || p.done.length || p.doing.length || p.todo.length || p.actions)
    .sort((a, b) => teamIdx(a.team) - teamIdx(b.team) || roleIdx(a.role) - roleIdx(b.role) || (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'main' ? -1 : 1));
}
const teamIdx = (id) => { const i = S.config.teams.findIndex((t) => t.id === id); return i < 0 ? 999 : i; };
const roleIdx = (id) => { const i = S.config.roles.findIndex((r) => r.id === id); return i < 0 ? 999 : i; };
const cell = (list) => mdCell(list.length ? list.join('; ') : '—');
function meetingMd(m) {
  const d = new Date(m.startedAt);
  const lines = [`# ${m.name} — ${d.toLocaleDateString('es')} ${d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`, ''];
  lines.push(`Periodo revisado: desde ${new Date(m.sinceTs).toLocaleString('es')}`, '');
  if (m.rows.length) {
    lines.push('| Agente | Puesto | ✅ Hecho | ▶ En curso | ⏳ Por hacer | ⚠ Bloqueos |', '|---|---|---|---|---|---|');
    for (const r of m.rows) lines.push(`| ${mdCell(r.name)}${r.kind === 'sub' ? ' (sub)' : ''} | ${mdCell(r.roleName || '—')} | ${cell(r.done)} | ${cell(r.doing)} | ${cell(r.todo)} | ${r.blocked ? mdCell(r.detail || 'te necesita') : '—'} |`);
    lines.push('');
    const reps = m.rows.filter((r) => r.report);
    if (reps.length) { lines.push('## Reporte de cada agente', ''); for (const r of reps) lines.push(`- **${r.name}** — hecho: ${r.report.done || '—'} · sigue: ${r.report.next || '—'} · bloqueos: ${r.report.blockers || '—'}`); lines.push(''); }
  }
  if (m.notes && m.notes.trim()) lines.push('## Resumen / bitácora de decisiones', '', m.notes.trim(), '');
  if (m.agreements.length) { lines.push('## Acuerdos', ''); for (const a of m.agreements) lines.push(`- [ ] ${a.text}${a.key ? ` → ${a.key}` : ''}`); lines.push(''); }
  return lines.join('\n');
}

// El .md que se guarda en ia-reports del proyecto: solo sus tareas y reportes
function meetingMdFor(entry, root) {
  const rows = rowsFor(entry, root).map((r) => (r.report && !within(r.report.dir, root) ? { ...r, report: null } : r));
  return meetingMd({ ...entry, rows });
}

module.exports = { meetingMdFor, DEFAULT_SCHEDULE, ingestMeetingReport, meetingContextFor, meetingMd, meetingTick, rowsFor, sanitizeSchedule, saveMeetings };
