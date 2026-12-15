'use strict';
// Lee los bloques que escriben los agentes (plan, hallazgos, cobertura, decisión) y crea tareas e informes.
// NO manda nada a Claude Code ni escribe archivos.
const { entryByRole, fixerKey, regKey, resolveAssignee, roleOfKey } = require('./agents');
const { scheduleBroadcast } = require('./broadcast');
const { saveFlow, setFindings } = require('./flow');
const { saveIdeas } = require('./ideas');
const { ingestMeetingReport } = require('./meetings');
const { fits, withDir } = require('./project');
const { S } = require('./state');
const { activeTaskFor, linkTask, pruneTasks, pushTask, saveTasks } = require('./tasks');
const { nid, normVersion, plainText } = require('./utils');

const SEVS = { bloqueante: 'bloqueante', critica: 'bloqueante', 'crítica': 'bloqueante', alta: 'alta', media: 'media', baja: 'baja' };
// ```agent-office-findings  (lo escribe QA)
function ingestFindings(text, fromKey, inst, dir) {
  const m = /```agent-office-findings[^\n]*\n([\s\S]*?)```/i.exec(String(text || ''));
  if (!m) return 0;
  let version = '', category = roleOfKey(fromKey) === 'sec' ? 'seguridad' : ''; // lo que reporta Ciberseguridad es de seguridad
  const batch = [];
  for (const l of m[1].split('\n')) {
    const v = /^\s*(?:version|versión|mejora)\s*:\s*(.+?)\s*$/i.exec(l);
    if (v) { version = normVersion(plainText(v[1], 80)); continue; }
    const cg = /^\s*(?:categoria|categoría|category)\s*:\s*(.+?)\s*$/i.exec(l);
    if (cg) { category = /segur|secur/i.test(cg[1]) ? 'seguridad' : ''; continue; }
    const t = /^\s*[-*]\s*\[([^\]]*)\]\s*(.+?)\s*$/.exec(l);
    if (!t) continue;
    const [title, ...rest] = t[2].split('::');
    const ttl = plainText(title, 120);
    if (!ttl || S.flow.findings.some((f) => f.title === ttl && f.status !== 'closed' && (f.dir || '') === (dir || '') && (f.from === fromKey || Date.now() - f.createdAt < 120000))) continue; // el mismo hallazgo por SubagentStop y luego Stop no se duplica
    batch.push({ id: nid('f'), title: ttl, detail: plainText(rest.join(' '), 220), severity: SEVS[String(t[1]).trim().toLowerCase()] || 'media', from: fromKey, status: 'open', createdAt: Date.now(), ...(category ? { category } : {}), ...withDir(dir) });
  }
  if (!batch.length) return 0;
  const ver = version || 'General';
  batch.forEach((f) => { f.version = ver; });
  S.flow.findings.push(...batch); S.flow.findings = S.flow.findings.slice(-500);
  // aviso por defecto al Scrum Master y al Product Owner (con o sin bloqueantes)
  const list = batch.map((f) => `[${f.severity}] ${f.title}${f.detail ? ' — ' + f.detail : ''}`).join('\n  ');
  const sm = entryByRole('scrum'), po = entryByRole('po'), qaTask = activeTaskFor(fromKey, inst, dir);
  const cont = { id: nid('c'), qaKey: fromKey, findingIds: batch.map((f) => f.id), version: ver, status: 'awaiting', createdAt: Date.now(), security: batch.some((f) => f.category === 'seguridad'), ...withDir(dir) };
  S.flow.conts.push(cont); S.flow.conts = S.flow.conts.slice(-200);
  pushTask({ key: sm ? regKey(sm) : '', title: `Reporte de cobertura (${ver}): ${batch.length} hallazgo(s) de ${fromKey}`, detail: `Hallazgos reportados por ${fromKey}:\n  ${list}`, kind: 'coverage', version: ver, parent: qaTask, ...withDir(dir) });
  pushTask({ key: po ? regKey(po) : '', title: `Plan de contingencia (${ver}): ${batch.length} hallazgo(s) de ${fromKey}`, detail: `Hallazgos reportados por ${fromKey}:\n  ${list}\n  TU TRABAJO ES SOLO PLANIFICAR: NO corrijas nada tú. Crea una tarea por hallazgo y asígnala al «dev-fixer» con el bloque de plan, incluyendo la línea "contingencia: ${cont.id}". El dev-fixer corrige y luego QA vuelve a probar.`, kind: 'contingency', contId: cont.id, version: ver, parent: qaTask, ...withDir(dir) });
  saveFlow(); pruneTasks(); saveTasks(); scheduleBroadcast();
  return batch.length;
}
// ```agent-office-coverage  (lo escribe el Scrum Master)
function ingestCoverage(text, fromKey, dir) {
  const m = /```agent-office-coverage[^\n]*\n([\s\S]*?)```/i.exec(String(text || ''));
  if (!m) return 0;
  const rep = { id: nid('r'), version: 'General', avances: '', bugs: '', hallazgos: '', siguiente: '', by: fromKey, at: Date.now(), ...withDir(dir) };
  for (const l of m[1].split('\n')) {
    const f = /^\s*(version|versión|mejora|avances|bugs|hallazgos|siguiente)\s*:\s*(.*)$/i.exec(l);
    if (!f) continue;
    const k = f[1].toLowerCase(), v = plainText(f[2], 400);
    if (k === 'version' || k === 'versión' || k === 'mejora') rep.version = normVersion(v) || 'General'; else rep[k] = v;
  }
  const i = S.flow.reports.findIndex((r) => r.version === rep.version && (r.dir || '') === (dir || ''));
  if (i >= 0) S.flow.reports[i] = { ...rep, id: S.flow.reports[i].id }; else S.flow.reports.push(rep);
  S.flow.reports = S.flow.reports.slice(-100);
  saveFlow(); scheduleBroadcast();
  return 1;
}
// ```agent-office-decision  (solo para decisiones humanas importantes)
function ingestDecisions(text, fromKey, dir) {
  const m = /```agent-office-decision[^\n]*\n([\s\S]*?)```/i.exec(String(text || ''));
  if (!m) return 0;
  let n = 0;
  for (const l of m[1].split('\n')) {
    const t = /^\s*[-*]\s*\[([^\]]*)\]\s*(.+?)\s*$/.exec(l);
    if (!t) continue;
    const title = plainText(t[1], 120);
    if (!title || S.tasks.some((x) => x.kind === 'decision' && x.title === title && (x.dir || '') === (dir || '') && x.decision && x.decision.status === 'pending')) continue;
    pushTask({ key: '', title, status: 'review', source: 'agent', kind: 'decision', from: fromKey, decision: { status: 'pending', q: plainText(t[2], 220) }, ...withDir(dir) });
    n++;
  }
  if (n) { saveTasks(); scheduleBroadcast(); }
  return n;
}
function ingestBlocks(text, fromKey, inst, dir) {
  const s = String(text || '');
  if (!s.includes('```')) return;
  ingestPlan(s, undefined, dir); ingestMeetingReport(s, dir); ingestFindings(s, fromKey, inst, dir); ingestCoverage(s, fromKey, dir); ingestDecisions(s, fromKey, dir);
}
// Lee el bloque ```agent-office-plan de un mensaje y crea las tareas ya asignadas
function ingestPlan(text, ideaId, dir) {
  const m = /```agent-office-plan[^\n]*\n([\s\S]*?)```/i.exec(String(text || ''));
  if (!m) return 0;
  const lines = m[1].split('\n');
  const idLine = lines.map((l) => /^\s*idea:\s*(\S+)/i.exec(l)).find(Boolean);
  const scLines = lines.map((l) => /^\s*(?:escenarios|riesgos)\s*:\s*(.+)$/i.exec(l)).filter(Boolean).map((x) => x[1].trim());
  const contLine = lines.map((l) => /^\s*contingencia:\s*(\S+)/i.exec(l)).find(Boolean);
  const cont = S.flow.conts.find((c) => contLine && c.id === contLine[1]) || (!contLine && !idLine && !ideaId && !S.ideas.some((i) => i.status === 'analyzing' && (!dir || fits(i, dir))) ? S.flow.conts.find((c) => c.status === 'awaiting' && (!dir || fits(c, dir))) : null) || null;
  const explicitId = ideaId || (idLine && idLine[1]); // con id explícito nunca se cae en otra idea: si ya no existe, las tareas quedan sin idea
  const idea = cont ? null : S.ideas.find((i) => i.id === explicitId) || (explicitId ? null : [...S.ideas].reverse().find((i) => i.status === 'analyzing' && (!dir || fits(i, dir)))) || null;
  let created = 0;
  for (const l of lines) {
    const t = /^\s*[-*]\s*\[([^\]]*)\]\s*(.+?)\s*$/.exec(l);
    if (!t) continue;
    let key = resolveAssignee(t[1]);
    if (cont && (!key || roleOfKey(key) === 'po')) key = fixerKey() || key; // las correcciones no son del PO
    const title = t[2].slice(0, 160), now = Date.now();
    if (S.tasks.some((x) => x.title === title && x.key === key && (x.ideaId || '') === (idea ? idea.id : '') && (x.contId || '') === (cont ? cont.id : ''))) continue;
    const task = { id: nid('t'), key, title, status: 'todo', source: 'po', ideaId: idea ? idea.id : '', createdAt: now, updatedAt: now, delivered: false, ...withDir((cont && cont.dir) || (idea && idea.dir) || dir) };
    if (cont) { task.contId = cont.id; task.fix = true; linkTask(S.tasks.find((x) => x.kind === 'contingency' && x.contId === cont.id), task); }
    if (idea && idea.chatTaskId) linkTask(S.tasks.find((x) => x.id === idea.chatTaskId), task);
    S.tasks.push(task); created++;
    if (idea) idea.taskIds.push(task.id);
  }
  if (created) {
    if (cont) { if (scLines.length) cont.scenarios = plainText(scLines.join(' · '), 600); cont.plan = plainText(m[1].split('\n').filter((l) => /^\s*[-*]\s*\[/.test(l)).join(' | '), 600); }
    if (cont && cont.status === 'awaiting') { cont.status = 'fixing'; setFindings(cont, 'fixing'); }
    if (cont) saveFlow();
    if (idea) { idea.status = 'planned'; idea.plan = m[1].trim().slice(0, 4000); idea.plannedAt = Date.now(); saveIdeas(); }
    pruneTasks(); saveTasks(); scheduleBroadcast();
  }
  return created;
}

module.exports = { ingestBlocks, ingestPlan };
