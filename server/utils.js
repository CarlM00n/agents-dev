'use strict';
// Funciones pequeñas y puras que usan los demás módulos (textos legibles, rutas seguras, identificadores).
// NO toca el estado de la oficina ni escribe en disco.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Resuelve enlaces del ancestro existente más cercano (la parte que aún no existe se añade tal cual)
function realAncestor(p) {
  let cur = path.resolve(p), rest = [];
  for (;;) {
    try { return path.join(fs.realpathSync(cur), ...rest.reverse()); } catch { const up = path.dirname(cur); if (up === cur) return path.resolve(p); rest.push(path.basename(cur)); cur = up; }
  }
}
// En mensajes para la persona: la ruta de su carpeta personal se muestra como «~»
const tildeText = (t) => { const h = os.homedir(); return h && h.length > 1 ? String(t).split(h).join('~') : String(t); };
const inside = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
let uid = 0;
const nid = (p) => p + Date.now().toString(36) + (++uid);

const slugify = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const cleanList = (a, n, len) => (Array.isArray(a) ? a.map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, len)).filter(Boolean).slice(0, n) : []);
const fmtDT = (t) => { const d = new Date(t || Date.now()), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const mdCell = (t) => String(t || '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

// ------------------------------------------------------------ textos legibles
// Convierte lo que escribe Claude (markdown, código, rutas…) en frases normales para personas.
function plainText(raw, max = 220) {
  let t = String(raw || '')
    .replace(/```agent-office-plan[\s\S]*?```/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '· ')
    .replace(/[*_~]{1,3}([^*_~\n]+)[*_~]{1,3}/g, '$1')
    .replace(/https?:\/\/\S+/g, '(enlace)')
    .replace(/(?:[A-Za-z]:)?(?:\/|\\)(?:[\w.@~-]+(?:\/|\\))*([\w@~-]+\.[A-Za-z0-9]{1,6})\b/g, '$1') // ruta de archivo → solo el nombre
    .replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const sentences = t.match(/[^.!?…·]+[.!?…]+(?:\s|$)|[^.!?…·]+(?:\s·\s|$)/g) || [t];
  let out = '';
  for (const x of sentences) { if ((out + x).length > max) break; out += x; }
  return (out.trim() || t.slice(0, max).trim()) + '…';
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const list3 = (a) => (a.length <= 3 ? a.join(', ').replace(/, ([^,]*)$/, ' y $1') : a.slice(0, 2).join(', ') + ' y ' + plural(a.length - 2, 'más', 'más'));
// "9.9 | x", "9.9; y" o "9.9 - y" → "9.9" (para no partir el historial ni los archivos por ruido)
const normVersion = (v) => String(v || '').split(/\s*\|\s*|\s*;\s*|\s+-\s+/)[0].trim().slice(0, 40);
const todayKey = () => new Date().toISOString().slice(0, 10);

function summarize(tool, input = {}) {
  const base = (s) => String(s || '').split(/[\\/]/).pop();
  switch (tool) {
    case 'Edit': case 'Write': case 'MultiEdit': case 'Read': case 'NotebookEdit':
      return base(input.file_path || input.notebook_path);
    case 'Bash': return String(input.command || '').replace(/\s+/g, ' ').slice(0, 60);
    case 'Grep': case 'Glob': return String(input.pattern || '').slice(0, 40);
    case 'WebSearch': return String(input.query || '').slice(0, 50);
    case 'WebFetch': return String(input.url || '').slice(0, 50);
    default: return '';
  }
}

// Texto largo (ruta completa, comando entero…) para la tabla de actividad
function fullOf(tool, input = {}) {
  const cut = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  switch (tool) {
    case 'Edit': case 'Write': case 'MultiEdit': case 'Read': return cut(input.file_path, 240);
    case 'NotebookEdit': return cut(input.notebook_path, 240);
    case 'Bash': return cut((input.description ? input.description + ' → ' : '') + input.command, 300);
    case 'Grep': case 'Glob': return cut(input.pattern + (input.path ? ' en ' + input.path : ''), 240);
    case 'WebSearch': return cut(input.query, 200);
    case 'WebFetch': return cut(input.url, 240);
    case 'TodoWrite': return Array.isArray(input.todos) ? cut(input.todos.length + ' tareas: ' + input.todos.map((t) => t && t.content).filter(Boolean).join(' · '), 300) : '';
    default: return '';
  }
}

const byCreated = (p, q) => p.createdAt - q.createdAt;

const isDir = (d) => { try { return typeof d === 'string' && path.isAbsolute(d) && fs.statSync(d).isDirectory(); } catch { return false; } };
const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);

// Texto de error de escritura con el consejo real: permisos (EACCES/EPERM/EROFS) o genérico. «No se pudo X. Qué hacer: …»
// verb = «conectar» | «quitar»…, who = «Claude Code», dir = «~/.claude» (la ruta ya sin tu usuario).
const writeFailText = (e, verb, who, dir) => {
  const perm = e && (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS');
  return `No se pudo ${verb} ${who}. Qué hacer: ` + (perm
    ? `Agent Office no tiene permiso para escribir en ${dir}. Dale permiso de escritura a esa carpeta (que sea de tu usuario y no de solo lectura) y vuelve a intentarlo.`
    : `revisa que ${dir} se pueda escribir (que exista, que tengas espacio en el disco y que no esté bloqueada) y vuelve a intentarlo.`);
};
module.exports = { writeFailText, byCreated, cleanList, fmtDT, fullOf, inside, isDir, list3, mdCell, nid, normVersion, num, plainText, plural, realAncestor, slugify, summarize, tildeText, todayKey };
