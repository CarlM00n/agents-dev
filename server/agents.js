'use strict';
// Agentes activos y registro de agentes/subagentes: puestos, equipos, claves y búsqueda por puesto, y el registro de actividad.
// NO crea archivos en ~/.claude ni reparte tareas.
const { projDir, withDir } = require('./project');
const { S, save } = require('./state');
const { cleanList, nid, slugify } = require('./utils');

// ------------------------------------------------------------------ registro
// Agentes y subagentes que tú das de alta. Se ven en la oficina aunque no estén activos y,
// cuando Claude Code usa un subagente con ese nombre (agent_type), se unen automáticamente.
const regKey = (r) => (r.kind === 'sub' ? r.slug : r.name);
// Un registro y un agente activo son "el mismo" si se llaman igual (sin importar mayúsculas, espacios ni guiones).
// Primero se busca del mismo tipo; si no, de cualquier tipo: así, aunque alguien registre como «principal»
// a un agente que Claude usa como subagente, no aparece duplicado.
const regFor = (a) => {
  const k = assignKey(a).toLowerCase(), n = slugify(assignKey(a));
  return S.registry.find((r) => r.kind === (a.kind === 'sub' ? 'sub' : 'main') && regKey(r).toLowerCase() === k)
    || S.registry.find((r) => r.kind === (a.kind === 'sub' ? 'sub' : 'main') && slugify(regKey(r)) === n)
    || S.registry.find((r) => slugify(regKey(r)) === n) || null;
};
const saveRegistry = () => save('registry.json', S.registry);
function sanitizeRegistry(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((r) => r && r.name && (r.kind === 'main' || r.kind === 'sub')).slice(0, 80).map((r) => ({
    id: String(r.id || nid('g')), name: String(r.name).slice(0, 40), kind: r.kind, role: String(r.role || ''), team: String(r.team || ''),
    parent: String(r.parent || ''), slug: r.kind === 'sub' ? slugify(r.slug || r.name) : '', instructions: String(r.instructions || '').slice(0, 2000),
    duties: cleanList(r.duties, 20, 140), commands: cleanList(r.commands, 12, 140),
    createdAt: Number(r.createdAt) || Date.now(),
  }));
}
// Un agente "de mentira" (sin sesión activa) que representa a una entrada del registro
function placeholderOf(r) {
  const parent = r.parent && [...S.agents.values()].find((a) => a.kind === 'main' && a.name.toLowerCase() === r.parent.toLowerCase());
  return {
    id: 'reg:' + r.id, name: r.name, kind: r.kind, status: 'offline', tool: '', detail: '', task: '', cwd: '', parentId: parent ? parent.id : null,
    subagentType: r.kind === 'sub' ? r.slug : '', source: 'registro', createdAt: r.createdAt, lastSeen: r.createdAt, tools: 0, placeholder: true, regId: r.id,
  };
}
// Antigravity, Copilot y las sesiones de Codex solo se observan (nunca reciben tareas): no «ocupan» a un registrado con el mismo nombre.
const observedOnly = (a) => a.source === 'antigravity' || a.source === 'copilot'; // Codex recibe pendientes: no cuenta como solo observado
const isLiveFor = (r) => [...S.agents.values()].some((a) => !observedOnly(a) && slugify(assignKey(a)) === slugify(regKey(r)));
const resolveAgent = (id) => {
  const a = S.agents.get(id);
  if (a) return a;
  const r = String(id).startsWith('reg:') && S.registry.find((x) => 'reg:' + x.id === id);
  return r ? placeholderOf(r) : null;
};
const roleName = (id) => (S.config.roles.find((r) => r.id === id) || {}).name || '';

// ------------------------------------------------------------------ equipos
// Clave estable para recordar el puesto elegido a mano (los ids de agente cambian en cada sesión).
const assignKey = (a) => (a.kind === 'sub' ? a.subagentType || a.name : a.name);
function roleFor(a) {
  const exists = (id) => S.config.roles.some((r) => r.id === id);
  const fixed = S.config.assignments[assignKey(a)];
  if (fixed === '-') return ''; // «sin puesto» elegido a mano: no se adivina por el nombre
  if (fixed && exists(fixed)) return fixed;
  if (a.hintRole) {
    const want = String(a.hintRole).toLowerCase();
    const r = S.config.roles.find((x) => x.id.toLowerCase() === want || x.name.toLowerCase() === want);
    if (r) return r.id;
  }
  const hay = `${a.name} ${a.subagentType || ''}`;
  for (const r of S.config.roles) {
    if (!r.match) continue;
    try { if (new RegExp(r.match, 'i').test(hay)) return r.id; } catch { /* regex inválida: se ignora */ }
  }
  return '';
}
function teamFor(a) {
  const t = teamForRaw(a);
  return t === 'break' ? 'general' : t; // la sala de descanso no es un equipo de trabajo
}
function teamForRaw(a) {
  if (a.teamOverride) return a.teamOverride;
  const reg = regFor(a);
  if (reg && reg.team && S.config.teams.some((t) => t.id === reg.team)) return reg.team;
  if (a.hintTeam && S.config.teams.some((t) => t.id === a.hintTeam)) return a.hintTeam;
  const role = S.config.roles.find((r) => r.id === roleFor(a));
  if (role && role.team && S.config.teams.some((t) => t.id === role.team)) return role.team; // el puesto lo sienta en su sala
  const hay = `${a.name} ${a.cwd || ''} ${a.subagentType || ''}`;
  for (const t of S.config.teams) {
    if (!t.match) continue;
    try { if (new RegExp(t.match, 'i').test(hay)) return t.id; } catch { /* regex inválida: se ignora */ }
  }
  const fallback = S.config.teams.find((t) => t.id === 'general') || S.config.teams[S.config.teams.length - 1];
  return fallback ? fallback.id : 'general';
}

