'use strict';
// Reportes .md en ia-reports/ (QA, seguridad, cobertura, planes, reuniones): los arma desde el estado y los escribe.
// NO decide el contenido de los hallazgos ni borra reportes.
const fs = require('fs');
const path = require('path');
const { safeWrite } = require('./security');
const { S } = require('./state');
const { fmtDT, mdCell, slugify } = require('./utils');

// ------------------------------------------------------------ reportes como archivos .md (carpeta ia-reports/<área>/)
// Se regeneran desde el estado, así que siempre quedan al día: qa/ (hallazgos), cobertura/ (Scrum Master),
// planes/ (Product Owner y su squad), reuniones/. La carpeta va dentro del proyecto de la última sesión de Claude Code.
const REPORT_AREAS = { qa: 'QA · hallazgos', seguridad: 'Seguridad · Ciberseguridad', cobertura: 'Cobertura · Scrum Master', planes: 'Planes · Product Owner', reuniones: 'Reuniones' };
function reportsRoot() {
  if (S.settings.reportsDir) return S.settings.reportsDir;
  const cwd = S.settings.reportsCwd;
  try { if (cwd && fs.statSync(cwd).isDirectory()) return path.join(cwd, 'ia-reports'); } catch { /* la carpeta ya no existe */ }
  return path.join(S.DATA, 'ia-reports');
}
function buildReportFiles() {
  const files = {}; // 'área/archivo.md' → texto
  const sevIc = { bloqueante: '⛔', alta: '🔴', media: '🟠', baja: '🟢' }, stName = { open: 'Reportado', fixing: 'En corrección', retest: 'En re-prueba', closed: 'Cerrado' };
  const versions = [...new Set([...S.flow.findings.map((f) => f.version), ...S.flow.reports.map((r) => r.version)])];
  for (const v of versions) {
    const all = S.flow.findings.filter((f) => f.version === v), fl = all.filter((f) => f.category !== 'seguridad'), sec = all.filter((f) => f.category === 'seguridad');
    const rep = S.flow.reports.find((r) => r.version === v), sl = slugify(v) || 'general';
    if (sec.length) {
      files[`seguridad/${sl}.md`] = [`# 🛡 Hallazgos de seguridad · ${v}`, '', `_Actualizado: ${fmtDT(Math.max(...sec.map((f) => f.updatedAt || f.createdAt || 0)))}_`, '',
        '> Revisión hecha por un agente de IA con las herramientas que había en el equipo. No es una auditoría de seguridad certificada.', '',
        `Total: **${sec.length}** · ` + Object.entries(stName).map(([k, n]) => `${n}: ${sec.filter((f) => f.status === k).length}`).join(' · '), '',
        '| Severidad | Hallazgo | Detalle | De | Estado |', '|---|---|---|---|---|',
        ...sec.map((f) => `| ${sevIc[f.severity] || ''} ${f.severity} | ${mdCell(f.title)} | ${mdCell(f.detail)} | ${mdCell(f.from)} | ${stName[f.status] || f.status} |`), ''].join('\n');
    }
    if (fl.length) {
      files[`qa/${sl}.md`] = [`# Hallazgos de QA · ${v}`, '', `_Actualizado: ${fmtDT(Math.max(...fl.map((f) => f.updatedAt || f.createdAt || 0)))}_`, '',
        `Total: **${fl.length}** · ` + Object.entries(stName).map(([k, n]) => `${n}: ${fl.filter((f) => f.status === k).length}`).join(' · '), '',
        '| Severidad | Hallazgo | Detalle | De | Estado |', '|---|---|---|---|---|',
        ...fl.map((f) => `| ${sevIc[f.severity] || ''} ${f.severity} | ${mdCell(f.title)} | ${mdCell(f.detail)} | ${mdCell(f.from)} | ${stName[f.status] || f.status} |`), ''].join('\n');
    }
    if (rep) {
      files[`cobertura/${sl}.md`] = [`# Reporte de cobertura · ${v}`, '', `_Escrito por ${rep.by || 'Scrum Master'} · ${fmtDT(rep.at)}_`, '',
        '## Avances', rep.avances || '—', '', '## Bugs', rep.bugs || '—', '', '## Hallazgos', rep.hallazgos || '—', '', '## Siguiente', rep.siguiente || '—', ''].join('\n');
    }
    const cont = S.flow.conts.filter((c) => c.version === v && (c.scenarios || c.plan)).slice(-1)[0];
    if (cont) {
      files[`planes/contingencia-${sl}.md`] = [`# Plan de contingencia · ${v}`, '', `_Estado: ${cont.status || '—'}_`, '', '## Escenarios considerados', cont.scenarios || 'El PO no resumió escenarios.', '',
        '## Plan (tareas repartidas)', ...String(cont.plan || '—').split(' | ').map((x) => (x === '—' ? x : '- ' + x)), ''].join('\n');
    }
  }
  for (const i of S.ideas) {
    if (!i.plan && !(i.opinions || []).length) continue;
    files[`planes/idea-${(slugify(i.title) || i.id).replace(/^idea-/, '')}.md`] = [`# Idea: ${i.title}`, '', `_${fmtDT(i.createdAt)} · estado: ${i.status}_`, '', i.text ? i.text + '\n' : '',
      '## Puntos de vista del squad', ...((i.opinions || []).length ? i.opinions.map((o) => `### ${o.name || o.key}\n${o.text}\n`) : ['Sin opiniones registradas.', '']),
      '## Plan del Product Owner', i.plan || '—', ''].join('\n');
  }
  for (const h of S.meetings.history) {
    if (!h.md) continue;
    files[`reuniones/${fmtDT(h.closedAt || h.startedAt).slice(0, 10)}-${slugify(h.type || h.name)}-${String(h.id).slice(-4)}.md`] = h.md.endsWith('\n') ? h.md : h.md + '\n';
  }
  let onDisk = []; try { onDisk = listReportFiles().map((f) => f.rel); } catch { /* sin carpeta */ }
  const idx = ['# 📁 Reportes de Agent Office', '', `_Generado automáticamente · ${fmtDT()}. No edites estos archivos a mano: se vuelven a escribir solos._`, ''];
  for (const [area, title] of Object.entries(REPORT_AREAS)) {
    const mine = [...new Set([...Object.keys(files), ...onDisk])].filter((f) => f.startsWith(area + '/')).sort(); // también lo que ya está en disco (ideas limpiadas del tablero)
    idx.push(`## ${title}`, ...(mine.length ? mine.map((f) => `- [${f.slice(area.length + 1)}](${f})`) : ['_Aún no hay reportes._']), '');
  }
  files['README.md'] = idx.join('\n');
  return files;
}
// Lista los .md que hay en la carpeta (para verlos desde la pestaña Reportes)
function listReportFiles() {
  const root = reportsRoot(), out = [];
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
function syncReportFiles() {
  S.reportsTimer = null;
  try {
    const root = reportsRoot(), files = buildReportFiles();
    let wrote = 0; const links = [];
    for (const [rel, txt] of Object.entries(files)) {
      const f = path.join(root, rel);
      let cur = null; try { cur = fs.readFileSync(f, 'utf8'); } catch { /* nuevo */ }
      if (rel === 'README.md' && cur !== null && cur.replace(/_Generado.*\n/, '') === txt.replace(/_Generado.*\n/, '')) continue; // el índice solo cambia de hora
      if (cur === txt) continue;
      if (safeWrite(f, txt, undefined, root, true)) wrote++; else links.push(rel);
    }
    // si es un repositorio git, los reportes se ignoran (una sola vez, sin tocar nada más del archivo)
    try {
      const parent = path.dirname(root);
      if (path.basename(root) === 'ia-reports' && fs.existsSync(path.join(parent, '.git'))) {
        const gi = path.join(parent, '.gitignore'); let cur = ''; try { cur = fs.readFileSync(gi, 'utf8'); } catch { /* aún no existe */ }
        if (!cur.split(/\r?\n/).some((l) => /^\/?ia-reports\/?$/.test(l.trim()))) fs.appendFileSync(gi, (cur && !cur.endsWith('\n') ? '\n' : '') + '# Reportes generados por Agent Office\nia-reports/\n');
      }
    } catch { /* sin permisos: no es grave */ }
    S.reportsInfo = { dir: root, count: Object.keys(files).length - 1, at: Date.now(), error: '', ...(links.length ? { warn: 'Me salté ' + links.length + ' archivo(s) que son enlaces simbólicos: ' + links.join(', ') } : {}) };
    return wrote;
  } catch (e) { S.reportsInfo = { ...S.reportsInfo, error: e.message }; return 0; }
}
const scheduleReportSync = () => { if (!S.reportsTimer) { S.reportsTimer = setTimeout(syncReportFiles, Number(process.env.OFFICE_REPORT_DELAY_MS) || 1500); if (S.reportsTimer.unref) S.reportsTimer.unref(); } };

module.exports = { REPORT_AREAS, listReportFiles, reportsRoot, scheduleReportSync, syncReportFiles };
