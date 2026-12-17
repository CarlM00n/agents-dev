'use strict';
// Carga el estado guardado al arrancar y aplica las migraciones de versiones anteriores.
// NO abre el servidor ni atiende peticiones.
const fs = require('fs');
const path = require('path');
const { refreshScript } = require('../lib/antigravity');
const copilotLib = require('../lib/copilot');
const { refreshCommands, seedTeam } = require('./agent-files');
const { sanitizeRegistry, saveRegistry } = require('./agents');
const { DEFAULT_CONFIG, DEFAULT_LAYOUT, LEAD_ROLE, SEC_ROLE, UX_ROLE, normalizeConfig } = require('./config');
const { markLost } = require('./parallel');
const { DEFAULT_SCHEDULE, sanitizeSchedule } = require('./meetings');
const { cleanContextBlocks, migrateProjectCtx } = require('./context');
const { S, load, save } = require('./state');
const { saveTasks } = require('./tasks');
const { DEFAULT_TEAM } = require('./team-base');
const { nid, slugify } = require('./utils');

// Prepara la carpeta de datos (permisos 0700/0600)
function prepareData() {
  fs.mkdirSync(S.DATA, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(S.DATA, 0o700); for (const n of fs.readdirSync(S.DATA)) { const f = path.join(S.DATA, n); const st = fs.lstatSync(f); if (st.isFile()) fs.chmodSync(f, 0o600); } } catch { /* mejor esfuerzo */ }
}

// Lo guardado antes de separar por proyecto no se sabe de qué carpeta era: se marca (null) y nunca se escribe en ninguna.
function markUnknownDirs() {
  if (S.settings.dirsMarked) return;
  for (const t of S.tasks) if (t.dir === undefined) t.dir = null;
  for (const i of S.ideas) if (i.dir === undefined) i.dir = null;
  if (S.tasks.length) save('tasks.json', S.tasks);
  if (S.ideas.length) save('ideas.json', S.ideas);
  migrateProjectCtx();
  S.settings.dirsMarked = true; save('settings.json', S.settings);
}

