'use strict';
// Agent Office — interfaz. Sin librerías ni compilación: abre y funciona.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let S = { agents: [], cards: [], layout: { rooms: [] }, config: { teams: [], columns: [] } };
let editMode = false, selAgent = null, selRoom = null, firstState = true;
let dragRoom = null, pan = null, cfgDirty = false;
const anim = {}; // posición animada de cada agente (persiste entre actualizaciones)

const api = async (method, url, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  if (!r) return { ok: false, error: '' }; // sin conexión con Agent Office: los avisos explican qué hacer
  return r.json().catch(() => ({}));
};
// Nombre de la IA elegida para los textos («tu IA» si aún no hay ninguna)
const iaWord = () => ({ codex: 'Codex', both: 'Claude Code o Codex', none: 'tu IA' })[(S.settings || {}).provider] || 'Claude Code';
// ¿Usa Gemini o Copilot (experimentales, solo observan)? ¿Y SOLO ellas (sin Claude Code ni Codex)? Entonces nada se entrega a ninguna IA.
const gmOn = () => !!(S.settings || {}).gemini;
const cplOn = () => !!(S.settings || {}).copilot;
const obsList = () => [gmOn() && 'Gemini', cplOn() && 'Copilot'].filter(Boolean);
const obsOnly = () => obsList().length > 0 && S.settings.provider === 'none';
const obsName = () => obsList().join(' y ') || 'tu IA'; // «Gemini», «Copilot» o «Gemini y Copilot»
const obsV = (uno, varios) => (obsList().length > 1 ? varios : uno); // «recibe» / «reciben»
const obsOpenNote = () => (cplOn() ? '<br><small class="mut">Si acabas de conectar Copilot, cierra VS Code del todo y ábrelo otra vez.</small>' : '');
const obsOpenText = () => (gmOn() && cplOn() ? 'Abre Gemini (Antigravity) o Copilot' : cplOn() ? 'Abre Copilot en VS Code' : 'Abre Gemini (Antigravity)');
// Mensaje de error claro para la persona: «No se pudo X. Qué hacer: …» (el detalle del servidor, si es corto, va entre paréntesis)
const failText = (what, r, fix) => {
  const d = r && r.error ? String(r.error).trim() : '';
  return 'No se pudo ' + what + '.' + (d && d.length < 160 ? ' (' + d + ')' : '') + ' Qué hacer: ' + (fix || 'inténtalo otra vez; si sigue igual, recarga la página.');
};

