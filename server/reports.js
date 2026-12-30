'use strict';
// Reportes .md en ia-reports/ (QA, seguridad, cobertura, planes, reuniones): los arma desde el estado y los escribe.
// NO decide el contenido de los hallazgos ni borra reportes: si al reescribir uno se perderían entradas, antes deja una copia.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { projDir, within } = require('./project');
const { safeWrite } = require('./security');
const { backupNumbered } = require('../lib/hooks');
const { S } = require('./state');
const { fmtDT, inside, mdCell, realAncestor, slugify } = require('./utils');

// ------------------------------------------------------------ reportes como archivos .md (carpeta ia-reports/<área>/)
// Se regeneran desde el estado, así que siempre quedan al día: qa/ (hallazgos), cobertura/ (Scrum Master),
// planes/ (Product Owner y su squad), reuniones/. La carpeta va dentro del proyecto de la última sesión de Claude Code
// y ahí SOLO entra lo de ese proyecto (lo que no tiene carpeta conocida no se escribe en ningún proyecto).
const REPORT_AREAS = { qa: 'QA · hallazgos', seguridad: 'Seguridad · Ciberseguridad', cobertura: 'Cobertura · Scrum Master', planes: 'Planes · Product Owner', reuniones: 'Reuniones' };
function reportsRoot(project) {
  if (S.settings.reportsDir) return S.settings.reportsDir;
  const cwd = project || S.settings.reportsCwd;
  try { if (cwd && fs.statSync(cwd).isDirectory()) return path.join(cwd, 'ia-reports'); } catch { /* la carpeta ya no existe */ }
  return path.join(S.DATA, 'ia-reports');
}
// Carpeta de proyecto cuyo contenido puede ir a `root`. '' = `root` no está en ningún proyecto (tus datos o tu carpeta propia): va todo.
function scopeOf(root, project) {
  if (!S.settings.reportsDir) return projDir(project || S.settings.reportsCwd);
  let d = path.resolve(root);
  while (!fs.existsSync(d) && d !== path.dirname(d)) d = path.dirname(d);
  d = projDir(d);
  const cur = projDir(S.settings.reportsCwd);
  if (cur && within(d, cur)) return cur;
  for (; d && d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) return d;
  return '';
}
// Una carpeta propia que no es de ningún proyecto recibe varios: cada uno en sus archivos (qa/<proyecto>-<código>--1-2.md)
const projPrefix = (dir) => (dir ? `${slugify(path.basename(dir)) || 'proyecto'}-${crypto.createHash('sha1').update(dir).digest('hex').slice(0, 6)}--` : '');
const BACKUP_RE = /\.md\.bak-agent-office(\.\d+)?$/;
// Entradas de un reporte (sin fechas, estados ni totales): sirve para saber si reescribirlo perdería alguna.
function entriesOf(text) {
  const out = new Map(); let findings = false;
  for (const raw of text.split('\n')) {
    let l = raw.trim();
    if (l.startsWith('| Severidad |')) { findings = true; continue; }
    if (!l.startsWith('|')) findings = false;
    if (!l || /^(_|#|\|---|Total:)/.test(l)) continue;
    if (findings) l = l.split(/(?<!\\)\|/).slice(2, 5).join('|'); // hallazgo = título, detalle y de quién; su estado sí cambia
    out.set(l, (out.get(l) || 0) + 1);
  }
  return out;
}
const losesEntries = (old, next) => { const n = entriesOf(next); return [...entriesOf(old)].some(([k, c]) => (n.get(k) || 0) < c); };
function buildReportFiles(root, scope) {
  const files = {}; // 'área/archivo.md' → texto
  const all = [S.flow.findings, S.flow.reports, S.flow.conts, S.ideas, S.meetings.history];
  const split = !scope && !!S.settings.reportsDir;
  for (const dir of split ? new Set(['', ...all.flatMap((l) => l.map((x) => x.dir || ''))]) : [null]) {
    addReports(files, scope, dir === null ? () => true : (x) => (x.dir || '') === dir, projPrefix(dir), dir ? ` · proyecto ${path.basename(dir)}` : '');
  }
  files['README.md'] = indexOf(root, files);
  return files;
}
function addReports(files, scope, only, pre, tag) {
  const mine = (x) => only(x) && (!scope || within(x.dir, scope));
  const findings = S.flow.findings.filter(mine), reports = S.flow.reports.filter(mine), conts = S.flow.conts.filter(mine);
  const sevIc = { bloqueante: '⛔', alta: '🔴', media: '🟠', baja: '🟢' }, stName = { open: 'Reportado', fixing: 'En corrección', retest: 'En re-prueba', closed: 'Cerrado' };
  const versions = [...new Set([...findings.map((f) => f.version), ...reports.map((r) => r.version)])];
  for (const v of versions) {
    const all = findings.filter((f) => f.version === v), fl = all.filter((f) => f.category !== 'seguridad'), sec = all.filter((f) => f.category === 'seguridad');
    const rep = reports.findLast((r) => r.version === v), sl = slugify(v) || 'general';
    if (sec.length) {
      files[`seguridad/${pre}${sl}.md`] = [`# 🛡 Hallazgos de seguridad · ${v}${tag}`, '', `_Actualizado: ${fmtDT(Math.max(...sec.map((f) => f.updatedAt || f.createdAt || 0)))}_`, '',
        '> Revisión hecha por un agente de IA con las herramientas que había en el equipo. No es una auditoría de seguridad certificada.', '',
        `Total: **${sec.length}** · ` + Object.entries(stName).map(([k, n]) => `${n}: ${sec.filter((f) => f.status === k).length}`).join(' · '), '',
        '| Severidad | Hallazgo | Detalle | De | Estado |', '|---|---|---|---|---|',
        ...sec.map((f) => `| ${sevIc[f.severity] || ''} ${f.severity} | ${mdCell(f.title)} | ${mdCell(f.detail)} | ${mdCell(f.from)} | ${stName[f.status] || f.status} |`), ''].join('\n');
    }
    if (fl.length) {
      files[`qa/${pre}${sl}.md`] = [`# Hallazgos de QA · ${v}${tag}`, '', `_Actualizado: ${fmtDT(Math.max(...fl.map((f) => f.updatedAt || f.createdAt || 0)))}_`, '',
        `Total: **${fl.length}** · ` + Object.entries(stName).map(([k, n]) => `${n}: ${fl.filter((f) => f.status === k).length}`).join(' · '), '',
        '| Severidad | Hallazgo | Detalle | De | Estado |', '|---|---|---|---|---|',
        ...fl.map((f) => `| ${sevIc[f.severity] || ''} ${f.severity} | ${mdCell(f.title)} | ${mdCell(f.detail)} | ${mdCell(f.from)} | ${stName[f.status] || f.status} |`), ''].join('\n');
    }
    if (rep) {
      files[`cobertura/${pre}${sl}.md`] = [`# Reporte de cobertura · ${v}${tag}`, '', `_Escrito por ${rep.by || 'Scrum Master'} · ${fmtDT(rep.at)}_`, '',
        '## Avances', rep.avances || '—', '', '## Bugs', rep.bugs || '—', '', '## Hallazgos', rep.hallazgos || '—', '', '## Siguiente', rep.siguiente || '—', ''].join('\n');
    }
    const cont = conts.filter((c) => c.version === v && (c.scenarios || c.plan)).slice(-1)[0];
    if (cont) {
      files[`planes/${pre}contingencia-${sl}.md`] = [`# Plan de contingencia · ${v}${tag}`, '', `_Estado: ${cont.status || '—'}_`, '', '## Escenarios considerados', cont.scenarios || 'El PO no resumió escenarios.', '',
        '## Plan (tareas repartidas)', ...String(cont.plan || '—').split(' | ').map((x) => (x === '—' ? x : '- ' + x)), ''].join('\n');
    }
  }
  for (const i of S.ideas.filter(mine)) {
    if (!i.plan && !(i.opinions || []).length) continue;
    files[`planes/${pre}idea-${(slugify(i.title) || i.id).replace(/^idea-/, '')}.md`] = [`# Idea: ${i.title}${tag}`, '', `_${fmtDT(i.createdAt)} · estado: ${i.status}_`, '', i.text ? i.text + '\n' : '',
      '## Puntos de vista del squad', ...((i.opinions || []).length ? i.opinions.map((o) => `### ${o.name || o.key}\n${o.text}\n`) : ['Sin opiniones registradas.', '']),
      '## Plan del Product Owner', i.plan || '—', ''].join('\n');
  }
  for (const h of S.meetings.history.filter(only)) {
    // en un proyecto solo va la versión filtrada de su propia reunión; las antiguas (sin carpeta) no se escriben en ninguno
    const md = !scope ? h.md : h.dir && within(h.dir, scope) ? h.mdDir : '';
    if (!md) continue;
    files[`reuniones/${pre}${fmtDT(h.closedAt || h.startedAt).slice(0, 10)}-${slugify(h.type || h.name)}-${String(h.id).slice(-4)}.md`] = md.endsWith('\n') ? md : md + '\n';
  }
}
function indexOf(root, files) {
  let onDisk = []; try { onDisk = listReportFiles(root).map((f) => f.rel); } catch { /* sin carpeta */ }
  const idx = ['# 📁 Reportes de Agent Office', '', `_Generado automáticamente · ${fmtDT()}. No edites estos archivos a mano: se vuelven a escribir solos._`, ''];
  for (const [area, title] of Object.entries(REPORT_AREAS)) {
    const mine = [...new Set([...Object.keys(files), ...onDisk])].filter((f) => f.startsWith(area + '/')).sort(); // también lo que ya está en disco (ideas limpiadas del tablero)
    idx.push(`## ${title}`, ...(mine.length ? mine.map((f) => `- [${f.slice(area.length + 1)}](${f})`) : ['_Aún no hay reportes._']), '');
  }
  const kept = Object.keys(REPORT_AREAS).flatMap((area) => { try { return fs.readdirSync(path.join(root, area)).filter((n) => BACKUP_RE.test(n)).sort().map((n) => `${area}/${n}`); } catch { return []; } });
  if (kept.length) idx.push('## Versiones anteriores conservadas', 'Copias de reportes que se reescribieron sin algunas de sus entradas.', '', ...kept.map((f) => `- [${f}](${f})`), '');
  return idx.join('\n');
}
// Lista los .md que hay en la carpeta (para verlos desde la pestaña Reportes)
function listReportFiles(root = reportsRoot()) {
  const out = [];
  for (const area of Object.keys(REPORT_AREAS)) {
    let names = []; try { names = fs.readdirSync(path.join(root, area)).filter((n) => n.endsWith('.md')); } catch { continue; }
    for (const n of names) {
      const f = path.join(root, area, n); let st, head = '';
      try { st = fs.statSync(f); head = fs.readFileSync(f, 'utf8').split('\n')[0].replace(/^#\s*/, ''); } catch { continue; }
      out.push({ area, name: n, rel: `${area}/${n}`, title: head || n, mtime: st.mtimeMs, size: st.size });
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}
// Escribe un reporte. Si el que hay tiene entradas que el nuevo ya no lleva, primero deja una copia numerada; sin copia no se toca.
function writeReport(root, rel, txt) {
  const f = path.join(root, rel);
  let cur = null; try { cur = fs.readFileSync(f, 'utf8'); } catch { /* nuevo */ }
  if (rel === 'README.md' && cur !== null && cur.replace(/_Generado.*\n/, '') === txt.replace(/_Generado.*\n/, '')) return ''; // el índice solo cambia de hora
  if (cur === txt) return '';
  // un archivo vacío o solo espacios no tiene nada que respaldar: se escribe directamente
  if (cur !== null && cur.trim() !== '' && (rel === 'README.md' ? !cur.includes('_Generado automáticamente') : losesEntries(cur, txt))) {
    // la copia va junto al archivo: nunca a través de un enlace
    if (fs.lstatSync(root).isSymbolicLink() || fs.lstatSync(f).isSymbolicLink() || !inside(realAncestor(path.dirname(f)), realAncestor(root))) return 'link';
    if (!backupNumbered(f)) return 'full';
  }
  return safeWrite(f, txt, undefined, root, true) ? 'wrote' : 'link';
}
function writeInto(root, files) {
  const got = { wrote: 0, link: [], full: [] };
  const one = (rel, txt) => { const r = writeReport(root, rel, txt); if (r === 'wrote') got.wrote++; else if (r) got[r].push(rel); };
  for (const [rel, txt] of Object.entries(files)) if (rel !== 'README.md') one(rel, txt);
  one('README.md', indexOf(root, files)); // al final: ya lista las copias recién hechas
  // si es un repositorio git, los reportes se ignoran (una sola vez, sin tocar nada más del archivo)
  try {
    const parent = path.dirname(root);
    if (path.basename(root) === 'ia-reports' && fs.existsSync(path.join(parent, '.git'))) {
      const gi = path.join(parent, '.gitignore'); let cur = ''; try { cur = fs.readFileSync(gi, 'utf8'); } catch { /* aún no existe */ }
      if (!cur.split(/\r?\n/).some((l) => /^\/?ia-reports\/?$/.test(l.trim()))) fs.appendFileSync(gi, (cur && !cur.endsWith('\n') ? '\n' : '') + '# Reportes generados por Agent Office\nia-reports/\n');
    }
  } catch { /* sin permisos: no es grave */ }
  return got;
}
// Proyectos (aparte del actual) con datos propios: cada reporte se escribe en el suyo aunque ahora estés en otro.
function otherProjects() {
  const cur = projDir(S.settings.reportsCwd);
  const lists = [S.flow.findings, S.flow.reports, S.flow.conts, S.ideas.filter((i) => i.plan || (i.opinions || []).length), S.meetings.history];
  const dirs = [...new Set(lists.flatMap((l) => l.map((x) => x.dir).filter(Boolean)))].filter((d) => projDir(d) === d);
  return dirs.filter((d) => !(cur && within(d, cur)) && !dirs.some((o) => o !== d && within(d, o)));
}
// `project` (opcional): escribir en otro proyecto que no es el actual, sin cambiar lo que muestra la página
function syncReportFiles(project) {
  if (project && (S.settings.reportsDir || !projDir(project) || projDir(project) === projDir(S.settings.reportsCwd))) return 0;
  if (!project) S.reportsTimer = null;
  try {
    const root = reportsRoot(project), files = buildReportFiles(root, scopeOf(root, project));
    const got = writeInto(root, files);
    if (!project) {
      const warn = [got.link.length ? 'Me salté ' + got.link.length + ' archivo(s) que son enlaces simbólicos: ' + got.link.join(', ') : '',
        got.full.length ? 'No reescribí ' + got.full.join(', ') + ': ya hay demasiadas copias .bak-agent-office; muévelas a otra carpeta.' : ''].filter(Boolean).join(' · ');
      S.reportsInfo = { dir: root, count: Object.keys(files).length - 1, at: Date.now(), error: '', ...(warn ? { warn } : {}) };
      if (!S.settings.reportsDir) for (const d of otherProjects()) syncReportFiles(d);
    }
    return got.wrote;
  } catch (e) { if (!project) S.reportsInfo = { ...S.reportsInfo, error: e.message }; return 0; }
}
const scheduleReportSync = () => { if (!S.reportsTimer) { S.reportsTimer = setTimeout(syncReportFiles, Number(process.env.OFFICE_REPORT_DELAY_MS) || 1500); if (S.reportsTimer.unref) S.reportsTimer.unref(); } };

module.exports = { REPORT_AREAS, listReportFiles, reportsRoot, scheduleReportSync, syncReportFiles };
