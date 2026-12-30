'use strict';
// Instala / quita / comprueba los hooks de Claude Code que alimentan la oficina.
// Lo usan tanto la extensión de VS Code como scripts/install-hooks.js.
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARKER = 'agent-office-report.js'; // identifica nuestros hooks en settings.json
const EVENTS = [
  ['SessionStart'], ['UserPromptSubmit'], ['PreToolUse', '*'], ['PostToolUse', '*'],
  ['Notification'], ['Stop'], ['SubagentStart'], ['SubagentStop'], ['SessionEnd'], ['PreCompact'],
];

const userSettingsPath = () => path.join(os.homedir(), '.claude', 'settings.json');
const projectSettingsPath = (dir) => path.join(dir || process.cwd(), '.claude', 'settings.json');
const isOurs = (entry) => entry && Array.isArray(entry.hooks) && entry.hooks.some((h) => String(h.command || '').includes(MARKER));
const parseJson = (text) => JSON.parse(text.replace(/^\uFEFF/, '')); // algunos editores de Windows guardan con BOM
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const badJson = (msg) => Object.assign(new Error(msg), { code: 'BADJSON' });

function readSettings(target) {
  if (!fs.existsSync(target)) return {};
  const text = fs.readFileSync(target, 'utf8');
  return text.trim() === '' ? {} : parseJson(text); // vacío = {}; si no es JSON válido lanza error: no se toca nada
}

// scriptPath: ruta absoluta de agent-office-report.js (debe contener MARKER)
function install({ target = userSettingsPath(), scriptPath, port = 4747, uninstall = false, dryRun = false }) {
  const settings = readSettings(target);
  if (!isObj(settings)) throw badJson('Tu settings.json no tiene el formato esperado.');
  if (settings.hooks !== undefined && !isObj(settings.hooks)) throw badJson('La clave "hooks" de tu settings.json no tiene el formato esperado.');
  settings.hooks = settings.hooks || {};
  const command = `node "${scriptPath}"${Number(port) !== 4747 ? ' ' + Number(port) : ''}`;
  for (const [ev, matcher] of EVENTS) {
    if (settings.hooks[ev] !== undefined && !Array.isArray(settings.hooks[ev])) {
      if (uninstall) continue; // igual que removeSafe: lo ajeno que no es lista no se toca
      throw badJson(`El evento ${ev} de tu settings.json no es una lista; no sé combinarlo con el nuestro.`);
    }
    const keep = (settings.hooks[ev] || []).filter((e) => !isOurs(e));
    if (!uninstall) {
      const entry = { hooks: [{ type: 'command', command }] };
      if (matcher) entry.matcher = matcher;
      keep.push(entry);
    }
    if (keep.length) settings.hooks[ev] = keep; else delete settings.hooks[ev];
  }
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
  if (dryRun) return { target, settings };
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target) && fs.readFileSync(target, 'utf8').trim() !== '') fs.copyFileSync(target, target + '.bak-agent-office'); // un vacío no pisa el respaldo
  fs.writeFileSync(target, JSON.stringify(settings, null, 2) + '\n');
  return { target, settings };
}

// Igual que install() pero con la escritura segura de setKey (no sigue enlaces fuera de `root`, copia .bak-agent-office, escritura atómica).
// Lanza Error con .code BADJSON | LINK | CHANGED. Devuelve { target, changed }.
function installSafe({ target = userSettingsPath(), root, scriptPath, port = 4747 }) {
  const command = `node "${scriptPath}"${Number(port) !== 4747 ? ' ' + Number(port) : ''}`;
  const r = setKey({ target, root: root || os.homedir(), key: 'hooks', update: ({ value }) => {
    if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) throw Object.assign(new Error('La clave "hooks" de tu settings.json no tiene el formato esperado.'), { code: 'BADJSON' });
    const hooks = { ...(value || {}) };
    for (const [ev, matcher] of EVENTS) {
      if (hooks[ev] !== undefined && !Array.isArray(hooks[ev])) throw Object.assign(new Error(`El evento ${ev} de tu settings.json no es una lista; no sé combinarlo con el nuestro.`), { code: 'BADJSON' });
      const keep = (hooks[ev] || []).filter((e) => !isOurs(e));
      const entry = { hooks: [{ type: 'command', command }] };
      if (matcher) entry.matcher = matcher;
      keep.push(entry); hooks[ev] = keep;
    }
    if (value !== undefined && JSON.stringify(hooks) === JSON.stringify(value)) return null; // ya estaba igual
    return { set: hooks };
  } });
  return { target, changed: !!r.changed };
}

