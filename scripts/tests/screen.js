'use strict';
// Ayudas COMUNES de las pruebas de PANTALLA (25 y 27): servidor aparte, Chrome sin cabeza por CDP y limpieza verificada.
// NO es una prueba (el ejecutor solo corre archivos que empiezan por dos dígitos). Lo usan 25-bienvenida-pantalla.js y 27-pantalla-correcciones.js.
// Qué hace: arranca cada servidor en un puerto LIBRE (falla claro si está ocupado o si el proceso muere), abre Chrome con puerto de
// depuración que elige el sistema (nunca se engancha a un Chrome viejo), espera a que cargue la página, reintenta clics sensibles y,
// al cerrar, mata Chrome y su grupo y comprueba que no quedó ningún proceso ni puerto abierto.
const { spawnSync } = require('child_process');
const CDP_MS = Number(process.env.OFFICE_CDP_MS) || 60000; // tope de cada orden a Chrome: sin él, un Chrome atascado colgaba las pruebas

module.exports = (T, CHROME) => {
  const { assert, fs, os, path, spawn, wait, stopSrv, portFree } = T;
  const SERVER = path.join(T.scriptsDir, '..', 'server', 'server.js');
  const dirs = [], procs = [], chromes = [];
  const mk = (n) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), n)); dirs.push(d); return d; };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const leftovers = (profile) => { const r = spawnSync('pgrep', ['-f', profile], { encoding: 'utf8' }); return (r.stdout || '').split('\n').map((x) => +x).filter((x) => x && x !== process.pid); };
  const untilFn = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };

  const boot = async (port, { seed, preset }) => {
    assert.ok(await portFree(port), `puerto ${port} ocupado antes de arrancar el servidor de la prueba`);
    const home = mk('ao-c25h-'), data = path.join(home, 'data'); fs.mkdirSync(data, { recursive: true });
    for (const [f, v] of Object.entries(preset || {})) fs.writeFileSync(path.join(data, f), JSON.stringify(v));
    const env = { ...process.env, HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: data, OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1', OFFICE_NO_AUTH: '1' };
    delete env.CODEX_HOME; delete env.OFFICE_CLAUDE_DIR; if (!seed) env.OFFICE_NO_SEED = '1'; else delete env.OFFICE_NO_SEED;
    const srv = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'ignore', 'pipe'] }); procs.push(srv); srv.__port = port;
    let err = ''; srv.stderr.on('data', (d) => { err = (err + d).slice(-600); });
    const t0 = Date.now(); let up = false;
    while (Date.now() - t0 < 30000 && !up) {
      if (srv.exitCode !== null || srv.signalCode) assert.fail(`el servidor de la prueba salió (código ${srv.exitCode}) en el puerto ${port}: ${err.trim()}`);
      try { up = (await fetch(`http://127.0.0.1:${port}/api/state`, { signal: AbortSignal.timeout(5000) })).ok; } catch { await wait(100); }
    }
    assert.ok(up, `el servidor de la prueba no respondió en 30 s (puerto ${port})`);
    assert.ok(srv.exitCode === null && !srv.signalCode, `el servidor de la prueba murió justo al arrancar (puerto ${port}): ${err.trim()}`);
    return { srv, port, home, url: `http://127.0.0.1:${port}/` };
  };
  const stop = async (o) => { await stopSrv(o.srv, o.port); };

  // `slow`: archivo que se entrega con 1,5 s de retraso (para provocar carreras de carga sin depender de la suerte)
  const browser = async (url, width, { slow } = {}) => {
    const profile = mk('ao-c25c-');
    const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--use-mock-keychain', '--password-store=basic', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', detached: true });
    chromes.push({ ch, profile });
    const portFile = path.join(profile, 'DevToolsActivePort'); let dbg = 0;
    assert.ok(await untilFn(() => { try { dbg = +fs.readFileSync(portFile, 'utf8').split('\n')[0]; return dbg > 0; } catch { return false; } }, 30000), 'Chrome sin cabeza no publicó su puerto de depuración');
    let targets;
    assert.ok(await untilFn(async () => { try { const t = await (await fetch(`http://127.0.0.1:${dbg}/json`, { signal: AbortSignal.timeout(5000) })).json(); if (t.some((x) => x.type === 'page')) { targets = t; return true; } } catch { /* aún no */ } return false; }, 30000), 'Chrome sin cabeza arrancó');
    const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r, j) => {
      const t = setTimeout(() => j(new Error(`Chrome sin cabeza no aceptó la conexión (CDP) en ${CDP_MS / 1000} s`)), CDP_MS);
      ws.onopen = () => { clearTimeout(t); r(); }; ws.onerror = () => { clearTimeout(t); j(new Error('no se pudo conectar con Chrome (CDP)')); };
    });
    let id = 0, loads = 0; const pend = new Map(), errors = [];
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } if (d.method === 'Page.loadEventFired') loads++; if (d.method === 'Fetch.requestPaused') setTimeout(() => send('Fetch.continueRequest', { requestId: d.params.requestId }).catch(() => {}), 1500); if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; errors.push(((x.exception || {}).description || x.text || '')); } };
    const send = (method, params) => new Promise((r, j) => {
      const i = ++id;
      const t = setTimeout(() => { pend.delete(i); j(new Error(`Chrome sin cabeza no respondió a ${method} en ${CDP_MS / 1000} s (la prueba se detiene y cierra sus procesos)`)); }, CDP_MS);
      pend.set(i, (d) => { clearTimeout(t); r(d); });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const ev = async (expr) => { const r = (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result; return r && r.result && r.result.value; }; // sin `result` si la página se está recargando
    const until = (expr, ms = 25000) => untilFn(() => ev(expr), Math.max(ms, 20000)); // plazo mínimo 20 s: en un equipo cargado Chrome tarda
    const loaded = async (n) => { assert.ok(await untilFn(() => loads >= n, 30000), 'la página no terminó de cargar (load) en 30 s'); };
    await send('Runtime.enable'); await send('Page.enable');
    if (slow) await send('Fetch.enable', { patterns: [{ urlPattern: '*' + slow }] });
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const n0 = loads; await send('Page.navigate', { url }); await loaded(n0 + 1);
    // clic con reintento: si la pantalla se repinta justo antes, el clic se pierde; se repite hasta que se cumple `done` (o se agota el plazo)
    const click = async (sel, done, ms = 20000) => {
      const q = JSON.stringify(sel), t = Date.now();
      while (Date.now() - t < ms) {
        await ev(`(()=>{const e=document.querySelector(${q});if(e)e.click()})()`);
        if (await untilFn(() => ev(done), 2500)) return true;
      }
      return false;
    };
    // «estable»: la condición se cumple en varias lecturas seguidas (la pantalla ya no se repinta); sustituye a las esperas fijas
    const stable = async (expr, n = 5, ms = 20000) => { const t = Date.now(); let k = 0; while (Date.now() - t < ms) { if (await ev(expr)) { if (++k >= n) return true; } else k = 0; await wait(100); } return false; };
    // recargar: no basta con contar eventos «load» (podría llegar uno atrasado de la página anterior); se marca la página y se espera a la NUEVA, ya cargada
    const reload = async () => {
      await send('Runtime.evaluate', { expression: 'window.__vieja = 1; location.reload()' });
      assert.ok(await untilFn(async () => { const r = (await send('Runtime.evaluate', { expression: "!window.__vieja && document.readyState === 'complete'", returnByValue: true })).result; return !!(r && r.result && r.result.value); }, 30000), 'la página no terminó de recargar en 30 s');
    };
    const close = async () => {
      try { ws.close(); } catch { /* ya cerrado */ }
      for (const sig of ['SIGTERM', 'SIGKILL']) {
        try { process.kill(-ch.pid, sig); } catch { /* ya cerrado */ }
        if (await untilFn(() => !alive(ch.pid) && !leftovers(profile).length, 6000)) break;
      }
      for (const p of leftovers(profile)) { try { process.kill(p, 'SIGKILL'); } catch { /* ya cerrado */ } }
      assert.ok(await untilFn(() => !leftovers(profile).length, 6000), 'Chrome sin cabeza no se cerró del todo (quedan procesos con ' + profile + ')');
    };
    // los errores de WebGL son normales sin tarjeta gráfica (la vista cae a 2D): no cuentan
    const shot = async () => (await send('Page.captureScreenshot', { format: 'png' })).result.data; // PNG en base64 (solo para revisar a mano)
    return { ev, until, click, stable, reload, shot, errors: () => errors.filter((e) => !/WebGL/i.test(e)), close };
  };

  // limpieza final (en `finally`): mata lo que quedara, borra carpetas y comprueba que no quedó nada vivo ni ningún puerto abierto
  const cleanup = async () => {
    const problems = [];
    for (const c of chromes) { try { process.kill(-c.ch.pid, 'SIGKILL'); } catch { /* ya cerrado */ } for (const p of leftovers(c.profile)) { try { process.kill(p, 'SIGKILL'); } catch { /* ya cerrado */ } } }
    for (const p of procs) { if (p.exitCode === null && !p.signalCode) { try { await stopSrv(p, p.__port); } catch { /* ya cerrado */ } } }
    for (const c of chromes) if (!(await untilFn(() => !leftovers(c.profile).length, 6000))) problems.push('quedó Chrome sin cabeza (' + c.profile + ')');
    for (const p of procs) { if (p.exitCode === null && !p.signalCode) problems.push('quedó un servidor de prueba vivo (puerto ' + p.__port + ')'); else if (!(await untilFn(() => portFree(p.__port), 6000))) problems.push('el puerto ' + p.__port + ' sigue abierto'); }
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // Linux: Chrome puede tardar en soltar su perfil
    return problems;
  };
  return { boot, browser, stop, cleanup };
};
