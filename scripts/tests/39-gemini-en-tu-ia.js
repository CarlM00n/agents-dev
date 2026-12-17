'use strict';
// «Gemini» en «Tu IA» (experimental): rutas /api/gemini*, settings.gemini y refresco del script al arrancar.
// Servidor principal (4799) y otro propio en 4780 con HOME temporal. NO prueba un Antigravity real.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, J, state, DATA, stopSrv, wait } = T;
  const ag = require(path.join(T.scriptsDir, '..', 'lib', 'antigravity.js'));
  const HOOK = path.join(T.scriptsDir, '..', 'hooks', 'agent-office-report.js');
  const o = { home: DATA }, file = ag.hooksFile(o);
  const st = async () => (await J('GET', '/api/gemini/status')).body;
  const post = (p, b) => J('POST', '/api/gemini' + p, b || {});
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));

  fs.rmSync(path.join(DATA, '.gemini'), { recursive: true, force: true });
  const provider = (await state()).settings.provider;
  try {
    // ---- estado inicial y elección sin conectar
    let s = await st();
    assert.deepStrictEqual(Object.keys(s), ['ok', 'gemini', 'connected', 'hooksInstalled', 'readable', 'detail', 'state', 'label', 'hooksFile', 'lastEvents', 'experimental', 'reason', 'missingEvents']);
    assert.ok(!s.gemini && !s.connected && s.readable && s.experimental && s.hooksFile === '~/.gemini/config/hooks.json', JSON.stringify(s));
    assert.strictEqual((await post('', {})).status, 400);
    let r = await post('', { enabled: true });
    assert.ok(r.status === 200 && r.body.changed && r.body.status.gemini && !r.body.status.connected, r.text);
    assert.strictEqual((await state()).settings.gemini, true);
    assert.ok(!fs.existsSync(file), 'elegir no escribe hooks');

    // ---- conectar / repetir / quitar
    r = await post('/connect');
    assert.ok(r.status === 200 && r.body.ok && r.body.changed && r.body.status.state === 'connected', r.text);
    assert.ok(read()['agent-office'].Stop[0].command.includes(' 4799 --antigravity --event=Stop'));
    assert.strictEqual(fs.readFileSync(ag.scriptFile(o), 'utf8'), fs.readFileSync(HOOK, 'utf8'));
    assert.strictEqual((await post('/connect')).body.changed, false);
    r = await post('/disconnect');
    assert.ok(r.body.ok && r.body.changed && !r.body.status.connected && r.body.status.gemini, r.text);
    assert.strictEqual(read()['agent-office'], undefined);

    // ---- lo hecho por consola se ve igual; dejar de usar Gemini quita la conexión
    await post('', { enabled: false });
    ag.connect({ ...o, port: 4747 });
    s = await st();
    assert.ok(s.connected && s.gemini && s.state === 'needs-install' && /volver a conectar/.test(s.label), 'puerto distinto: ' + JSON.stringify(s));
    r = await post('', { enabled: false });
    assert.ok(r.body.ok && !r.body.status.connected && !r.body.status.gemini && !ag.isConnected(o), r.text);

    // ---- errores: claros, con código y sin tocar nada
    const bad = async (code) => {
      const x = await post('/connect');
      assert.ok(x.status === 400 && x.body.ok === false && x.body.code === code && x.body.error && !x.body.error.includes(DATA), x.text);
      assert.ok(!ag.isConnected(o));
    };
    fs.writeFileSync(file, '{ roto'); await bad('BADJSON'); assert.strictEqual((await st()).readable, false);
    fs.writeFileSync(file, JSON.stringify({ 'agent-office': { Stop: [{ command: 'ajeno' }] } })); await bad('FOREIGN');
    const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-gm-out-'));
    try { fs.writeFileSync(path.join(OUT, 'x.json'), '{}'); fs.rmSync(file); fs.symlinkSync(path.join(OUT, 'x.json'), file); await bad('LINK'); }
    finally { fs.rmSync(OUT, { recursive: true, force: true }); }
    fs.rmSync(file, { force: true });
    assert.strictEqual((await state()).settings.provider, provider, 'provider no cambia');
  } finally { ag.disconnect(o); await post('', { enabled: false }); fs.rmSync(path.join(DATA, '.gemini'), { recursive: true, force: true }); }

  // ---- Node real cuando el servidor corre dentro del editor (Electron)
  assert.strictEqual(ag.nodePath({ electron: true, execPath: '/x/Code Helper', env: { PATH: path.dirname(process.execPath) }, extra: [] }), path.join(path.dirname(process.execPath), path.basename(process.execPath)));

  // ---- solo Gemini desde la bienvenida: nada bloqueado, sin ~/.claude, y el script se pone al día al arrancar
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-gm-')), PORT = 4780;
  const env = { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: path.join(H, 'data'), HOME: H, USERPROFILE: H };
  delete env.OFFICE_NO_SEED;
  const call = async (m, p, b) => { const x = await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: x.status, body: await x.json() }; };
  const boot = async () => {
    const srv = spawn(process.execPath, [path.join(T.scriptsDir, '..', 'server', 'server.js')], { env, stdio: 'ignore' });
    for (let i = 0; i < 50; i++) { try { await call('GET', '/api/state'); return srv; } catch { await wait(100); } }
    throw new Error('el servidor de la prueba no arrancó');
  };
  let srv;
  try {
    srv = await boot();
    assert.strictEqual((await call('GET', '/api/state')).body.settings.needsProvider, true);
    assert.strictEqual((await call('POST', '/api/provider', { provider: 'none' })).status, 200);
    assert.strictEqual((await call('POST', '/api/gemini/connect', {})).body.ok, true);
    const set = await call('POST', '/api/setup', { mode: 'dev' });
    assert.ok(set.body.ok && set.body.deferred && /Gemini/.test(set.body.notice), JSON.stringify(set.body));
    const s = (await call('GET', '/api/state')).body.settings;
    assert.ok(s.provider === 'none' && s.gemini && !s.needsProvider && !s.needsSetup && s.pendingExport, JSON.stringify(s));
    assert.ok(/Gemini/.test((await call('POST', '/api/registry/export-all', {})).body.notice));
    assert.ok(/Gemini/.test((await call('POST', '/api/provider/connect', {})).body.error));
    await stopSrv(srv, PORT);
    fs.writeFileSync(ag.scriptFile({ home: H }), 'viejo');
    srv = await boot();
    assert.strictEqual(fs.readFileSync(ag.scriptFile({ home: H }), 'utf8'), fs.readFileSync(HOOK, 'utf8'), 'script al día');
    assert.ok(!fs.existsSync(path.join(H, '.claude')), 'sin tocar ~/.claude');
  } finally { if (srv) await stopSrv(srv, PORT); fs.rmSync(H, { recursive: true, force: true }); }
};
