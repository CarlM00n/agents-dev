#!/usr/bin/env node
// `npm run office`: usa Agent Office SIN VS Code (solo Node, sin dependencias).
//
// QUÉ HACE
//   1. Mira el puerto (si lo usa otro programa, sale sin tocar nada). Después copia el hook a ~/.agent-office/ y lo registra en ~/.claude/settings.json (con copia de seguridad .bak-agent-office).
//   2. Arranca el servidor en http://127.0.0.1:4747 (o el puerto de OFFICE_PORT). Datos: igual que `npm start`.
//      Si ese puerto ya lo usa otro Agent Office, no arranca otro: lo reutiliza.
//   3. Abre tu navegador con la oficina e imprime siempre la URL.
//   4. Ctrl+C cierra y guarda lo pendiente.
// OPCIONES: --sin-hooks (no toca ~/.claude/settings.json ni ~/.codex/hooks.json) · --no-abrir (no abre el navegador)
//   --ia claude|codex|ambas|ninguna (por defecto claude; solo se aplica si este comando arranca el servidor; si ya hay uno activo, no se le manda nada: cambia la IA en Ajustes -> Tu IA). `codex` es EXPERIMENTAL: registra el hook en ~/.codex/hooks.json (solo observador) y
//   no toca los hooks de Claude. Dentro de Codex hay que revisar/confiar los hooks con /hooks. No está probado con un Codex real.
//
// QUÉ NO HACE
//   - No controla a Claude Code: solo lo observa por los hooks. Hay que reiniciar las sesiones de Claude Code abiertas para que los lean.
//   - No instala nada con npm, ni crea el equipo base (eso se elige en la pantalla de bienvenida).
//   - No está probado en Windows ni Linux reales, ni con un navegador real desde las pruebas automáticas.
'use strict';
// Comprobación de Node ANTES de cargar nada más: sintaxis básica para que el mensaje salga incluso en Node viejo.
function nodeTooOld(version) {
  var major = parseInt(String(version || '').split('.')[0], 10);
  return !(major >= 18);
}
function nodeMessage(version) {
  return 'ERROR: tu Node.js es la versión ' + version + ' y Agent Office necesita la 18 o una más nueva.\n' +
    'Descárgala gratis en https://nodejs.org (elige «LTS»), instálala, cierra y abre otra vez la terminal y repite: npm run office';
}
if (require.main === module && nodeTooOld(process.versions.node)) {
  console.error(nodeMessage(process.versions.node));
  process.exit(1);
}
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const log = (m) => console.log(m);

// Comando para abrir una URL según el sistema (función pura, se prueba sin abrir nada).
function openCommand(platform, url) {
  if (platform === 'darwin') return { cmd: 'open', args: [url] };
  if (platform === 'win32') return { cmd: 'cmd', args: ['/c', 'start', '""', url.replace(/&/g, '^&')] };
  return { cmd: 'xdg-open', args: [url] };
}

function openBrowser(url) {
  const { cmd, args } = openCommand(process.platform, url);
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: process.platform === 'win32' });
    child.on('error', () => log(`   No pude abrir el navegador solo. Abre esta dirección a mano: ${url}`));
    child.unref();
  } catch { log(`   No pude abrir el navegador solo. Abre esta dirección a mano: ${url}`); }
}

