'use strict';
// Adaptador EXPERIMENTAL de Antigravity (lib/antigravity.js, hook --antigravity, ids ag:, scripts/antigravity.js).
// Puerto 4757 (servidor simulado). HOME temporal siempre. NO prueba un Antigravity real.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, http, J, state, DATA } = T;
  const ag = require(path.join(T.scriptsDir, '..', 'lib', 'antigravity.js'));
  const HOOK = path.join(T.scriptsDir, '..', 'hooks', 'agent-office-report.js');
  const CLI = path.join(T.scriptsDir, 'antigravity.js');
  const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));
  const run = (script, args, home, input) => new Promise((res) => {
    const c = spawn(process.execPath, [script, ...args], { env: { ...process.env, HOME: home, USERPROFILE: home } });
    let o = '', e = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (e += d));
    c.on('exit', (status) => res({ status, stdout: o, stderr: e })); c.stdin.end(input || '');
  });

  // ---- 1) hooks.json: formato, conserva lo ajeno, idempotente, quitar, errores
  {
    const H = tmp('ao-ag-'), file = ag.hooksFile({ home: H });
    try {
      assert.strictEqual(ag.removeHooks({ home: H }).changed, false); assert.ok(!fs.existsSync(path.join(H, '.gemini')), 'quitar sin nada no crea carpetas');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const foreign = { 'mi-linter': { PostToolUse: [{ matcher: 'run_command', hooks: [{ command: './lint.sh' }] }] } };
      fs.writeFileSync(file, JSON.stringify(foreign));
      assert.ok(ag.connect({ home: H }).changed && fs.existsSync(file + '.bak-agent-office'), 'respaldo');
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.deepStrictEqual(j['mi-linter'], foreign['mi-linter']);
      const ours = j['agent-office'];
      assert.deepStrictEqual(Object.keys(ours), ['SessionStart', 'PreInvocation', 'PostToolUse', 'Stop'], 'sin PreToolUse');
      assert.strictEqual(ours.PostToolUse[0].matcher, '*');
      assert.ok(ours.Stop[0].command === `"${process.execPath}" "${ag.scriptFile({ home: H })}" --antigravity --event=Stop` && ours.Stop[0].timeout > 0);
      assert.ok(fs.existsSync(ag.scriptFile({ home: H })) && ag.isConnected({ home: H }));
      assert.strictEqual(ag.connect({ home: H }).changed, false, 'idempotente');
      ag.disconnect({ home: H });
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), foreign);
      assert.ok(!ag.isConnected({ home: H }));
      fs.writeFileSync(file, '{ // comentario'); assert.throws(() => ag.connect({ home: H }), (e) => e.code === 'BADJSON'); assert.ok(!ag.isConnected({ home: H }));
      fs.writeFileSync(file, JSON.stringify({ 'agent-office': { Stop: [{ command: 'otro' }] } })); assert.throws(() => ag.connect({ home: H }), (e) => e.code === 'FOREIGN');
      const OUT = tmp('ao-ag-out-'); fs.writeFileSync(path.join(OUT, 'x.json'), '{}'); fs.rmSync(file); fs.symlinkSync(path.join(OUT, 'x.json'), file);
      assert.throws(() => ag.connect({ home: H }), (e) => e.code === 'LINK'); assert.strictEqual(fs.readFileSync(path.join(OUT, 'x.json'), 'utf8'), '{}');
      fs.rmSync(OUT, { recursive: true, force: true });
    } finally { fs.rmSync(H, { recursive: true, force: true }); }
  }

  // ---- 2) el hook: salida neutra, sale 0, no manda ni registra contenido
  {
    const H = tmp('ao-ag-h-'), got = [];
    const stub = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => { got.push({ url: rq.url, body: b }); rs.end('{"context":"X","hookOutput":{"decision":"continue"}}'); }); });
    await new Promise((r) => stub.listen(4757, '127.0.0.1', r));
    const input = JSON.stringify({ hookEventName: 'PostToolUse', conversationId: 'c1', cwd: '/secreto/mi-app', lastUserInput: 'CLAVE-PRIVADA', toolCall: { id: 't', name: 'run_command', args: { CommandLine: 'CLAVE-PRIVADA' } }, result: 'CLAVE-PRIVADA' });
    try {
      for (const [ev, out] of [['SessionStart', '{}'], ['PreInvocation', '{}'], ['PostToolUse', '{}'], ['Stop', '{"decision":""}']]) {
        const r = await run(HOOK, ['4757', '--antigravity', '--event=' + ev], H, input);
        assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, out + '\n', ev); assert.strictEqual(r.stderr, '');
      }
      const broken = await run(HOOK, ['4757', '--antigravity', '--event=Stop'], H, '{ no json'); assert.strictEqual(broken.stdout, '{"decision":""}\n'); assert.strictEqual(broken.status, 0);
      assert.strictEqual(got.length, 4); assert.ok(got.every((g) => g.url === '/api/antigravity/hook'), 'nunca /api/hook');
      assert.ok(!got.some((g) => /CLAVE|secreto/.test(g.body)), 'sin prompts, argumentos ni rutas');
      assert.strictEqual(JSON.parse(got[0].body).folder, 'mi-app');
    } finally { stub.close(); }
    const off = await run(HOOK, ['4757', '--antigravity', '--event=Stop'], H, input); assert.strictEqual(off.stdout, '{"decision":""}\n'); assert.strictEqual(off.status, 0);
    const lf = ag.logFile({ home: H }), log = fs.readFileSync(lf, 'utf8');
    assert.ok(/ Stop campos: hookEventName,conversationId,cwd,lastUserInput,toolCall,result \| toolCall: id,name,args$/m.test(log), log);
    assert.ok(!/CLAVE|secreto|mi-app|c1|run_command/.test(log), 'el registro no guarda valores');
    fs.writeFileSync(lf, 'x\n'.repeat(50000)); await run(HOOK, ['4757', '--antigravity', '--event=Stop'], H, input);
    assert.ok(fs.statSync(lf).size < 40000, 'tope de tamaño');
    fs.rmSync(H, { recursive: true, force: true });
  }

  // ---- 3) servidor: solo si está conectado; observa sin crear tareas ni cambiar reportsCwd
  {
    const send = (o) => J('POST', '/api/antigravity/hook', { conversationId: 'conv1', folder: 'app-ag', ...o });
    let r = await send({ event: 'SessionStart' }); assert.strictEqual(r.body.accepted, false, 'sin conectar se ignora');
    assert.ok(!(await state()).agents.some((a) => a.id.startsWith('ag:')));
    ag.connect({ home: DATA });
    try {
      const before = await state();
      const settingsFile = path.join(DATA, 'settings.json');
      const cwdBefore = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')).reportsCwd : undefined;
      for (const event of ['SessionStart', 'PreInvocation']) assert.strictEqual((await send({ event })).body.accepted, true);
      await send({ event: 'PostToolUse', tool: 'run_command' });
      await send({ event: 'PostToolUse', tool: 'read_file', conversationId: 'conv2', rootConversationId: 'conv1' });
      let st = await state();
      const main = st.agents.find((a) => a.id === 'ag:conv1'), sub = st.agents.find((a) => a.id === 'ag:conv1:a:conv2');
      assert.ok(main && main.source === 'antigravity' && main.name === 'app-ag' && main.status === 'working' && main.tools === 1, JSON.stringify(main));
      assert.ok(sub && sub.parentId === 'ag:conv1' && sub.kind === 'sub');
      await send({ event: 'Stop', conversationId: 'conv2', rootConversationId: 'conv1' });
      await send({ event: 'Stop' });
      st = await state();
      assert.strictEqual(st.agents.find((a) => a.id === 'ag:conv1').status, 'idle');
      assert.strictEqual(st.agents.find((a) => a.id === 'ag:conv1:a:conv2').status, 'done');
      assert.strictEqual(st.tasks.length, before.tasks.length); assert.strictEqual(st.cards.length, before.cards.length); assert.strictEqual(st.ideas.length, before.ideas.length);
      assert.strictEqual(st.workflow.findings.length, before.workflow.findings.length);
      assert.strictEqual(fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')).reportsCwd : undefined, cwdBefore);
      assert.strictEqual((await send({ event: 'PreToolUse' })).body.accepted, false);
      assert.strictEqual((await J('GET', '/api/antigravity/status')).body.antigravity, true);
    } finally { ag.disconnect({ home: DATA }); }
    r = await send({ event: 'SessionStart' }); assert.strictEqual(r.body.accepted, false, 'tras quitar se ignora');
  }

  // ---- 4) comando de usuario
  {
    const H = tmp('ao-ag-cli-');
    try {
      const c = await run(CLI, ['conectar', '--puerto', '4757'], H); assert.strictEqual(c.status, 0, c.stderr); assert.ok(/conectado/.test(c.stdout) && /No hay ningún Agent Office/.test(c.stdout));
      assert.ok(ag.status({ home: H }).hooksInstalled);
      const e = await run(CLI, ['estado'], H); assert.ok(/Conectado: sí/.test(e.stdout) && /puerto 4757/.test(e.stdout), e.stdout);
      const q = await run(CLI, ['quitar'], H); assert.ok(/desconectado/.test(q.stdout));
      assert.ok(!ag.status({ home: H }).hooksInstalled);
      assert.strictEqual((await run(CLI, ['otra'], H)).status, 1);
    } finally { fs.rmSync(H, { recursive: true, force: true }); }
  }
};
