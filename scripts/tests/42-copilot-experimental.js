'use strict';
// Adaptador EXPERIMENTAL de GitHub Copilot (lib/copilot.js, hook --copilot, ids gh:, scripts/copilot.js) y protección de Claude
// (un hook de Claude ejecutado por Copilot se marca y se descarta). Puerto 4756 (servidor simulado). HOME temporal siempre.
// NO prueba un Copilot real; los nombres de campos son los capturados con Copilot en VS Code 1.150.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, http, J, state, DATA } = T;
  const cop = require(path.join(T.scriptsDir, '..', 'lib', 'copilot.js'));
  const HOOK = path.join(T.scriptsDir, '..', 'hooks', 'agent-office-report.js');
  const CLI = path.join(T.scriptsDir, 'copilot.js');
  const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));
  const run = (script, args, home, input, env) => new Promise((res) => {
    const base = { ...process.env, HOME: home, USERPROFILE: home };
    for (const k of Object.keys(base)) if (/^COPILOT_/.test(k)) delete base[k];
    const c = spawn(process.execPath, [script, ...args], { env: { ...base, ...(env || {}) } });
    let o = '', e = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (e += d));
    c.on('exit', (status) => res({ status, stdout: o, stderr: e })); c.stdin.end(input || '');
  });

  // ---- 1) archivo de hooks: formato, conserva lo ajeno, idempotente, quitar, errores
  {
    const H = tmp('ao-cp-'), file = cop.hooksFile({ home: H });
    try {
      assert.ok(file.endsWith(path.join('.copilot', 'hooks', 'agent-office.json')));
      assert.strictEqual(cop.removeHooks({ home: H }).changed, false); assert.ok(!fs.existsSync(path.join(H, '.copilot')), 'quitar sin nada no crea carpetas');
      assert.ok(cop.connect({ home: H }).changed);
      let j = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.strictEqual(j.version, 1);
      assert.deepStrictEqual(Object.keys(j.hooks), ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'notification']);
      assert.ok(!('PreToolUse' in j.hooks) && !('PermissionRequest' in j.hooks), 'sin eventos que decidan permisos');
      const q = (s) => "'" + s + "'";
      assert.deepStrictEqual(j.hooks.Stop[0], { type: 'command', command: `${q(process.execPath)} ${q(cop.scriptFile({ home: H }))} --copilot --event=Stop`, timeoutSec: 5, timeout: 5 });
      assert.ok(fs.existsSync(cop.scriptFile({ home: H })) && cop.isConnected({ home: H }));
      assert.strictEqual(cop.connect({ home: H }).changed, false, 'idempotente');
      assert.ok(cop.status({ home: H }).hooksInstalled && cop.status({ home: H }).missing.length === 0);
      // quitar: el archivo era solo nuestro, se borra
      cop.disconnect({ home: H }); assert.ok(!fs.existsSync(file) && !cop.isConnected({ home: H }));
      // lo ajeno dentro del mismo archivo se conserva
      const foreign = { version: 1, hooks: { Stop: [{ type: 'command', command: './mi-stop.sh' }], PreToolUse: [{ type: 'command', command: './guard.sh' }] }, otro: true };
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(foreign));
      cop.connect({ home: H }); assert.ok(fs.existsSync(file + '.bak-agent-office'), 'respaldo');
      j = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.strictEqual(j.hooks.Stop.length, 2); assert.strictEqual(j.hooks.Stop[0].command, './mi-stop.sh'); assert.deepStrictEqual(j.hooks.PreToolUse, foreign.hooks.PreToolUse); assert.strictEqual(j.otro, true);
      cop.connect({ home: H, port: 4756 }); assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).hooks.Stop.length, 2, 'volver a conectar no duplica');
      cop.disconnect({ home: H });
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), foreign);
      // errores: no se toca nada
      fs.writeFileSync(file, '{ // comentario'); assert.throws(() => cop.connect({ home: H }), (e) => e.code === 'BADJSON'); assert.ok(!cop.isConnected({ home: H }));
      fs.writeFileSync(file, JSON.stringify({ version: 1, hooks: [1] })); assert.throws(() => cop.connect({ home: H }), (e) => e.code === 'BADJSON');
      const OUT = tmp('ao-cp-out-'); fs.writeFileSync(path.join(OUT, 'x.json'), '{}'); fs.rmSync(file); fs.symlinkSync(path.join(OUT, 'x.json'), file);
      assert.throws(() => cop.connect({ home: H }), (e) => e.code === 'LINK'); assert.strictEqual(fs.readFileSync(path.join(OUT, 'x.json'), 'utf8'), '{}');
      fs.rmSync(OUT, { recursive: true, force: true });
    } finally { fs.rmSync(H, { recursive: true, force: true }); }
  }

  // ---- 2) el hook: sin salida, sale 0, no manda ni registra contenido; y marca/descarta lo que Copilot ejecuta como hook de Claude
  {
    const H = tmp('ao-cp-h-'), got = [];
    const stub = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => { got.push({ url: rq.url, body: b }); rs.end('{"context":"X","hookOutput":{"decision":"continue"}}'); }); });
    await new Promise((r) => stub.listen(4756, '127.0.0.1', r));
    const mk = (o) => JSON.stringify({ session_id: 'S-1', timestamp: 't', cwd: '/secreto/mi-app', prompt: 'CLAVE-PRIVADA', tool_input: { x: 'CLAVE-PRIVADA' }, tool_result: 'CLAVE-PRIVADA', transcript_path: '/secreto/t.jsonl', ...o });
    try {
      for (const [ev, extra] of [['SessionStart', {}], ['UserPromptSubmit', {}], ['PostToolUse', { tool_name: 'Read' }], ['Stop', {}], ['notification', { hook_event_name: 'Notification', session_id: undefined, sessionId: 'S-1', notification_type: 'x' }]]) {
        const r = await run(HOOK, ['4756', '--copilot', '--event=' + ev], H, mk({ hook_event_name: ev, ...extra }));
        assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '', ev); assert.strictEqual(r.stderr, '');
      }
      assert.strictEqual((await run(HOOK, ['4756', '--copilot', '--event=Stop'], H, '{ no json')).status, 0);
      assert.strictEqual(got.length, 5); assert.ok(got.every((g) => g.url === '/api/copilot/hook'), 'nunca /api/hook');
      assert.ok(!got.some((g) => /CLAVE|secreto|t\.jsonl/.test(g.body)), 'sin prompts, argumentos, resultados ni rutas');
      const b0 = JSON.parse(got[0].body); assert.strictEqual(b0.folder, 'mi-app'); assert.strictEqual(b0.sessionId, 'S-1'); assert.ok(/^[0-9a-f]{10}$/.test(b0.project));
      assert.strictEqual(JSON.parse(got[2].body).tool, 'Read');
      const nb = JSON.parse(got[4].body); assert.strictEqual(nb.event, 'Notification'); assert.strictEqual(nb.sessionId, 'S-1', 'acepta sessionId en camelCase');
      // registro de diagnóstico: solo nombres, 0600, con tope
      const lf = cop.logFile({ home: H }), log = fs.readFileSync(lf, 'utf8');
      assert.ok(/ Stop campos: session_id,timestamp,cwd,prompt,tool_input,tool_result,transcript_path,hook_event_name$/m.test(log), log);
      assert.ok(!/CLAVE|secreto|mi-app|S-1/.test(log), 'el registro no guarda valores');
      assert.strictEqual(fs.statSync(lf).mode & 0o777, 0o600);
      fs.writeFileSync(lf, 'x\n'.repeat(50000)); await run(HOOK, ['4756', '--copilot', '--event=Stop'], H, mk({}));
      assert.ok(fs.statSync(lf).size < 40000, 'tope de tamaño');

      // TAREA 1: el hook «de Claude» ejecutado dentro de un hook de Copilot (COPILOT_HOOK_DIR) se marca y no imprime nada
      got.length = 0;
      let r = await run(HOOK, ['4756'], H, mk({ hook_event_name: 'UserPromptSubmit' }), { COPILOT_HOOK_DIR: '/x', COPILOT_CLI: '1', CLAUDE_PROJECT_DIR: '/p' });
      assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '', 'sin contexto ni autopiloto para Copilot');
      assert.strictEqual(got[0].url, '/api/hook'); const m = JSON.parse(got[0].body); assert.strictEqual(m.agent_office_source, 'copilot'); assert.strictEqual(m.hook_event_name, 'UserPromptSubmit');
      r = await run(HOOK, ['4756'], H, '{ roto', { COPILOT_HOOK_DIR: '/x' }); assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, ''); assert.strictEqual(got[1].body, '{}');
      // falso positivo: Claude Code lanzado desde un terminal que heredó COPILOT_CLI / COPILOT_HOME (sin COPILOT_HOOK_DIR) sigue siendo Claude
      r = await run(HOOK, ['4756'], H, mk({ hook_event_name: 'UserPromptSubmit' }), { COPILOT_CLI: '1', COPILOT_HOME: '/h', COPILOT_HOOK_DEPTH: '1', COPILOT_PROJECT_DIR: '/p' });
      assert.ok(!('agent_office_source' in JSON.parse(got[2].body))); assert.ok(/decision/.test(r.stdout), 'Claude conserva su salida');
      // --codex gana a COPILOT_HOOK_DIR
      await run(HOOK, ['4756', '--codex'], H, mk({ hook_event_name: 'Stop' }), { COPILOT_HOOK_DIR: '/x' }); assert.strictEqual(JSON.parse(got[3].body).agent_office_source, 'codex');
    } finally { stub.close(); fs.rmSync(H, { recursive: true, force: true }); }
  }

  // ---- 3) servidor: solo si está conectado; observa sin crear tareas ni cambiar reportsCwd; Claude protegido
  {
    const send = (o) => J('POST', '/api/copilot/hook', { sessionId: 'sess1', folder: 'app-gh', project: 'abc123', ...o });
    let r = await send({ event: 'SessionStart' }); assert.strictEqual(r.body.accepted, false, 'sin conectar se ignora');
    assert.ok(!(await state()).agents.some((a) => a.id.startsWith('gh:')));
    r = await J('GET', '/api/copilot/status'); assert.strictEqual(r.body.supported, true); assert.strictEqual(r.body.connected, false);
    cop.connect({ home: DATA });
    try {
      const before = await state();
      const settingsFile = path.join(DATA, 'settings.json');
      const cwdBefore = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')).reportsCwd : undefined;
      for (const event of ['SessionStart', 'UserPromptSubmit']) assert.strictEqual((await send({ event })).body.accepted, true);
      await send({ event: 'PostToolUse', tool: 'Read' });
      await send({ event: 'Notification', sessionId: 'sess2', folder: 'otro-proyecto', project: 'def456' });
      await send({ event: 'Stop', sessionId: '', project: 'zzz999', folder: 'sin-sesion' }); // sin sesión: se separa por proyecto
      let st = await state();
      const a = st.agents.find((x) => x.id === 'gh:sess1');
      assert.ok(a && a.source === 'copilot' && a.name === 'app-gh' && a.status === 'working' && a.tools === 1 && a.kind === 'main', JSON.stringify(a));
      assert.ok(st.agents.find((x) => x.id === 'gh:sess2' && x.name === 'otro-proyecto'), 'otro proyecto = otro agente');
      assert.ok(st.agents.find((x) => x.id === 'gh:pzzz999' && x.name === 'sin-sesion'));
      await send({ event: 'Stop' }); assert.strictEqual((await state()).agents.find((x) => x.id === 'gh:sess1').status, 'idle');
      await send({ event: 'SessionEnd' }); assert.strictEqual((await state()).agents.find((x) => x.id === 'gh:sess1').status, 'offline');
      assert.strictEqual((await send({ event: 'SessionEnd', sessionId: 'nunca-visto' })).body.accepted, true); assert.ok(!(await state()).agents.some((x) => x.id === 'gh:nunca-visto'));
      st = await state();
      assert.strictEqual(st.tasks.length, before.tasks.length); assert.strictEqual(st.cards.length, before.cards.length); assert.strictEqual(st.ideas.length, before.ideas.length);
      assert.strictEqual(st.workflow.findings.length, before.workflow.findings.length);
      assert.strictEqual(fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')).reportsCwd : undefined, cwdBefore);
      assert.strictEqual(st.settings.provider, before.settings.provider, 'no cambia «Tu IA»');
      assert.strictEqual((await send({ event: 'PreToolUse' })).body.accepted, false);

      // Claude protegido: eventos de Claude que Copilot ejecuta (agent_office_source:'copilot') no crean nada
      const cc = (o) => J('POST', '/api/hook', { session_id: 'cop-como-claude', cwd: DATA, agent_office_source: 'copilot', ...o });
      await cc({ hook_event_name: 'SessionStart' });
      r = await cc({ hook_event_name: 'UserPromptSubmit', prompt: 'haz algo importante /PO-Plan algo' }); assert.deepStrictEqual(r.body, { ok: true }, 'sin contexto');
      await cc({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {} }); await cc({ hook_event_name: 'Stop' });
      const after = await state();
      assert.ok(!after.agents.some((x) => x.id.startsWith('cc:cop-como-claude')), 'no se crea agente de Claude');
      assert.strictEqual(after.tasks.length, st.tasks.length); assert.strictEqual(after.cards.length, st.cards.length); assert.strictEqual(after.ideas.length, st.ideas.length);
      assert.strictEqual(fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')).reportsCwd : undefined, cwdBefore);
    } finally { cop.disconnect({ home: DATA }); }
    r = await send({ event: 'SessionStart', sessionId: 'tras-quitar' }); assert.strictEqual(r.body.accepted, false, 'tras quitar se ignora');
  }

  // ---- 4) rutas de «Tu IA» (mismo contrato que /api/gemini)
  {
    let r = await J('GET', '/api/copilot/status'); assert.strictEqual(r.body.ok, true); assert.strictEqual(r.body.experimental, true); assert.strictEqual(r.body.connected, false); assert.strictEqual(r.body.copilot, false);
    assert.ok(['not-found', 'needs-install'].includes(r.body.state));
    r = await J('POST', '/api/copilot', { enabled: 'si' }); assert.strictEqual(r.status, 400); assert.strictEqual(r.body.code, 'BADREQUEST');
    r = await J('POST', '/api/copilot/connect'); assert.strictEqual(r.status, 200, r.text); assert.strictEqual(r.body.changed, true);
    assert.strictEqual(r.body.status.connected, true); assert.strictEqual(r.body.status.hooksInstalled, true); assert.ok(r.body.status.hooksFile.startsWith('~'), 'ruta con ~');
    assert.strictEqual(r.body.status.state, 'connected', r.text);
    assert.strictEqual((await state()).settings.copilot, true);
    r = await J('POST', '/api/copilot/disconnect'); assert.strictEqual(r.body.status.connected, false); assert.strictEqual(r.body.status.copilot, true, 'quitar la conexión no quita la elección');
    r = await J('POST', '/api/copilot', { enabled: false }); assert.strictEqual(r.body.status.copilot, false); assert.strictEqual((await state()).settings.copilot, false);
    // archivo ajeno dañado: error claro y nada cambia
    const file = cop.hooksFile({ home: DATA }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{ roto');
    r = await J('POST', '/api/copilot/connect'); assert.strictEqual(r.status, 400); assert.strictEqual(r.body.code, 'BADJSON'); assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ roto'); assert.ok(!cop.isConnected({ home: DATA }));
    fs.rmSync(file, { force: true });
  }

  // ---- 5) comando de usuario
  {
    const H = tmp('ao-cp-cli-');
    try {
      const c = await run(CLI, ['conectar', '--puerto', '4756'], H); assert.strictEqual(c.status, 0, c.stderr); assert.ok(/conectado/.test(c.stdout) && /No hay ningún Agent Office/.test(c.stdout) && /Cmd\+Q/.test(c.stdout));
      assert.ok(cop.status({ home: H }).hooksInstalled);
      const e = await run(CLI, ['estado'], H); assert.ok(/Conectado: sí/.test(e.stdout) && /puerto 4756/.test(e.stdout), e.stdout);
      const q = await run(CLI, ['quitar'], H); assert.ok(/desconectado/.test(q.stdout));
      assert.ok(!cop.status({ home: H }).hooksInstalled);
      assert.strictEqual((await run(CLI, ['otra'], H)).status, 1);
    } finally { fs.rmSync(H, { recursive: true, force: true }); }
  }
};