const STATUS = {
  working: ['Trabajando', '#34d399'], thinking: ['Pensando', '#60a5fa'], waiting: ['Te necesita', '#fbbf24'],
  idle: ['En espera', '#94a3b8'], done: ['Terminó', '#a78bfa'], offline: ['Desconectado', '#64748b'],
};
const roleOf = (a) => (S.config.roles || []).find((r) => r.id === a.role) || null;
const teamOf = (id) => S.config.teams.find((t) => t.id === id) || { id, name: id, color: '#94a3b8' };
const safeHex = (h) => (/^#[0-9a-f]{6}$/i.test(h || '') ? h : '#94a3b8');
const teamColor = (id) => safeHex(teamOf(id).color);
const rgb = (h) => { const n = parseInt(safeHex(h).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const hexA = (h, a) => { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})`; };
const shade = (h, f) => { const [r, g, b] = rgb(h); return `rgb(${clamp(r * f | 0, 0, 255)},${clamp(g * f | 0, 0, 255)},${clamp(b * f | 0, 0, 255)})`; };

// ============================================================ canvas isométrico
const cv = $('#cv'), ctx = cv.getContext('2d');
const TW = 64, TH = 32;
let W = 800, H = 600;
const cam = { x: 400, y: 80, z: 1 };

function resize() {
  const r = $('#stage').getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  W = Math.max(100, r.width); H = Math.max(100, r.height);
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (window.AO && window.AO.view3d) window.AO.view3d.resize(W, H);
}
// cuadrícula (gx, gy, altura en px) -> pantalla, y al revés
const P = (gx, gy, gz = 0) => ({ x: cam.x + (gx - gy) * TW / 2 * cam.z, y: cam.y + (gx + gy) * TH / 2 * cam.z - gz * cam.z });
const G = (sx, sy) => {
  const u = (sx - cam.x) / cam.z / (TW / 2), v = (sy - cam.y) / cam.z / (TH / 2);
  return { x: (u + v) / 2, y: (v - u) / 2 };
};

function fit() {
  const rooms = S.layout.rooms;
  if (!rooms.length) return;
  const save = { ...cam }; cam.x = 0; cam.y = 0; cam.z = 1;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const r of rooms) for (const [gx, gy, gz] of [[r.x, r.y, 60], [r.x + r.w, r.y, 0], [r.x + r.w, r.y + r.h, 0], [r.x, r.y + r.h, 0]]) {
    const p = P(gx, gy, gz); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  Object.assign(cam, save);
  cam.z = clamp(Math.min(W / (x1 - x0 + 120), H / (y1 - y0 + 120)), 0.35, 1.8);
  cam.x = W / 2 - (x0 + x1) / 2 * cam.z;
  cam.y = H / 2 - (y0 + y1) / 2 * cam.z;
}

// ---- etiqueta visible de la IA: «agent-office(copilot)». SOLO se usa al MOSTRAR: nunca cambia name, alias, claves, data-* ni lo que se guarda.
// Solo los agentes principales con IA conocida la llevan; subagentes, registro, api y demo salen sin paréntesis (nunca vacío ni inventado).
const IA_NAME = { claude: 'Claude', copilot: 'Copilot', codex: 'Codex', gemini: 'Gemini' };
const IA_SRC = { 'claude-code': 'claude', claude: 'claude', copilot: 'copilot', codex: 'codex', antigravity: 'gemini', gemini: 'gemini' };
const iaOf = (a) => (a && a.kind === 'main' && !a.placeholder ? IA_SRC[a.source] || '' : '');
const CLONE_RE = / Clon( \d+)?$/;
const baseName = (a, name) => (a.clone ? String(name).replace(CLONE_RE, '') : String(name));
let iaNumFor = null, iaNumN = -1; // numeración «#2»: mismo nombre y misma IA (se recalcula si cambia la lista)
function iaNum(a) {
  if (!iaOf(a) || a.clone) return 0;
  if (iaNumFor !== S.agents || iaNumN !== S.agents.length) {
    iaNumFor = S.agents; iaNumN = S.agents.length;
    const g = new Map(), out = new Map();
    for (const x of S.agents) { if (!iaOf(x) || x.clone) continue; const k = iaOf(x) + '|' + String(x.alias || x.name).toLowerCase(); (g.get(k) || g.set(k, []).get(k)).push(x); }
    for (const l of g.values()) if (l.length > 1) l.sort((p, q) => (p.createdAt || 0) - (q.createdAt || 0) || String(p.id).localeCompare(String(q.id))).forEach((x, i) => out.set(x.id, i + 1));
    iaNum.map = out;
  }
  const n = iaNum.map && iaNum.map.get(a.id);
  return n > 1 ? n : 0;
}
// partes: base (sin Clon), tag «(copilot)» + « #2», sufijo de copia
function visParts(a, name) {
  const n = String(name == null ? a.alias || a.name : name), ia = iaOf(a);
  const sfx = a.clone ? (n.match(CLONE_RE) || [' Clon'])[0] : '';
  const num = iaNum(a);
  return { base: baseName(a, n), ia, sfx, tag: ia ? '(' + ia + ')' + (num ? ' #' + num : '') : '', spoken: ia ? IA_NAME[ia] + (num ? ' ' + num : '') : '' };
}
function visName(a, o = {}) { const v = visParts(a, o.name); return v.base + v.tag + (o.noClone ? '' : v.sfx); }
// HTML: texto visible con paréntesis (no depende del color) + etiqueta accesible «agent-office, Copilot» + nombre completo en el tooltip
function visHtml(a, o = {}) {
  const v = visParts(a, o.name);
  if (!v.ia) return esc(v.base + (o.noClone ? '' : v.sfx));
  const full = v.base + v.tag + (o.noClone ? '' : v.sfx);
  return `<span class="vn" role="img" aria-label="${esc(v.base + ', ' + v.spoken)}" title="${esc(full)}">${esc(v.base)}<span class="vn-ia">${esc(v.tag)}</span>${o.noClone ? '' : esc(v.sfx)}</span>`;
}
// Por clave (reuniones, dueños): el principal con esa clave, mejor el de Claude (el único al que se le pueden asignar tareas)
function visByKey(key, kind) {
  const k = String(key || '').toLowerCase();
  const same = kind === 'sub' ? [] : S.agents.filter((x) => x.kind === 'main' && !x.clone && taskKey(x).toLowerCase() === k);
  const a = same.find((x) => !watchOnly(x) && iaOf(x)) || same[0];
  return a ? visHtml(a) : esc(key);
}

// ---- copias en paralelo: el servidor ya manda el nombre con « Clon»; aquí solo se conserva al recortar y se marca con ⧉
// Al recortar (2D y 3D) se conserva el paréntesis de la IA y el sufijo de copia; solo se acorta el nombre
function shortName(a, max = 18) {
  const v = visParts(a);
  if (!v.ia) {
    if (!a.clone) return v.base.slice(0, max);
    return '⧉ ' + v.base.slice(0, Math.max(4, max - v.sfx.length)) + v.sfx;
  }
  const room = max + 8 - v.tag.length - v.sfx.length;
  return (a.clone ? '⧉ ' : '') + (v.base.length > room ? v.base.slice(0, Math.max(3, room - 1)) + '…' : v.base) + v.tag + v.sfx;
}

// ---- dibujo básico
function poly(pts, fill, stroke, lw = 1) {
  ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
}
function rrect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
// `avoid` (lista): si la etiqueta choca con otra ya puesta, baja un escalón para que no se solapen (solo mueve el dibujo)
function pill(text, cx, cy, bg, fg, size, avoid) {
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + size * 0.9, h = size * 1.55;
  if (avoid) {
    for (let n = 0; n < 6 && avoid.some((r) => cx - w / 2 < r.x1 && cx + w / 2 > r.x0 && cy - h / 2 < r.y1 && cy + h / 2 > r.y0); n++) cy += h * 0.9;
    avoid.push({ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 });
  }
  rrect(cx - w / 2, cy - h / 2, w, h, h / 2); ctx.fillStyle = bg; ctx.fill();
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, cx, cy + 0.5);
}
function box(gx, gy, w, d, h, top, left, right) {
  const a = P(gx, gy, h), b = P(gx + w, gy, h), c = P(gx + w, gy + d, h), dd = P(gx, gy + d, h);
  const c0 = P(gx, gy + d, 0), c1 = P(gx + w, gy + d, 0), c2 = P(gx + w, gy, 0);
  poly([dd, c, c1, c0], left); poly([b, c, c1, c2], right); poly([a, b, c, dd], top);
}

// ---- salas, escritorios y agentes
// Orden: primero por equipo (sala) y dentro por puesto, tal como están en Ajustes
const teamIdx = (id) => { const i = S.config.teams.findIndex((t) => t.id === id); return i < 0 ? 998 : id === 'break' ? 999 : i; };
const roleIdx = (a) => { const i = (S.config.roles || []).findIndex((r) => r.id === a.role); return i < 0 ? 998 : i; };
const byRoleAge = (p, q) => roleIdx(p) - roleIdx(q) || p.createdAt - q.createdAt;
// agentes principales por puesto y, justo debajo de cada uno, sus subagentes
function orderGroup(list) {
  const mains = list.filter((a) => a.kind === 'main' || !list.some((p) => p.id === a.parentId)).sort(byRoleAge);
  const out = [], seen = new Set();
  for (const m of mains) {
    out.push(m); seen.add(m.id);
    list.filter((a) => a.parentId === m.id && !seen.has(a.id)).sort(byRoleAge).forEach((s) => { out.push(s); seen.add(s.id); });
  }
  return out;
}
const breakRoom = () => S.layout.rooms.find((r) => r.team === 'break');
const roomTeamOf = (a) => (a.onBreak && breakRoom() ? 'break' : a.team);
const roomDepth = (r) => r.x + r.y + (r.w + r.h) / 2;
function roomSlots(r) {
  if (r.team === 'break') return []; // la sala de descanso no tiene escritorios
  const cols = Math.max(1, Math.floor((r.w - 1) / 2)), rows = Math.max(1, Math.floor((r.h - 1) / 2)), out = [];
  for (let i = 0; i < cols * rows; i++) out.push({ dx: r.x + 1.2 + (i % cols) * 2, dy: r.y + 1 + Math.floor(i / cols) * 2, agent: null });
  return out;
}

function layoutAgents() {
  const rooms = S.layout.rooms;
  if (!rooms.length) return;
  const byRoom = new Map(rooms.map((r) => [r.id, []]));
  for (const a of S.agents) {
    const want = a.onBreak ? 'break' : a.team;
    const r = rooms.find((x) => x.team === want) || rooms.find((x) => x.team === a.team && a.team !== 'break') || rooms.find((x) => x.team === 'general') || rooms.find((x) => x.team !== 'break') || rooms[0];
    a._room = r; a._break = r.team === 'break'; byRoom.get(r.id).push(a);
  }
  for (const r of rooms) {
    const ordered = orderGroup(byRoom.get(r.id));
    r._slots = roomSlots(r);
    if (r.team === 'break') { // actividades: sofá, café en la barra, charla en parejas, lectura y baile; rotan cada ~18 s
      const P_ = Math.PI;
      const spots = [
        { x: 0.75, y: 2.0, mood: 'sit', face: P_ / 2 }, { x: 0.75, y: 3.3, mood: 'sitread', face: P_ / 2 },
        { x: 3.4, y: 1.05, mood: 'coffee', face: P_ }, { x: 4.6, y: 1.05, mood: 'coffee', face: P_ }, { x: 5.8, y: 1.05, mood: 'coffee', face: P_ },
        { x: 3.1, y: 4.9, mood: 'chat', face: P_ / 2 }, { x: 4.0, y: 4.9, mood: 'chat', face: -P_ / 2 },
        { x: 5.6, y: 4.9, mood: 'chat', face: P_ / 2 }, { x: 6.5, y: 4.9, mood: 'chat', face: -P_ / 2 },
        { x: 1.4, y: 4.9, mood: 'read', face: 0.8 },
      ];
      for (let i = 0; spots.length < Math.max(ordered.length, 18); i++) spots.push({ x: 3.4 + (i % 4) * 1.0, y: 2.0 + Math.floor(i / 4 % 2) * 1.0 + Math.floor(i / 8) * 0.25, mood: 'dance', face: i % 2 ? 0.6 : -0.6 });
      const mix = spots.map((_, i) => spots[(i * 7) % spots.length]); // intercala actividades para que haya variedad
      const n7 = spots.length % 7 === 0 ? 5 : 7; if (n7 === 5) for (let i = 0; i < spots.length; i++) mix[i] = spots[(i * 5) % spots.length];
      spots.splice(0, spots.length, ...mix);
      const shift = (Math.floor(Date.now() / 18000) * 5) % spots.length; // todos se mueven a la vez, sin pisarse
      ordered.forEach((a, i) => {
        const s = spots[(i + shift) % spots.length]; a._tx = r.x + Math.min(s.x, r.w - 0.6); a._ty = r.y + Math.min(s.y, r.h - 0.6); a._mood = s.mood; a._face = s.face;
      });
      continue;
    }
    ordered.forEach((a, i) => {
      const s = r._slots[i % r._slots.length], lap = Math.floor(i / r._slots.length);
      if (!lap) s.agent = a;
      a._tx = s.dx + 0.55 + lap * 0.45; a._ty = s.dy + 1.15 + lap * 0.2;
    });
  }
}

function drawRoom(r) {
  const col = teamColor(r.team), h = 46;
  const A = P(r.x, r.y), B = P(r.x + r.w, r.y), C = P(r.x + r.w, r.y + r.h), D = P(r.x, r.y + r.h);
  const up = (p) => ({ x: p.x, y: p.y - h * cam.z });
  poly([A, B, C, D], hexA(col, 0.14), hexA(col, 0.75), 1.5);
  ctx.strokeStyle = hexA(col, 0.12); ctx.lineWidth = 1;
  for (let i = 1; i < r.w; i++) { const a = P(r.x + i, r.y), b = P(r.x + i, r.y + r.h); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  for (let i = 1; i < r.h; i++) { const a = P(r.x, r.y + i), b = P(r.x + r.w, r.y + i); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  poly([A, B, up(B), up(A)], hexA(col, 0.3), hexA(col, 0.85));
  poly([A, D, up(D), up(A)], hexA(col, 0.2), hexA(col, 0.85));
  if (r.team === 'break') { // confeti, sofá y bola de disco (versión simple en 2D)
    const bo = [P(r.x + r.w - 1.2, r.y + 2.2), P(r.x + r.w - 0.7, r.y + 2.2), P(r.x + r.w - 0.7, r.y + 3.6), P(r.x + r.w - 1.2, r.y + 3.6)];
    poly(bo, '#111827', '#f472b6'); { const q = P(r.x + r.w - 0.45, r.y + 2.9); ctx.fillStyle = '#c68863'; ctx.beginPath(); ctx.arc(q.x, q.y - 14 * cam.z, 5 * cam.z, 0, 7); ctx.fill(); ctx.fillStyle = '#7c3aed'; ctx.fillRect(q.x - 5 * cam.z, q.y - 9 * cam.z, 10 * cam.z, 10 * cam.z); }
    const sofa = [P(r.x + 0.3, r.y + 1.4), P(r.x + 1.0, r.y + 1.4), P(r.x + 1.0, r.y + 4.0), P(r.x + 0.3, r.y + 4.0)];
    poly(sofa, '#7c3aed', '#4c1d95');
    const cols = ['#f472b6', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa'];
    for (let i = 0; i < 26; i++) { const q = P(r.x + 2.2 + ((i * 37) % 100) / 100 * (r.w - 2.8), r.y + 0.6 + ((i * 53) % 100) / 100 * (r.h - 1.2)); ctx.fillStyle = cols[i % 5]; ctx.beginPath(); ctx.arc(q.x, q.y, 2.2 * cam.z, 0, 7); ctx.fill(); }
    const d = P(r.x + r.w / 2 + 1, r.y + 0.3, h * 0.8); ctx.fillStyle = '#e5e7eb'; ctx.beginPath(); ctx.arc(d.x, d.y, 6 * cam.z, 0, 7); ctx.fill();
  }
  const lab = P(r.x + r.w / 2, r.y, h * 0.55);
  pill(teamOf(r.team).name, lab.x, lab.y, 'rgba(8,12,22,.85)', '#fff', 11 * cam.z);
  if (editMode) {
    const sel = r.id === selRoom;
    ctx.setLineDash([6, 5]); poly([A, B, C, D], null, sel ? '#ffffff' : 'rgba(255,255,255,.35)', sel ? 2.5 : 1.2); ctx.setLineDash([]);
    if (sel) for (const p of [A, B, C, D]) { ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); }
  }
}

function drawDesk(s) {
  const a = s.agent, busy = a && (a.status === 'working' || a.status === 'thinking');
  box(s.dx, s.dy, 1.1, 0.7, 15, '#8b6b4a', '#5f4630', '#734f35');
  const m = (gx, gz) => P(s.dx + gx, s.dy + 0.18, gz);
  poly([m(0.2, 15), m(0.9, 15), m(0.9, 33), m(0.2, 33)], busy ? '#7ee7c0' : '#1f2937', '#0b0f19');
  if (busy) { ctx.fillStyle = 'rgba(8,40,30,.55)'; for (let i = 0; i < 3; i++) { const p = m(0.28, 29 - i * 5), q = m(0.28 + 0.5 - i * 0.12, 29 - i * 5); ctx.fillRect(p.x, p.y, q.x - p.x, 1.6 * cam.z); } }
}

function bubbleFor(a) {
  switch (a.status) {
    case 'working': return (a.tool ? a.tool + (a.detail ? ' · ' + a.detail : '') : a.detail || 'trabajando…').slice(0, 30);
    case 'thinking': return '💭 pensando…';
    case 'waiting': return '❗ ' + (a.detail || 'te necesita').slice(0, 26);
    case 'done': return '✓ listo';
    case 'idle': return a._break ? ({ sit: '☕', coffee: '☕', chat: '💬', read: '📖', sitread: '📖' }[a._mood] || '🎶') : a.kind === 'main' ? '💤' : '';
    default: return '';
  }
}

let labels = [], namePills = [];
function drawAgent(a, t) {
  const p = P(a._x, a._y), s = (a.kind === 'sub' ? 0.78 : 1) * cam.z;
  const col = a.status === 'offline' ? '#64748b' : teamColor(a.team);
  const bob = a.status === 'working' ? Math.sin(t * 12 + a._phase) * 1.5 * cam.z
    : a._walking ? Math.abs(Math.sin(t * 10 + a._phase)) * 3 * cam.z
    : a.status === 'idle' || a.status === 'offline' || a.status === 'done' ? 0 : Math.sin(t * 3 + a._phase) * 0.8 * cam.z;
  const y = p.y - bob;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 9 * s, 4.5 * s, 0, 0, 7); ctx.fill();
  if (a.clone) { ctx.setLineDash([3, 3]); ctx.strokeStyle = '#e6ebf5'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(p.x, p.y, 11 * s, 5.5 * s, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  if (a.id === selAgent) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(p.x, p.y, 13 * s, 6.5 * s, 0, 0, 7); ctx.stroke(); }
  ctx.fillStyle = shade(col, 0.7); rrect(p.x - 5 * s, y - 8 * s, 4 * s, 8 * s, 2 * s); ctx.fill(); rrect(p.x + 1 * s, y - 8 * s, 4 * s, 8 * s, 2 * s); ctx.fill();
  ctx.fillStyle = col; rrect(p.x - 7 * s, y - 24 * s, 14 * s, 18 * s, 5 * s); ctx.fill();
  ctx.fillStyle = '#f1c9a5'; ctx.beginPath(); ctx.arc(p.x, y - 30 * s, 6.5 * s, 0, 7); ctx.fill();
  ctx.fillStyle = shade(col, 0.55); ctx.beginPath(); ctx.arc(p.x, y - 31 * s, 6.8 * s, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#1f2937'; ctx.fillRect(p.x - 3 * s, y - 29.5 * s, 1.6 * s, 1.6 * s); ctx.fillRect(p.x + 1.4 * s, y - 29.5 * s, 1.6 * s, 1.6 * s);
  // las etiquetas se dibujan al final de todo, para que ningún escritorio las tape
  labels.push(() => {
    pill((roleOf(a) && roleOf(a).emoji ? roleOf(a).emoji + ' ' : '') + shortName(a), p.x, p.y + 11 * cam.z, 'rgba(10,14,25,.82)', '#e6ebf5', 10 * cam.z, namePills);
    const txt = bubbleFor(a);
    if (txt) { const [, c] = STATUS[a.status] || STATUS.idle; pill(txt, p.x, y - 46 * s, 'rgba(255,255,255,.95)', shade(c, 0.45), 10.5 * cam.z); }
  });
}

function render(t) {
  ctx.clearRect(0, 0, W, H);
  labels = []; namePills = [];
  const rooms = [...S.layout.rooms].sort((p, q) => roomDepth(p) - roomDepth(q));
  for (const r of rooms) {
    drawRoom(r);
    const items = (r._slots || []).map((s) => ({ d: s.dx + s.dy + 0.5, f: () => drawDesk(s) }));
    for (const a of S.agents) if (a._room === r && a._x !== undefined) items.push({ d: a._x + a._y, f: () => drawAgent(a, t) });
    items.sort((p, q) => p.d - q.d).forEach((i) => i.f());
  }
  // línea punteada de cada subagente hacia su agente principal
  ctx.save(); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
  for (const a of S.agents) {
    const par = a.parentId && S.agents.find((x) => x.id === a.parentId);
    if (!par || a._x === undefined || par._x === undefined) continue;
    const p = P(a._x, a._y, 28), q = P(par._x, par._y, 28);
    ctx.strokeStyle = hexA(teamColor(a.team), 0.8); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  ctx.restore();
  labels.forEach((f) => f());
}

function update(dt) {
  layoutAgents();
  for (const a of S.agents) {
    if (!a._room) continue;
    const an = anim[a.id] || (anim[a.id] = { x: a._room.x + a._room.w / 2, y: a._room.y + a._room.h + 0.7, phase: Math.random() * 6 });
    const dx = a._tx - an.x, dy = a._ty - an.y, d = Math.hypot(dx, dy);
    if (d > 0.05) { const st = Math.min(d, 3.2 * dt); an.x += dx / d * st; an.y += dy / d * st; a._walking = true; } else { an.x = a._tx; an.y = a._ty; a._walking = false; }
    a._x = an.x; a._y = an.y; a._phase = an.phase;
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  update(dt);
  if (use3d()) { try { AO.view3d.render(now / 1000); } catch (e) { console.error('Vista 3D falló, vuelvo a 2D:', e); AO.view3d = null; setView('2d'); } }
  else render(now / 1000);
  requestAnimationFrame(frame);
}

// ---- ratón / táctil
const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function pickAgent(sx, sy) {
  let best = null;
  for (const a of S.agents) {
    if (a._x === undefined) continue;
    const p = P(a._x, a._y), s = (a.kind === 'sub' ? 0.78 : 1) * cam.z;
    if (Math.abs(sx - p.x) < 14 * s && sy > p.y - 44 * s && sy < p.y + 8 * s && (!best || a._x + a._y > best._x + best._y)) best = a;
  }
  return best;
}
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  const [sx, sy] = pos(e), g = G(sx, sy);
  if (editMode) {
    const hit = [...S.layout.rooms].sort((p, q) => roomDepth(q) - roomDepth(p)).find((r) => g.x >= r.x && g.x <= r.x + r.w && g.y >= r.y && g.y <= r.y + r.h);
    selRoom = hit ? hit.id : null; renderEditor();
    if (hit) { dragRoom = { id: hit.id, ox: g.x - hit.x, oy: g.y - hit.y, moved: false }; return; }
  } else {
    const a = pickAgent(sx, sy);
    selAgent = a ? a.id : null; renderAgents(true);
    if (a) return;
  }
  pan = { sx, sy, cx: cam.x, cy: cam.y };
});
cv.addEventListener('pointermove', (e) => {
  const [sx, sy] = pos(e);
  if (dragRoom) {
    const g = G(sx, sy), r = S.layout.rooms.find((x) => x.id === dragRoom.id);
    if (r) {
      const nx = Math.max(0, Math.round(g.x - dragRoom.ox)), ny = Math.max(0, Math.round(g.y - dragRoom.oy));
      if (nx !== r.x || ny !== r.y) { r.x = nx; r.y = ny; dragRoom.moved = true; }
    }
  } else if (pan) { cam.x = pan.cx + (sx - pan.sx); cam.y = pan.cy + (sy - pan.sy); }
});
const endDrag = () => { if (dragRoom && dragRoom.moved) saveLayout(); dragRoom = null; pan = null; };
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [sx, sy] = pos(e), g = G(sx, sy);
  cam.z = clamp(cam.z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.3, 3);
  const q = P(g.x, g.y); cam.x += sx - q.x; cam.y += sy - q.y;
}, { passive: false });
cv.addEventListener('dblclick', fit);
window.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'c' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) fitView(); });

// ============================================================ paneles
let saveT;
function saveLayout() {
  clearTimeout(saveT);
  saveT = setTimeout(() => api('PUT', '/api/layout', { rooms: S.layout.rooms.map(({ id, team, x, y, w, h }) => ({ id, team, x, y, w, h })) }), 150);
}

// ---- estilo del equipo (personajes y muebles de la vista 3D)
const STYLE_LABELS = {
  hair: ['Pelo', { short: 'Corto', long: 'Largo', cap: 'Gorra', bald: 'Sin pelo' }],
  accessory: ['Accesorio', { none: 'Ninguno', glasses: 'Gafas', headset: 'Auricular', tie: 'Corbata', beret: 'Boina' }],
  desk: ['Escritorio', { wood: 'Madera', white: 'Blanco', dark: 'Oscuro' }],
  monitor: ['Monitor', { single: 'Uno', dual: 'Dos', laptop: 'Portátil' }],
  floor: ['Suelo', { tiles: 'Baldosas', wood: 'Madera', carpet: 'Alfombra' }],
};
const DECOR_LABELS = { plant: '🪴 Planta', lamp: '💡 Lámpara', whiteboard: '🗒️ Pizarra', bookshelf: '📚 Librería', server: '🖥️ Servidor', coffee: '☕ Café', rug: '🟫 Alfombra' };
function styleEditorHtml(r) {
  const t = teamOf(r.team), st = t.style || {}, so = S.styleOptions || {};
  const sel = (k) => `<label>${STYLE_LABELS[k][0]}</label><select data-style="${k}">${(so[k] || []).map((v) => `<option value="${esc(v)}" ${st[k] === v ? 'selected' : ''}>${esc(STYLE_LABELS[k][1][v] || v)}</option>`).join('')}</select>`;
  const decor = (so.decor || []).map((v) => `<label class="chk"><input type="checkbox" data-decor="${esc(v)}" ${(st.decor || []).includes(v) ? 'checked' : ''}> ${esc(DECOR_LABELS[v] || v)}</label>`).join('');
  return `<div class="styleBox"><b>Estilo del equipo «${esc(t.name)}»</b> <span class="mut">(se ve en 3D)</span>
    <div class="stylegrid">${['hair', 'accessory', 'desk', 'monitor', 'floor'].map(sel).join('')}</div>
    <div class="decor">${decor}</div></div>`;
}
function bindStyleEditor(box_, r) {
  const save = (mutate) => {
    const teams = S.config.teams.map((t) => (t.id === r.team ? { ...t, style: mutate({ ...(t.style || {}), decor: [...((t.style || {}).decor || [])] }) } : t));
    api('PUT', '/api/config', { teams, columns: S.config.columns });
  };
  box_.querySelectorAll('[data-style]').forEach((el) => { el.onchange = () => save((st) => ({ ...st, [el.dataset.style]: el.value })); });
  box_.querySelectorAll('[data-decor]').forEach((el) => {
    el.onchange = () => save((st) => ({ ...st, decor: el.checked ? [...new Set([...st.decor, el.dataset.decor])] : st.decor.filter((x) => x !== el.dataset.decor) }));
  });
}

function renderEditor() {
  const box_ = $('#editor'); box_.hidden = !editMode;
  if (!editMode) return;
  const cur = () => S.layout.rooms.find((x) => x.id === selRoom);
  const r = cur();
  const opts = S.config.teams.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  box_.innerHTML = `<div class="row"><b>Editor de oficina</b><button id="addRoom">+ Añadir sala</button></div>` + (r
    ? `<div class="row">Equipo <select id="rTeam">${opts}</select></div>
       <div class="row">Ancho <input id="rW" type="number" min="3" max="20" value="${r.w}"> Alto <input id="rH" type="number" min="3" max="20" value="${r.h}"> <button id="rDel">Eliminar sala</button></div>`
    : '<p class="mut">Haz clic en una sala del mapa para editarla. Arrástrala para moverla.</p>') + (r && r.team !== 'break' ? styleEditorHtml(r) : r ? '<p class="mut small">🎉 La sala de descanso ya trae su decoración (sofá, barra, pista de baile y DJ). Solo puedes moverla y cambiar su tamaño.</p>' : '');
  if (r) {
    if (r.team !== 'break') bindStyleEditor(box_, r);
    $('#rTeam').value = r.team;
    $('#rTeam').onchange = (e) => { cur().team = e.target.value; saveLayout(); };
    $('#rW').onchange = (e) => { cur().w = clamp(+e.target.value || 6, 3, 20); saveLayout(); };
    $('#rH').onchange = (e) => { cur().h = clamp(+e.target.value || 5, 3, 20); saveLayout(); };
    $('#rDel').onclick = () => { S.layout.rooms = S.layout.rooms.filter((x) => x.id !== selRoom); selRoom = null; saveLayout(); renderEditor(); };
  }
  $('#addRoom').onclick = () => {
    const rooms = S.layout.rooms, used = new Set(rooms.map((x) => x.team));
    const team = (S.config.teams.find((t) => !used.has(t.id)) || S.config.teams[0] || { id: 'general' }).id;
    const id = 'r-' + Math.random().toString(36).slice(2, 7);
    rooms.push({ id, team, x: rooms.length ? Math.max(...rooms.map((x) => x.x + x.w)) + 1 : 1, y: 1, w: 6, h: 5 });
    selRoom = id; saveLayout(); renderEditor();
  };
}

// Puestos que deben tener UNA sola persona (QA y Desarrollador pueden ser varios)
const UNIQUE_ROLES = ['po', 'scrum', 'lead', 'writer', 'sec'];
const holders = (role, exceptId) => { const seen = new Map(); for (const a of S.agents) if (a.role === role && a.id !== exceptId && !seen.has(taskKey(a).toLowerCase())) seen.set(taskKey(a).toLowerCase(), a); return [...seen.values()]; };
function renderDups() {
  const box = $('#dupBox'); if (!box) return;
  const out = [];
  const nofile = ['codex', 'none'].includes(S.settings && S.settings.provider) ? [] : (S.registry || []).filter((r) => r.kind === 'sub' && r.inClaude === false); // con Codex solo, «inClaude» no aplica
  if (nofile.length) out.push(`<div class="dup"><b>⚠ ${nofile.length} agente(s) registrado(s) aún no existen en ${esc(iaWord())}</b><div class="mut small">Sin su archivo, tu IA no puede usarlos por su nombre y pone a un agente genérico a hacer su trabajo. Créalos y <b>reinicia tu sesión</b> (en Claude Code, o escribe /agents) para que los vea: ${nofile.map((r) => esc(r.name)).join(', ')}.</div><button data-mkall="1">📁 Crear todos en mi IA</button></div>`);
  for (const role of UNIQUE_ROLES) {
    const hs = holders(role); if (hs.length < 2) continue;
    const rl = (S.config.roles || []).find((r) => r.id === role);
    out.push(`<div class="dup"><b>⚠ Hay ${hs.length} con el puesto «${esc(rl ? rl.name : role)}», y debería haber uno solo.</b><div class="mut small">Elige cuál se queda; los demás quedan sin puesto (no se borran, puedes quitarlos del registro).</div>${hs.map((a) => `<button data-keep="${esc(a.id)}" data-role="${esc(role)}">Dejar a «${esc(visName(a))}»</button>`).join('')}</div>`);
  }
  box.innerHTML = out.join('');
}
$('#dupBox').addEventListener('click', async (e) => {
  if (e.target.dataset && e.target.dataset.mkall) { $('#btnExportAll').click(); return; }
  const id = e.target.dataset && e.target.dataset.keep; if (!id) return;
  for (const a of holders(e.target.dataset.role, id)) await api('PATCH', '/api/agents/' + encodeURIComponent(a.id), { role: '' });
});
let agentsKey = '';
function renderAgents(force) {
  const key = JSON.stringify([obsOnly(), S.agents.map((a) => [a.id, a.name, a.alias, visName(a), a.status, a.tool, a.detail, a.team, a.kind, a.parentId, a.result, a.tools, a.role, a.placeholder, a.onBreak]), selAgent, S.config.teams, S.config.roles, (S.registry || []).map((r) => r.inClaude)]);
  if (!force && key === agentsKey) return;
  // si estás escribiendo en la ficha (nombre, etc.), no se redibuja la lista para no perder lo escrito ni el foco
  if (!force && document.activeElement && document.activeElement.closest && document.activeElement.closest('#agentList') && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
  agentsKey = key;
  renderDups();
  const list = $('#agentList');
  if (document.activeElement && document.activeElement.id === 'newTask') refocusNew = true; // al reinsertar la ficha se pierde el foco
  detailLi.remove();
  if (!S.agents.length) {
    const ia = iaWord();
    list.innerHTML = obsOnly() ? `<li class="empty"><b>Aún no hay agentes. Con ${esc(obsName())} (experimental, solo observa):</b><ol><li><b>Conéct${obsList().length > 1 ? 'alas' : 'alo'}</b> en Ajustes → Tu IA.</li><li><b>${obsOpenText()}</b> en la carpeta de tu proyecto.${obsOpenNote()}</li><li><b>Pide algo que use una herramienta</b> y mira aquí cómo trabaja.</li></ol><button id="emptyDemo" class="primary">▶ Ver demo</button> <span class="mut small">Son agentes de mentira, solo para ver cómo se ve.</span></li>` : `<li class="empty"><b>Aún no hay agentes. Para empezar:</b><ol><li><b>Elige tu equipo.</b> Pulsa <b>＋ Agente o subagente</b>, o en Ajustes agrega el equipo base.</li><li><b>Abre ${ia}</b> en la carpeta de tu proyecto.</li><li><b>Escribe algo</b> en su chat y mira aquí cómo trabajan.</li></ol><button id="emptyDemo" class="primary">▶ Ver demo</button> <span class="mut small">Son agentes de mentira, solo para ver cómo se ve.</span></li>`;
    return;
  }
  // agrupados por sala (la sala de descanso al final); dentro, por puesto y con los subagentes bajo su agente
  const groups = new Map();
  for (const a of S.agents) { const k = roomTeamOf(a); (groups.get(k) || groups.set(k, []).get(k)).push(a); }
  const ordered = [...groups.keys()].sort((p, q) => teamIdx(p) - teamIdx(q)).flatMap((k) => [{ header: k, n: groups.get(k).length }, ...orderGroup(groups.get(k))]);
  list.innerHTML = ordered.map((a) => {
    if (a.header) { const t = teamOf(a.header); return `<li class="grp" style="border-color:${esc(safeHex(t.color))}">${a.header === 'break' ? '🎉 ' : ''}${esc(t.name)} <span>${a.n}</span></li>`; }
    const [stLabel, color] = STATUS[a.status] || STATUS.idle, t = teamOf(a.team);
    const label = a.placeholder ? 'En espera' : stLabel;
    const sel = a.id === selAgent;
    const extra = sel ? `<div class="row inl"><label>Nombre <input type="text" data-alias="${esc(a.id)}" value="${esc(a.alias || '')}" maxlength="24" placeholder="Ej.: Bob" title="Nombre de pila: solo cambia cómo lo ves"></label>
      <label>Equipo <select data-team="${esc(a.id)}">${S.config.teams.filter((x) => x.id !== 'break').map((x) => `<option value="${esc(x.id)}" ${x.id === a.team ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>Puesto <select data-role="${esc(a.id)}"><option value="">(sin puesto)</option>${(S.config.roles || []).map((x) => `<option value="${esc(x.id)}" ${x.id === a.role ? 'selected' : ''}>${esc((x.emoji ? x.emoji + ' ' : '') + x.name)}</option>`).join('')}</select></label></div>
      <small title="${esc(a.cwd || '')}">${a.tools} acciones · origen: ${esc(a.source)}${a.subagentType ? ' · tipo: ' + esc(a.subagentType) : ''}</small>
      ${a.result ? `<small>📝 ${esc(a.result)}</small>` : ''}` : '';
    return `<li class="agent ${sel ? 'sel' : ''}${a.clone ? ' clone' : ''}" data-id="${esc(a.id)}"><span class="dot" style="background:${color}"></span><div>
      <b>${visHtml(a)}${a.alias ? `<small class="real"> (${esc(a.name)})</small>` : ''}<span class="tag" style="background:${esc(safeHex(t.color))}">${esc(t.name)}</span>${a.kind === 'sub' ? '<span class="sub-badge">subagente</span>' : ''}${a.clone ? '<span class="clone-badge" title="Copia que trabaja en paralelo con el original">⧉ copia</span>' : ''}${a.source === 'codex' ? '<span class="cx-badge" title="Este agente viene de Codex (ChatGPT)" aria-label="Agente de Codex">Codex</span>' : ''}${a.source === 'copilot' ? '<span class="cx-badge cp-badge" title="Este agente viene de GitHub Copilot (experimental, solo se observa)" aria-label="Agente de Copilot">Copilot</span>' : ''}${a.placeholder ? '<span class="sub-badge reg">registrado</span>' : ''}</b>
      ${roleOf(a) ? `<small class="role">${esc((roleOf(a).emoji ? roleOf(a).emoji + ' ' : '') + roleOf(a).name)}</small>` : ''}
      <small>${a.onBreak ? '🎉 En la sala de descanso' : label}${a.tool ? ' · ' + esc(a.tool) : ''}${a.detail ? ' · ' + esc(a.detail) : ''}</small>
      ${a.task ? `<small>📌 ${esc(a.task)}</small>` : ''}${extra}</div></li>`;
  }).join('');
  renderDetail(true);
}

// Con dos instancias del mismo subagente, qué pendiente hace cada una (y cuál quedó sin aviso de fin)
function instNote(t, a) {
  if (t.status !== 'doing') return '';
  if (t.lost) return ` <small class="lost-tag">⚠ ${t.unsure ? 'revísala' : 'sin aviso de fin'}</small>`;
  const w = t.inst && S.agents.find((x) => x.id === t.inst);
  if (!w || !(w.clone || a.clone)) return '';
  return ` <small class="mut">· ${w.id === a.id ? 'la hace este' : 'la hace «' + esc(w.alias || w.name) + '»'}</small>`;
}

// ---- ficha del agente: qué hace ahora, checklist de pendientes y actividad reciente
const detailLi = document.createElement('li');
detailLi.className = 'detail'; detailLi.hidden = true;
const taskKey = (a) => (a.kind === 'sub' ? a.subagentType || a.name : a.name);
// Antigravity, Codex y Copilot solo se observan: Agent Office no puede entregarles pendientes
const watchOnly = (a) => a.source === 'antigravity' || a.source === 'copilot'; // Codex recibe pendientes como Claude
const hhmmss = (t) => new Date(t).toLocaleTimeString('es', { hour12: false });
const ago = (t) => { const d = Math.max(0, (Date.now() - t) / 1000); return d < 60 ? 'hace ' + Math.round(d) + ' s' : d < 3600 ? 'hace ' + Math.round(d / 60) + ' min' : d < 86400 ? 'hace ' + Math.round(d / 3600) + ' h' : new Date(t).toLocaleDateString('es'); };
// Qué hizo cada agente, dicho en palabras (y con el detalle completo: ruta, comando…)
const TOOL_VERB = {
  Edit: ['✏️', 'Editó un archivo'], MultiEdit: ['✏️', 'Editó un archivo (varios cambios)'], Write: ['📝', 'Escribió un archivo'], NotebookEdit: ['📓', 'Editó un cuaderno'],
  Read: ['📖', 'Leyó un archivo'], Bash: ['⌨️', 'Ejecutó un comando'], Grep: ['🔎', 'Buscó texto en el código'], Glob: ['🔎', 'Buscó archivos'],
  WebSearch: ['🌐', 'Buscó en la web'], WebFetch: ['🌐', 'Abrió una página web'], TodoWrite: ['☑️', 'Actualizó su lista de tareas'],
};
const TYPE_VERB = { prompt: ['💬', 'Recibió tu mensaje'], spawn: ['🧩', 'Lanzó un subagente'], done: ['✅', 'Terminó'], result: ['📝', 'Entregó su resultado'], waiting: ['⏳', 'Te pidió atención'], session: ['🚪', 'Inició sesión'] };
const FILE_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'Read', 'NotebookEdit']);
function describeEvent(e) {
  const [icon, verb] = e.type === 'tool' ? (TOOL_VERB[e.tool] || ['🛠', 'Usó ' + (e.tool || 'una herramienta')]) : (TYPE_VERB[e.type] || ['•', e.type]);
  return { icon, verb };
}
function targetHtml(e) {
  const t = e.full || e.detail || '';
  if (!t) return '<span class="mut">—</span>';
  if (e.type === 'tool' && FILE_TOOLS.has(e.tool) && /[\\/]/.test(t)) {
    const i = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'));
    return `<b>${esc(t.slice(i + 1))}</b> <span class="dir">${esc(t.slice(0, i) || '/')}</span>`;
  }
  if (e.tool === 'Bash') return `<code>${esc(t)}</code>`;
  return esc(t);
}
const EVENT_GROUPS = { all: 'Todo', files: 'Archivos', cmd: 'Comandos', search: 'Búsquedas', msg: 'Mensajes y avisos', agents: 'Subagentes y tareas' };
function eventGroup(e) {
  if (e.type === 'tool') return FILE_TOOLS.has(e.tool) && e.tool !== 'Read' ? 'files' : e.tool === 'Read' ? 'files' : e.tool === 'Bash' ? 'cmd' : ['Grep', 'Glob', 'WebSearch', 'WebFetch'].includes(e.tool) ? 'search' : e.tool === 'TodoWrite' ? 'agents' : 'all';
  return e.type === 'spawn' || e.type === 'done' || e.type === 'result' ? 'agents' : 'msg';
}
// Tabla de actividad. `who` añade la columna del agente (vista ampliada de toda la oficina).
function activityTable(list, who) {
  if (!list.length) return '<div class="mut">Sin actividad registrada.</div>';
  const rows = list.map((e) => {
    const d = describeEvent(e), rl = (S.config.roles || []).find((r) => r.id === e.role);
    return `<tr><td class="at">${hhmmss(e.t)}<small>${ago(e.t)}</small></td>${who ? `<td class="aw">${esc(e.agent)}${rl ? `<small>${esc((rl.emoji ? rl.emoji + ' ' : '') + rl.name)}</small>` : ''}</td>` : ''}<td class="av"><span class="ai">${d.icon}</span> ${esc(d.verb)}</td><td class="ad">${targetHtml(e)}</td></tr>`;
  }).join('');
  return `<div class="acts"><table class="acttbl ${who ? 'withwho' : ''}"><thead><tr><th>Hora</th>${who ? '<th>Quién</th>' : ''}<th>Qué hizo</th><th>Detalle</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
let activity = { id: null, events: [], key: '' }, actBusy = false, detailKey = '', refocusNew = false;
async function loadActivity(a) {
  const k = [a.id, a.tools, a.status, a.tool, a.detail].join('|');
  if (activity.id === a.id && activity.key === k) return;
  if (actBusy) return;
  actBusy = true;
  try {
    const r = await api('GET', `/api/agents/${encodeURIComponent(a.id)}/activity?limit=12`);
    activity = { id: a.id, events: Array.isArray(r.events) ? r.events : [], key: k };
  } finally { actBusy = false; }
  renderDetail();
}
function renderDetail(force) {
  const a = S.agents.find((x) => x.id === selAgent);
  const li = a && [...$('#agentList').children].find((x) => x.dataset && x.dataset.id === a.id);
  if (!a || !li) { detailLi.hidden = true; detailLi.remove(); return; }
  if (detailLi.previousElementSibling !== li) li.after(detailLi);
  detailLi.hidden = false;
  const k = taskKey(a);
  const mine = watchOnly(a) ? [] : (S.tasks || []).filter((t) => t.key === k); // un agente que solo se observa no puede recibir pendientes: no se le muestran los de otro con la misma clave
  const key = JSON.stringify([a.id, a.name, visName(a), a.clone, a.status, a.tool, a.detail, a.task, a.result, a.regId, a.placeholder, mine, activity.id === a.id ? activity.events.length + ':' + (activity.events[0] || {}).t : '']);
  if (!force && key === detailKey) { loadActivity(a); return; }
  detailKey = key;
  const draft = detailLi.querySelector('#newTask') ? detailLi.querySelector('#newTask').value : '';
  const keepFocus = refocusNew || (document.activeElement && document.activeElement.id === 'newTask');
  refocusNew = false;
  const order = { doing: 0, review: 1, todo: 2, done: 3 };
  const rows = [...mine].sort((p, q) => order[p.status] - order[q.status] || p.createdAt - q.createdAt).map((t) => `
    <div class="tk ${t.status}"><input type="checkbox" data-tdone="${esc(t.id)}" ${t.status === 'done' ? 'checked' : ''} title="Marcar hecho / pendiente">
      <span class="tt">${esc(t.title)}${instNote(t, a)}</span>
      <button class="chip st-${t.status}" data-tcycle="${esc(t.id)}" title="Cambiar estado">${t.status === 'doing' ? 'en curso' : t.status === 'review' ? 'en revisión' : t.status === 'done' ? 'hecho' : 'por hacer'}</button>
      <span class="src" title="${t.source === 'claude' ? 'Lista de tareas de Claude' : 'Asignada por ti'}">${t.source === 'claude' ? '🤖' : '👤'}</span>
      <button class="x" data-tdel="${esc(t.id)}" title="Borrar" aria-label="Borrar">×</button></div>`).join('');
  const open = mine.filter((t) => t.status !== 'done').length;
  const acts = activity.id === a.id ? activity.events : [];
  const [label] = STATUS[a.status] || STATUS.idle;
  detailLi.innerHTML = `
    ${iaOf(a) ? `<div class="dwho"><b>${visHtml(a)}</b> <small class="mut">· chat de ${esc(IA_NAME[iaOf(a)])}${a.source === 'copilot' ? ' (experimental, solo se observa)' : ''}</small></div>` : ''}
    ${a.clone ? '<div class="clone-info">⧉ <b>Es una copia (Clon).</b> Trabaja en paralelo con el original y comparte sus pendientes.</div>' : ''}
    <div class="dnow"><b>Ahora:</b> ${a.placeholder ? 'Registrado, sin sesión activa <small class="mut">(' + (obsOnly() ? esc(obsName()) + ' no ' + obsV('usa', 'usan') + ' a este ayudante; Claude Code sí podrá si lo conectas' : 'aparecerá activo cuando Claude lo use') + ')</small>' : esc(label)}${a.tool ? ' · ' + esc(a.tool) : ''}${a.detail ? ' · ' + esc(a.detail) : ''}${a.task ? `<br><small>📌 ${esc(a.task)}</small>` : ''}${a.result ? `<br><small>📝 ${esc(a.result)}</small>` : ''}</div>
    <div class="dh"><b>Pendientes</b> <span class="mut">(${open} abiertos)</span></div>
    <div class="tks">${rows || '<div class="mut">' + (watchOnly(a) ? 'Sin pendientes: este agente solo se observa.' : 'Sin pendientes todavía.') + '</div>'}</div>
    ${watchOnly(a) ? `<small class="mut">Agent Office solo observa a este agente de ${a.source === 'codex' ? 'Codex' : a.source === 'copilot' ? 'Copilot' : 'Antigravity'}: no puede entregarle pendientes.</small>` : `<form id="taskForm" class="row"><input id="newTask" placeholder="Nuevo pendiente para ${esc(a.alias || a.name)}…" maxlength="160" autocomplete="off"><button type="submit">Añadir</button></form>
    <small class="mut">${obsOnly() ? 'Con ' + esc(obsName()) + ' Agent Office solo observa: el pendiente queda anotado y no se entrega solo.' : a.kind === 'sub' ? 'Un subagente no recibe tus mensajes: copia el prompt para pedírselo a Claude.' : 'Le llega cuando envíes tu siguiente mensaje en su sesión.'}</small>`}
    <div class="dbar"><button id="actBig" title="Ver todo lo que ha hecho, en una tabla">🕘 Historial${acts.length ? ' (' + acts.length + ')' : ''}</button><button id="copyPrompt" title="Copia los pendientes abiertos para pegarlos en el chat de ${obsOnly() ? 'tu IA' : 'Claude Code'}">📋 Copiar como prompt</button></div>
    <div class="dacts">${a.regId ? `${a.kind === 'sub' ? `<button data-reg="export" title="Crea el archivo para que ${obsOnly() ? 'Claude Code o Codex conozcan' : 'Claude Code conozca'} a este subagente">📁 Crear en mi IA</button><button data-reg="usage">📋 ${obsOnly() ? 'Frase para pedirlo' : 'Cómo pedírselo a Claude'}</button>` : ''}<button data-reg="profile" title="Edita lo que debe hacer, sus instrucciones y las frases para pedírselo">⚙ Editar perfil y actividades</button><button data-reg="del">🗑 Quitar del registro</button>` : (a.kind === 'main' || (a.subagentType && a.subagentType !== 'general-purpose') ? '<button data-reg="save" title="Lo guarda para que siga en la lista aunque no esté activo">⭐ Guardar en mi registro</button>' : '')}</div>`;
  const inp = detailLi.querySelector('#newTask'); if (inp) inp.value = draft;
  if (inp && keepFocus) { inp.focus(); inp.setSelectionRange(draft.length, draft.length); }
  loadActivity(a);
}
function toast(msg) {
  const el = detailLi.querySelector('#copyPrompt'); if (!el) return;
  const old = el.textContent; el.textContent = msg; setTimeout(() => { el.textContent = old; }, 1600);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* iframe sin permiso: plan B */ }
  const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* nada */ }
  ta.remove(); return ok;
}
detailLi.addEventListener('click', async (e) => {
  e.stopPropagation();
  const t = e.target, id = t.dataset && (t.dataset.tcycle || t.dataset.tdel);
  if (t.dataset && t.dataset.tcycle) {
    const cur = (S.tasks || []).find((x) => x.id === id); if (!cur) return;
    api('PATCH', '/api/tasks/' + encodeURIComponent(id), { status: { todo: 'doing', doing: 'done', done: 'todo' }[cur.status] });
  } else if (t.dataset && t.dataset.tdel) api('DELETE', '/api/tasks/' + encodeURIComponent(id));
  else if (t.id === 'actBig') window.ExtraUI.openActivity(selAgent);
  else if (t.dataset && t.dataset.reg) window.ExtraUI.regAction(t.dataset.reg, selAgent);
  else if (t.id === 'copyPrompt') {
    const r = await api('GET', `/api/agents/${encodeURIComponent(selAgent)}/prompt`);
    if (!r.prompt) return toast('Nada que copiar');
    toast((await copyText(r.prompt)) ? '✔ Copiado' : 'No se pudo copiar');
  }
});
detailLi.addEventListener('change', (e) => {
  const id = e.target.dataset && e.target.dataset.tdone;
  if (id) api('PATCH', '/api/tasks/' + encodeURIComponent(id), { status: e.target.checked ? 'done' : 'todo' });
});
detailLi.addEventListener('submit', async (e) => {
  e.preventDefault();
  const inp = detailLi.querySelector('#newTask'), title = inp.value.trim();
  if (!title || !selAgent) return;
  inp.value = '';
  await api('POST', '/api/tasks', { agent: selAgent, title });
});
$('#agentList').addEventListener('click', (e) => {
  if (e.target.closest('#emptyDemo')) { api('POST', '/api/demo'); return; }
  if (e.target.closest('select, input, textarea, label, button') || e.target.closest('.detail')) return;
  const li = e.target.closest('.agent'); if (!li) return;
  selAgent = selAgent === li.dataset.id ? null : li.dataset.id; renderAgents(true);
});
$('#agentList').addEventListener('change', (e) => {
  const id = e.target.dataset && e.target.dataset.team;
  if (id) api('PATCH', '/api/agents/' + encodeURIComponent(id), { team: e.target.value });
  const aid = e.target.dataset && e.target.dataset.alias;
  if (aid) api('PATCH', '/api/agents/' + encodeURIComponent(aid), { alias: e.target.value });
  const rid = e.target.dataset && e.target.dataset.role;
  if (rid) {
    const nv = e.target.value, others = UNIQUE_ROLES.includes(nv) ? holders(nv, rid) : [];
    if (!others.length) { api('PATCH', '/api/agents/' + encodeURIComponent(rid), { role: nv }); return; }
    const rl = (S.config.roles || []).find((r) => r.id === nv), nm = rl ? rl.name : nv;
    window.ExtraUI.openModal(`<h2>Ya hay un ${esc(nm)}</h2><p>Ese puesto debe tener una sola persona, y hoy lo tiene <b>${others.map((a) => esc(visName(a))).join(', ')}</b>.</p><div class="row"><button class="primary" id="roleSwap">Sí, que sea este y los demás queden sin puesto</button><button id="okClose">Cancelar</button></div>`);
    $('#okClose').onclick = () => { window.ExtraUI.closeModal(); renderAgents(true); };
    $('#roleSwap').onclick = async () => { window.ExtraUI.closeModal(); for (const a of others) await api('PATCH', '/api/agents/' + encodeURIComponent(a.id), { role: '' }); await api('PATCH', '/api/agents/' + encodeURIComponent(rid), { role: nv }); };
  }
});

// ---- tarjetas antiguas (historial automático de prompts y tareas); el tablero principal está en ui-board.js
let boardKey = '';
function renderBoard(force) {
  const key = JSON.stringify([S.cards, S.config.columns]);
  if (!force && key === boardKey) return;
  boardKey = key;
  const cols = S.config.columns;
  $('#board').innerHTML = cols.map((c) => {
    const list = S.cards.filter((k) => k.col === c.id).sort((p, q) => q.updatedAt - p.updatedAt);
    return `<div class="col" data-col="${esc(c.id)}"><h4>${esc(c.name)} <span>${list.length}</span></h4>${list.map((k) =>
      `<div class="card" draggable="true" data-id="${esc(k.id)}" title="${esc(k.note || '')}">${esc(k.title)}<small>${k.agentName ? '🤖 ' + esc(k.agentName) : '📝 manual'}</small><button class="x" data-del="${esc(k.id)}" title="Borrar" aria-label="Borrar">×</button></div>`).join('')}</div>`;
  }).join('');
}
const board = $('#board');
board.addEventListener('dragstart', (e) => { const c = e.target.closest('.card'); if (c) e.dataTransfer.setData('text/plain', c.dataset.id); });
board.addEventListener('dragover', (e) => { const c = e.target.closest('.col'); if (c) { e.preventDefault(); c.classList.add('over'); } });
board.addEventListener('dragleave', (e) => { const c = e.target.closest('.col'); if (c) c.classList.remove('over'); });
board.addEventListener('drop', (e) => {
  const c = e.target.closest('.col'); if (!c) return;
  e.preventDefault(); c.classList.remove('over');
  const id = e.dataTransfer.getData('text/plain');
  if (id) api('PATCH', '/api/cards/' + encodeURIComponent(id), { col: c.dataset.col });
});
board.addEventListener('click', (e) => { const id = e.target.dataset && e.target.dataset.del; if (id) api('DELETE', '/api/cards/' + encodeURIComponent(id)); });

// ---- resumen rápido (antes "Standup"): se muestra dentro de Reuniones
async function loadStandup() {
  const r = await fetch('/api/standup?format=md&hours=' + $('#sHours').value);
  $('#sOut').textContent = await r.text();
}

// ---- ajustes
function fillConfig() { $('#cfgText').value = JSON.stringify({ teams: S.config.teams, columns: S.config.columns }, null, 2); cfgDirty = false; }
$('#cfgText').addEventListener('input', () => { cfgDirty = true; $('#cfgMsg').textContent = ''; });
$('#cfgSeed').onclick = () => { if (confirm('¿Agregar el equipo base para programar? No se repiten los agentes que ya existen.')) window.ExtraUI.chooseSetup('dev'); };
$('#cfgSave').onclick = async () => {
  let obj;
  try { obj = JSON.parse($('#cfgText').value); } catch (e) { $('#cfgMsg').textContent = 'No se pudo guardar: el texto de los ajustes tiene un error de escritura (' + e.message + '). Qué hacer: corrige la coma, llave o comilla que falta, o recarga la página para volver a lo guardado.'; return; }
  const r = await api('PUT', '/api/config', obj);
  $('#cfgMsg').textContent = r.ok ? '✅ Guardado' : failText('guardar los ajustes', r, 'revisa el texto y vuelve a pulsar «Guardar ajustes».');
  if (r.ok) cfgDirty = false;
};

// ---- pestañas y botones
for (const b of document.querySelectorAll('#tabs button')) {
  b.onkeydown = (e) => { // flechas izquierda/derecha (y Inicio/Fin) mueven entre pestañas
    const all = [...document.querySelectorAll('#tabs button')], i = all.indexOf(b);
    const to = e.key === 'ArrowRight' ? all[(i + 1) % all.length] : e.key === 'ArrowLeft' ? all[(i + all.length - 1) % all.length] : e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : null;
    if (to) { e.preventDefault(); to.focus(); to.click(); }
  };
  b.onclick = () => {
    document.querySelectorAll('#tabs button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b ? 'true' : 'false'); x.tabIndex = x === b ? 0 : -1; });
    for (const s of document.querySelectorAll('aside section')) s.hidden = s.id !== 'tab-' + b.dataset.tab;
    $('#side').classList.toggle('wide', ['board', 'meetings', 'reports'].includes(b.dataset.tab));
    if (b.dataset.tab === 'reports') window.ExtraUI.renderReports(true);
    if (b.dataset.tab === 'board') { renderBoard(true); window.ExtraUI.renderTasks(true); }
    if (b.dataset.tab === 'meetings') window.ExtraUI.openMeetings();
  };
}
$('#btnEdit').onclick = () => {
  editMode = !editMode; $('#btnEdit').classList.toggle('on', editMode); selRoom = null; renderEditor(); setHint();
};
$('#btnDemo').onclick = () => api('POST', '/api/demo');
$('#btnDemoClear').onclick = () => api('POST', '/api/demo/clear');
$('#btnClear').onclick = () => api('POST', '/api/agents/clear');
$('#btnFit').onclick = () => fitView();

function setHint() {
  const nav = use3d() ? 'Arrastra = girar · clic derecho = mover · rueda = zoom' : 'Arrastra el fondo = mover · rueda = zoom';
  $('#hint').textContent = editMode
    ? 'Modo edición: arrastra las salas para moverlas · ' + (use3d() ? 'arrastra fuera de una sala para girar' : 'rueda = zoom')
    : S.agents.length ? nav + ' · doble clic = centrar · clic en un agente para ver detalles'
    : 'Sin agentes todavía. Mira los 3 pasos del panel, o pulsa ▶ Demo.';
}

// ---- vista 2D / 3D y panel lateral plegable
let view = '3d';
try { view = localStorage.getItem('ao-view') || '3d'; } catch { /* sin almacenamiento: se usa 3D */ }
const use3d = () => view === '3d' && !!(window.AO && window.AO.view3d);
function applyView() {
  const on = use3d();
  const pending = view === '3d' && !AO.view3d && !AO.view3dError; // esperando a que cargue Three.js
  cv.style.display = on || pending ? 'none' : 'block';
  $('#cv3').style.display = on ? 'block' : 'none';
  $('#btnView').textContent = on ? '🗺️ Ver en 2D' : '🧊 Ver en 3D';
  if (on) AO.view3d.resize(W, H);
  setHint();
}
function setView(v) {
  view = v;
  try { localStorage.setItem('ao-view', v); } catch { /* da igual */ }
  applyView();
}
function fitView() { if (use3d()) AO.view3d.fit(); else fit(); }
$('#btnView').onclick = () => setView(view === '3d' ? '2d' : '3d');
window.addEventListener('ao-3d-ready', applyView);
window.addEventListener('ao-3d-failed', () => { $('#hint').textContent = 'No se pudo iniciar WebGL: se muestra la vista 2D.'; applyView(); });

const collapseSide = (on) => { document.body.classList.toggle('noside', on); $('#btnSide').classList.toggle('on', !on); };
let sideManual = false, sideLow = window.innerHeight < 520; // sideManual: el usuario tocó ☰ Panel; se respeta hasta que el alto cambie de categoría
$('#btnSide').onclick = () => { sideManual = true; collapseSide(!document.body.classList.contains('noside')); };
window.addEventListener('resize', () => { const low = window.innerHeight < 520; if (low === sideLow) return; sideLow = low; sideManual = false; collapseSide(low); });
collapseSide(sideLow); // solo en el panel inferior bajo de VS Code empieza plegado (en uno lateral angosto el panel va debajo de la oficina)

// Puente para view3d.js
window.AO = {
  get S() { return S; },
  get editMode() { return editMode; },
  get selAgent() { return selAgent; },
  get selRoom() { return selRoom; },
  view3d: null, view3dError: '', dragging: false,
  STATUS, teamColor, teamOf, roleOf, roomSlots, bubbleFor, shortName,
  selectAgent(id) { selAgent = id; renderAgents(true); },
  selectRoom(id) { selRoom = id; renderEditor(); },
  moveRoom(id, x, y) {
    const r = S.layout.rooms.find((q) => q.id === id);
    if (!r || (r.x === x && r.y === y)) return false;
    r.x = x; r.y = y; return true;
  },
  commitRoom: () => saveLayout(),
};

// ============================================================ conexión en vivo
function onState() {
  for (const id of Object.keys(anim)) if (!S.agents.some((a) => a.id === id)) delete anim[id];
  if (firstState) { firstState = false; fit(); fillConfig(); renderEditor(); }
  else if (!cfgDirty && document.activeElement !== $('#cfgText')) fillConfig();
  renderAgents(); renderDetail(); renderBoard(); setHint();
  if (window.ExtraUI) window.ExtraUI.onState();
}
function connect() {
  const es = new EventSource('/api/stream');
  es.onopen = () => { $('#conn').className = 'dot on'; $('#connText').textContent = 'en vivo'; };
  es.onerror = () => { $('#conn').className = 'dot off'; $('#connText').textContent = 'reconectando…'; };
  es.onmessage = (e) => {
    const keep = dragRoom || window.AO.dragging ? S.layout : null; // no pisar la sala que estás arrastrando
    S = JSON.parse(e.data);
    if (keep) S.layout = keep;
    onState();
  };
}

new ResizeObserver(resize).observe($('#stage'));
// connect() se llama al final de ui-extra.js: si el primer estado llegara antes de cargar los ui-*.js, se perdería (p. ej. la bienvenida no salía).
resize(); applyView(); requestAnimationFrame(frame);
setTimeout(() => { if (view === '3d' && !AO.view3d && !AO.view3dError) { AO.view3dError = 'no cargó a tiempo'; applyView(); } }, 5000);
