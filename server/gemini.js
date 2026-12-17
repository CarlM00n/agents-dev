'use strict';
// «Gemini» en «Tu IA» (EXPERIMENTAL, por Google Antigravity): estado, elegirlo, conectar y quitar sus hooks desde la página.
// «Conectado» es SOLO la marca de lib/antigravity.js (la misma que usa `node scripts/antigravity.js`). NO cambia `provider`,
// NO ejecuta ni controla Gemini / Antigravity y NO toca ~/.claude ni ~/.codex.
const fs = require('fs');
const os = require('os');
const path = require('path');
const antigravity = require('../lib/antigravity');
const { S, save } = require('./state');
const { tildeText, writeFailText } = require('./utils');

const KNOWN = ['BADJSON', 'LINK', 'CHANGED', 'FOREIGN']; // no se llegó a cambiar la configuración de la persona
// La persona usa Gemini si lo eligió o si ya está conectado (también por consola): así pantalla y consola no se contradicen
const geminiOn = () => S.settings.gemini === true || antigravity.isConnected();

// ¿Parece haber Gemini / Antigravity en este equipo? Solo mira carpetas y el PATH; no ejecuta nada.
function detected() {
  try { if (fs.statSync(path.join(os.homedir(), '.gemini')).isDirectory()) return true; } catch { /* no existe */ }
  const names = process.platform === 'win32' ? ['agy.exe', 'agy.cmd'] : ['agy'];
  return String(process.env.PATH || '').split(path.delimiter).some((d) => d && names.some((n) => fs.existsSync(path.join(d, n))));
}

function status() {
  const a = antigravity.status();
  let state, label;
  const missingEvents = a.hooksInstalled ? antigravity.EVENTS.filter((e) => !a.events.includes(e)) : [];
  if (!a.connected) { [state, label] = detected() ? ['needs-install', 'Falta instalar'] : ['not-found', 'No encontrada']; }
  else if (a.link) { [state, label] = ['needs-install', 'Tu archivo de hooks es un enlace']; }
  else if (!a.readable) { [state, label] = ['needs-install', 'No puedo leer tu archivo de hooks']; }
  else if (!a.hooksInstalled) { [state, label] = ['needs-install', 'Falta instalar']; } // marca de «conectado» pero el archivo ya no tiene nuestros hooks (borrado a mano)
  else if (a.missing.length || a.port !== Number(S.PORT)) { [state, label] = ['needs-install', 'Hay que volver a conectar']; }
  else [state, label] = ['connected', 'Conectada'];
  // reason (aditivo): ok | stale | missing | not-found | unreadable. Un archivo ilegible o enlace NUNCA se sobrescribe.
  const stale = !a.hooksInstalled || a.missing.length || a.port !== Number(S.PORT) || missingEvents.length;
  const reason = !a.readable ? 'unreadable' : !a.connected ? (detected() ? 'missing' : 'not-found') : !a.hooksInstalled ? 'missing' : stale ? 'stale' : 'ok';
  return { ok: true, gemini: geminiOn(), connected: a.connected, hooksInstalled: a.hooksInstalled, readable: a.readable, detail: a.detail, state, label, hooksFile: tildeText(a.hooksFile), lastEvents: a.lastEvents, experimental: true, reason, missingEvents };
}

function remember(on) { if (S.settings.gemini !== on) { S.settings.gemini = on; save('settings.json', S.settings); } }

// Devuelve { status, body } para la ruta; nunca lanza
function attempt(verb, fn) {
  try { const changed = fn(); return { status: 200, body: { ok: true, changed, status: status() } }; } catch (e) {
    const code = (e && e.code) || 'ERROR', known = KNOWN.includes(code);
    const msg = known ? `${e.message}${/No (lo toqué|se escribió nada)|no lo toqué/.test(e.message) ? '' : ' No cambié nada.'}`
      : code === 'NONODE' ? e.message : writeFailText(e, verb, 'Gemini', '~/.gemini');
    return { status: known ? 400 : 500, body: { ok: false, code, error: tildeText(msg) } };
  }
}
const connect = () => attempt('conectar', () => {
  const was = antigravity.isConnected(), r = antigravity.connect({ port: S.PORT });
  remember(true);
  return r.changed || !was;
});
function unhook() { const r = antigravity.disconnect(); return r.changed || r.wasConnected; }
// Quitar la conexión no quita la elección: la persona sigue usando Gemini y puede volver a conectar
const disconnect = () => attempt('desconectar', () => {
  const used = geminiOn(), changed = unhook();
  if (used) remember(true);
  return changed;
});
// Dejar de usar Gemini también quita la conexión (si no, seguiría «conectado» sin estar elegido). Si no se puede quitar, no cambia nada.
const setEnabled = (on) => attempt(on ? 'activar' : 'desactivar', () => {
  const before = geminiOn(), removed = !on && antigravity.isConnected() ? unhook() : false;
  remember(on);
  return removed || before !== on;
});

module.exports = { connect, disconnect, geminiOn, setEnabled, status };
