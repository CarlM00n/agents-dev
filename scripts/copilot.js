#!/usr/bin/env node
// EXPERIMENTAL: conecta Agent Office con GitHub Copilot (modo agente de VS Code) en modo SOLO observador.
// Uso: node scripts/copilot.js conectar | quitar | estado [--puerto N]
'use strict';
const cp = require('../lib/copilot');

function parsePort(argv) {
  const i = argv.findIndex((a) => a === '--puerto' || a.startsWith('--puerto='));
  const v = i < 0 ? process.env.OFFICE_PORT : argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1];
  if (v === undefined || v === '') return i < 0 ? 4747 : null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}
// ¿Qué hay en el puerto? 'ok' (entiende Copilot) | 'viejo' (Agent Office sin soporte) | 'nada'
async function serverState(port) {
  const get = (p) => fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(1500) });
  try {
    const r = await get('/api/copilot/status');
    if (r.ok && (await r.json()).supported === true) return 'ok';
    return (await get('/api/state')).ok ? 'viejo' : 'nada';
  } catch { return 'nada'; }
}
const SERVER_MSG = {
  ok: (p) => `Servidor en el puerto ${p}: entiende Copilot.`,
  viejo: (p) => `OJO: el servidor del puerto ${p} es una versión anterior y NO entiende Copilot (ignora esos eventos, sin romper nada).\n  Cierra VS Code, ejecuta «npm start» desde esta carpeta y después vuelve a abrir VS Code.`,
  nada: (p) => `No hay ningún Agent Office en el puerto ${p}. Arráncalo desde esta carpeta con «npm start».`,
};

async function main(argv) {
  const cmd = argv[0], port = parsePort(argv);
  if (!['conectar', 'quitar', 'estado'].includes(cmd) || !port) {
    console.log('Uso: node scripts/copilot.js conectar | quitar | estado [--puerto N]');
    return 1;
  }
  try {
    if (cmd === 'conectar') {
      const r = cp.connect({ port });
      console.log(`Copilot conectado (EXPERIMENTAL, solo observa).\nHooks: ${r.file}${r.changed ? '' : ' (ya estaban igual)'}`);
      console.log('Cierra VS Code del todo (Cmd+Q) y vuelve a abrirlo para que Copilot cargue los hooks.');
      console.log(SERVER_MSG[await serverState(port)](port));
    } else if (cmd === 'quitar') {
      const r = cp.disconnect();
      console.log(r.changed || r.wasConnected ? `Copilot desconectado. Quité solo lo de Agent Office de ${r.file}.` : 'Copilot no estaba conectado: no cambié nada.');
    } else {
      const s = cp.status(), p = s.port || port;
      console.log(`Conectado: ${s.connected ? 'sí' : 'no'}\nHooks instalados: ${s.hooksInstalled ? 'sí' : 'no'} (${s.hooksFile})`);
      for (const m of s.missing) console.log(`OJO: los hooks apuntan a una ruta que ya no existe: ${m}\n  Ejecuta «node scripts/copilot.js conectar» otra vez.`);
      if (s.link) console.log('OJO: tu archivo de hooks de Copilot es un enlace (atajo a otro archivo). Agent Office no lo toca: reemplázalo por un archivo normal para poder conectar.');
      if (!s.readable) console.log('No pude leer tu archivo de hooks de Copilot (¿error de formato?).');
      console.log(SERVER_MSG[await serverState(p)](p));
      console.log(s.lastEvents.length ? `Últimos eventos recibidos de Copilot (${s.logFile}):\n  ${s.lastEvents.join('\n  ')}` : 'Todavía no ha llegado ningún evento de Copilot.');
    }
    return 0;
  } catch (e) {
    console.error(`ERROR: ${e.message} No cambié tu configuración de hooks.${cmd === 'quitar' && cp.isConnected() ? ' Copilot sigue conectado: corrige ese archivo y vuelve a ejecutar «quitar».' : ''}`);
    return 1;
  }
}

module.exports = { parsePort };
if (require.main === module) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
