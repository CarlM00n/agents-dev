'use strict';
// Piezas comunes de las pruebas del servidor: carpeta temporal, puerto principal, cliente HTTP y ayudas.
// NO contiene pruebas. Lo usa scripts/selftest.js y se pasa a cada archivo de scripts/tests/ como «T».
delete process.env.CODEX_HOME; // nunca tocar el ~/.codex real
delete process.env.OFFICE_CLAUDE_DIR; // las pruebas usan su propia carpeta; que no dependan del entorno de quien las corre
process.env.OFFICE_NO_AUTH = '1'; // los servidores de prueba lo heredan; el servidor con autenticación se prueba aparte
const cp = require('child_process');
const { spawnSync } = cp;
// Todo lo que arrancan las pruebas (servidores, Chrome) se anota y se mata si el ejecutor sale con algo vivo (p. ej. por el tope de tiempo)
const kids = new Set();
const spawn = (cmd, args, opts) => { const c = cp.spawn(cmd, args, opts); c.__group = !!(opts && opts.detached); kids.add(c); c.once('exit', () => kids.delete(c)); return c; };
const killKids = () => { for (const c of kids) { try { if (c.__group && process.platform !== 'win32') process.kill(-c.pid, 'SIGKILL'); else c.kill('SIGKILL'); } catch { /* ya salió */ } } };
process.on('exit', killKids);
const http = require('http');
const net = require('net');
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

const PORT = 4799;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-'));
const CLAUDE_DIR = path.join(DATA, '.claude');
const base = `http://127.0.0.1:${PORT}`;
const J = async (method, p, body, headers = {}) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t), text: t }; } catch { return { status: r.status, body: null, text: t }; }
};
// ¿Está libre el puerto? (nadie escucha en 127.0.0.1)
const portFree = (port) => new Promise((r) => { const s = net.connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); r(false); }); s.once('error', () => r(true)); });
// Detiene un servidor y espera de verdad a que salga (si no sale en 8 s, lo mata a la fuerza) y, si se da el puerto, a que quede libre (tope 8 s).
const stopSrv = async (srv, port) => {
  const gone = () => srv.exitCode !== null || !!srv.signalCode;
  const waitGone = (ms) => new Promise((r) => { if (gone()) return r(); const t = setTimeout(r, ms); srv.once('exit', () => { clearTimeout(t); r(); }); });
  if (!gone()) { srv.kill(); await waitGone(8000); if (!gone()) { srv.kill('SIGKILL'); await waitGone(3000); } }
  const p = port || srv.__port;
  if (p) { const t = Date.now(); while (Date.now() - t < 8000 && !(await portFree(p))) await new Promise((r) => setTimeout(r, 100)); }
};
const hook = (o) => J('POST', '/api/hook', { session_id: 's1', cwd: '/proyectos/tests-login', ...o });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const state = async () => (await J('GET', '/api/state')).body;
const roleOf = (st, key) => { const r = st.registry.find((x) => (x.kind === 'sub' ? x.slug : x.name) === key); return r ? (st.config.assignments[key] || r.role) : ''; };

module.exports = { spawn, spawnSync, http, net, assert, os, fs, path, PORT, DATA, CLAUDE_DIR, base, J, portFree, stopSrv, hook, wait, state, roleOf, scriptsDir: path.join(__dirname, '..') };