// Quita nuestros hooks con la misma escritura segura (setKey): sin enlaces que salgan de `root`, con copia y escritura atómica.
// Lanza Error con .code BADJSON | LINK | CHANGED. Devuelve { target, changed }.
function removeSafe({ target = userSettingsPath(), root } = {}) {
  const r = setKey({ target, root: root || os.homedir(), key: 'hooks', update: ({ had, value }) => {
    if (!had) return null;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('La clave "hooks" de tu settings.json no tiene el formato esperado.'), { code: 'BADJSON' });
    const hooks = { ...value };
    for (const ev of Object.keys(hooks)) {
      if (!Array.isArray(hooks[ev])) continue; // lo ajeno que no es lista no se toca
      const keep = hooks[ev].filter((e) => !isOurs(e));
      if (keep.length) hooks[ev] = keep; else delete hooks[ev];
    }
    if (JSON.stringify(hooks) === JSON.stringify(value)) return null; // no había nada nuestro
    return Object.keys(hooks).length ? { set: hooks } : { remove: true };
  } });
  return { target, changed: !!r.changed };
}

// Respaldo NUMERADO de un archivo generado antes de reescribirlo: .bak-agent-office, .bak-agent-office.1, .2 … Nunca pisa uno anterior
// ni sigue enlaces (COPYFILE_EXCL). Si el mismo contenido ya está respaldado, no repite. Devuelve la ruta del respaldo o null.
function backupNumbered(file, max = 50) {
  const l0 = fs.lstatSync(file); if (l0.isSymbolicLink() || !l0.isFile()) return null; // nunca se respalda (ni se lee) a través de un enlace
  const cur = fs.readFileSync(file);
  if (cur.toString('utf8').trim() === '') return null; // un archivo vacío no es un respaldo útil: se conserva el último con contenido
  for (let i = 0; i < max; i++) {
    const bak = file + '.bak-agent-office' + (i ? '.' + i : '');
    const st = fs.lstatSync(bak, { throwIfNoEntry: false });
    if (!st) { try { fs.copyFileSync(file, bak, fs.constants.COPYFILE_EXCL); return bak; } catch (e) { if (e.code === 'EEXIST') continue; throw e; } }
    if (st.isFile() && st.size === cur.length) { try { if (fs.readFileSync(bak).equals(cur)) return bak; } catch { /* se sigue */ } }
  }
  return null;
}

function isInstalled(target = userSettingsPath()) {
  try {
    const s = readSettings(target);
    return Object.values(s.hooks || {}).some((list) => (list || []).some(isOurs));
  } catch { return false; }
}

// eventos que deberían estar instalados y faltan (p. ej. tras actualizar la extensión)
function missingEvents(target = userSettingsPath()) {
  try {
    const s = readSettings(target);
    return EVENTS.map(([ev]) => ev).filter((ev) => !((s.hooks || {})[ev] || []).some(isOurs));
  } catch { return []; }
}

// Resuelve enlaces del ancestro existente más cercano (lo que aún no existe se añade tal cual)
function realAnc(p) {
  let cur = path.resolve(p); const rest = [];
  for (;;) {
    try { return path.join(fs.realpathSync(cur), ...rest.reverse()); } catch { const up = path.dirname(cur); if (up === cur) return path.resolve(p); rest.push(path.basename(cur)); cur = up; }
  }
}
// Regla ÚNICA de enlaces (la usan setKey al escribir y inspect al mostrar el estado, para que pantalla y «Conectar» nunca se contradigan):
// un enlace que queda DENTRO de `root` y apunta a un archivo se sigue; uno que sale de `root`, está roto o apunta a algo que no es un archivo se bloquea.
// Devuelve { file } (ruta real a leer/escribir) o { blocked: 'out' | 'broken' | 'nofile', file }.
function resolveLink(target, root) {
  const rootReal = realAnc(root);
  const inRoot = (p) => p === rootReal || p.startsWith(rootReal + path.sep);
  let file = target, isLink = false;
  // carpeta (p. ej. .claude) que es un enlace roto: se mira el primer nivel que existe por encima del archivo
  for (let p = path.dirname(target); p !== path.dirname(p); p = path.dirname(p)) {
    let l; try { l = fs.lstatSync(p); } catch { continue; }
    if (l.isSymbolicLink()) { try { fs.realpathSync(p); } catch { return { blocked: 'broken', file }; } }
    break;
  }
  const st = fs.lstatSync(target, { throwIfNoEntry: false });
  if (st && st.isSymbolicLink()) {
    isLink = true;
    try { file = fs.realpathSync(target); } catch { return { blocked: 'broken', file }; }
  }
  if (!inRoot(realAnc(path.dirname(file))) || !inRoot(realAnc(file))) return { blocked: 'out', file };
  if (isLink) { let t = null; try { t = fs.statSync(file); } catch { /* sin destino */ } if (!t || !t.isFile()) return { blocked: 'nofile', file }; }
  return { file };
}
const LINK_MSG = { out: 'es un enlace que sale de tu carpeta personal.', broken: 'es un enlace roto.', nofile: 'es un enlace a algo que no es un archivo.' };

