'use strict';
// Adaptador EXPERIMENTAL de Codex (lib/codex.js, hook --codex, source codex en el servidor, rutas /api/codex/*, provider).
// Puertos 4786 (servidor con autenticación) y 4781 (servidor simulado del hook). HOME temporal siempre.
// NO prueba: un Codex real (ni que Codex acepte nuestro hooks.json/.toml, ni la confianza de /hooks).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, J, hook, wait, state, stopSrv, DATA } = T;
  const codex = require(path.join(T.scriptsDir, '..', 'lib', 'codex.js'));
  const HOOK = path.join(T.scriptsDir, '..', 'hooks', 'agent-office-report.js');
  const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));

  // ---- 1) TOML válido con comillas, saltos, barras y comillas triples
  {
    const nasty = 'Dice "hola"\nlínea 2 con \\ barra y """ triples\ttab \u0001 ctrl\r\nfin';
    const toml = codex.agentToml({ name: 'qa-tester', description: 'Usa "comillas"\ny saltos', instructions: nasty });
    assert.ok(toml.startsWith(codex.AGENT_MARK) && /^name = "qa-tester"$/m.test(toml) && /^description = ".*"$/m.test(toml) && /^developer_instructions = """\n/m.test(toml), toml);
    assert.ok(!/^model = /m.test(toml), 'sin model si no se pide');
    const py = spawnSync('python3', ['-I', '-c', 'import sys,tomllib,json;print(json.dumps(tomllib.loads(sys.stdin.read())))'], { input: toml, encoding: 'utf8' });
    if (py.status === 0) {
      const o = JSON.parse(py.stdout);
      assert.strictEqual(o.name, 'qa-tester'); assert.strictEqual(o.description, 'Usa "comillas" y saltos');
      assert.strictEqual(o.developer_instructions, nasty.replace(/\r\n/g, '\n') + '\n', 'developer_instructions ida y vuelta'); // TOML conserva el salto anterior al cierre """
    } else { // sin python3.11+: decodificador mínimo propio
      const m = /developer_instructions = """\n([\s\S]*)\n"""\n$/.exec(toml); assert.ok(m);
      const dec = m[1].replace(/\\(u[0-9A-F]{4}|.)/g, (_, c) => (c[0] === 'u' ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === 't' ? '\t' : c));
      assert.strictEqual(dec, nasty.replace(/\r\n/g, '\n'));
      assert.ok(!/(?<!\\)"""/.test(m[1]), 'no hay """ sin escapar dentro');
    }
    assert.ok(/^model = "x"$/m.test(codex.agentToml({ name: 'a', description: 'b', instructions: 'c', model: 'x' })));
  }

  // ---- 2) hooks.json de Codex: formato, sin pisar lo ajeno, idempotente, quitar, errores
  {
    const H = tmp('ao-codex-h-'), file = path.join(H, '.codex', 'hooks.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const foreign = { description: 'mío', hooks: { PreToolUse: [{ matcher: '^Bash$', hooks: [{ type: 'command', command: 'python3 check.py' }] }], Notification: [{ hooks: [{ type: 'command', command: 'echo hola' }] }] }, otraClave: { a: 1 } };
    fs.writeFileSync(file, JSON.stringify(foreign));
    const r = codex.installHooks({ home: H, scriptPath: '/x/agent-office-report.js', port: 4747 });
    assert.ok(r.changed && fs.existsSync(file + '.bak-agent-office'), 'respaldo');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.strictEqual(j.description, 'mío'); assert.deepStrictEqual(j.otraClave, { a: 1 });
    assert.deepStrictEqual(j.hooks.Notification, foreign.hooks.Notification, 'evento ajeno intacto');
    assert.deepStrictEqual(j.hooks.PreToolUse[0], foreign.hooks.PreToolUse[0], 'hook ajeno conservado primero');
    for (const ev of codex.EVENTS) {
      const mine = j.hooks[ev].filter((g) => g.hooks.some((h) => h.command.includes('agent-office-report.js')));
      assert.strictEqual(mine.length, 1, ev);
      const h = mine[0].hooks[0];
      assert.strictEqual(h.type, 'command'); assert.strictEqual(h.command, 'node "/x/agent-office-report.js" --codex'); assert.ok(h.timeout > 0 && h.timeout <= (ev === 'SessionEnd' ? 3 : 600)); assert.ok(!('matcher' in mine[0]));
    }
    codex.installHooks({ home: H, scriptPath: '/x/agent-office-report.js', port: 4800 }); // reinstalar con otro puerto: sin duplicar
    const j2 = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.strictEqual(j2.hooks.Stop.length, 1); assert.ok(j2.hooks.Stop[0].hooks[0].command.endsWith('4800 --codex'));
    const st = codex.status({ home: H }); assert.ok(st.hooksInstalled && st.missing.length === 0 && st.trust === 'desconocido');
    codex.removeHooks({ home: H });
    const j3 = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepStrictEqual(j3, foreign, 'al quitar queda exactamente lo ajeno');
    assert.ok(!codex.status({ home: H }).hooksInstalled);
    assert.strictEqual(codex.removeHooks({ home: H }).changed, false, 'quitar sin nada nuestro no escribe');
    // archivo ilegible: no se toca
    fs.writeFileSync(file, '{ esto no es json');
    assert.throws(() => codex.installHooks({ home: H, scriptPath: '/x/agent-office-report.js' }), (e) => e.code === 'BADJSON');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ esto no es json');
    // hooks.json que es un enlace fuera de la carpeta personal: no se sigue
    const OUT = tmp('ao-codex-out-'); fs.writeFileSync(path.join(OUT, 'x.json'), '{}');
    fs.rmSync(file); fs.symlinkSync(path.join(OUT, 'x.json'), file);
    assert.throws(() => codex.installHooks({ home: H, scriptPath: '/x/agent-office-report.js' }), (e) => e.code === 'LINK');
    assert.strictEqual(fs.readFileSync(path.join(OUT, 'x.json'), 'utf8'), '{}');
    // sin ~/.codex: se detecta bien y quitar no crea nada
    const H2 = tmp('ao-codex-h2-'); assert.strictEqual(codex.detect({ home: H2, env: { PATH: '' } }).found, false);
    codex.removeHooks({ home: H2 }); assert.ok(!fs.existsSync(path.join(H2, '.codex')));
    fs.mkdirSync(path.join(H2, 'bin')); fs.writeFileSync(path.join(H2, 'bin', 'codex'), '#!/bin/sh\necho NO-SE-DEBE-EJECUTAR > ' + path.join(H2, 'ejecutado') + '\n', { mode: 0o755 });
    if (process.platform !== 'win32') { const d = codex.detect({ home: H2, env: { PATH: path.join(H2, 'bin') } }); assert.ok(d.found && d.onPath && !fs.existsSync(path.join(H2, 'ejecutado')), 'detecta en PATH sin ejecutarlo'); }
    // agentes .toml: no pisa archivos del usuario ni enlaces; quitar solo borra los nuestros
    const dir = path.join(H, '.codex', 'agents'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'mio.toml'), 'name = "mio"\n'); fs.symlinkSync(path.join(OUT, 'x.json'), path.join(dir, 'enlace.toml'));
    const ex = codex.exportAgents([{ slug: 'mio', name: 'mio', description: 'd', instructions: 'i' }, { slug: 'enlace', name: 'e', description: 'd', instructions: 'i' }, { slug: 'nuevo', name: 'nuevo', description: 'd', instructions: 'i' }, { slug: '../malo', name: 'x', description: 'd', instructions: 'i' }], { home: H });
    assert.deepStrictEqual(ex.created, ['nuevo']); assert.ok(ex.skipped.includes('mio') && ex.skipped.includes('enlace') && ex.skipped.includes('../malo'));
    assert.strictEqual(fs.readFileSync(path.join(dir, 'mio.toml'), 'utf8'), 'name = "mio"\n'); assert.strictEqual(fs.readFileSync(path.join(OUT, 'x.json'), 'utf8'), '{}');
    assert.deepStrictEqual(codex.removeAgents({ home: H }), ['nuevo']); assert.ok(fs.existsSync(path.join(dir, 'mio.toml')));
  }

  // ---- 3) el hook en modo codex: no imprime nada, sale 0, marca el origen y conserva `source` de SessionStart
  {
    const got = []; let reply = JSON.stringify({ ok: true, context: 'CONTEXTO', hookOutput: { decision: 'block', reason: 'x' } });
    const stub = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => { got.push(JSON.parse(b)); rs.end(reply); }); });
    await new Promise((r) => stub.listen(4781, '127.0.0.1', r));
    // asíncrono a propósito: spawnSync bloquearía el servidor simulado que corre en este mismo proceso
    const run = (args, input) => new Promise((res) => { const c = spawn(process.execPath, [HOOK, ...args], { env: { ...process.env, HOME: DATA, USERPROFILE: DATA } }); let o = '', e = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (e += d)); c.on('exit', (status) => res({ status, stdout: o, stderr: e })); c.stdin.end(input); });
    const ev = JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'c1', source: 'startup', cwd: '/x' });
    try {
    const c = await run(['4781', '--codex'], ev); assert.strictEqual(c.status, 0); assert.ok(c.stdout.includes('"decision"'), 'Codex recibe lo que responde el servidor'); assert.strictEqual(c.stderr, '');
    assert.strictEqual(got[0].agent_office_source, 'codex'); assert.strictEqual(got[0].source, 'startup');
    const c2 = await run(['--codex', '4781'], '{ no json'); assert.strictEqual(c2.status, 0); assert.strictEqual(c2.stderr, '', 'entrada rota: sin errores');
    const cl = await run(['4781'], ev); assert.strictEqual(cl.status, 0); assert.ok(cl.stdout.includes('"decision"'), 'Claude sigue imprimiendo igual'); assert.ok(!('agent_office_source' in got[2]), 'Claude no marca origen');
    } finally { stub.close(); }
    const off = await run(['4781', '--codex'], ev); assert.strictEqual(off.status, 0); assert.strictEqual(off.stdout, ''); // servidor apagado: silencio
  }

  // ---- 4) servidor principal: eventos con origen codex, provider y estado base
  {
    const ex = (o) => hook({ session_id: 'cxs', cwd: '/proyectos/codex-demo', agent_office_source: 'codex', ...o });
    assert.strictEqual((await state()).settings.provider, 'claude', 'por defecto claude');
    await ex({ hook_event_name: 'SessionStart', source: 'startup' }); assert.ok(!(await state()).agents.some((a) => a.id === 'cx:cxs'), 'con provider claude los eventos de Codex se ignoran');
    assert.strictEqual((await J('PUT', '/api/settings', { provider: 'codex' })).status, 200); // a partir de aquí Agent Office sí muestra a Codex
    let r = await ex({ hook_event_name: 'SessionStart', source: 'startup' }); assert.strictEqual(r.status, 200);
    r = await ex({ hook_event_name: 'UserPromptSubmit', prompt: 'hola codex' }); assert.strictEqual(r.status, 200);
    r = await ex({ hook_event_name: 'PreCompact', trigger: 'manual' }); assert.deepStrictEqual(r.body, { ok: true });
    await ex({ hook_event_name: 'SubagentStart', agent_id: 'ag1', agent_type: 'reviewer' });
    await ex({ hook_event_name: 'PreToolUse', tool_name: 'shell', tool_input: { command: 'ls' }, agent_id: 'ag1' });
    let st = await state();
    const main = st.agents.find((a) => a.id === 'cx:cxs'); assert.ok(main && main.source === 'codex' && main.kind === 'main', 'agente con marca de origen');
    const sub = st.agents.find((a) => a.parentId === 'cx:cxs'); assert.ok(sub && sub.source === 'codex' && sub.subagentType === 'reviewer');
    await ex({ hook_event_name: 'Stop', last_assistant_message: 'listo', stop_hook_active: false });
    await J('PUT', '/api/settings', { autopilot: true });
    await J('POST', '/api/tasks', { agent: 'codex-demo', title: 'Pendiente para el autopiloto de Codex' });
    r = await ex({ hook_event_name: 'Stop' }); assert.strictEqual(r.body.hookOutput && r.body.hookOutput.decision, 'block', 'autopiloto también con Codex');
    r = await ex({ hook_event_name: 'Stop', stop_hook_active: true }); assert.deepStrictEqual(r.body, { ok: true }, 'sin bucle');
    await J('PUT', '/api/settings', { autopilot: false });
    await ex({ hook_event_name: 'SessionEnd' });
    // Claude igual que antes: mismo sid con otro origen no se mezcla
    await hook({ session_id: 'cxs', hook_event_name: 'SessionStart', source: 'startup', cwd: '/proyectos/codex-demo' });
    st = await state(); assert.strictEqual(st.agents.find((a) => a.id === 'cc:cxs').source, 'claude-code');
    // provider
    assert.strictEqual(st.settings.provider, 'codex');
    assert.strictEqual((await J('PUT', '/api/settings', { provider: 'otra' })).status, 400);
    assert.strictEqual((await J('PUT', '/api/settings', { provider: 'both' })).status, 200); assert.strictEqual((await state()).settings.provider, 'both');
    await J('PUT', '/api/settings', { provider: 'claude' }); assert.strictEqual((await state()).settings.provider, 'claude');
    const cs = await J('GET', '/api/codex/status');
    assert.strictEqual(cs.status, 200); assert.ok(cs.body.experimental && cs.body.hooks.hooksFile.startsWith(DATA), 'usa el HOME temporal: ' + cs.body.hooks.hooksFile);
    assert.strictEqual(cs.body.eventsSeen, true); assert.strictEqual(cs.body.hooks.hooksInstalled, false); assert.strictEqual(cs.body.hooks.trust, 'desconocido');
  }

  // ---- 5) rutas /api/codex/* con autenticación, en un servidor aparte (HOME temporal)
  {
    const D = tmp('ao-codex-srv-'), P = 4786, b = `http://127.0.0.1:${P}`;
    const env = { ...process.env, HOME: D, USERPROFILE: D, OFFICE_PORT: String(P), OFFICE_DATA: path.join(D, 'data'), OFFICE_NO_SEED: '1', OFFICE_NO_CHAT_TASKS: '1' }; delete env.OFFICE_NO_AUTH; delete env.CODEX_HOME;
    const srv = spawn(process.execPath, [path.join(T.scriptsDir, '..', 'server', 'server.js')], { env, stdio: 'inherit' });
    try {
      for (let i = 0; i < 40; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
      const call = async (m, p, body, h = {}) => { const r = await fetch(b + p, { method: m, headers: { 'Content-Type': 'application/json', ...h }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* no es json */ } return { status: r.status, body: j }; };
      const token = fs.readFileSync(path.join(D, '.agent-office', 'token'), 'utf8').trim(); const auth = { 'X-AO-Token': token };
      assert.strictEqual((await call('POST', '/api/codex/install', {})).status, 401, 'sin token no se instala');
      assert.strictEqual((await call('POST', '/api/codex/install', {}, { Origin: 'http://evil.example' })).status, 403);
      assert.ok(!fs.existsSync(path.join(D, '.codex')), 'nada escrito sin permiso');
      assert.strictEqual((await call('POST', '/api/setup', { mode: 'dev' }, auth)).status, 200);
      const i = await call('POST', '/api/codex/install', { agents: true }, auth);
      assert.strictEqual(i.status, 200, JSON.stringify(i.body)); assert.ok(i.body.agents.created.length >= 8, 'equipo base exportado: ' + i.body.agents.created);
      const j = JSON.parse(fs.readFileSync(path.join(D, '.codex', 'hooks.json'), 'utf8')); assert.ok(j.hooks.Stop[0].hooks[0].command.includes(path.join(D, '.agent-office', 'agent-office-report.js')) && j.hooks.Stop[0].hooks[0].command.endsWith('--codex'));
      const toml = fs.readFileSync(path.join(D, '.codex', 'agents', 'developer-en-jefe.toml'), 'utf8');
      assert.ok(/^name = "developer-en-jefe"$/m.test(toml) && /developer_instructions = """\n[\s\S]+"""\n$/.test(toml) && !/^model = /m.test(toml) && !toml.includes('---'));
      let s = (await call('GET', '/api/codex/status')).body; assert.ok(s.hooks.hooksInstalled && s.agents.exported.length === i.body.agents.created.length && s.hooks.trust === 'desconocido' && s.eventsSeen === false);
      assert.ok(fs.existsSync(path.join(D, '.claude', 'agents', 'developer-en-jefe.md')), 'Claude sigue recibiendo su .md');
      const u = await call('POST', '/api/codex/uninstall', { agents: true }, auth); assert.strictEqual(u.status, 200);
      s = (await call('GET', '/api/codex/status')).body; assert.ok(!s.hooks.hooksInstalled && s.agents.exported.length === 0);
      // hooks.json ilegible: 400 y no se toca
      fs.writeFileSync(path.join(D, '.codex', 'hooks.json'), 'roto');
      const bad = await call('POST', '/api/codex/install', {}, auth); assert.strictEqual(bad.status, 400); assert.strictEqual(fs.readFileSync(path.join(D, '.codex', 'hooks.json'), 'utf8'), 'roto');
    } finally { await stopSrv(srv); }
  }

  // ---- 6) npm run office --ia (validación y valor por defecto)
  {
    const { parseIa } = require(path.join(T.scriptsDir, 'office.js'));
    assert.strictEqual(parseIa([]), 'claude'); assert.strictEqual(parseIa(['--ia', 'codex']), 'codex'); assert.strictEqual(parseIa(['--ia=ambas']), 'both'); assert.strictEqual(parseIa(['--ia', 'claude']), 'claude'); assert.strictEqual(parseIa(['--ia', 'x']), null);
  }
};
