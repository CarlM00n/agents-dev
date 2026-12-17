'use strict';
// GitHub Copilot (EXPERIMENTAL, modo agente de VS Code): eventos del hook (ids gh:) y estado/conexión para «Tu IA».
// SOLO observa: muestra al agente y su actividad. NO crea ni cierra tareas, tarjetas, hallazgos ni planes, no cambia reportsCwd,
// no entrega pendientes, no devuelve contexto y NO cambia `provider`. «Conectado» es la marca de lib/copilot.js (la misma que usa `node scripts/copilot.js`).
const fs = require('fs');
const os = require('os');
const path = require('path');
const copilot = require('../lib/copilot');
const { log, upsertAgent } = require('./agents');
const { S, save } = require('./state');
const { tildeText, writeFailText } = require('./utils');

const cleanId = (v) => String(v || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80);
const cleanText = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n);
// Nombres canónicos de los eventos (Copilot manda «Notification»; en el archivo de hooks se registró «notification»)
const CANON = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'Notification'];
const canon = (v) => CANON.find((c) => c.toLowerCase() === String(v || '').toLowerCase()) || '';

// Tope de agentes de Copilot: 12 por proyecto y 40 en total. Si se pasa, se retiran los de señal más vieja (nunca el que acaba de hablar).
const MAX_PER_PROJECT = 12, MAX_TOTAL = 40;
function limitAgents(cur) {
  const mine = () => [...S.agents.values()].filter((x) => x.source === 'copilot' && x.id !== cur.id).sort((p, q) => p.lastSeen - q.lastSeen);
  const drop = (list, max) => { for (const x of list.slice(0, Math.max(0, list.length - max))) S.agents.delete(x.id); };
  drop(mine().filter((x) => (x.project || '') === (cur.project || '')), MAX_PER_PROJECT - 1);
  drop(mine(), MAX_TOTAL - 1);
}

// Solo se aceptan si está conectado (desde «Tu IA» o con `node scripts/copilot.js conectar`).
// El hook manda: event, sessionId (acepta session_id y sessionId), project (huella corta de la carpeta), folder (nombre de la carpeta), tool, notice.
function handleCopilot(p) {
  const ev = canon(p.event);
  if (!copilot.isConnected() || !ev) return false;
  const proj = cleanId(p.project).slice(0, 12), sid = cleanId(p.sessionId);
  const key = sid || (proj ? 'p' + proj : ''); // sin sesión, se separa por proyecto
  if (!key) return false;
  const id = 'gh:' + key;
  if (ev === 'SessionEnd' && !S.agents.has(id)) return true; // nada que cerrar
  const folder = cleanText(p.folder, 40); // nombre de carpeta: tope de 40 letras
  const a = upsertAgent(id, { name: folder, kind: 'main', source: 'copilot', project: proj });
  limitAgents(a);
  if (a.name === 'agente') a.name = folder || 'copilot';
  if (a.status === 'done' || a.status === 'offline') { a.status = 'idle'; a.doneAt = 0; a.stale = false; }

  if (ev === 'SessionStart') { a.status = 'idle'; log(a, 'session', '', 'sesión iniciada'); }
  else if (ev === 'UserPromptSubmit') { a.status = 'thinking'; } // el texto del mensaje nunca llega al servidor
  else if (ev === 'PostToolUse' || ev === 'PostToolUseFailure') {
    const tool = cleanText(p.tool, 30);
    a.status = 'working'; a.tool = ''; a.detail = tool; a.tools = (a.tools || 0) + 1;
    log(a, 'tool', tool, tool);
  } else if (ev === 'Notification') {
    if (/permission|approv|confirm/i.test(cleanText(p.notice, 40))) a.status = 'waiting'; // SUPUESTO: no se vio un valor real de notification_type
  } else if (ev === 'SessionEnd') { a.tool = ''; a.detail = ''; a.status = 'offline'; a.offlineAt = Date.now(); }
  else { a.tool = ''; a.detail = ''; a.status = 'idle'; log(a, 'done', '', ''); } // Stop
  require('./broadcast').scheduleBroadcast(); // al pedirlo aquí se evita el ciclo broadcast <-> copilot
  return true;
}
const copilotStatusPublic = () => ({ supported: true, agents: [...S.agents.values()].filter((a) => a.source === 'copilot').length });

