'use strict';
// EXPERIMENTAL: adaptador para GitHub Copilot (modo agente de VS Code). Sin dependencias. NUNCA ejecuta Copilot ni lo controla: solo observa.
// Qué hace: registra los hooks de Agent Office en ~/.copilot/hooks/agent-office.json, copia el script del hook y guarda la marca de «conectado».
// Qué no: no registra PreToolUse ni PermissionRequest (decidirían permisos), no inyecta contexto, no bloquea; el hook siempre sale con 0 y sin salida.
// Formato confirmado con Copilot en VS Code 1.150 (plan gratis): archivo {"version":1,"hooks":{Evento:[{type:"command",command,timeout...}]}}.
// Los eventos que se vieron llegar: SessionStart, UserPromptSubmit, PostToolUse, Stop y Notification. Los demás se registran pero no se han visto.
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooksLib = require('./hooks'); // misma escritura segura que Claude (setKey)
const { nodePath, writeOwn } = require('./antigravity'); // misma búsqueda de un Node real y misma escritura sin enlaces

const MARKER = 'agent-office-report.js';
// «notification» va en minúscula porque así se registró (y llegó) en la captura real; el hook trae su nombre canónico en hook_event_name.
const EVENTS = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'notification'];
const fail = (code, msg) => Object.assign(new Error(msg), { code });

const homeOf = (o = {}) => o.home || os.homedir();
const hooksFile = (o) => path.join(homeOf(o), '.copilot', 'hooks', 'agent-office.json'); // carpeta de hooks de usuario de Copilot
const ownDir = (o) => path.join(homeOf(o), '.agent-office');
// Carpeta propia para la copia del script: la extensión o `npm run office` no la pisan.
const scriptFile = (o) => path.join(ownDir(o), 'copilot', MARKER);
const markerFile = (o) => path.join(ownDir(o), 'copilot.json');
const logFile = (o) => path.join(ownDir(o), 'copilot-events.log');

// Comillas simples (como la captura que funcionó en macOS); en Windows, dobles.
const quote = (s) => (process.platform === 'win32' ? `"${s}"` : `'${String(s).replace(/'/g, "'\\''")}'`);
function buildCommand(scriptPath, port, ev, node = nodePath()) {
  return `${quote(node)} ${quote(scriptPath)}${Number(port) !== 4747 ? ' ' + Number(port) : ''} --copilot --event=${ev}`;
}
function definition(scriptPath, port, node = nodePath()) {
  const d = {};
  for (const ev of EVENTS) d[ev] = [{ type: 'command', command: buildCommand(scriptPath, port, ev, node), timeoutSec: 5, timeout: 5 }];
  return d;
}
const isOursEntry = (e) => !!e && typeof e === 'object' && typeof e.command === 'string' && e.command.includes(MARKER) && e.command.includes('--copilot');
const isHooksObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(Array.isArray);

function writeKey(o, key, update) {
  return hooksLib.setKey({ target: hooksFile(o), root: homeOf(o), key, update, names: { file: 'El archivo de hooks de Copilot', json: 'archivo de hooks de Copilot' } });
}
// Lanzan Error con .code BADJSON | LINK | CHANGED (no se toca nada). Lo ajeno dentro del mismo archivo se conserva.
function installHooks({ scriptPath, port = 4747, ...o } = {}) {
  const set = definition(scriptPath || scriptFile(o), port);
  const r = writeKey(o, 'hooks', ({ had, value }) => {
    if (had && !isHooksObj(value)) throw fail('BADJSON', 'El archivo de hooks de Copilot no tiene el formato esperado. No lo toqué.');
    const next = {};
    for (const [ev, list] of Object.entries(had ? value : {})) { const keep = list.filter((e) => !isOursEntry(e)); if (keep.length) next[ev] = keep; }
    for (const [ev, list] of Object.entries(set)) next[ev] = [...(next[ev] || []), ...list];
    return JSON.stringify(value) === JSON.stringify(next) ? null : { set: next };
  });
  const v = writeKey(o, 'version', ({ had }) => (had ? null : { set: 1 }));
  return { file: hooksFile(o), changed: !!(r.changed || v.changed) };
}
function removeHooks(o = {}) {
  if (!fs.existsSync(hooksFile(o))) return { file: hooksFile(o), changed: false };
  const r = writeKey(o, 'hooks', ({ had, value }) => {
    if (!had || !isHooksObj(value)) return null;
    const next = {}; let touched = false;
    for (const [ev, list] of Object.entries(value)) { const keep = list.filter((e) => !isOursEntry(e)); if (keep.length !== list.length) touched = true; if (keep.length) next[ev] = keep; }
    if (!touched) return null;
    return Object.keys(next).length ? { set: next } : { remove: true };
  });
  // Si solo queda «version», el archivo era nuestro por completo: se borra (sin seguir enlaces)
  try {
    const st = fs.lstatSync(hooksFile(o));
    if (st.isFile()) { const j = JSON.parse(fs.readFileSync(hooksFile(o), 'utf8')); if (j && typeof j === 'object' && Object.keys(j).every((k) => k === 'version')) { fs.unlinkSync(hooksFile(o)); return { file: hooksFile(o), changed: true }; } }
  } catch { /* se deja como está */ }
  return { file: hooksFile(o), changed: !!r.changed };
}

