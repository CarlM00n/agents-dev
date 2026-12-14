'use strict';
// Valores por defecto de la oficina: estilos, puestos, equipos, columnas y distribución de salas.
// NO guarda ni carga nada del disco (eso lo hace state.js).

// ------------------------------------------------------------------- estilos
// Cada equipo puede tener su propio aspecto (personajes y muebles en la vista 3D).
const STYLE_OPTIONS = {
  hair: ['short', 'long', 'cap', 'bald'],
  accessory: ['none', 'glasses', 'headset', 'tie', 'beret'],
  desk: ['wood', 'white', 'dark'],
  monitor: ['single', 'dual', 'laptop'],
  floor: ['tiles', 'wood', 'carpet'],
  decor: ['plant', 'lamp', 'whiteboard', 'bookshelf', 'server', 'coffee', 'rug'],
};
const DEFAULT_STYLES = {
  qa: { hair: 'short', accessory: 'glasses', desk: 'white', monitor: 'dual', floor: 'tiles', decor: ['whiteboard', 'plant'] },
  auto: { hair: 'cap', accessory: 'headset', desk: 'dark', monitor: 'laptop', floor: 'carpet', decor: ['server', 'lamp'] },
  rep: { hair: 'long', accessory: 'none', desk: 'wood', monitor: 'single', floor: 'wood', decor: ['bookshelf', 'plant', 'rug'] },
  general: { hair: 'short', accessory: 'none', desk: 'wood', monitor: 'single', floor: 'tiles', decor: ['plant', 'coffee'] },
};
const styleFor = (teamId) => DEFAULT_STYLES[teamId] || DEFAULT_STYLES.general;
// Deja solo valores permitidos; lo que falte o esté mal se toma del valor por defecto.
function sanitizeStyle(st, fallback) {
  const out = {};
  for (const k of ['hair', 'accessory', 'desk', 'monitor', 'floor']) {
    out[k] = st && STYLE_OPTIONS[k].includes(st[k]) ? st[k] : fallback[k];
  }
  const d = st && Array.isArray(st.decor) ? st.decor : fallback.decor;
  out.decor = [...new Set(d.filter((x) => STYLE_OPTIONS.decor.includes(x)))].slice(0, 7);
  return out;
}
// -------------------------------------------------------------------- puestos
// Un "puesto" es el rol de trabajo de un agente (Desarrollador, QA, Scrum Master…).
// match: expresión regular contra el nombre y el tipo de subagente · team: sala donde se sienta
// (opcional) · accessory: accesorio que lleva en la vista 3D (opcional).
const LEAD_ROLE = { id: 'lead', name: 'Developer en Jefe', emoji: '👑', match: '\\b(lead\\s*dev\\w*|dev\\s*lead|developer\\s+en\\s+jefe|tech\\s*lead|chief)\\b', team: '', accessory: 'tie' };
const SEC_ROLE = { id: 'sec', name: 'Ciberseguridad', emoji: '🛡️', match: '\\b(cyber\\w*|ciber\\w*|security|seguridad|owasp|pentest\\w*|appsec)\\b', team: 'qa', accessory: 'headset' };
const UX_ROLE = { id: 'ux', name: 'Diseñador UX/UI', emoji: '🎨', match: '\\b(ux|ui|dise[nñ]ador\\w*|designer\\w*)\\b', team: 'auto', accessory: 'beret' };
const DEFAULT_ROLES = [
  LEAD_ROLE,
  SEC_ROLE,
  UX_ROLE,
  { id: 'dev', name: 'Desarrollador', emoji: '💻', match: '\\b(dev\\w*|develop\\w*|engineer\\w*|implement\\w*|backend|frontend|coder?)\\b', team: '', accessory: '' },
  { id: 'qa', name: 'QA / Tester', emoji: '🧪', match: '\\b(qa|test\\w*|quality)\\b', team: 'qa', accessory: 'glasses' },
  { id: 'scrum', name: 'Scrum Master', emoji: '📋', match: '\\b(scrum|agile|facilitat\\w*)\\b', team: '', accessory: 'tie' },
  { id: 'po', name: 'Product Owner', emoji: '🎯', match: '\\b(product|owner|po|backlog)\\b', team: '', accessory: 'tie' },
  { id: 'design', name: 'Diseñador', emoji: '🎨', match: '\\b(design\\w*|ux|ui)\\b', team: '', accessory: 'beret' },
  { id: 'devops', name: 'DevOps', emoji: '⚙️', match: '\\b(devops|deploy\\w*|infra\\w*|pipeline|ci)\\b', team: 'auto', accessory: 'headset' },
  { id: 'arch', name: 'Arquitecto', emoji: '🏗️', match: '\\b(architect\\w*|plan)\\b', team: '', accessory: '' },
  { id: 'analyst', name: 'Analista', emoji: '📊', match: '\\b(analy\\w*|research\\w*|explore)\\b', team: '', accessory: 'glasses' },
  { id: 'reviewer', name: 'Revisor', emoji: '🔍', match: '\\b(review\\w*|audit\\w*)\\b', team: '', accessory: 'glasses' },
  { id: 'writer', name: 'Documentador', emoji: '📝', match: '\\b(writer|docs?|document\\w*|report\\w*)\\b', team: 'rep', accessory: '' },
];
function sanitizeRoles(list) {
  const seen = new Set();
  return list.filter((r) => r && r.id && r.name && !seen.has(String(r.id)) && seen.add(String(r.id))).slice(0, 40).map((r) => ({
    id: String(r.id).slice(0, 30), name: String(r.name).slice(0, 40), emoji: String(r.emoji || '').slice(0, 4),
    match: String(r.match || ''), team: String(r.team || ''),
    accessory: STYLE_OPTIONS.accessory.includes(r.accessory) && r.accessory !== 'none' ? r.accessory : '',
  }));
}
// Completa lo que falte en configuraciones antiguas (estilos, puestos, asignaciones).
const withBreak = (teams) => (teams.some((t) => t.id === 'break') ? teams : [...teams, { ...BREAK_TEAM }]);
const normalizeConfig = (cfg) => ({
  ...cfg,
  teams: withBreak(cfg.teams.map((t) => ({ ...t, style: sanitizeStyle(t.style, styleFor(t.id)) }))),
  roles: Array.isArray(cfg.roles) ? sanitizeRoles(cfg.roles) : DEFAULT_ROLES,
  assignments: cfg.assignments && typeof cfg.assignments === 'object' && !Array.isArray(cfg.assignments) ? cfg.assignments : {},
  aliases: cfg.aliases && typeof cfg.aliases === 'object' && !Array.isArray(cfg.aliases) ? cfg.aliases : {},
});

