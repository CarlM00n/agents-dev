'use strict';
// Rutas EXPERIMENTALES de OpenAI Codex CLI: estado, instalar y quitar hooks (y, si se pide, subagentes .toml).
// Las POST pasan por la misma protección de Origen/token que el resto (server.js). NO controlan a Codex.
const { scheduleBroadcast } = require('../broadcast');
const { codexInstall, codexStatus, codexUninstall } = require('../codex');
const { NEXT, send } = require('../http-util');
const { writeFailText } = require('../utils');

const fail = (res, e) => send(res, e && (e.code === 'BADJSON' || e.code === 'LINK' || e.code === 'CHANGED') ? 400 : 500, { ok: false, error: e && (e.code === 'BADJSON' || e.code === 'LINK' || e.code === 'CHANGED') ? e.message + ' No cambié nada.' : writeFailText(e, 'cambiar', 'Codex', '~/.codex') });
module.exports = function (req, res, url, m, p, body) {
  if (m === 'GET' && p === '/api/codex/status') return send(res, 200, codexStatus());
  if (m === 'POST' && p === '/api/codex/install') { try { const r = codexInstall(body); scheduleBroadcast(); return send(res, 200, r); } catch (e) { return fail(res, e); } }
  if (m === 'POST' && p === '/api/codex/uninstall') { try { const r = codexUninstall(body); scheduleBroadcast(); return send(res, 200, r); } catch (e) { return fail(res, e); } }
  return NEXT;
};
