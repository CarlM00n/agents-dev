#!/usr/bin/env node
// Ejecutor de la prueba automática del servidor: arranca el servidor en un puerto aparte y corre EN ORDEN
// los archivos de scripts/tests/ (comparten el servidor, los datos temporales y los puertos 4781–4799; las pruebas 25–35 usan además 4761–4779: no en paralelo).
// Cada archivo manda eventos «como si fueran de Claude Code» y comprueba el estado. Un fallo termina con código 1 y dice qué archivo falló.
'use strict';
const T = require('./tests/helpers');
const { spawn, path, fs, PORT, DATA, base, J, wait, stopSrv } = T;

const ARCHIVOS = fs.readdirSync(path.join(__dirname, 'tests')).filter((f) => /^\d\d-.*\.js$/.test(f)).sort();

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], {
    env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: DATA, HOME: DATA, USERPROFILE: DATA, OFFICE_TICK_MS: '250', OFFICE_NO_SEED: '1', OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1' }, stdio: 'inherit',
  });
  T.srv = srv;
  let actual = '(arranque)';
  try {
    for (let i = 0; i < 30; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }

    await J('PUT', '/api/settings', { ecoMode: false }); // las pruebas generales cubren el comportamiento sin ahorro (0.10.2)
    for (const f of ARCHIVOS) {
      actual = f;
      await require('./tests/' + f)(T);
    }

    console.log('✔ Todas las pruebas del servidor pasaron');
  } catch (e) {
    console.error('✘ Falló una prueba en scripts/tests/' + actual + ':', e.message, ((e.stack || '').split('\n').find((l) => /tests[\\/].*\.js/.test(l)) || '').trim());
    process.exitCode = 1;
  } finally {
    await stopSrv(srv);
    fs.rmSync(DATA, { recursive: true, force: true });
  }
})();
