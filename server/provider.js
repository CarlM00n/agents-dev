'use strict';
// «Tu IA» (paso 1 de la bienvenida): qué IA usa la persona (claude | codex | both | none), su estado, conectar sus hooks
// y crear el equipo base como archivos en la carpeta de esa IA. NO ejecuta ninguna IA ni controla a Claude Code ni a Codex.
// Acoplamientos que NO cambian con la IA elegida (a propósito, documentados):
//  - writeProjectContext (context.js) escribe siempre en el CLAUDE.md del proyecto; Codex leería AGENTS.md (no se escribe).
//  - PreCompact / «Compactar antes» (hooks.setKey sobre ~/.claude/settings.json) son de Claude Code; los eventos de Codex llegan igual a noteTranscript.
//  - chatSize / transcript_path: solo mide el tamaño del .jsonl que manda el hook (formato de Claude Code).
const fs = require('fs');
const os = require('os');
const path = require('path');
const codex = require('../lib/codex');
const hooksLib = require('../lib/hooks');
const { agentFilePath, exportAgentFiles } = require('./agent-files');
const { agentSpecs, codexInstall, hookScript } = require('./codex');
const { geminiOn } = require('./gemini');
const { S, save } = require('./state');
const { DEFAULT_TEAM } = require('./team-base');
const { slugify, tildeText, writeFailText } = require('./utils');

const PROVIDERS = ['claude', 'codex', 'both', 'none'];
const COMMANDS_NOTICE = 'Los comandos de chat necesitan Claude Code o Codex: elige tu IA en Ajustes → Tu IA.';
// Sin elegir (o valor raro) = claude: así quien ya usaba Agent Office no nota nada
const providerOf = () => (PROVIDERS.includes(S.settings.provider) ? S.settings.provider : 'claude');
const wantsClaude = (p = providerOf()) => p === 'claude' || p === 'both';
const wantsCodex = (p = providerOf()) => p === 'codex' || p === 'both';
const commandsAllowed = (p = providerOf()) => wantsClaude(p) || wantsCodex(p);
const claudeDir = () => process.env.OFFICE_CLAUDE_DIR || path.join(os.homedir(), '.claude');
const claudeSettings = () => path.join(claudeDir(), 'settings.json');
const needsProvider = () => !S.settings.providerChosen && !process.env.OFFICE_NO_SEED;

// ¿Hay Claude Code? Mira ~/.claude y `claude` en el PATH. NO lo ejecuta.
function detectClaude() {
  let dirExists = false; try { dirExists = fs.statSync(claudeDir()).isDirectory(); } catch { /* no existe */ }
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd', 'claude.bat'] : ['claude'];
  let onPath = '';
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    if (!d) continue;
    for (const n of names) { try { const f = path.join(d, n); if (fs.statSync(f).isFile()) { onPath = f; break; } } catch { /* no está */ } }
    if (onPath) break;
  }
  return { found: dirExists || !!onPath, dirExists, onPath: !!onPath };
}
// Mismo criterio que `connect` (hooksLib.inspect/installSafe, con la misma carpeta raíz): un enlace que queda dentro de la carpeta personal se lee
// con normalidad; uno que sale, un JSON roto o un formato raro ([], «hooks» que no es objeto) cuenta como ilegible y no se toca; vacío = se puede crear.
const claudeRoot = () => process.env.OFFICE_CLAUDE_DIR || os.homedir();
function claudeHooksStatus() {
  const file = claudeSettings();
  let i = hooksLib.inspect(file, claudeRoot());
  const bad = (x) => x !== undefined && (x === null || typeof x !== 'object' || Array.isArray(x));
  if (i.state === 'ok' && (bad(i.json.hooks) || (i.json.hooks && hooksLib.EVENTS.some(([ev]) => i.json.hooks[ev] !== undefined && !Array.isArray(i.json.hooks[ev]))))) i = { state: 'format', json: null };
  const readable = i.state === 'absent' || i.state === 'empty' || i.state === 'ok';
  const hooks = (i.state === 'ok' && i.json.hooks) || {};
  const isOurs = (e) => e && Array.isArray(e.hooks) && e.hooks.some((h) => String(h && h.command || '').includes(hooksLib.MARKER));
  const all = hooksLib.EVENTS.map(([ev]) => ev);
  const present = all.filter((ev) => Array.isArray(hooks[ev]) && hooks[ev].some(isOurs));
  return { file, readable, detail: hooksLib.detailOf(i.state, i.why), events: present, missing: all.filter((e) => !present.includes(e)), installed: present.length === all.length };
}
// reason (aditivo): ok | stale | missing | not-found | unreadable. Un archivo ilegible o enlace bloqueado NUNCA se sobrescribe.
// LÍMITE conocido: en Claude Code y Codex «ok» solo significa que están todos los eventos con nuestra marca. NO se detecta que el puerto
// del comando haya cambiado ni que el script del hook (o Node) se haya borrado: eso sí lo ven Gemini y Copilot (guardan puerto y rutas). Para
// Claude/Codex, si el servidor cambia de puerto o se mueve el script, hay que volver a pulsar «Conectar».
function reasonOf({ unreadable, installed, anyEvent, found }) {
  if (unreadable) return 'unreadable';
  if (installed) return 'ok';
  if (anyEvent) return 'stale';
  return found ? 'missing' : 'not-found';
}
const stateOf = (installed, found) => (installed ? 'connected' : found ? 'needs-install' : 'not-found');
const LABEL = { connected: 'Conectada', 'needs-install': 'Falta instalar', 'not-found': 'No encontrada' };

