'use strict';
// Rutas de eventos: hook de Claude Code, eventos genéricos, demo y limpieza de agentes.
// NO guarda datos por su cuenta.
const { scheduleBroadcast } = require('../broadcast');
const { clearDemo, startDemo } = require('../demo');
const { handleGeneric, handleHook } = require('../hooks');
const { NEXT, send } = require('../http-util');
const { S } = require('../state');

module.exports = function (req, res, url, m, p, body) {
  if (m === 'POST' && p === '/api/hook') {
    const out = (body.agent_office_source === 'codex' ? (handleHook(body), '') : handleHook(body)) || ''; // Codex: solo observador, nunca se devuelve contexto
    return send(res, 200, typeof out === 'object' ? { ok: true, hookOutput: out } : out ? { ok: true, context: out } : { ok: true });
  }
  if (m === 'POST' && p === '/api/event') {
    return handleGeneric(body) ? send(res, 200, { ok: true }) : send(res, 400, { error: 'falta "agent" (nombre del agente)' });
  }
  if (m === 'POST' && p === '/api/demo') { const started = startDemo(); return send(res, 200, { ok: true, started, running: true }); }
  if (m === 'POST' && p === '/api/demo/clear') return send(res, 200, { ok: true, removed: clearDemo() });
  if (m === 'POST' && p === '/api/agents/clear') { S.agents.clear(); clearDemo(); scheduleBroadcast(); return send(res, 200, { ok: true }); }
  return NEXT;
};
