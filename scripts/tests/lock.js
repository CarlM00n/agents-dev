'use strict';
// Candado de las pruebas: usan puertos fijos, así que dos «npm test» a la vez se pisarían con errores confusos.
// El candado es un puerto local (se libera solo aunque el proceso muera). NO es una prueba: solo lo usan los ejecutores.
const net = require('net');
const LOCK_PORT = 4759;
const lockTests = () => new Promise((resolve) => {
  if (process.env.AGENT_OFFICE_TEST_LOCK) return resolve(); // proceso hijo de unas pruebas que ya tienen el candado
  const s = net.createServer((c) => c.destroy());
  s.once('error', (e) => {
    if (e.code !== 'EADDRINUSE') return resolve(); // sin candado, pero las pruebas pueden seguir
    console.error(`✘ Ya hay otras pruebas de Agent Office corriendo en esta computadora (puerto ${LOCK_PORT} ocupado). Usan los mismos puertos: espera a que terminen y vuelve a lanzar «npm test».`);
    process.exit(1);
  });
  s.listen(LOCK_PORT, '127.0.0.1', () => { s.unref(); process.env.AGENT_OFFICE_TEST_LOCK = '1'; resolve(); });
});
module.exports = { LOCK_PORT, lockTests };
