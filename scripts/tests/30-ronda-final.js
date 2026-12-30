'use strict';
// Ronda final 0.13.2: conectar Claude instala TAMBIÉN los comandos de chat (con codex/none no), textos de la bienvenida según IA,
// aviso de agentes sin archivo oculto con «none», mensaje de datos con OFFICE_DATA ya definido y texto del Autopiloto.
// Puerto 4778. HOME/OFFICE_DATA temporales SIEMPRE. NO prueba: Claude Code real, VS Code, ni el navegador (el front se revisa leyendo el código).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait, portFree } = T;
  const SERVER = path.join(T.scriptsDir, '..', 'server', 'server.js');
  const rd = (f) => fs.readFileSync(path.join(T.scriptsDir, '..', 'public', f), 'utf8');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-c30-'));
  let srv;
  try {
    assert.ok(await portFree(4778), 'puerto 4778 ocupado');
    const env = { ...process.env, HOME: D, USERPROFILE: D, OFFICE_PORT: '4778', OFFICE_DATA: path.join(D, 'data'), OFFICE_NO_AUTH: '1', OFFICE_NO_CHAT_TASKS: '1', PATH: '/nonexistent-ao' };
    delete env.OFFICE_NO_SEED; delete env.OFFICE_CLAUDE_DIR; delete env.CODEX_HOME;
    srv = spawn(process.execPath, [SERVER], { env, stdio: 'inherit' });
    const b = 'http://127.0.0.1:4778';
    const call = async (m, p, body) => { const r = await fetch(b + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch { /* */ } return { status: r.status, body: j }; };
    for (let i = 0; i < 50; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
    const cdir = path.join(D, '.claude', 'commands'), adir = path.join(D, '.claude', 'agents');
    // primer uso: «Aún no tengo ninguna» -> Crear mi equipo -> Conectar Claude
    assert.strictEqual((await call('POST', '/api/provider', { provider: 'none' })).status, 200);
    const s = await call('POST', '/api/setup', { mode: 'dev' });
    assert.strictEqual(s.status, 200); assert.ok(s.body.deferred);
    assert.ok(!fs.existsSync(cdir) && !fs.existsSync(adir), 'con none no se toca ~/.claude');
    assert.strictEqual((await call('POST', '/api/provider/connect', { provider: 'none' })).status, 400);
    assert.ok(!fs.existsSync(cdir), 'con none no se instalan comandos');
    const c = await call('POST', '/api/provider', { provider: 'claude' }); assert.strictEqual(c.status, 200);
    const k = await call('POST', '/api/provider/connect', { provider: 'claude' });
    assert.strictEqual(k.status, 200, JSON.stringify(k.body));
    assert.ok(k.body.commands && k.body.commands.ok, 'la respuesta trae commands');
    assert.ok(!JSON.stringify(k.body.commands).includes(D), 'sin ruta completa');
    for (const n of ['PO-Plan', 'tarea', 'oficina', 'revisar']) assert.ok(fs.existsSync(path.join(cdir, n + '.md')), 'falta el comando ' + n);
    assert.strictEqual(fs.readdirSync(adir).filter((f) => f.endsWith('.md')).length, 8, '8 agentes');
    // idempotente: segunda conexión, sin duplicar
    const before = fs.readdirSync(cdir).sort().join();
    const k2 = await call('POST', '/api/provider/connect', { provider: 'claude' });
    assert.strictEqual(k2.status, 200); assert.ok(k2.body.commands.ok);
    assert.strictEqual(fs.readdirSync(cdir).sort().join(), before);
    // comando en enlace simbólico: error claro y los hooks siguen conectados
    if (process.platform !== 'win32') {
      const f = path.join(cdir, 'tarea.md'); const ext = path.join(D, 'ajeno.md'); fs.writeFileSync(ext, 'x'); fs.rmSync(f); fs.symlinkSync(ext, f);
      const k3 = await call('POST', '/api/provider/connect', { provider: 'claude' });
      assert.strictEqual(k3.status, 200); assert.strictEqual(k3.body.commands.ok, false);
      assert.ok(/enlace simb/.test(k3.body.commandsError), k3.body.commandsError);
      assert.strictEqual(fs.readFileSync(ext, 'utf8'), 'x', 'no escribe a través del enlace');
      fs.rmSync(f);
    }
    // con codex se instalan sus skills, no los comandos de Claude
    fs.rmSync(cdir, { recursive: true, force: true });
    await call('POST', '/api/provider', { provider: 'codex' });
    const kc = await call('POST', '/api/provider/connect', { provider: 'codex' });
    assert.deepStrictEqual(kc.body.commands.ias, ['codex'], 'codex instala sus skills'); assert.ok(!fs.existsSync(cdir));

    // textos del front
    const mod = rd('ui-modals.js'), app = rd('app.js'), brd = rd('ui-board.js');
    assert.ok(/prov === 'claude' \|\| prov === 'both' \? '<p class="mut small">Prueba: en el chat escribe/.test(mod), 'Prueba: /PO-Plan solo con claude/both');
    assert.ok(/\['codex', 'none'\]\.includes\(S\.settings && S\.settings\.provider\)/.test(app), 'sin banner de agentes con none');
    assert.ok(brd.includes('Estado: activado.') && brd.includes('Estado: apagado.') && !/ap \? 'activado:/.test(brd), 'texto del autopiloto');
    // mensaje de datos
    const m = require(path.join(T.scriptsDir, 'office.js'));
    const old = process.env.OFFICE_DATA;
    try {
      process.env.OFFICE_DATA = '/x/y';
      const t1 = m.dataMessage('/x/y'); assert.ok(t1.includes('Elige otra carpeta en OFFICE_DATA o da permiso de escritura') && !t1.includes('usa OFFICE_DATA'), t1);
      delete process.env.OFFICE_DATA;
      const t2 = m.dataMessage('/x/y'); assert.ok(t2.includes('usa OFFICE_DATA=<otra carpeta>') && t2.includes('Documentos'), t2);
    } finally { if (old === undefined) delete process.env.OFFICE_DATA; else process.env.OFFICE_DATA = old; }
  } finally {
    if (srv) { srv.kill('SIGTERM'); const t = Date.now(); while (Date.now() - t < 6000 && !(await portFree(4778))) await wait(100); }
    fs.rmSync(D, { recursive: true, force: true });
  }
};
