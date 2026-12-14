'use strict';
// EXPERIMENTAL: adaptador para Google Antigravity (editor y CLI `agy`). Sin dependencias. NUNCA ejecuta Antigravity ni lo controla: solo observa.
// Qué hace: registra los hooks de Agent Office en ~/.gemini/config/hooks.json, copia el script del hook y guarda la marca de «conectado».
// Qué no: no registra PreToolUse (obligaría a decidir permisos), no inyecta contexto, no bloquea.
// Formato verificado SOLO en la documentación (antigravity.google/docs/hooks). NO está probado con un Antigravity real.
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooksLib = require('./hooks'); // misma escritura segura que Claude (setKey)

const MARKER = 'agent-office-report.js';
const KEY = 'agent-office'; // documentado: el nivel superior de hooks.json es «nombre del hook» -> configuración
const EVENTS = ['SessionStart', 'PreInvocation', 'PostToolUse', 'Stop'];
const fail = (code, msg) => Object.assign(new Error(msg), { code });

const homeOf = (o = {}) => o.home || os.homedir();
const hooksFile = (o) => path.join(homeOf(o), '.gemini', 'config', 'hooks.json'); // documentado: global para App, IDE y CLI
const ownDir = (o) => path.join(homeOf(o), '.agent-office');
// Carpeta propia para la copia del script: así la extensión o `npm run office` (que escriben ~/.agent-office/agent-office-report.js,
// quizá con una versión sin --antigravity) no la pisan.
const scriptFile = (o) => path.join(ownDir(o), 'antigravity', MARKER);
const markerFile = (o) => path.join(ownDir(o), 'antigravity.json');
const logFile = (o) => path.join(ownDir(o), 'antigravity-events.log');

function buildCommand(scriptPath, port, ev) {
  return `node "${scriptPath}"${Number(port) !== 4747 ? ' ' + Number(port) : ''} --antigravity --event=${ev}`;
}
// Documentado: PostToolUse es una lista de { matcher, hooks }; los demás eventos, una lista directa de manejadores. timeout en segundos.
function definition(scriptPath, port) {
  const d = {};
  for (const ev of EVENTS) {
    const h = { type: 'command', command: buildCommand(scriptPath, port, ev), timeout: 5 };
    d[ev] = ev === 'PostToolUse' ? [{ matcher: '*', hooks: [h] }] : [h];
  }
  return d;
}
const isOurs = (v) => !!v && typeof v === 'object' && JSON.stringify(v).includes(MARKER) && JSON.stringify(v).includes('--antigravity');

function writeKey(o, update) {
  return hooksLib.setKey({ target: hooksFile(o), root: homeOf(o), key: KEY, update, names: { file: 'El archivo de hooks de Antigravity', json: 'hooks.json de Antigravity' } });
}
const foreign = () => fail('FOREIGN', `Ya existe un hook llamado "${KEY}" en tu hooks.json de Antigravity que no es nuestro. No lo toqué.`);
// Lanzan Error con .code BADJSON | LINK | CHANGED | FOREIGN (no se toca nada). Lo ajeno se conserva.
function installHooks({ scriptPath, port = 4747, ...o } = {}) {
  const set = definition(scriptPath || scriptFile(o), port);
  const r = writeKey(o, ({ had, value }) => {
    if (had && !isOurs(value)) throw foreign();
    return JSON.stringify(value) === JSON.stringify(set) ? null : { set };
  });
  return { file: hooksFile(o), changed: !!r.changed };
}
function removeHooks(o = {}) {
  if (!fs.existsSync(hooksFile(o))) return { file: hooksFile(o), changed: false };
  const r = writeKey(o, ({ had, value }) => (had && isOurs(value) ? { remove: true } : null));
  return { file: hooksFile(o), changed: !!r.changed };
}

// Escribe un archivo nuestro sin seguir enlaces que salgan de la carpeta personal (temporal + rename).
function writeOwn(file, text, o) {
  const root = hooksLib.realAnc(homeOf(o));
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  const dir = hooksLib.realAnc(path.dirname(file));
  if ((st && st.isSymbolicLink()) || !(dir === root || dir.startsWith(root + path.sep))) throw fail('LINK', `${file} es un enlace (o está dentro de uno que sale de tu carpeta personal); no lo toqué.`);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.agent-office-${process.pid}.tmp`;
  try { fs.unlinkSync(tmp); } catch { /* no existía */ }
  try { fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* ya no está */ } throw e; }
}

// Conectar: copia el script, registra los hooks y deja la marca que el servidor exige para aceptar eventos de Antigravity.
function connect({ source, port = 4747, ...o } = {}) {
  writeOwn(scriptFile(o), fs.readFileSync(source || path.join(__dirname, '..', 'hooks', MARKER), 'utf8'), o);
  const r = installHooks({ ...o, port });
  writeOwn(markerFile(o), JSON.stringify({ connected: true, port: Number(port) }) + '\n', o);
  return r;
}
// Quitar: primero los hooks y luego la marca: si hooks.json no se puede tocar (dañado, enlace…), lanza y sigue conectado, sin cambios.
// El script se queda: una sesión abierta aún puede llamarlo.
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
function status(o = {}) {
  let installed = false, readable = true;
  try { installed = isOurs(JSON.parse(fs.readFileSync(hooksFile(o), 'utf8'))[KEY]); } catch (e) { readable = e.code === 'ENOENT'; }
  let last = [];
  try { if (fs.lstatSync(logFile(o)).isFile()) last = fs.readFileSync(logFile(o), 'utf8').trim().split('\n').slice(-5); } catch { /* sin eventos */ }
  const m = marker(o);
  return { hooksFile: hooksFile(o), readable, hooksInstalled: installed, connected: !!m, port: m ? m.port : null, logFile: logFile(o), lastEvents: last };
}

module.exports = { MARKER, KEY, EVENTS, hooksFile, scriptFile, markerFile, logFile, buildCommand, definition, installHooks, removeHooks, connect, disconnect, isConnected, status };