// ---- «Tu IA»: estado, elegirlo, conectar y quitar sus hooks desde la página
const KNOWN = ['BADJSON', 'LINK', 'CHANGED']; // no se llegó a cambiar la configuración de la persona
const copilotOn = () => S.settings.copilot === true || copilot.isConnected();
// ¿Parece haber Copilot en este equipo? Solo mira carpetas; no ejecuta nada.
function detected() {
  for (const d of ['.copilot', path.join('.vscode', 'extensions')]) {
    try {
      const dir = path.join(os.homedir(), d);
      if (d === '.copilot' ? fs.statSync(dir).isDirectory() : fs.readdirSync(dir).some((n) => /^github\.copilot/i.test(n))) return true;
    } catch { /* no existe */ }
  }
  return false;
}
function status() {
  const a = copilot.status();
  let state, label;
  const missingEvents = a.hooksInstalled ? copilot.EVENTS.filter((e) => !a.events.includes(e)) : [];
  if (!a.connected) { [state, label] = detected() ? ['needs-install', 'Falta instalar'] : ['not-found', 'No encontrada']; }
  else if (a.link) { [state, label] = ['needs-install', 'Tu archivo de hooks es un enlace']; }
  else if (!a.readable) { [state, label] = ['needs-install', 'No puedo leer tu archivo de hooks']; }
  else if (!a.hooksInstalled) { [state, label] = ['needs-install', 'Falta instalar']; } // marca de «conectado» pero el archivo ya no tiene nuestros hooks (borrado a mano)
  else if (a.missing.length || a.port !== Number(S.PORT)) { [state, label] = ['needs-install', 'Hay que volver a conectar']; }
  else [state, label] = ['connected', 'Conectada'];
  // reason (aditivo): ok | stale | missing | not-found | unreadable. Un archivo ilegible o enlace NUNCA se sobrescribe.
  const stale = !a.hooksInstalled || a.missing.length || a.port !== Number(S.PORT) || missingEvents.length;
  const reason = !a.readable ? 'unreadable' : !a.connected ? (detected() ? 'missing' : 'not-found') : !a.hooksInstalled ? 'missing' : stale ? 'stale' : 'ok';
  return { ok: true, copilot: copilotOn(), connected: a.connected, hooksInstalled: a.hooksInstalled, readable: a.readable, detail: a.detail, state, label, hooksFile: tildeText(a.hooksFile), lastEvents: a.lastEvents, experimental: true, reason, missingEvents };
}
function remember(on) { if (S.settings.copilot !== on) { S.settings.copilot = on; save('settings.json', S.settings); } }
// Devuelve { status, body } para la ruta; nunca lanza
function attempt(verb, fn) {
  try { const changed = fn(); return { status: 200, body: { ok: true, changed, status: status() } }; } catch (e) {
    const code = (e && e.code) || 'ERROR', known = KNOWN.includes(code);
    const msg = known ? `${e.message}${/No (lo toqué|se escribió nada)|no lo toqué/.test(e.message) ? '' : ' No cambié nada.'}`
      : code === 'NONODE' ? e.message : writeFailText(e, verb, 'Copilot', '~/.copilot');
    return { status: known ? 400 : 500, body: { ok: false, code, error: tildeText(msg) } };
  }
}
const connect = () => attempt('conectar', () => {
  const was = copilot.isConnected(), r = copilot.connect({ port: S.PORT });
  remember(true);
  return r.changed || !was;
});
function unhook() { const r = copilot.disconnect(); return r.changed || r.wasConnected; }
// Quitar la conexión no quita la elección: la persona sigue usando Copilot y puede volver a conectar
const disconnect = () => attempt('desconectar', () => {
  const used = copilotOn(), changed = unhook();
  if (used) remember(true);
  return changed;
});
// Dejar de usar Copilot también quita la conexión. Si no se puede quitar, no cambia nada.
const setEnabled = (on) => attempt(on ? 'activar' : 'desactivar', () => {
  const before = copilotOn(), removed = !on && copilot.isConnected() ? unhook() : false;
  remember(on);
  return removed || before !== on;
});

module.exports = { MAX_PER_PROJECT, MAX_TOTAL, connect, copilotOn, copilotStatusPublic, disconnect, handleCopilot, setEnabled, status };
