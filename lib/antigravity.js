'use strict';
// EXPERIMENTAL: adaptador para Google Antigravity (editor y CLI `agy`). Sin dependencias. NUNCA ejecuta Antigravity ni lo controla: solo observa.
// Qué hace: registra los hooks de Agent Office en ~/.gemini/config/hooks.json, copia el script del hook y guarda la marca de «conectado».
// Qué no: no registra PreToolUse (obligaría a decidir permisos), no inyecta contexto, no bloquea.
// Formato tomado de la documentación (antigravity.google/docs/hooks). Probado con Antigravity IDE 2.10.0: llegan PreInvocation, PostToolUse y Stop.
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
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

// ¿Sirve ese programa como Node (18 o más)? Se ejecuta `-v` sin variables de Electron.
function isNode(file) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const r = cp.spawnSync(file, ['-v'], { encoding: 'utf8', timeout: 3000, env });
  const m = /^v(\d+)\./.exec(String(r.stdout || ''));
  return r.status === 0 && !!m && Number(m[1]) >= 18;
}
// ¿Ese «node» del PATH vive dentro de un proyecto? (node_modules, la carpeta actual o una con .git / package.json). No se usa para los hooks.
function inProject(file, home, cwd) {
  const under = (a, b) => a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
  const real = (x) => { try { return fs.realpathSync(x); } catch { return x; } };
  if ([file, real(file)].some((x) => x.split(path.sep).includes('node_modules'))) return true;
  const here = cwd && real(cwd);
  if (here && here !== path.dirname(here) && !under(real(home), here) && under(real(file), here)) return true;
  for (let d = path.dirname(file); d !== home && d !== path.dirname(d); d = path.dirname(d)) if (['.git', 'package.json'].some((m) => fs.existsSync(path.join(d, m)))) return true;
  return false;
}
// Ruta completa de Node. Dentro de VS Code / Antigravity `process.execPath` es el propio editor (Electron, «Code Helper»), no Node.
function nodePath({ execPath = process.execPath, electron = !!process.versions.electron, env = process.env, home = os.homedir(), cwd = process.cwd(), extra } = {}) {
  const exe = process.platform === 'win32' ? 'node.exe' : 'node';
  if (!electron && /^node(js)?(\.exe)?$/i.test(path.basename(execPath))) return execPath;
  const nvm = path.join(home, '.nvm', 'versions', 'node');
  let versions = []; try { versions = fs.readdirSync(nvm).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })); } catch { /* sin nvm */ }
  const common = extra || [...versions.map((v) => path.join(nvm, v, 'bin', exe)), path.join(home, '.volta', 'bin', exe), path.join(home, '.asdf', 'shims', exe),
    '/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node', ...(env.ProgramFiles ? [path.join(env.ProgramFiles, 'nodejs', exe)] : [])];
  const inPath = String(env.PATH || '').split(path.delimiter).filter((d) => path.isAbsolute(d)).map((d) => path.join(d, exe));
  // primero los sitios habituales (nvm, Homebrew…); el PATH puede traer un «node» puesto por un proyecto
  const found = common.find((f) => fs.existsSync(f) && isNode(f)) || inPath.find((f) => fs.existsSync(f) && !inProject(f, home, cwd) && isNode(f));
  if (!found) throw fail('NONODE', 'No encuentro Node 18 o superior en este equipo (lo necesitan los hooks). Instálalo y vuelve a conectar.');
  return found;
}
function buildCommand(scriptPath, port, ev, node = nodePath()) {
  // Ruta completa de Node: las apps abiertas desde el Dock no ven el Node instalado con nvm.
  return `"${node}" "${scriptPath}"${Number(port) !== 4747 ? ' ' + Number(port) : ''} --antigravity --event=${ev}`;
}
// Documentado: PostToolUse es una lista de { matcher, hooks }; los demás eventos, una lista directa de manejadores. timeout en segundos.
function definition(scriptPath, port, node = nodePath()) {
  const d = {};
  for (const ev of EVENTS) {
    const h = { type: 'command', command: buildCommand(scriptPath, port, ev, node), timeout: 5 };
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

const scriptSource = () => path.join(__dirname, '..', 'hooks', MARKER);
// Al arrancar el servidor: si está conectado, deja la copia del script al día con la de esta versión (no toca hooks.json).
function refreshScript({ source, ...o } = {}) {
  if (!isConnected(o)) return false;
  const txt = fs.readFileSync(source || scriptSource(), 'utf8'), st = fs.lstatSync(scriptFile(o), { throwIfNoEntry: false });
  if (st && st.isFile() && fs.readFileSync(scriptFile(o), 'utf8') === txt) return false;
  writeOwn(scriptFile(o), txt, o); // un enlace no se sigue: lanza LINK
  return true;
}

// Conectar: copia el script, registra los hooks y deja la marca que el servidor exige para aceptar eventos de Antigravity.
function connect({ source, port = 4747, ...o } = {}) {
  writeOwn(scriptFile(o), fs.readFileSync(source || scriptSource(), 'utf8'), o);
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
// Rutas (Node o script) que los hooks registrados usan y ya no existen (p. ej. se cambió de versión de Node)
function missingPaths(value) {
  const out = new Set();
  for (const m of JSON.stringify(value || {}).matchAll(/"command":("(?:[^"\\]|\\.)*")/g)) {
    for (const q of JSON.parse(m[1]).matchAll(/"([^"]+)"/g)) if (path.isAbsolute(q[1]) && !fs.existsSync(q[1])) out.add(q[1]);
  }
  return [...out];
}
function status(o = {}) {
  let installed = false, missing = [], events = [];
  // Misma regla que writeKey (hooksLib.inspect): enlace dentro de la carpeta personal = se lee; enlace que sale, JSON roto o [] = ilegible
  const i = hooksLib.inspect(hooksFile(o), homeOf(o)), readable = i.state === 'absent' || i.state === 'empty' || i.state === 'ok';
  if (i.state === 'ok') { const v = i.json[KEY]; installed = isOurs(v); if (installed) { missing = missingPaths(v); events = EVENTS.filter((ev) => v && Array.isArray(v[ev]) && isOurs(v[ev])); } }
  let last = [];
  try { if (fs.lstatSync(logFile(o)).isFile()) last = fs.readFileSync(logFile(o), 'utf8').trim().split('\n').slice(-5); } catch { /* sin eventos */ }
  const m = marker(o);
  return { hooksFile: hooksFile(o), readable, detail: hooksLib.detailOf(i.state, i.why), link: i.state === 'link', hooksInstalled: installed, missing, events, connected: !!m, port: m ? m.port : null, logFile: logFile(o), lastEvents: last };
}

module.exports = { writeOwn, MARKER, KEY, EVENTS, nodePath, hooksFile, scriptFile, markerFile, logFile, buildCommand, definition, installHooks, removeHooks, connect, disconnect, isConnected, refreshScript, status };
