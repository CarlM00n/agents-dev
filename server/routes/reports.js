'use strict';
// Rutas de reportes .md y del contexto del proyecto (CLAUDE.md).
// NO arma los reportes (reports.js).
const fs = require('fs');
const path = require('path');
const { scheduleBroadcast } = require('../broadcast');
const { CTX_FIELDS, CTX_FIELD_MAX, ctxClean, ctxFor, currentDir, hasCtx, saveProjectCtx, scheduleCtxSync, writeProjectContext } = require('../context');
const { NEXT, send } = require('../http-util');
const { REPORT_AREAS, listReportFiles, reportsRoot, syncReportFiles } = require('../reports');
const { reportsDirError } = require('../security');
const { S, save } = require('../state');

module.exports = function (req, res, url, m, p, body) {
  if (m === 'GET' && p === '/api/reports/files') { syncReportFiles(); return send(res, 200, { ...S.reportsInfo, areas: REPORT_AREAS, files: listReportFiles() }); }
  if (m === 'GET' && p === '/api/reports/file') {
    const rel = String(url.searchParams.get('path') || ''), root = path.resolve(reportsRoot()), f = path.resolve(root, rel);
    if (!/\.md$/.test(rel) || !f.startsWith(root + path.sep)) return send(res, 400, { error: 'ruta no válida' });
    try {
      // un enlace simbólico no puede sacar de la carpeta: el archivo real y la raíz real deben seguir dentro
      const realRoot = fs.realpathSync(root), realF = fs.realpathSync(f);
      if (!realF.startsWith(realRoot + path.sep)) return send(res, 400, { error: 'ruta no válida' });
      return send(res, 200, fs.readFileSync(realF, 'utf8'), 'text/markdown');
    } catch { return send(res, 404, { error: 'el archivo no existe' }); }
  }
  if (m === 'POST' && p === '/api/reports/sync') { const n = syncReportFiles(); return send(res, 200, { ok: !S.reportsInfo.error, wrote: n, ...S.reportsInfo }); }
  if (m === 'PUT' && p === '/api/reports/dir') {
    const d = String(body.dir || '').trim();
    if (d && !path.isAbsolute(d)) return send(res, 400, { error: 'escribe una ruta completa (empieza con /)' });
    if (d) { const bad = reportsDirError(d); if (bad) return send(res, 400, { error: bad }); }
    S.settings.reportsDir = d; save('settings.json', S.settings); syncReportFiles();
    return send(res, 200, { ok: true, ...S.reportsInfo });
  }
  // contexto del proyecto en CLAUDE.md (opt-in)
  if (m === 'GET' && p === '/api/context') {
    const c = ctxFor(currentDir()) || {};
    return send(res, 200, { old: S.settings.projectCtxOld && !hasCtx() ? Object.fromEntries(CTX_FIELDS.map(([k]) => [k, S.settings.projectCtxOld[k] || ''])) : null, ctx: Object.fromEntries(CTX_FIELDS.map(([k]) => [k, c[k] || ''])), fields: CTX_FIELDS, saved: hasCtx(), auto: S.settings.ctxAuto !== false, cwd: S.settings.reportsCwd || '', file: S.settings.reportsCwd ? path.join(S.settings.reportsCwd, 'CLAUDE.md') : '', info: S.ctxInfo.error ? { ...S.ctxInfo, path: S.settings.reportsCwd ? path.join(S.settings.reportsCwd, 'CLAUDE.md') : '' } : S.ctxInfo, max: CTX_FIELD_MAX });
  }
  if (m === 'PUT' && p === '/api/context') {
    const c = Object.fromEntries(CTX_FIELDS.map(([k]) => [k, ctxClean(body[k])]));
    if (!Object.values(c).some(Boolean)) return send(res, 400, { error: 'Escribe al menos una respuesta antes de guardar.' });
    const dir = currentDir(); // sin saber de qué carpeta es, no se guarda (writeProjectContext explica qué hacer)
    if (dir) {
      saveProjectCtx(dir, c);
      if (S.settings.ctxAuto === undefined) S.settings.ctxAuto = true; // se activa al guardar; se puede apagar
      save('settings.json', S.settings);
    }
    const r = writeProjectContext(); scheduleBroadcast();
    return send(res, r.error ? 500 : 200, { ok: !r.error, error: r.error, path: r.path, wrote: r.wrote, auto: S.settings.ctxAuto !== false });
  }
  if (m === 'PUT' && p === '/api/context/auto') {
    S.settings.ctxAuto = !!body.auto; save('settings.json', S.settings); if (S.settings.ctxAuto) scheduleCtxSync(); scheduleBroadcast();
    return send(res, 200, { ok: true, auto: S.settings.ctxAuto });
  }
  return NEXT;
};
