'use strict';
// Rutas de GitHub Copilot (experimental): el hook (/api/copilot/hook) y «Tu IA» (/api/copilot/*). Ruta propia a propósito:
// un servidor antiguo responde 404 y no confunde los eventos con los de Claude. Las POST pasan por la misma protección de Origen/token que el resto.
const { scheduleBroadcast } = require('../broadcast');
const copilot = require('../copilot');
const { NEXT, send } = require('../http-util');

module.exports = function (req, res, url, m, p, body) {
  if (m === 'POST' && p === '/api/copilot/hook') return send(res, 200, { ok: true, accepted: copilot.handleCopilot(body) });
  if (m === 'GET' && p === '/api/copilot/status') return send(res, 200, { ...copilot.status(), ...copilot.copilotStatusPublic() });
  let r;
  if (m === 'POST' && p === '/api/copilot') {
    if (typeof body.enabled !== 'boolean') return send(res, 400, { ok: false, code: 'BADREQUEST', error: 'Falta decir si quieres usar Copilot («enabled»: true o false).' });
    r = copilot.setEnabled(body.enabled);
  } else if (m === 'POST' && p === '/api/copilot/connect') r = copilot.connect();
  else if (m === 'POST' && p === '/api/copilot/disconnect') r = copilot.disconnect();
  else return NEXT;
  scheduleBroadcast();
  return send(res, r.status, r.body);
};
