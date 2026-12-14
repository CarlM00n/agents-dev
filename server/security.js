'use strict';
// Seguridad local: escritura segura sin enlaces simbólicos, token de acceso, y validación de carpetas de reportes.
// NO atiende peticiones HTTP (eso lo hace server.js) ni cifra nada.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { S } = require('./state');
const { inside, realAncestor } = require('./utils');

// Escritura segura (0.10.5): no escribe sobre un enlace simbólico (ni en el archivo ni en carpetas intermedias que salgan de `root`)
// y guarda con archivo temporal + rename. Devuelve true si escribió. strictRoot: la propia raíz tampoco puede ser un enlace.
function safeWrite(file, text, mode, root, strictRoot) {
  let st = null; try { st = fs.lstatSync(file); } catch { /* no existe */ }
  if (st && st.isSymbolicLink()) return false;
  if (root) {
    if (strictRoot) { try { if (fs.lstatSync(root).isSymbolicLink()) return false; } catch { /* aún no existe */ } }
    if (!inside(realAncestor(path.dirname(file)), realAncestor(root))) return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.agent-office-${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, text, mode ? { mode } : undefined); fs.renameSync(tmp, file); return true; } catch (e) { try { fs.unlinkSync(tmp); } catch { /* ya no está */ } throw e; }
}

const SYS_DIRS = ['/etc', '/usr', '/bin', '/sbin', '/System', '/Library', '/var', '/private', '/opt'];
function reportsDirError(d) {
  const r = path.resolve(d), real = realAncestor(r), home = path.resolve(os.homedir()), realHome = realAncestor(home);
  const projs = S.settings.reportsCwd ? [path.resolve(S.settings.reportsCwd), realAncestor(S.settings.reportsCwd)] : [];
  for (const x of [r, real]) if (x === path.parse(x).root) return 'esa carpeta no es segura: es la raíz del disco';
  for (const [x, h] of [[r, home], [real, realHome]]) {
    if (SYS_DIRS.some((s) => inside(x, s) && !inside(h, s))) return 'esa carpeta es del sistema; elige una dentro de tu carpeta personal o de tu proyecto';
  }
  const okIn = (x, h, pr) => (inside(x, h) && x !== h) || (pr && inside(x, pr));
  if (!okIn(r, home, projs[0]) || !okIn(real, realHome, projs[1])) return 'la carpeta debe estar dentro de tu carpeta personal o de tu proyecto (sin enlaces simbólicos que salgan de ahí)';
  try { if (fs.lstatSync(r).isSymbolicLink()) return 'esa carpeta es un enlace simbólico; elige la carpeta real'; } catch { /* aún no existe */ }
  return '';
}
// Quién creó la tarea: la persona desde la página (Origin propio) = 'user'; por token/CLI (comandos de chat, scripts) = 'cli' (no va al CLAUDE.md)
const webSrc = (req) => (req.headers.origin ? 'user' : 'cli');
// ------------------------------------------------------------ token local (0.10.5)
// Quien modifica datos desde fuera de la página (hooks, comandos de chat) manda X-AO-Token. Se crea una vez y no se regenera.
const TOKEN_RE = /^[0-9a-f]{48}$/;
function ensureToken() {
  const own = path.join(S.DATA, 'token'), shared = path.join(os.homedir(), '.agent-office', 'token'), hdr = path.join(os.homedir(), '.agent-office', 'token.hdr');
  const rd = (f) => { try { const t = fs.readFileSync(f, 'utf8').trim(); return TOKEN_RE.test(t) ? t : ''; } catch { return ''; } };
  let t = rd(shared) || rd(own); // el de ~/.agent-office manda: lo usan los hooks y comandos ya instalados
  if (!t) {
    t = crypto.randomBytes(24).toString('hex');
    try { fs.mkdirSync(path.dirname(shared), { recursive: true, mode: 0o700 }); fs.writeFileSync(shared, t + '\n', { mode: 0o600, flag: 'wx' }); }
    catch (e) { if (e.code === 'EEXIST') { const o = rd(shared); if (o) t = o; } }
  }
  S.AUTH_TOKEN = t;
  const put = (f, txt) => {
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
      let cur = null; try { cur = fs.readFileSync(f, 'utf8'); } catch { /* nuevo */ }
      if (cur !== txt) fs.writeFileSync(f, txt, { mode: 0o600 });
      fs.chmodSync(f, 0o600);
    } catch { /* sin permisos: sigue sin ese archivo */ }
  };
  put(shared, t + '\n'); put(own, t + '\n');
  put(hdr, 'X-AO-Token: ' + t + '\n'); // para curl -H @archivo: el token no queda en la línea de comandos
}
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest();
function tokenOk(req) {
  if (!S.AUTH_TOKEN) return false;
  return crypto.timingSafeEqual(sha(req.headers['x-ao-token'] || ''), sha(S.AUTH_TOKEN)); // siempre 32 bytes: cualquier cabecera es segura
}

module.exports = { ensureToken, reportsDirError, safeWrite, tokenOk, webSrc };