// Mira (sin escribir nada) cómo está un archivo de configuración, con la MISMA regla que setKey:
// state = 'absent' | 'empty' (0 bytes o solo espacios: se puede crear sin perder nada) | 'ok' (JSON objeto) | 'bad' (JSON roto o ilegible) |
//         'format' (JSON válido pero no es un objeto, p. ej. []) | 'link' (enlace bloqueado, ver `why`). Devuelve { state, json, why }.
function inspect(target, root) {
  const r = resolveLink(target, root);
  if (r.blocked) return { state: 'link', why: r.blocked, json: null };
  if (!fs.existsSync(r.file)) return { state: 'absent', json: {} };
  let text;
  try { text = fs.readFileSync(r.file, 'utf8'); } catch { return { state: 'bad', json: null }; }
  if (text.trim() === '') return { state: 'empty', json: {} };
  let j; try { j = parseJson(text); } catch { return { state: 'bad', json: null }; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { state: 'format', json: null };
  return { state: 'ok', json: j };
}

// Palabra corta de por qué un archivo no se puede (o no hace falta) leer; la usa la pantalla: link-out | link-broken | link-nofile | bad | format | empty | ''
const detailOf = (state, why) => (state === 'link' ? 'link-' + why : state === 'bad' || state === 'format' || state === 'empty' ? state : '');

// Cambia UNA clave de un settings.json con las mismas precauciones que install(): se niega si el JSON no se lee,
// no sigue enlaces que salgan de `root`, guarda copia .bak-agent-office y escribe de forma atómica.
// Un archivo vacío (0 bytes) se trata como {}: no hay nada que perder. Un JSON que no es objeto (p. ej. []) NO se sobrescribe.
// update({ had, value }) devuelve { set: valor } | { remove: true } | null (sin cambios). Lanza Error con .code BADJSON | LINK.
function setKey({ target, root, key, update, names }) {
  const nm = { file: 'El archivo de ajustes', json: 'settings.json', ...(names || {}) };
  const fail = (code, msg) => Object.assign(new Error(msg), { code });
  const rl = resolveLink(target, root);
  if (rl.blocked) throw fail('LINK', `${nm.file} ${LINK_MSG[rl.blocked]}`);
  const file = rl.file;
  let cur = {}, exists = false, seen = null;
  if (fs.existsSync(file)) {
    exists = true; { const s0 = fs.statSync(file); seen = [s0.mtimeMs, s0.size]; }
    const rd = () => { try { return fs.readFileSync(file, 'utf8'); } catch { throw fail('BADJSON', `No pude leer tu ${nm.json} (¿tiene un error de formato?).`); } };
    let text = rd();
    if (text.trim() === '') { // otra herramienta puede estar reescribiéndolo: se espera un momento y se vuelve a mirar
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
      const s2 = fs.statSync(file); seen = [s2.mtimeMs, s2.size]; text = rd();
    }
    if (text.trim() !== '') {
      try { cur = parseJson(text); } catch { throw fail('BADJSON', `No pude leer tu ${nm.json} (¿tiene un error de formato?).`); }
      if (!cur || typeof cur !== 'object' || Array.isArray(cur)) throw fail('BADJSON', `Tu ${nm.json} no tiene el formato esperado.`);
    }
  }
  const had = Object.prototype.hasOwnProperty.call(cur, key), prev = had ? cur[key] : undefined;
  const r = update({ had, value: prev });
  if (!r) return { had, prev, changed: false };
  if (r.remove) delete cur[key]; else cur[key] = r.set;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const dropLink = (p) => { const l = fs.lstatSync(p, { throwIfNoEntry: false }); if (l && l.isSymbolicLink()) fs.unlinkSync(p); }; // nunca escribir a través de un enlace puesto en nuestros archivos auxiliares
  let mode = 0o600; if (exists) { mode = fs.statSync(file).mode & 0o777; const bak = file + '.bak-agent-office'; dropLink(bak); if (fs.readFileSync(file, 'utf8').trim() !== '') fs.copyFileSync(file, bak); } // un archivo vacío no pisa el último respaldo con contenido
  const tmp = `${file}.agent-office-${process.pid}.tmp`;
  try {
    dropLink(tmp); try { fs.unlinkSync(tmp); } catch { /* no existía */ }
    fs.writeFileSync(tmp, JSON.stringify(cur, null, 2) + '\n', { mode, flag: 'wx' });
    if (seen) { const s1 = fs.statSync(file); if (s1.mtimeMs !== seen[0] || s1.size !== seen[1]) throw fail('CHANGED', `Tu ${nm.json} cambió mientras se guardaba. No se escribió nada; inténtalo de nuevo.`); } // otra herramienta lo editó justo ahora
    const rl2 = resolveLink(target, root); // el enlace pudo cambiar mientras tanto: se vuelve a comprobar justo antes de reemplazar
    if (rl2.blocked || rl2.file !== file) throw fail('LINK', `${nm.file} ${LINK_MSG[rl2.blocked || 'out']}`);
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.unlinkSync(tmp); } catch { /* ya no está */ } throw e; }
  return { had, prev, changed: true };
}

module.exports = { detailOf, inspect, resolveLink, backupNumbered, removeSafe, realAnc, MARKER, EVENTS, setKey, install, installSafe, isInstalled, missingEvents, userSettingsPath, projectSettingsPath };