// ------------------------------------------------------------------ agentes
function upsertAgent(id, init = {}) {
  let a = S.agents.get(id);
  if (!a) {
    a = {
      id, name: 'agente', kind: 'main', status: 'idle', tool: '', detail: '', task: '', cwd: '',
      parentId: null, subagentType: '', source: 'api', createdAt: Date.now(), lastSeen: Date.now(),
      tools: 0, cardId: null,
    };
    S.agents.set(id, a);
  }
  for (const [k, v] of Object.entries(init)) if (v !== undefined && v !== '') a[k] = v;
  a.lastSeen = Date.now();
  return a;
}
const subsOf = (mainId) => [...S.agents.values()].filter((a) => a.parentId === mainId);

function log(a, type, tool, detail, full) {
  S.events.push({ t: Date.now(), agentId: a.id, agent: a.name, key: assignKey(a), team: teamFor(a), role: roleFor(a), type, tool: tool || '', detail: detail || '', full: full || '', ...withDir(projDir(a.cwd)) });
  if (S.events.length > 1500) S.events = S.events.slice(-1000);
  save('events.json', S.events);
}
const roleOfKey = (k) => {
  const key = String(k || '').toLowerCase();
  if (!key) return '';
  const r = S.registry.find((x) => regKey(x).toLowerCase() === key || slugify(regKey(x)) === slugify(key));
  if (r) return roleOfEntry(r);
  const a = [...S.agents.values()].find((x) => assignKey(x).toLowerCase() === key);
  return a ? roleFor(a) : '';
};
const entryByRole = (role) => S.registry.find((r) => roleOfEntry(r) === role) || null;
// Quién corrige: el puesto de desarrollo de correcciones (dev-fixer) y, si no hay, el Developer en Jefe
const fixerKey = () => { const r = pickByRole('dev') || pickByRole('lead'); return r ? regKey(r) : ''; };

// ------------------------------------------------------------ Product Owner e ideas
const roleOfEntry = (r) => { const v = S.config.assignments[regKey(r)] || r.role; return v === '-' ? '' : v; };
const keyExists = (key) => {
  const k = String(key || '').toLowerCase(), sl = slugify(key);
  return S.registry.some((r) => regKey(r).toLowerCase() === k || slugify(regKey(r)) === sl) || [...S.agents.values()].some((a) => assignKey(a).toLowerCase() === k || slugify(assignKey(a)) === sl);
};
function pickByRole(role) { // el del puesto con menos pendientes abiertos
  const open = (r) => S.tasks.filter((t) => t.status !== 'done' && t.key === regKey(r)).length;
  return S.registry.filter((r) => roleOfEntry(r) === role).sort((a, b) => open(a) - open(b))[0] || null;
}
const poEntry = () => S.registry.find((r) => r.kind === 'sub' && roleOfEntry(r) === 'po') || S.registry.find((r) => roleOfEntry(r) === 'po') || null;
const squadEntries = () => { const po = poEntry(); return S.registry.filter((r) => r.kind === 'sub' && r !== po); };
// "qa-tester", "QA" o el nombre → clave de un agente registrado o activo; si no se reconoce, queda sin asignar
function resolveAssignee(token) {
  const t = String(token || '').trim().toLowerCase();
  if (!t) return '';
  const r = S.registry.find((x) => regKey(x).toLowerCase() === t || x.name.toLowerCase() === t || slugify(x.name) === t)
    || S.registry.find((x) => (roleOfEntry(x) || '').toLowerCase() === t || roleName(roleOfEntry(x)).toLowerCase() === t);
  if (r) return regKey(r);
  const live = [...S.agents.values()].find((a) => assignKey(a).toLowerCase() === t);
  return live ? assignKey(live) : '';
}

module.exports = { assignKey, entryByRole, fixerKey, isLiveFor, keyExists, log, pickByRole, placeholderOf, poEntry, regFor, regKey, resolveAgent, resolveAssignee, roleFor, roleName, roleOfEntry, roleOfKey, sanitizeRegistry, saveRegistry, squadEntries, subsOf, teamFor, upsertAgent };
