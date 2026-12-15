#!/usr/bin/env node
// EXPERIMENTAL: conecta Agent Office con Google Antigravity (editor y CLI agy) en modo SOLO observador.
// Uso: node scripts/antigravity.js conectar | quitar | estado [--puerto N]
'use strict';
const ag = require('../lib/antigravity');

function parsePort(argv) {
  const i = argv.findIndex((a) => a === '--puerto' || a.startsWith('--puerto='));
  const v = i < 0 ? process.env.OFFICE_PORT : argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1];
  if (v === undefined || v === '') return i < 0 ? 4747 : null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}
// ¿Qué hay en el puerto? 'ok' (entiende Antigravity) | 'viejo' (Agent Office sin soporte) | 'nada'
async function serverState(port) {
  const get = (p) => fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(1500) });
  try {
    const r = await get('/api/antigravity/status');
    if (r.ok && (await r.json()).antigravity === true) return 'ok';
    return (await get('/api/state')).ok ? 'viejo' : 'nada';
  } catch { return 'nada'; }
}
const SERVER_MSG = {
  ok: (p) => `Servidor en el puerto ${p}: entiende Antigravity.`,
  viejo: (p) => `OJO: el servidor del puerto ${p} es una versión anterior y NO entiende Antigravity (ignora esos eventos, sin romper nada).\n  Cierra VS Code/Antigravity, ejecuta «npm start» desde esta carpeta y después vuelve a abrir el editor.`,
  nada: (p) => `No hay ningún Agent Office en el puerto ${p}. Arráncalo desde esta carpeta con «npm start».`,
};

async function main(argv) {
  const cmd = argv[0], port = parsePort(argv);
  if (!['conectar', 'quitar', 'estado'].includes(cmd) || !port) {
    console.log('Uso: node scripts/antigravity.js conectar | quitar | estado [--puerto N]');
    return 1;
  }
  try {
    if (cmd === 'conectar') {
      const r = ag.connect({ port });
      console.log(`Antigravity conectado (EXPERIMENTAL, solo observa).\nHooks: ${r.file}${r.changed ? '' : ' (ya estaban igual)'}`);
      console.log('Reinicia tus sesiones de Antigravity / agy y comprueba con /hooks que aparece «agent-office».');
      console.log(SERVER_MSG[await serverState(port)](port));
    } else if (cmd === 'quitar') {
      const r = ag.disconnect();
      console.log(r.changed || r.wasConnected ? `Antigravity desconectado. Quité solo lo de Agent Office de ${r.file}.` : 'Antigravity no estaba conectado: no cambié nada.');
    } else {
      const s = ag.status(), p = s.port || port;
      console.log(`Conectado: ${s.connected ? 'sí' : 'no'}\nHooks instalados: ${s.hooksInstalled ? 'sí' : 'no'} (${s.hooksFile})`);
      for (const m of s.missing) console.log(`OJO: los hooks apuntan a una ruta que ya no existe: ${m}\n  Ejecuta «node scripts/antigravity.js conectar» otra vez.`);
      if (!s.readable) console.log('No pude leer tu hooks.json de Antigravity (¿error de formato?).');
      console.log(SERVER_MSG[await serverState(p)](p));
      console.log(s.lastEvents.length ? `Últimos eventos recibidos de Antigravity (${s.logFile}):\n  ${s.lastEvents.join('\n  ')}` : 'Todavía no ha llegado ningún evento de Antigravity.');
    }
    return 0;
  } catch (e) {
    console.error(`ERROR: ${e.message} No cambié tu configuración de hooks.${cmd === 'quitar' && ag.isConnected() ? ' Antigravity sigue conectado: corrige ese archivo y vuelve a ejecutar «quitar».' : ''}`);
    return 1;
  }
}

module.exports = { parsePort };
if (require.main === module) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
