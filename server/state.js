'use strict';
// Estado único de la oficina (objeto S) y su persistencia: load, save con retraso y flushSaves al salir.
// NO tiene reglas de negocio: solo guarda y carga los JSON de la carpeta de datos.
const fs = require('fs');
const path = require('path');
const { DEFAULT_CONFIG, DEFAULT_LAYOUT, normalizeConfig } = require('./config');
const { ROOT } = require('./constants');

const S = {
  PORT: Number(process.env.OFFICE_PORT) || 4747,
  DATA: process.env.OFFICE_DATA || path.join(ROOT, 'data'),
  config: normalizeConfig(DEFAULT_CONFIG),
  layout: DEFAULT_LAYOUT,
  cards: [],
  registry: [], // agentes y subagentes registrados por ti: { id, name, kind: main|sub, role, team, parent, slug, instructions }
  ideas: [], // ideas/mejoras que el Product Owner analiza con el squad
  settings: { autopilot: false, migratedCards: false },
  meetings: { schedule: [], history: [], active: null, due: [], brief: null },
  tasks: [], // pendientes por agente: { id, key, title, status: todo|doing|done, source: user|claude }
  events: [],
  agents: new Map(),
  flow: { findings: [], conts: [], reports: [] },
  doneLog: [],
  edits: [], fileWarnings: [], // qué instancia editó qué archivo (solo en memoria)
  clients: new Set(), // conexiones SSE abiertas
  openByKey: new Map(),
  bTimer: null,
  reportsTimer: null, reportsInfo: { dir: '', count: 0, at: 0, error: '' },
  ctxTimer: null, ctxInfo: { path: '', at: 0, error: '', wrote: false },
  demoTimers: [],
  lastCardSweep: Date.now(),
  AUTH_TOKEN: '', authWarn: { count: 0, at: 0 }, allowedHosts: new Set(), allowedOrigins: new Set(),
};
// ------------------------------------------------------------- persistencia
const load = (name, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(S.DATA, name), 'utf8')); } catch { return fallback; }
};
const timers = {}, pendingSaves = {}, warned = {};
function warnSave(name, err) { // avisa una sola vez por archivo (sin repetir en cada guardado)
  if (warned[name]) return; warned[name] = true;
  console.error('Aviso: no pude guardar ' + name + ' en la carpeta de datos (' + ((err && err.code) || 'error') + '). Lo que cambies no se conservará al cerrar.');
}
const save = (name, value) => {
  clearTimeout(timers[name]);
  pendingSaves[name] = value;
  timers[name] = setTimeout(() => { delete pendingSaves[name]; fs.writeFile(path.join(S.DATA, name), JSON.stringify(value, null, 2), { mode: 0o600 }, (err) => { if (err) warnSave(name, err); }); }, 300);
};
// Al detener el servidor (reinicio de la extensión, cerrar VS Code) se guarda lo que estaba esperando el retraso de 300 ms
function flushSaves() {
  for (const [name, value] of Object.entries(pendingSaves)) {
    clearTimeout(timers[name]); delete pendingSaves[name];
    try { fs.writeFileSync(path.join(S.DATA, name), JSON.stringify(value, null, 2), { mode: 0o600 }); } catch (e) { warnSave(name, e); }
  }
}
process.on('exit', flushSaves);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { flushSaves(); process.exit(0); });
const eco = () => S.settings.ecoMode !== false; // Modo ahorro: activado por defecto

module.exports = { S, eco, load, save };
