'use strict';
// Rutas de Google Antigravity (experimental). Ruta propia a propósito: un servidor antiguo responde 404 y no confunde los eventos con los de Claude.
const { antigravityStatus, handleAntigravity } = require('../antigravity');
const { NEXT, send } = require('../http-util');

module.exports = function (req, res, url, m, p, body) {
  if (m === 'POST' && p === '/api/antigravity/hook') return send(res, 200, { ok: true, accepted: handleAntigravity(body) });
  if (m === 'GET' && p === '/api/antigravity/status') return send(res, 200, antigravityStatus());
  return NEXT;
};
