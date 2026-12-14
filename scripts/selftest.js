#!/usr/bin/env node
// Ejecutor de la prueba automática del servidor: arranca el servidor en un puerto aparte y corre EN ORDEN
// los archivos de scripts/tests/ (comparten el servidor, los datos temporales y los puertos 4781–4799; las pruebas 25–35 usan además 4761–4779: no en paralelo).
// Cada archivo manda eventos «como si fueran de Claude Code» y comprueba el estado. Un fallo termina con código 1 y dice qué archivo falló.
'use strict';
const T = require('./tests/helpers');
const { spawn, path, fs, PORT, DATA, base, J, wait, stopSrv } = T;

const FILE_MS = Number(process.env.OFFICE_TEST_FILE_MS) || 10 * 60e3; // tope por archivo: nada se queda colgado sin avisar
const conTope = (p, f) => { let t; return Promise.race([p, new Promise((_, j) => { t = setTimeout(() => j(Object.assign(new Error(`${f} no terminó en ${FILE_MS / 1000} s: se detiene y se cierran sus procesos`), { colgada: true })), FILE_MS); })]).finally(() => clearTimeout(t)); };
const ARCHIVOS = fs.readdirSync(path.join(__dirname, 'tests')).filter((f) => /^\d\d-.*\.js$/.test(f)).sort();

(async () => {
  await require('./tests/lock').lockTests();
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], {
    env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: DATA, HOME: DATA, USERPROFILE: DATA, OFFICE_TICK_MS: '250', OFFICE_NO_SEED: '1', OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1' }, stdio: 'inherit',
  });
  T.srv = srv;
  let actual = '(arranque)', colgada = false;
  try {
    for (let i = 0; i < 30; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }

    await J('PUT', '/api/settings', { ecoMode: false }); // las pruebas generales cubren el comportamiento sin ahorro (0.10.2)
    for (const f of ARCHIVOS) {
      actual = f;
      await conTope(require('./tests/' + f)(T), f);
    }

    console.log('✔ Todas las pruebas del servidor pasaron');
  } catch (e) {
    console.error('✘ Falló una prueba en scripts/tests/' + actual + ':', e.message, ((e.stack || '').split('\n').find((l) => /tests[\\/].*\.js/.test(l)) || '').trim());
    process.exitCode = 1;
    colgada = !!e.colgada;
  } finally {
    await stopSrv(srv);
    fs.rmSync(DATA, { recursive: true, force: true });
    if (colgada) process.exit(1); // la prueba atascada seguiría viva: al salir se matan sus procesos (helpers.js)
  }
})();
