'use strict';
// EXPERIMENTAL: adaptador para OpenAI Codex CLI. Sin dependencias. NUNCA ejecuta `codex`.
// Qué hace: registra los hooks de Agent Office en ~/.codex/hooks.json (solo observador), crea subagentes
// en ~/.codex/agents/*.toml y detecta si Codex parece estar instalado.
// Formatos «verificados en documentación» (learn.chatgpt.com/docs/hooks y /agent-configuration/subagents) vs «supuestos»: ver comentarios [DOC] / [SUPUESTO].
// NO está probado con un Codex real.
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooksLib = require('./hooks'); // misma escritura segura que Claude (setKey)

const MARKER = 'agent-office-report.js'; // identifica nuestros hooks
const AGENT_MARK = '# Generado por Agent Office: puedes editarlo';
// [DOC] eventos que existen en Codex. Se registran solo los que Agent Office entiende.
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PreCompact', 'SubagentStart', 'SubagentStop', 'Stop', 'SessionEnd'];
// [DOC] timeout en segundos (por defecto 600; SessionEnd 1, máximo 3). El hook termina en < 1 s por su cuenta.
const timeoutFor = (ev) => (ev === 'SessionEnd' ? 3 : 5);
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,60}$/;

// [DOC] usuario: $CODEX_HOME/hooks.json (por defecto ~/.codex/hooks.json). Con `home` explícito se ignora CODEX_HOME (pruebas).
// CODEX_HOME solo vale si es una ruta absoluta DENTRO de tu carpeta personal; si no, se ignora (cae a ~/.codex) y se avisa en status().
function codexHomeOk(env) {
  const v = env && env.CODEX_HOME;
  if (!v) return { ok: false, used: false };
  const r = path.resolve(v), h = path.resolve(os.homedir());
  let ok = path.isAbsolute(v) && r !== h && r.startsWith(h + path.sep);
  if (ok) { const rr = hooksLib.realAnc(r), rh = hooksLib.realAnc(h); ok = rr !== rh && rr.startsWith(rh + path.sep); } // un enlace que sale de tu carpeta personal tampoco vale
  return { ok, used: true, value: r };
}
function codexDir({ home, env = process.env } = {}) {
  if (home) return path.join(home, '.codex');
  const c = codexHomeOk(env);
  if (c.ok) return c.value;
  return path.join(os.homedir(), '.codex');
}
const rootFor = ({ home, env = process.env } = {}) => (home ? home : codexHomeOk(env).ok ? path.resolve(env.CODEX_HOME) : os.homedir());
const hooksFile = (o) => path.join(codexDir(o), 'hooks.json');
const agentsDir = (o) => path.join(codexDir(o), 'agents');

const isOurs = (g) => g && Array.isArray(g.hooks) && g.hooks.some((h) => String(h && h.command || '').includes(MARKER));

// [DOC] formato: { hooks: { Evento: [ { matcher?, hooks: [ { type:'command', command, timeout, statusMessage } ] } ] } }
// [SUPUESTO] sin `matcher` = todas las herramientas (la doc usa regex como "^Bash$"; «*» solo no es una regex válida, por eso se omite).
function buildCommand(scriptPath, port) {
  return `node "${scriptPath}"${Number(port) !== 4747 ? ' ' + Number(port) : ''} --codex`;
}

function change({ uninstall, scriptPath, port = 4747, dryRun = false, ...o }) {
  const file = hooksFile(o);
  const command = buildCommand(scriptPath || MARKER, port);
  let result = null;
  const update = ({ value }) => {
    if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) throw Object.assign(new Error('La clave "hooks" de tu hooks.json de Codex no tiene el formato esperado.'), { code: 'BADJSON' });
    const hooks = { ...(value || {}) };
    for (const ev of EVENTS) { // un evento ajeno que no es una lista: no se reemplaza en silencio, se aborta sin tocar nada
      if (hooks[ev] !== undefined && !Array.isArray(hooks[ev])) throw Object.assign(new Error(`El evento ${ev} de tu hooks.json de Codex no es una lista; no sé combinarlo con el nuestro.`), { code: 'BADJSON' });
    }
    for (const ev of EVENTS) {
      const keep = (Array.isArray(hooks[ev]) ? hooks[ev] : []).filter((g) => !isOurs(g)); // lo ajeno se conserva
      if (!uninstall) keep.push({ hooks: [{ type: 'command', command, timeout: timeoutFor(ev), statusMessage: 'Agent Office' }] });
      if (keep.length) hooks[ev] = keep; else delete hooks[ev];
    }
    // eventos que no son nuestros no se tocan; si quedó vacío y se desinstala, se quita la clave
    result = hooks;
    if (dryRun) return null;
    if (uninstall && !Object.keys(hooks).length) return value === undefined ? null : { remove: true };
    if (uninstall && JSON.stringify(hooks) === JSON.stringify(value)) return null; // no había nada nuestro: no se escribe
    return { set: hooks };
  };
  const r = hooksLib.setKey({ target: file, root: rootFor(o), key: 'hooks', update, names: { file: 'El archivo de hooks de Codex', json: 'hooks.json de Codex' } });
  return { file, changed: !!r.changed, hooks: result };
}
// Lanzan Error con .code BADJSON | LINK | CHANGED si no se puede escribir de forma segura (no se toca nada).
const installHooks = (o = {}) => change({ ...o, uninstall: false });
const removeHooks = (o = {}) => change({ ...o, uninstall: true });

