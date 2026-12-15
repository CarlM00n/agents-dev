'use strict';
// Rutas de «Gemini» en «Tu IA» (experimental). Las POST pasan por la misma protección de Origen/token que el resto (server.js).
const { scheduleBroadcast } = require('../broadcast');
const gemini = require('../gemini');
const { NEXT, send } = require('../http-util');

module.exports = function (req, res, url, m, p, body) {
  if (m === 'GET' && p === '/api/gemini/status') return send(res, 200, gemini.status());
  let r;
  if (m === 'POST' && p === '/api/gemini') {
    if (typeof body.enabled !== 'boolean') return send(res, 400, { ok: false, code: 'BADREQUEST', error: 'Falta decir si quieres usar Gemini («enabled»: true o false).' });
    r = gemini.setEnabled(body.enabled);
  } else if (m === 'POST' && p === '/api/gemini/connect') r = gemini.connect();
  else if (m === 'POST' && p === '/api/gemini/disconnect') r = gemini.disconnect();
  else return NEXT;
  scheduleBroadcast();
  return send(res, r.status, r.body);
};