// ¿Lo que escucha en el puerto es Agent Office? (pide /api/state y mira que traiga la lista de agentes)
function probe(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/state', timeout: 1500 }, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; if (t.length > 5e7) req.destroy(); });
      res.on('end', () => { try { const s = JSON.parse(t); resolve(!!s && Array.isArray(s.agents)); } catch { resolve(false); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

// Ajustes del Agent Office que ya escucha en el puerto (solo lectura). null si no responde.
function readSettings(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/state', timeout: 1500 }, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; if (t.length > 5e7) req.destroy(); });
      res.on('end', () => { try { resolve(JSON.parse(t).settings || null); } catch { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

// Copia el hook a ~/.agent-office con la misma protección que safeWrite (no escribe sobre enlaces simbólicos).
function copyHook() {
  const { safeWrite } = require('../server/security');
  const dest = path.join(os.homedir(), '.agent-office', 'agent-office-report.js');
  const ok = safeWrite(dest, fs.readFileSync(path.join(ROOT, 'hooks', 'agent-office-report.js'), 'utf8'), 0o644, os.homedir());
  if (!ok) throw new Error('el hook de ~/.agent-office es un enlace simbólico (o está dentro de uno); no lo toqué');
  return dest;
}

function installHooks(port) {
  const hooks = require('../lib/hooks');
  const target = hooks.userSettingsPath();
  log(`-> Voy a añadir los hooks de Agent Office en ${target} (guardo antes una copia .bak-agent-office). Si no quieres, usa --sin-hooks.`);
  const scriptPath = copyHook();
  hooks.installSafe({ target, root: os.homedir(), scriptPath, port }); // no sigue enlaces que salgan de tu carpeta personal; error LINK/BADJSON/CHANGED sin escribir nada
  log('   Hooks listos. Reinicia tus sesiones de Claude Code abiertas para que empiecen a aparecer.');
}

// --ia claude|codex|ambas|ninguna  (también --ia=codex). Devuelve 'claude' | 'codex' | 'both' | 'none', o null si el valor no vale.
function parseIa(argv) {
  let v;
  const i = argv.findIndex((a) => a === '--ia' || a.startsWith('--ia='));
  if (i < 0) return 'claude';
  v = argv[i].includes('=') ? argv[i].slice(5) : argv[i + 1];
  return { claude: 'claude', codex: 'codex', ambas: 'both', ninguna: 'none' }[String(v || '').toLowerCase()] || null;
}

// EXPERIMENTAL: hook de Codex en ~/.codex/hooks.json (con las mismas protecciones que el de Claude)
function installCodexHooks(port) {
  const codex = require('../lib/codex');
  log(`-> (experimental) Voy a añadir el hook de solo lectura en ${codex.hooksFile().split(os.homedir()).join('~')} (guardo antes una copia .bak-agent-office).`);
  const scriptPath = copyHook();
  codex.installHooks({ scriptPath, port });
  log('   Hooks de Codex escritos. En Codex abre /hooks para revisarlos y confiar en ellos, y reinicia tus sesiones abiertas.');
  if (!codex.detect().found) log('   Ojo: no veo Codex instalado (ni ~/.codex ni `codex` en el PATH); lo dejo escrito por si lo instalas después.');
}

// Carpeta de datos (igual que el servidor) y prueba REAL de escritura: crea y borra un archivo temporal. Devuelve null si va bien, o el error.
function dataDir() { return process.env.OFFICE_DATA || path.join(ROOT, 'data'); }
function checkDataWritable(dir) {
  const f = path.join(dir, '.escritura-' + process.pid + '-' + Date.now());
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, 'x'); fs.unlinkSync(f); return null; }
  catch (e) { try { fs.unlinkSync(f); } catch { /* no existía */ } return e; }
}
function dataMessage(dir) {
  const home = os.homedir();
  const shown = dir === home ? '~' : dir.startsWith(home + path.sep) ? '~' + dir.slice(home.length) : dir;
  if (process.env.OFFICE_DATA) return 'ERROR: No puedo guardar en ' + shown + '. Elige otra carpeta en OFFICE_DATA o da permiso de escritura a esa. No creé hooks ni toqué ~/.claude.';
  return 'ERROR: No puedo guardar en ' + shown + '. Mueve la carpeta del programa a otro sitio (por ejemplo Documentos) o usa OFFICE_DATA=<otra carpeta> (Windows PowerShell: $env:OFFICE_DATA=\'C:\\datos\'; npm run office). No creé hooks ni toqué ~/.claude.';
}

// ¿Quién ocupa el puerto? 'office' (Agent Office), 'other' (otro programa) o 'free'. No toca ningún archivo.
async function portState(port) {
  if (await probe(port)) return 'office';
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', (e) => resolve(e && e.code === 'EADDRINUSE' ? 'other' : 'free'));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve('free')));
  });
}
const hasIa = (argv) => argv.some((a) => a === '--ia' || a.startsWith('--ia='));

async function main() {
  const argv = process.argv.slice(2);
  const has = (f) => argv.includes(f);
  let ia = parseIa(argv);
  if (!ia) { console.error('ERROR: --ia debe ser claude, codex, ambas o ninguna.'); process.exit(1); }
  const port = Number(process.env.OFFICE_PORT) || 4747;
  const url = `http://localhost:${port}`;
  const failOther = () => { console.error(`ERROR: el puerto ${port} lo usa otro programa que no es Agent Office. No toqué nada. Prueba con otro puerto, por ejemplo: OFFICE_PORT=4800 npm run office`); process.exit(1); };

  // 1) Primero el puerto: si es de otro programa, no se toca ~/.claude ni ~/.codex ni los datos.
  let reuse = false;
  const ps = await portState(port);
  if (ps === 'other') failOther();
  if (ps === 'office') reuse = true;
  else {
    if (checkDataWritable(dataDir())) { console.error(dataMessage(dataDir())); process.exit(1); } // antes de crear nada en ~/.claude ni ~/.agent-office
    const server = require('../server/server');
    try {
      await server.start({ port });
      log(`-> Servidor de Agent Office arrancado en ${url}`);
      if (hasIa(argv)) { // el servidor es nuestro, en este mismo proceso: se fija la IA directamente (sin red y sin token)
        const pv = require('../server/provider'); const prev = pv.choose(ia); // provider + providerChosen en una sola escritura
        pv.afterChange(prev); // si el equipo estaba guardado sin archivos, se crean ahora
        log(`-> IA elegida: ${ia === 'both' ? 'Claude Code y Codex' : ia === 'codex' ? 'Codex' : ia === 'none' ? 'ninguna por ahora' : 'Claude Code'}.`);
      } else if (!reuse) {
        const { S } = require('../server/state'); // sin --ia: si la persona ya eligió Codex o ninguna, no se tocan los hooks de Claude
        if (require('../server/provider').needsProvider()) ia = 'pending'; // primer uso sin elegir: no se instala nada todavía
        else if (S.settings.providerChosen && ['codex', 'none'].includes(S.settings.provider)) ia = S.settings.provider;
      }
    } catch (e) {
      if (e && e.code === 'EADDRINUSE') { if (await probe(port)) reuse = true; else failOther(); }
      else { console.error('ERROR: no pude arrancar el servidor:', (e && e.message) || e); process.exit(1); }
    }
  }
  if (reuse) {
    log(`-> Ya hay un Agent Office funcionando en el puerto ${port}: no arranco otro, uso ese.`);
    if (hasIa(argv)) log('   No le cambio la IA a ese Agent Office (no le mando nada): cámbiala en Ajustes -> Tu IA.');
    else { const st = await readSettings(port); if (st && st.needsProvider === true) ia = 'pending'; else if (st && ['codex', 'none'].includes(st.provider)) ia = st.provider; } // ese Agent Office ya usa Codex o ninguna IA: no se tocan los hooks de Claude
  }

  // 2) Solo ahora se instalan los hooks.
  if (has('--sin-hooks')) log('-> Hooks: no toco ~/.claude/settings.json ni ~/.codex/hooks.json (--sin-hooks). Claude Code y Codex no avisarán a la oficina hasta que los instales.');
  else {
    if (ia === 'pending') log('-> Elige tu IA en la página y pulsa Conectar: todavía no instalo ningún hook (primer uso sin elegir IA).');
    if (ia === 'none') log('-> No instalo hooks: elegiste «ninguna» IA por ahora. Conecta una desde Agent Office (Tu IA).');
    if (ia === 'claude' || ia === 'both') {
      try { installHooks(port); }
      catch (e) { log(`   No pude instalar los hooks (${e.message}). No se modificó nada; sigo sin ellos.`); }
    }
    if (ia === 'codex' || ia === 'both') {
      try { installCodexHooks(port); }
      catch (e) { log(`   No pude instalar los hooks de Codex (${e.message}). No se modificó nada; sigo sin ellos.`); }
    }
  }

  if (has('--no-abrir')) log('-> No abro el navegador (--no-abrir).');
  else { log('-> Abriendo tu navegador...'); openBrowser(url); }
  log(`   Dirección: ${url}`);

  if (reuse) return; // el servidor no es nuestro: no hay nada que cerrar
  log('   Pulsa Ctrl+C para cerrar (el servidor guarda lo pendiente antes de salir).');
}

module.exports = { nodeTooOld, nodeMessage, checkDataWritable, dataMessage, openCommand, probe, parseIa, portState, hasIa };
if (require.main === module) {
  process.on('uncaughtException', (e) => console.error('Error inesperado (sigue funcionando):', (e && e.code) || (e && e.name) || 'error'));
  main();
}
