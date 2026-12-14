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

function readSettings(target) {
  if (!fs.existsSync(target)) return {};
  return JSON.parse(fs.readFileSync(target, 'utf8')); // lanza error si no es JSON válido: no se toca nada
}

// scriptPath: ruta absoluta de agent-office-report.js (debe contener MARKER)
function install({ target = userSettingsPath(), scriptPath, port = 4747, uninstall = false, dryRun = false }) {
  const settings = readSettings(target);
  settings.hooks = settings.hooks || {};
  const command = `node "${scriptPath}"${Number(port) !== 4747 ? ' ' + Number(port) : ''}`;
  for (const [ev, matcher] of EVENTS) {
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
  if (fs.existsSync(target)) fs.copyFileSync(target, target + '.bak-agent-office');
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
// Cambia UNA clave de un settings.json con las mismas precauciones que install(): se niega si el JSON no se lee,
// no sigue enlaces que salgan de `root`, guarda copia .bak-agent-office y escribe de forma atómica.
// update({ had, value }) devuelve { set: valor } | { remove: true } | null (sin cambios). Lanza Error con .code BADJSON | LINK.
function setKey({ target, root, key, update, names }) {
  const nm = { file: 'El archivo de ajustes', json: 'settings.json', ...(names || {}) };
  const fail = (code, msg) => Object.assign(new Error(msg), { code });
  const rootReal = realAnc(root);
  const inRoot = (p) => p === rootReal || p.startsWith(rootReal + path.sep);
  let file = target;
  const st = fs.lstatSync(target, { throwIfNoEntry: false });
  if (st && st.isSymbolicLink()) {
    try { file = fs.realpathSync(target); } catch { throw fail('LINK', `${nm.file} es un enlace roto.`); }
  }
  if (!inRoot(realAnc(path.dirname(file))) || !inRoot(realAnc(file))) throw fail('LINK', `${nm.file} es un enlace que sale de tu carpeta personal.`);
  let cur = {}, exists = false, seen = null;
  if (fs.existsSync(file)) {
    exists = true; { const s0 = fs.statSync(file); seen = [s0.mtimeMs, s0.size]; }
    try { cur = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw fail('BADJSON', `No pude leer tu ${nm.json} (¿tiene un error de formato?).`); }
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) throw fail('BADJSON', `Tu ${nm.json} no tiene el formato esperado.`);
  }
  const had = Object.prototype.hasOwnProperty.call(cur, key), prev = had ? cur[key] : undefined;
  const r = update({ had, value: prev });
  if (!r) return { had, prev, changed: false };
  if (r.remove) delete cur[key]; else cur[key] = r.set;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const dropLink = (p) => { const l = fs.lstatSync(p, { throwIfNoEntry: false }); if (l && l.isSymbolicLink()) fs.unlinkSync(p); }; // nunca escribir a través de un enlace puesto en nuestros archivos auxiliares
  let mode = 0o600; if (exists) { mode = fs.statSync(file).mode & 0o777; const bak = file + '.bak-agent-office'; dropLink(bak); fs.copyFileSync(file, bak); }
  const tmp = `${file}.agent-office-${process.pid}.tmp`;
  try {
    dropLink(tmp); try { fs.unlinkSync(tmp); } catch { /* no existía */ }
    fs.writeFileSync(tmp, JSON.stringify(cur, null, 2) + '\n', { mode, flag: 'wx' });
    if (seen) { const s1 = fs.statSync(file); if (s1.mtimeMs !== seen[0] || s1.size !== seen[1]) throw fail('CHANGED', `Tu ${nm.json} cambió mientras se guardaba. No se escribió nada; inténtalo de nuevo.`); } // otra herramienta lo editó justo ahora
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.unlinkSync(tmp); } catch { /* ya no está */ } throw e; }
  return { had, prev, changed: true };
}

module.exports = { backupNumbered, removeSafe, realAnc, MARKER, EVENTS, setKey, install, installSafe, isInstalled, missingEvents, userSettingsPath, projectSettingsPath };
