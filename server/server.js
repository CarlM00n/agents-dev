'use strict';
// Arranque del servidor: crea el servidor HTTP, valida Host/Origen/token y conecta los módulos (start y stop).
// NO contiene reglas de negocio: están en los demás módulos de server/.
const http = require('http');
const { loadState, prepareData } = require('./boot');
const { scheduleBroadcast, snapshot } = require('./broadcast');
const { HOST } = require('./constants');
const { send, serveStatic } = require('./http-util');
const { cleanup } = require('./maintenance');
const { meetingTick } = require('./meetings');
const { api } = require('./routes/index');
const { ensureToken, tokenOk } = require('./security');
const { S } = require('./state');

let server = null;
let cleanTimer = null;
let meetingTimer = null;

async function handler(req, res) {
  // Protección: solo aceptamos peticiones dirigidas a localhost y, si vienen de un
  // navegador, solo desde la propia página (evita que otras webs te manden eventos).
  if (!S.allowedHosts.has(req.headers.host || '')) return send(res, 403, { error: 'host no permitido' });
  if (req.headers.origin && !S.allowedOrigins.has(req.headers.origin)) return send(res, 403, { error: 'origen no permitido' });
  try {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !process.env.OFFICE_NO_AUTH && !req.headers.origin && !tokenOk(req)) {
      if ((req.url || '').split('?')[0] === '/api/hook') { S.authWarn = { count: S.authWarn.count + 1, at: Date.now() }; scheduleBroadcast(); }
      return send(res, 401, { error: 'Falta el permiso (token) de Agent Office. Los comandos y el hook lo leen de ~/.agent-office/token; reinstala los comandos y recarga VS Code.' });
    }
    const url = new URL(req.url, `http://${HOST}:${S.PORT}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(url.pathname, res);
  } catch (e) {
    return send(res, 400, { error: String(e.message || e) });
  }
}

// Arranca el servidor. Lo usa la extensión de VS Code (dentro del editor) y también
// `npm start` (por separado). Opciones: { port, dataDir }.
function start(opts = {}) {
  if (opts.port) S.PORT = Number(opts.port);
  if (opts.dataDir) S.DATA = opts.dataDir;
  prepareData();
  ensureToken();
  loadState();
  S.allowedHosts = new Set([`localhost:${S.PORT}`, `127.0.0.1:${S.PORT}`]);
  S.allowedOrigins = new Set([`http://localhost:${S.PORT}`, `http://127.0.0.1:${S.PORT}`]);
  return new Promise((resolve, reject) => {
    server = http.createServer(handler);
    server.once('error', (e) => { server = null; reject(e); });
    server.listen(S.PORT, HOST, () => {
      cleanTimer = setInterval(cleanup, 5000);
      cleanTimer.unref();
      meetingTimer = setInterval(() => meetingTick(), Number(process.env.OFFICE_TICK_MS) || 20000);
      meetingTimer.unref();
      resolve({ port: S.PORT });
    });
  });
}

function stop() {
  clearInterval(cleanTimer);
  clearInterval(meetingTimer);
  for (const res of S.clients) { try { res.end(); } catch { /* ya cerrada */ } }
  S.clients.clear();
  if (server) { server.close(); server.closeAllConnections && server.closeAllConnections(); server = null; }
}

module.exports = { start, stop, snapshot, _test: { meetingTick } };

if (require.main === module) {
  // un error inesperado en una petición no debe matar al servidor (se registra sin datos sensibles)
  process.on('uncaughtException', (e) => console.error('Error inesperado (el servidor sigue):', e && e.code || e && e.name || 'error'));
  process.on('unhandledRejection', (e) => console.error('Promesa rechazada (el servidor sigue):', e && e.code || e && e.name || 'error'));
  start().then(({ port }) => console.log(`Agent Office listo → http://localhost:${port}`)).catch((e) => {
    if (e.code === 'EADDRINUSE') console.error(`El puerto ${S.PORT} ya está en uso. Cierra la otra copia o usa OFFICE_PORT=4800 npm start`);
    else console.error(e);
    process.exit(1);
  });
}