const baseTeam = () => S.registry.filter((r) => r.kind === 'sub' && DEFAULT_TEAM.some((d) => slugify(d.name) === r.slug));
function teamFiles() {
  const base = baseTeam();
  const cl = base.filter((r) => { try { return fs.existsSync(agentFilePath(r)); } catch { return false; } }).length;
  let cx = 0; try { const ours = new Set(codex.listOurAgents()); cx = base.filter((r) => ours.has(r.slug)).length; } catch { /* sin carpeta */ }
  return { total: base.length, claude: cl, codex: cx };
}

function status() {
  const cd = detectClaude(), ch = claudeHooksStatus(), xd = codex.detect(), xh = codex.status();
  const cr = reasonOf({ unreadable: !ch.readable, installed: ch.installed, anyEvent: ch.events.length > 0, found: cd.found });
  const xr = reasonOf({ unreadable: xh.unreadable, installed: xh.hooksInstalled, anyEvent: xh.events.length > 0, found: xd.found });
  const cs = stateOf(ch.installed, cd.found), xs = stateOf(xh.hooksInstalled, xd.found);
  return {
    provider: providerOf(), providerChosen: !!S.settings.providerChosen, needsProvider: needsProvider(), pendingExport: !!S.settings.pendingExport,
    ias: {
      claude: { state: cs, label: LABEL[cs], hooksInstalled: ch.installed, missingEvents: ch.missing, settingsFile: tildeText(ch.file), settingsReadable: ch.readable, detail: ch.detail, found: cd.found, dirExists: cd.dirExists, onPath: cd.onPath, reason: cr },
      codex: { state: xs, label: LABEL[xs], hooksInstalled: xh.hooksInstalled, missingEvents: xh.missing, hooksFile: tildeText(xh.hooksFile), detail: xh.detail, found: xd.found, dirExists: xd.dirExists, onPath: xd.onPath, experimental: true, warnings: xh.warnings, reason: xr },
    },
    team: teamFiles(), commandsNotice: commandsAllowed() ? '' : COMMANDS_NOTICE,
    notes: ['Agent Office no ejecuta Claude Code ni Codex: solo mira si sus archivos de hooks están escritos. Después de conectar, reinicia tus sesiones abiertas.'],
  };
}

// Elegir IA: provider + providerChosen en UNA sola escritura de settings.json. Quien llama valida antes.
function choose(provider) {
  const prev = providerOf();
  S.settings.provider = provider; S.settings.providerChosen = true;
  save('settings.json', S.settings);
  return prev;
}

