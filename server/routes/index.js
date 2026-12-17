'use strict';
// Reparte cada petición /api/ entre los grupos de rutas (events, agents, settings, ideas, meetings, reports, tasks, cards).
// NO contiene lógica de negocio.
const { snapshot } = require('../broadcast');
const { NEXT, readJson, send } = require('../http-util');
const { standup, standupMd } = require('../standup');
const { S } = require('../state');
const { num } = require('../utils');

const rtEvents = require('./events');
const rtAgents = require('./agents');
const rtSettings = require('./settings');
const rtIdeas = require('./ideas');
const rtMeetings = require('./meetings');
const rtReports = require('./reports');
const rtTasks = require('./tasks');
const rtCards = require('./cards');
const rtCodex = require('./codex');
const rtProvider = require('./provider');
const rtAntigravity = require('./antigravity');
const rtGemini = require('./gemini');
const rtCopilot = require('./copilot');
const GROUPS = [rtEvents, rtAgents, rtSettings, rtIdeas, rtMeetings, rtReports, rtTasks, rtCards, rtCodex, rtProvider, rtAntigravity, rtGemini, rtCopilot];
async function api(req, res, url) {
  const m = req.method;
  const p = url.pathname;

  if (m === 'GET' && p === '/api/state') return send(res, 200, snapshot());
  if (m === 'GET' && p === '/api/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
    S.clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(ping); S.clients.delete(res); });
    return undefined;
  }
  if (m === 'GET' && p === '/api/standup') {
    const hours = num(url.searchParams.get('hours'), 1, 168, 8);
    if (url.searchParams.get('format') === 'md') return send(res, 200, standupMd(hours), 'text/markdown');
    return send(res, 200, { hours, rows: standup(hours).map((r) => ({ ...r, files: [...r.files], done: [...r.done] })) });
  }

  let body = m === 'GET' || m === 'DELETE' ? {} : await readJson(req);
  if (body === null || typeof body !== 'object') body = {}; // `null`, números o texto sueltos: se tratan como cuerpo vacío
  const ctx = [req, res, url, m, p, body];
  for (const g of GROUPS) {
    const r = g(...ctx);
    if (r !== NEXT) return r;
  }
  return send(res, 404, { error: 'ruta no encontrada' });
}
module.exports = { api };