const scriptSource = () => path.join(__dirname, '..', 'hooks', MARKER);
// Al arrancar el servidor: si está conectado, deja la copia del script al día con la de esta versión (no toca los hooks).
function refreshScript({ source, ...o } = {}) {
  if (!isConnected(o)) return false;
  const txt = fs.readFileSync(source || scriptSource(), 'utf8'), st = fs.lstatSync(scriptFile(o), { throwIfNoEntry: false });
  if (st && st.isFile() && fs.readFileSync(scriptFile(o), 'utf8') === txt) return false;
  writeOwn(scriptFile(o), txt, o);
  return true;
}
// Conectar: copia el script, registra los hooks y deja la marca que el servidor exige para aceptar eventos de Copilot.
function connect({ source, port = 4747, ...o } = {}) {
  const sf = scriptFile(o), existed = !!fs.lstatSync(sf, { throwIfNoEntry: false });
  writeOwn(sf, fs.readFileSync(source || scriptSource(), 'utf8'), o);
  let r;
  try { r = installHooks({ ...o, port }); } catch (e) { // archivo roto, enlace o formato raro: no se deja la copia recién escrita
    if (!existed) { try { fs.unlinkSync(sf); fs.rmdirSync(path.dirname(sf)); } catch { /* ya no estaba o la carpeta tiene más cosas */ } }
    throw e;
  }
  writeOwn(markerFile(o), JSON.stringify({ connected: true, port: Number(port) }) + '\n', o);
  return r;
}
// Quitar: primero los hooks y luego la marca: si el archivo no se puede tocar, lanza y sigue conectado, sin cambios.
function disconnect(o = {}) {
  const r = removeHooks(o);
  let was = false;
  try { fs.unlinkSync(markerFile(o)); was = true; } catch { /* no estaba */ }
  return { ...r, wasConnected: was };
}
function marker(o) {
  try {
    if (!fs.lstatSync(markerFile(o)).isFile()) return null;
    const j = JSON.parse(fs.readFileSync(markerFile(o), 'utf8'));
    return j && j.connected === true ? j : null;
  } catch { return null; }
}
const isConnected = (o) => !!marker(o);
// Rutas (Node o script) que los hooks registrados usan y ya no existen. Lee los comandos entre comillas simples o dobles.
function missingPaths(list) {
  const out = new Set();
  for (const e of list) for (const q of String(e.command || '').matchAll(/'((?:[^']|'\\'')*)'|"([^"]+)"/g)) {
    const f = (q[1] !== undefined ? q[1].replace(/'\\''/g, "'") : q[2]);
    if (path.isAbsolute(f) && !fs.existsSync(f)) out.add(f);
  }
  return [...out];
}
function status(o = {}) {
  let installed = false, missing = [], events = [];
  // Misma regla que writeKey (hooksLib.inspect): enlace dentro de la carpeta personal = se lee; enlace que sale, JSON roto, [] o «hooks» raro = ilegible
  let i = hooksLib.inspect(hooksFile(o), homeOf(o));
  if (i.state === 'ok' && i.json.hooks !== undefined && !isHooksObj(i.json.hooks)) i = { state: 'format', json: null };
  const readable = i.state === 'absent' || i.state === 'empty' || i.state === 'ok';
  if (i.state === 'ok' && i.json.hooks !== undefined) {
    const v = i.json.hooks, mine = Object.values(v).flat().filter(isOursEntry);
    installed = mine.length > 0; missing = missingPaths(mine);
    events = EVENTS.filter((ev) => Array.isArray(v[ev]) && v[ev].some(isOursEntry));
  }
  const link = i.state === 'link';
  let last = [];
  try { if (fs.lstatSync(logFile(o)).isFile()) last = fs.readFileSync(logFile(o), 'utf8').trim().split('\n').slice(-5); } catch { /* sin eventos */ }
  const m = marker(o);
  return { hooksFile: hooksFile(o), link, readable, detail: hooksLib.detailOf(i.state, i.why), hooksInstalled: installed, missing, events, connected: !!m, port: m ? m.port : null, logFile: logFile(o), lastEvents: last };
}

module.exports = { MARKER, EVENTS, nodePath, hooksFile, scriptFile, markerFile, logFile, buildCommand, definition, installHooks, removeHooks, connect, disconnect, isConnected, refreshScript, status };