// ---- crear el equipo como archivos en la carpeta de la IA elegida
const errMsg = (what, e) => tildeText(e && (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS') ? `No tengo permiso para escribir en ${what}. Revisa los permisos de esa carpeta.` : `No pude escribir en ${what}.`);
const isLink = (f) => { try { return fs.lstatSync(f).isSymbolicLink(); } catch { return false; } };
// list: entradas del registro. Devuelve { ok, deferred, files:{claude?,codex?}, errors:[texto], skipped:[slug], notice }. Nunca lanza.
function exportTeam(list) {
  const prov = providerOf(), out = { ok: true, deferred: false, files: {}, errors: [], skipped: [], notice: '' };
  if (!list.length) return out;
  if (prov === 'none') { // sin IA: el equipo queda en el estado y los archivos se crean al conectar una IA
    S.settings.pendingExport = true; save('settings.json', S.settings);
    out.deferred = true; out.notice = 'Tu equipo quedó guardado en Agent Office. ' + (geminiOn() ? 'Con Gemini (experimental) Agent Office solo observa: no crea archivos de agentes. ' : '') + 'Los archivos de los agentes se crean cuando conectes Claude Code o Codex.';
    return out;
  }
  const check = (name, r, dir) => {
    out.files[name] = { created: r.created || [], skipped: r.skipped || [] };
    if ((r.links || []).length) {
      out.ok = false;
      out.errors.push(tildeText(isLink(dir) || isLink(path.dirname(dir))
        ? `${dir} es (o está dentro de) un enlace simbólico; por seguridad no escribí ahí (agentes sin crear: ${r.links.join(', ')}). Reemplázalo por una carpeta normal.`
        : `Estos archivos de agentes en ${dir} son enlaces simbólicos y por seguridad no los toqué: ${r.links.join(', ')}. Reemplázalos por archivos normales (o bórralos) y vuelve a intentarlo.`));
    }
    if ((r.errors || []).length) { out.ok = false; out.errors.push(errMsg(dir, { code: r.errors[0].code }) + ` (agentes sin crear: ${r.errors.map((x) => x.slug).join(', ')})`); }
    const user = (r.skipped || []).filter((s) => !(r.links || []).includes(s) && !(r.errors || []).some((x) => x.slug === s));
    if (user.length) out.skipped.push(...user);
  };
  if (wantsClaude(prov)) { try { check('claude', exportAgentFiles(list), path.dirname(agentFilePath({ slug: 'x' }))); } catch (e) { out.ok = false; out.errors.push(errMsg('~/.claude/agents', e)); } }
  if (wantsCodex(prov)) { try { check('codex', codex.exportAgents(agentSpecs(list)), codex.agentsDir()); } catch (e) { out.ok = false; out.errors.push(errMsg(codex.agentsDir(), e)); } }
  if (out.skipped.length) out.notice = `No toqué estos agentes porque ya hay un archivo tuyo con ese nombre: ${[...new Set(out.skipped)].join(', ')}.`;
  const had = !!S.settings.pendingExport;
  if (out.ok) { if (had) { delete S.settings.pendingExport; save('settings.json', S.settings); } } else if (!had) { S.settings.pendingExport = true; save('settings.json', S.settings); } // reintento al conectar o cambiar de IA
  return out;
}
// Tras cambiar de IA: si el equipo base ya existe (se creó con «Voy a programar») y quedó sin archivos (IA «none» antes, o un error), o la IA cambió,
// se crean los archivos de la IA nueva sin duplicar (solo los que tienen nuestra marca; los tuyos no se tocan). Devuelve null si no había nada que hacer.
function afterChange(prev) {
  const now = providerOf();
  if (now === 'none' || !baseTeam().length) return null;
  if (!S.settings.pendingExport && !(S.settings.setupMode === 'dev' && prev !== now)) return null;
  return exportTeam(baseTeam());
}

// ---- conectar: instala los hooks de la IA elegida (Claude: escritura segura de lib/hooks.js; Codex: lib/codex.js)
function connect(which) {
  const out = { ok: true, results: {} };
  const run = (name, fn) => {
    try { out.results[name] = { ok: true, ...fn() }; } catch (e) {
      out.ok = false;
      const known = e && (e.code === 'BADJSON' || e.code === 'LINK' || e.code === 'CHANGED');
      out.results[name] = { ok: false, code: (e && e.code) || 'ERROR', error: tildeText(known ? e.message + ' No cambié nada.' : writeFailText(e, 'conectar', name === 'claude' ? 'Claude Code' : 'Codex', name === 'claude' ? '~/.claude' : '~/.codex')) };
    }
  };
  if (wantsClaude(which)) {
    run('claude', () => {
      const script = hookScript();
      const r = hooksLib.installSafe({ target: claudeSettings(), root: process.env.OFFICE_CLAUDE_DIR || os.homedir(), scriptPath: script, port: S.PORT });
      return { file: tildeText(claudeSettings()), changed: r.changed, events: hooksLib.EVENTS.map(([e]) => e) };
    });
  }
  if (wantsCodex(which)) run('codex', () => { const r = codexInstall({}); return { file: tildeText(r.hooks.file), events: r.hooks.events }; });
  return out;
}

// Resumen en español por IA («Claude Code: …. Codex: conectado.») para que la página lo muestre tal cual
const AI_NAME = { claude: 'Claude Code', codex: 'Codex' };
const TODO = { LINK: 'Reemplaza ese enlace por un archivo normal y vuelve a pulsar «Conectar».', BADJSON: 'Arregla el formato de ese archivo (o bórralo) y vuelve a pulsar «Conectar».', CHANGED: 'Vuelve a pulsar «Conectar».' };
function connectSummary(results) {
  return Object.entries(results).map(([n, x]) => (x.ok ? `${AI_NAME[n] || n}: conectado.` : `${AI_NAME[n] || n}: no se pudo conectar. ${x.error}${TODO[x.code] ? ' ' + TODO[x.code] : ''}`)).join(' ');
}
// Texto corto de lo que pasó al crear el equipo (para exportError / exportNotice de las respuestas)
const exportFields = (exp) => (exp ? { exportOk: !!exp.ok, ...(exp.errors && exp.errors.length ? { exportError: exp.errors.join(' ') } : {}), ...(exp.notice ? { exportNotice: exp.notice } : {}) } : {});

// «Crear todos» / «Crear archivo» siguen la IA elegida: claude = .md (igual que siempre), codex = .toml, both = ambos, none = aviso sin escribir.
const NONE_NOTICE = 'Elegiste «Aún no tengo ninguna»: no escribí ningún archivo. Elige Claude Code o Codex en Ajustes -> Tu IA y vuelve a pulsar el botón.';
const GEMINI_NOTICE = 'Con Gemini (experimental) Agent Office solo observa: no escribí ningún archivo. Si conectas Claude Code o Codex en Ajustes -> Tu IA, vuelve a pulsar el botón.';
function exportAll(list) {
  const prov = providerOf();
  if (prov === 'claude') return { status: 200, body: { ok: true, provider: prov, ...exportAgentFiles(list), dir: tildeText(path.dirname(agentFilePath({ slug: 'x' }))) } };
  if (prov === 'none') return { status: 200, body: { ok: true, provider: prov, created: [], skipped: [], files: {}, deferred: true, notice: geminiOn() ? GEMINI_NOTICE : NONE_NOTICE, dir: '' } };
  const e = exportTeam(list), uniq = (k) => [...new Set(Object.values(e.files).flatMap((f) => f[k] || []))];
  const body = { ok: e.ok, provider: prov, created: uniq('created'), skipped: uniq('skipped'), files: e.files, errors: e.errors, notice: e.notice, dir: tildeText(prov === 'codex' ? codex.agentsDir() : path.dirname(agentFilePath({ slug: 'x' }))), ...(e.ok ? {} : { error: e.errors.join(' ') }) };
  return { status: e.ok ? 200 : 500, body };
}

module.exports = { exportAll, exportFields, connectSummary, COMMANDS_NOTICE, PROVIDERS, baseTeam, choose, commandsAllowed, connect, exportTeam, afterChange, needsProvider, providerOf, status, wantsClaude, wantsCodex };