// Mira hooks.json con la MISMA regla que escribe `change` (hooksLib.inspect/setKey): enlace dentro de la carpeta personal = se lee;
// enlace que sale, JSON roto o formato inesperado ([], "hooks" que no es objeto) = ilegible y NO se toca; archivo vacío = se puede crear.
function readHooksFile(o) {
  const file = hooksFile(o), i = hooksLib.inspect(file, rootFor(o));
  let state = i.state, json = i.json;
  const bad = (x) => x !== undefined && (x === null || typeof x !== 'object' || Array.isArray(x));
  if (state === 'ok' && (bad(json.hooks) || EVENTS.some((ev) => json.hooks && json.hooks[ev] !== undefined && !Array.isArray(json.hooks[ev])))) { state = 'format'; json = null; }
  return { file, exists: state !== 'absent', json, state, why: i.why };
}

// Lee (sin escribir) qué hay instalado. Honesto: «instalado» = el archivo tiene nuestras entradas; NO sabemos si Codex las confió (hay que revisarlas con /hooks).
function status(o = {}) {
  const { file, exists, json, state, why } = readHooksFile(o);
  const present = EVENTS.filter((ev) => json && json.hooks && Array.isArray(json.hooks[ev]) && json.hooks[ev].some(isOurs));
  const warnings = [];
  if (!o.home && codexHomeOk(o.env || process.env).used && !codexHomeOk(o.env || process.env).ok) warnings.push('Ignoré CODEX_HOME porque no es una ruta absoluta dentro de tu carpeta personal (o es un enlace que sale de ella); uso ~/.codex.');
  if (exists && json === null) warnings.push('Tu hooks.json de Codex no se puede leer (¿error de formato o enlace?). No lo toqué.');
  let toml = '';
  try { toml = fs.readFileSync(path.join(codexDir(o), 'config.toml'), 'utf8'); } catch { /* no hay config.toml */ }
  // [DOC] hooks activados por defecto; se desactivan con [features] hooks = false (alias antiguo codex_hooks). Detección aproximada por texto.
  const hooksOff = /^\s*(codex_)?hooks\s*=\s*false\b/m.test(toml);
  const inline = /^\s*\[\[?hooks[.\]]/m.test(toml); // [DOC] si hay hooks en ambos formatos Codex avisa al arrancar
  if (hooksOff) warnings.push('Tu config.toml de Codex parece tener los hooks desactivados (hooks = false).');
  if (inline && present.length) warnings.push('Tienes hooks también dentro de config.toml: Codex carga ambos formatos y avisa al arrancar.');
  return {
    hooksFile: file, hooksFileExists: exists, unreadable: exists && json === null, detail: hooksLib.detailOf(state, why), hooksInstalled: present.length === EVENTS.length, events: present, missing: EVENTS.filter((e) => !present.includes(e)),
    hooksDisabledInConfig: hooksOff, trust: 'desconocido', // [DOC] los hooks no administrados deben revisarse/confiarse con /hooks dentro de Codex; no hay forma de comprobarlo desde fuera
    warnings,
  };
}

// ¿Parece que Codex está instalado? Mira ~/.codex y busca `codex` en el PATH. NO lo ejecuta.
function detect({ home, env = process.env } = {}) {
  const dir = codexDir({ home, env });
  let dirExists = false; try { dirExists = fs.statSync(dir).isDirectory(); } catch { /* no existe */ }
  const names = process.platform === 'win32' ? ['codex.exe', 'codex.cmd', 'codex.bat'] : ['codex'];
  let onPath = '';
  for (const d of String(env.PATH || '').split(path.delimiter)) {
    if (!d) continue;
    for (const n of names) { try { const f = path.join(d, n); if (fs.statSync(f).isFile()) { onPath = f; break; } } catch { /* no está */ } }
    if (onPath) break;
  }
  return { found: dirExists || !!onPath, dirExists, onPath, dir };
}

// ---------------------------------------------------------------- subagentes (TOML)
// TOML: cadena básica multilínea """…""". Se escapan \ y ", y los caracteres de control (menos \n).
function tomlMulti(s) {
  const t = String(s).replace(/\r\n?/g, '\n').replace(/[\\"\u0000-\u0009\u000b-\u001f\u007f]/g, (c) => {
    if (c === '\\') return '\\\\';
    if (c === '"') return '\\"';
    if (c === '\t') return '\\t';
    return '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase();
  });
  return '"""\n' + t + '\n"""';
}
// TOML: cadena básica de una línea.
function tomlStr(s) {
  return '"' + String(s).replace(/[\\"\u0000-\u001f\u007f]/g, (c) => {
    if (c === '\\') return '\\\\'; if (c === '"') return '\\"'; if (c === '\n') return '\\n'; if (c === '\r') return '\\r'; if (c === '\t') return '\\t';
    return '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase();
  }) + '"';
}
// [DOC] obligatorios: name, description, developer_instructions. [DOC] opcional: model (solo si se pasa; no se inventa uno).
function agentToml({ name, description, instructions, model }) {
  return [AGENT_MARK, `name = ${tomlStr(name)}`, `description = ${tomlStr(String(description || '').replace(/\s+/g, ' ').trim())}`,
    ...(model ? [`model = ${tomlStr(model)}`] : []), `developer_instructions = ${tomlMulti(instructions || '')}`, ''].join('\n');
}

const dirIsLink = (d) => { try { return fs.lstatSync(d).isSymbolicLink(); } catch { return false; } };
const inside = (p, root) => p === root || p.startsWith(root + path.sep);
// agents: [{ slug, name, description, instructions }]. No pisa archivos que Agent Office no creó ni sigue enlaces simbólicos.
function exportAgents(agents, o = {}) {
  const out = { created: [], skipped: [], links: [], errors: [] };
  const dir = agentsDir(o), root = hooksLib.realAnc(rootFor(o));
  if (dirIsLink(dir)) { for (const a of agents) { out.skipped.push(String(a.slug)); out.links.push(String(a.slug)); } return out; }
  for (const a of agents) {
    if (!SLUG_RE.test(String(a.slug || ''))) { out.skipped.push(String(a.slug)); continue; }
    const file = path.join(dir, a.slug + '.toml');
    try {
      const st = fs.lstatSync(file, { throwIfNoEntry: false });
      if (st && st.isSymbolicLink()) { out.skipped.push(a.slug); out.links.push(a.slug); continue; }
      const text = agentToml(a);
      let curText = null;
      if (st) { curText = fs.readFileSync(file, 'utf8'); if (!curText.includes(AGENT_MARK)) { out.skipped.push(a.slug); continue; } } // es del usuario
      if (!inside(hooksLib.realAnc(dir), root)) { out.skipped.push(a.slug); out.links.push(a.slug); continue; }
      fs.mkdirSync(dir, { recursive: true });
      if (curText !== null && curText !== text) hooksLib.backupNumbered(file); // respaldo numerado (no pisa los anteriores; no sigue enlaces)
      const tmp = `${file}.agent-office-${process.pid}.tmp`;
      try { fs.unlinkSync(tmp); } catch { /* no existía */ }
      try { fs.writeFileSync(tmp, text, { mode: 0o644, flag: 'wx' }); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* ya no está */ } throw e; }
      out.created.push(a.slug);
    } catch (e) { out.skipped.push(a.slug); out.errors.push({ slug: a.slug, code: (e && e.code) || 'ERROR' }); }
  }
  return out;
}
// Borra SOLO los .toml con nuestra marca (los del usuario no se tocan).
function removeAgents(o = {}) {
  const dir = agentsDir(o), removed = [];
  if (dirIsLink(dir)) return removed;
  let files = []; try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.toml')); } catch { return removed; }
  for (const f of files) {
    const file = path.join(dir, f);
    try { const st = fs.lstatSync(file); if (!st.isSymbolicLink() && st.isFile() && fs.readFileSync(file, 'utf8').includes(AGENT_MARK)) { fs.unlinkSync(file); removed.push(f.slice(0, -5)); } } catch { /* se deja */ }
  }
  return removed;
}
function listOurAgents(o = {}) {
  const dir = agentsDir(o);
  if (dirIsLink(dir)) return [];
  try { return fs.readdirSync(dir).filter((f) => f.endsWith('.toml')).filter((f) => { try { const st = fs.lstatSync(path.join(dir, f)); return !st.isSymbolicLink() && fs.readFileSync(path.join(dir, f), 'utf8').includes(AGENT_MARK); } catch { return false; } }).map((f) => f.slice(0, -5)); } catch { return []; }
}

module.exports = { rootFor, codexHomeOk, MARKER, AGENT_MARK, EVENTS, codexDir, hooksFile, agentsDir, buildCommand, installHooks, removeHooks, status, detect, agentToml, tomlStr, tomlMulti, exportAgents, removeAgents, listOurAgents };