// ---------------------------------------------------------------- defaults
// Sala de descanso: los agentes sin tareas pendientes se van ahí. Nunca se asigna por nombre ni por puesto.
const BREAK_TEAM = { id: 'break', name: 'Sala de descanso', color: '#f472b6', match: '', style: DEFAULT_STYLES.general };
const DEFAULT_CONFIG = {
  // Columnas del tablero (cámbialas a tu gusto en la pestaña Ajustes)
  columns: [
    { id: 'todo', name: 'Por hacer' },
    { id: 'doing', name: 'En curso' },
    { id: 'review', name: 'En revisión' },
    { id: 'done', name: 'Hecho' },
    { id: 'discarded', name: 'Descartados' },
  ],
  // Equipos. "match" es una expresión regular que se prueba contra el nombre,
  // la carpeta y el tipo de subagente. El primero que coincide gana.
  teams: [
    { id: 'qa', name: 'QA / Testing', color: '#4f9dff', match: '\\b(qa|test\\w*|playwright|cypress|selenium|e2e)\\b', style: DEFAULT_STYLES.qa },
    { id: 'auto', name: 'Automatización', color: '#f59e0b', match: '\\b(automat\\w*|pipeline|ci|script\\w*|robot)\\b', style: DEFAULT_STYLES.auto },
    { id: 'rep', name: 'Reportes', color: '#a855f7', match: '\\b(report\\w*|docs?|documenta\\w*)\\b', style: DEFAULT_STYLES.rep },
    { id: 'general', name: 'General', color: '#22c55e', match: '', style: DEFAULT_STYLES.general },
    BREAK_TEAM,
  ],
};
const DEFAULT_LAYOUT = {
  rooms: [
    { id: 'r-qa', team: 'qa', x: 1, y: 1, w: 6, h: 5 },
    { id: 'r-auto', team: 'auto', x: 9, y: 1, w: 6, h: 5 },
    { id: 'r-rep', team: 'rep', x: 1, y: 8, w: 6, h: 5 },
    { id: 'r-general', team: 'general', x: 9, y: 8, w: 6, h: 5 },
    { id: 'r-break', team: 'break', x: 16, y: 1, w: 8, h: 6 },
  ],
};

module.exports = { DEFAULT_CONFIG, DEFAULT_LAYOUT, LEAD_ROLE, SEC_ROLE, STYLE_OPTIONS, UX_ROLE, normalizeConfig, sanitizeRoles, sanitizeStyle, styleFor, withBreak };
