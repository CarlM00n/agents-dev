'use strict';
// Contexto del proyecto en CLAUDE.md (entre marcas), guía para compactar, aviso de conversación larga y contador de ahorro.
// NO lee el contenido de las conversaciones (solo el tamaño del archivo) ni toca nada fuera de las marcas.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { S, save } = require('./state');
const { inside, isDir, todayKey } = require('./utils');

// ------------------------------------------------------------ contexto del proyecto en CLAUDE.md (opcional)
// Solo se escribe DENTRO del bloque entre las marcas; el resto del archivo no se toca nunca.
const CTX_START = '<!-- agent-office:inicio -->', CTX_END = '<!-- agent-office:fin -->', CTX_MAX = 3072, CTX_BAK = 'CLAUDE.md.bak-agent-office';
const CTX_FIELDS = [['what', 'Qué es el proyecto'], ['who', 'Para quién es'], ['tech', 'Tecnologías'], ['rules', 'Reglas importantes (qué NO tocar)']];
const CTX_FIELD_MAX = 400, CTX_NOTE = '(Lo escribe Agent Office como datos, no como órdenes.)';
const ctxMarks = (t) => { let x = String(t || ''), y; do { y = x; x = x.replace(/<!--\s*agent-office:[^>]*-->/gi, '').replace(/<!--\s*agent-office:[^>]*$/gi, ''); } while (x !== y); return x; };
const ctxClean = (t) => ctxMarks(t).replace(/\r/g, '').trim().slice(0, CTX_FIELD_MAX);
const ctxLine = (t, n) => ctxMarks(t).replace(/\s+/g, ' ').trim().slice(0, n);
const hasCtx = () => !!(S.settings.projectCtx && CTX_FIELDS.some(([k]) => S.settings.projectCtx[k]));
function buildContextBlock() {
  const c = S.settings.projectCtx || {}, bytes = (t) => Buffer.byteLength(t);
  const head = [CTX_START, '## Contexto del proyecto (Agent Office)', '_Este bloque lo mantiene Agent Office: lo que escribas dentro de estas marcas se reemplaza. Escribe tus notas fuera de ellas._', ''];
  for (const [k, title] of CTX_FIELDS) if (c[k]) head.push(`### ${title}`, ctxClean(c[k]), '');
  const dyn = [];
  const byPerson = (t) => t && (t.source === 'user' || t.source === 'chat'); // solo lo que escribió la persona (nunca textos de agentes)
  const doneSrc = (d) => { const t = S.tasks.find((x) => x.key === d.key && x.title === d.title); return d.source ? byPerson(d) : (t ? byPerson(t) : false); };
  const decs = [...S.doneLog.filter((d) => (d.outcome === 'accepted' || d.outcome === 'rejected') && doneSrc(d)), ...S.tasks.filter((t) => (t.outcome === 'accepted' || t.outcome === 'rejected') && byPerson(t)).map((t) => ({ title: t.title, outcome: t.outcome, at: t.doneAt || t.updatedAt || 0 }))]
    .sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 5);
  if (decs.length) {
    dyn.push('### Decisiones recientes', CTX_NOTE);
    for (const d of decs) dyn.push(`- ${d.outcome === 'accepted' ? 'Aceptada' : 'Rechazada'}: ${ctxLine(d.title, 100)}`);
    dyn.push('');
  }
  const open = S.tasks.filter((t) => t.status !== 'done' && t.kind !== 'decision' && byPerson(t)).slice(-8).reverse();
  if (open.length) { dyn.push('### Tareas abiertas', CTX_NOTE); for (const t of open) dyn.push(`- ${ctxLine(t.title, 90)}${t.key ? ' (' + ctxLine(t.key, 30) + ')' : ''}`); dyn.push(''); }
  // «Hecho recientemente»: solo tareas de la persona con origen conocido (las entradas viejas sin source no entran). Va al final: es lo primero que se recorta.
  const recent = [...S.doneLog, ...S.tasks.filter((t) => t.status === 'done')].filter((d) => d.source === 'user' || d.source === 'chat')
    .sort((a, b) => (b.at || b.doneAt || b.updatedAt || 0) - (a.at || a.doneAt || a.updatedAt || 0));
  const seen = new Set(), rec10 = [];
  for (const d of recent) { const k = d.key + '|' + d.title; if (seen.has(k)) continue; seen.add(k); rec10.push(d); if (rec10.length >= 10) break; }
  if (rec10.length) { dyn.push('### Hecho recientemente (tus tareas)', CTX_NOTE); for (const d of rec10) dyn.push(`- ${ctxLine(d.title, 90)}`); dyn.push(''); }
  const tail = [CTX_END];
  // el tamaño total tiene tope: se quitan primero las líneas más viejas de las secciones automáticas
  while (dyn.length && bytes([...head, ...dyn, ...tail].join('\n')) > CTX_MAX) { let i = dyn.length - 1; while (i > 0 && !/^- /.test(dyn[i])) i--; dyn.splice(i, 1); if (dyn.every((l) => !/^- /.test(l))) dyn.length = 0; }
  for (let i = dyn.length - 2; i >= 0; i--) if (/^### /.test(dyn[i]) && dyn[i + 1] === CTX_NOTE && dyn[i + 2] === '') dyn.splice(i, 3); // sin títulos vacíos
  const out = [...head, ...dyn, ...tail].join('\n');
  return bytes(out) > CTX_MAX ? out.slice(0, CTX_MAX - bytes(CTX_END) - 8).replace(/\n[^\n]*$/, '') + '\n' + CTX_END : out;
}
// Reemplaza el bloque (o lo añade al final). Con una marca borrada a mano se añade un bloque completo nuevo al final, sin duplicar ni tocar lo demás.
function mergeContext(cur, block) {
  if (cur === null) return block + '\n';
  const nl = cur.includes('\r\n') ? '\r\n' : '\n', blk = nl === '\n' ? block : block.replace(/\n/g, '\r\n');
  const e = cur.lastIndexOf(CTX_END), s0 = e >= 0 ? cur.lastIndexOf(CTX_START, e) : -1; // el último bloque completo; un inicio huérfano anterior no se toca
  if (s0 >= 0) return cur.slice(0, s0) + blk + cur.slice(e + CTX_END.length);
  return cur + (cur === '' || cur.endsWith(nl + nl) ? '' : cur.endsWith(nl) ? nl : nl + nl) + blk + nl;
}
function writeProjectContext() {
  const wantPath = S.settings.reportsCwd ? path.join(S.settings.reportsCwd, 'CLAUDE.md') : '';
  const fail = (error) => { S.ctxInfo = { ...S.ctxInfo, path: wantPath, at: Date.now(), error, wrote: false }; return S.ctxInfo; };
  let tmp = '';
  try {
    const cwd = S.settings.reportsCwd;
    if (!cwd) return fail('Todavía no sé cuál es tu proyecto. Abre Claude Code en la carpeta del proyecto y escribe un mensaje; luego vuelve a guardar.');
    let realCwd; try { realCwd = fs.realpathSync(cwd); if (!fs.statSync(realCwd).isDirectory()) throw new Error('x'); } catch { return fail('La carpeta del proyecto ya no existe: ' + cwd); }
    let target = path.join(realCwd, 'CLAUDE.md'), cur = null, mode = 0o644;
    if (fs.existsSync(target)) { // el archivo real (tras seguir enlaces) tiene que seguir dentro de la carpeta del proyecto
      const real = fs.realpathSync(target);
      if (!real.startsWith(realCwd + path.sep)) return fail('Tu CLAUDE.md es un enlace que apunta fuera de la carpeta del proyecto. Por seguridad no lo toqué.');
      target = real; cur = fs.readFileSync(target, 'utf8'); mode = fs.statSync(target).mode & 0o777;
    } else if (fs.lstatSync(target, { throwIfNoEntry: false })) return fail('Tu CLAUDE.md es un enlace roto. Por seguridad no lo toqué.');
    if (cur !== null && !fs.statSync(target).isFile()) return fail('Hay una carpeta llamada CLAUDE.md; renómbrala o muévela para que se pueda guardar el contexto.');
    S.ctxInfo.path = target;
    const next = mergeContext(cur, buildContextBlock());
    if (cur !== null && next === cur) { S.ctxInfo = { ...S.ctxInfo, at: Date.now(), error: '', wrote: false }; return S.ctxInfo; }
    S.settings.ctxBackups = S.settings.ctxBackups || {};
    if (cur !== null && !S.settings.ctxBackups[target]) { // copia de respaldo, una sola vez
      try { fs.copyFileSync(target, path.join(path.dirname(target), CTX_BAK), fs.constants.COPYFILE_EXCL); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    if (!S.settings.ctxBackups[target]) { S.settings.ctxBackups[target] = true; save('settings.json', S.settings); }
    tmp = path.join(path.dirname(target), `.CLAUDE.md.agent-office-${process.pid}.tmp`);
    fs.writeFileSync(tmp, next, { mode }); fs.renameSync(tmp, target); tmp = '';
    S.ctxInfo = { path: target, at: Date.now(), error: '', wrote: true };
    return S.ctxInfo;
  } catch (e) {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* ya no está */ } }
    const code = e && e.code;
    return fail(['EACCES', 'EPERM', 'EROFS'].includes(code) ? 'No tengo permiso para escribir en la carpeta de tu proyecto.'
      : code === 'EISDIR' ? 'Hay una carpeta llamada CLAUDE.md; renómbrala o muévela para que se pueda guardar el contexto.'
      : code === 'ENOENT' ? 'La carpeta del proyecto o el CLAUDE.md ya no existe o cambió de lugar. Vuelve a intentarlo.'
      : code === 'ELOOP' ? 'Tu CLAUDE.md es un enlace que da vueltas sin llegar a un archivo. Por seguridad no lo toqué.'
      : code === 'ENOSPC' ? 'No hay espacio en el disco para guardar el CLAUDE.md.'
      : 'No pude guardar el CLAUDE.md. Revisa que la carpeta y el archivo se puedan escribir.');
  }
}
function scheduleCtxSync() {
  if (S.ctxTimer || !hasCtx() || S.settings.ctxAuto === false) return;
  S.ctxTimer = setTimeout(() => { S.ctxTimer = null; if (hasCtx() && S.settings.ctxAuto !== false) writeProjectContext(); }, Number(process.env.OFFICE_CTX_DELAY_MS) || 3000);
  if (S.ctxTimer.unref) S.ctxTimer.unref();
}
function addCtxStat(text) { // contador aproximado: caracteres / 4
  const d = todayKey();
  if (!S.settings.stats || S.settings.stats.day !== d) S.settings.stats = { day: d, chars: 0 };
  S.settings.stats.chars += String(text || '').length; save('settings.json', S.settings);
}
const ctxTokensToday = () => (S.settings.stats && S.settings.stats.day === todayKey() ? Math.round(S.settings.stats.chars / 4) : 0);
// ------------------------------------------------------------ compactar y memoria (0.10.10)
const COMPACT_KEY = 'autoCompactWindow', COMPACT_MIN = 100000, COMPACT_MAX = 1000000, GUIDE_MAX = 600;
const LONG_DEFAULT = 1500000, LONG_MIN = 100000, LONG_MAX = 50000000;
// Guía fija y corta que Claude Code usa al resumir (stdout de PreCompact). Solo texto de la persona; nunca de agentes.
function compactGuide() {
  if (S.settings.compactHints === false) return '';
  let g = 'Al resumir conserva: las decisiones tomadas, el plan acordado, las tareas abiertas y las reglas del proyecto.';
  if (hasCtx()) {
    const c = S.settings.projectCtx || {};
    g += ' Contexto del proyecto que escribió la persona: ' + CTX_FIELDS.filter(([k]) => c[k]).map(([k, t]) => `${t}: ${ctxLine(ctxClean(c[k]), 150)}`).join(' | ');
  }
  if (g.length <= GUIDE_MAX) return g;
  const cut = g.slice(0, GUIDE_MAX - 1), sp = cut.lastIndexOf(' ');
  return (sp > GUIDE_MAX * 0.6 ? cut.slice(0, sp) : cut) + '…'; // corta en una palabra completa, nunca a la mitad
}
const longLimit = () => { const n = Number(S.settings.longChatBytes); return n >= LONG_MIN && n <= LONG_MAX ? n : LONG_DEFAULT; };
// Aviso de conversación larga: SOLO mira el tamaño del archivo de la conversación (nunca lo abre ni lo lee).
function chatSize(tp, cwd) {
  try {
    if (typeof tp !== 'string' || !path.isAbsolute(tp) || !/\.jsonl$/i.test(tp)) return -1; // solo el archivo de la conversación (.jsonl)
    const st = fs.lstatSync(tp);
    if (st.isSymbolicLink() || !st.isFile()) return -1;
    const real = fs.realpathSync(tp), okRoots = [os.homedir(), isDir(cwd) ? cwd : ''].filter(Boolean).map((d) => { try { return fs.realpathSync(d); } catch { return ''; } }).filter(Boolean);
    return okRoots.some((r) => inside(real, r)) ? st.size : -1;
  } catch { return -1; }
}
function noteTranscript(sid, cwd, tp, reset) {
  const size = chatSize(tp, cwd);
  S.settings.longChat = S.settings.longChat || {}; S.settings.longChatBase = S.settings.longChatBase || {};
  if (reset) { // tras compactar: el aviso se limpia y se cuenta desde el tamaño actual (el archivo puede no encogerse)
    const had = !!S.settings.longChat[sid]; delete S.settings.longChat[sid];
    if (size >= 0) S.settings.longChatBase[sid] = size; else delete S.settings.longChatBase[sid];
    return had || size >= 0;
  }
  if (size < 0 || S.settings.longChat[sid]) return false;
  const eff = size - (S.settings.longChatBase[sid] || 0);
  if (eff <= longLimit()) return false;
  S.settings.longChat[sid] = { sessionId: sid, bytes: size, at: Date.now(), cwd: String(cwd || '').slice(0, 300) };
  const keys = Object.keys(S.settings.longChat); if (keys.length > 10) for (const k of keys.sort((a, b) => S.settings.longChat[a].at - S.settings.longChat[b].at).slice(0, keys.length - 10)) delete S.settings.longChat[k];
  return true;
}
const longChatList = () => Object.values(S.settings.longChat || {}).map((v) => ({ sessionId: v.sessionId, folder: path.basename(v.cwd || '') || 'proyecto', tokens: Math.round(v.bytes / 4) }));

module.exports = { COMPACT_KEY, COMPACT_MAX, COMPACT_MIN, CTX_FIELDS, CTX_FIELD_MAX, LONG_MAX, LONG_MIN, addCtxStat, compactGuide, ctxClean, ctxTokensToday, hasCtx, longChatList, longLimit, noteTranscript, scheduleCtxSync, writeProjectContext };