// Carga lo guardado en disco y aplica las migraciones de versiones anteriores
function loadState() {
  S.config = normalizeConfig(load('config.json', DEFAULT_CONFIG)); // migra configuraciones antiguas
  S.layout = load('layout.json', DEFAULT_LAYOUT);
  S.cards = load('cards.json', []);
  S.tasks = load('tasks.json', []);
  // tras reiniciar no hay instancias vivas: lo atado a una queda «En curso» y marcado (su SubagentStop, si llega, lo cierra)
  for (const t of S.tasks) if (t.status === 'doing' && t.inst && !t.lost) markLost(t);
  S.doneLog = load('donelog.json', []);
  S.registry = sanitizeRegistry(load('registry.json', []));
  S.ideas = load('ideas.json', []);
  S.flow = { findings: [], conts: [], reports: [], ...load('workflow.json', {}) };
  S.settings = { autopilot: false, migratedCards: false, breakRoomAdded: false, ...load('settings.json', {}) };
  if (!S.settings.leadAdded) { // v0.9: puesto «Developer en Jefe» (una vez, también en instalaciones anteriores)
    if (!S.config.roles.some((r) => r.id === 'lead')) { S.config.roles.unshift({ ...LEAD_ROLE }); save('config.json', S.config); }
    if (S.settings.teamSeeded && !process.env.OFFICE_NO_SEED) seedTeam('lead');
    S.settings.leadAdded = true; save('settings.json', S.settings);
  }
  if (!S.settings.secAdded) { // v0.10.2: puesto «Ciberseguridad» (una vez, también en instalaciones anteriores)
    if (!S.config.roles.some((r) => r.id === 'sec')) { S.config.roles.splice(Math.min(1, S.config.roles.length), 0, { ...SEC_ROLE }); save('config.json', S.config); }
    if (S.settings.teamSeeded && !process.env.OFFICE_NO_SEED) seedTeam('sec');
    S.settings.secAdded = true; save('settings.json', S.settings);
  }
  if (!S.settings.uxAdded) { // v0.10.8: puesto «Diseñador UX/UI» (una vez, también en equipos base ya instalados)
    if (!S.config.roles.some((r) => r.id === 'ux')) { S.config.roles.splice(Math.min(2, S.config.roles.length), 0, { ...UX_ROLE }); save('config.json', S.config); }
    if (S.settings.teamSeeded && !process.env.OFFICE_NO_SEED) seedTeam('ux');
    S.settings.uxAdded = true; save('settings.json', S.settings);
  }
  if (!S.settings.teamsAssigned) { // v0.9.1: cada agente base va a su propio equipo (solo si no tenía uno elegido)
    const home = Object.fromEntries(DEFAULT_TEAM.map((d) => [slugify(d.name), d.team]));
    for (const r of S.registry) if (r.kind === 'sub' && !r.team && home[r.slug]) r.team = home[r.slug];
    saveRegistry(); S.settings.teamsAssigned = true; save('settings.json', S.settings);
  }
  // Primer uso: NO se crea el equipo solo; la persona elige en la pantalla de bienvenida (POST /api/setup). Quien ya tenía agentes no ve la pregunta.
  if (!S.settings.teamSeeded && !process.env.OFFICE_NO_SEED && S.registry.length) { S.settings.teamSeeded = true; S.settings.setupMode = S.settings.setupMode || 'existing'; save('settings.json', S.settings); }
  // v0.13: paso 1 «¿Qué IA usas?» solo para primer uso. Quien ya tiene IA elegida, equipo, agentes, tareas o registro NO ve la pregunta: se marca sin cambiar su IA ni su equipo.
  if (!S.settings.providerChosen && (S.settings.provider !== undefined || S.settings.teamSeeded || S.registry.length || S.tasks.length || S.cards.length || S.ideas.length)) { S.settings.providerChosen = true; save('settings.json', S.settings); }
  if (!S.settings.breakRoomAdded) { // layouts guardados antes de la sala de descanso: se añade una vez, a la derecha
    if (!S.layout.rooms.some((r) => r.team === 'break')) {
      const right = Math.max(0, ...S.layout.rooms.map((r) => r.x + r.w)), top = Math.min(...S.layout.rooms.map((r) => r.y), 1);
      S.layout = { rooms: [...S.layout.rooms, { id: 'r-break', team: 'break', x: Math.min(52, right + 1), y: top, w: 8, h: 6 }] };
      save('layout.json', S.layout);
    }
    S.settings.breakRoomAdded = true; save('settings.json', S.settings);
  }
  if (!S.settings.migratedCards) { // las tarjetas manuales de versiones anteriores pasan a ser tareas sin asignar
    const colMap = { todo: 'todo', doing: 'doing', review: 'doing', done: 'done' };
    for (const c of S.cards.filter((x) => x.source === 'manual' && colMap[x.col])) {
      S.tasks.push({ id: nid('t'), key: '', title: String(c.title).slice(0, 160), status: colMap[c.col], source: 'user', createdAt: c.createdAt || Date.now(), updatedAt: c.updatedAt || Date.now(), delivered: false });
    }
    S.cards = S.cards.filter((x) => x.source !== 'manual'); S.settings.migratedCards = true;
    save('cards.json', S.cards); saveTasks(); save('settings.json', S.settings);
  }
  const mt = load('meetings.json', null);
  S.meetings = { schedule: (mt && sanitizeSchedule(mt.schedule)) || DEFAULT_SCHEDULE.map((x) => ({ ...x })), history: (mt && Array.isArray(mt.history) ? mt.history : []).slice(-100), active: (mt && mt.active) || null, due: (mt && Array.isArray(mt.due) ? mt.due : []), brief: (mt && mt.brief) || null };
  S.events = load('events.json', []);
  markUnknownDirs();
  refreshCommands();
  try { refreshScript(); } catch { /* enlace o sin permiso: se deja como está */ }
  try { copilotLib.refreshScript(); } catch { /* idem */ }
  cleanContextBlocks();
}

module.exports = { loadState, prepareData };
