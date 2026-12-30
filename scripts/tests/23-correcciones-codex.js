'use strict';
// Correcciones de la ronda QA/Ciberseguridad: aislamiento de Codex, orden del puerto en office.js, sin token por red,
// cuerpo null, mensajes de Codex, CODEX_HOME, respaldos .toml, enlaces, evento ajeno que no es lista y limpieza del mensaje de la interfaz.
// Puertos 4787 (servidor aparte), 4788, 4789, 4790. HOME/CODEX_HOME temporales SIEMPRE.
// NO prueba: un Codex real, ni VS Code, ni un navegador real (la interfaz solo se revisa leyendo el código).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, net, wait, stopSrv } = T;
  const codex = require(path.join(T.scriptsDir, '..', 'lib', 'codex.js'));
  const hooksLib = require(path.join(T.scriptsDir, '..', 'lib', 'hooks.js'));
  const SERVER = path.join(T.scriptsDir, '..', 'server', 'server.js'), OFFICE = path.join(T.scriptsDir, 'office.js');
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const dirs = [];
  const T2 = (n) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), n)); dirs.push(d); return d; };
  try {
    // ---- 3, 4, 6) servidor aparte (con chat de tareas activo, CODEX_HOME fuera de la carpeta personal)
    {
      const D = T2('ao-c23-'), P = 4787, b = `http://127.0.0.1:${P}`;
      const A = path.join(D, 'a', 'same'), B = path.join(D, 'b', 'same'); fs.mkdirSync(A, { recursive: true }); fs.mkdirSync(B, { recursive: true });
      const env = { ...process.env, HOME: D, USERPROFILE: D, OFFICE_PORT: String(P), OFFICE_DATA: path.join(D, 'data'), OFFICE_NO_SEED: '1', OFFICE_KEEP_DONE: '1', CODEX_HOME: '/etc/evil-codex' }; delete env.OFFICE_NO_CHAT_TASKS;
      const srv = spawn(process.execPath, [SERVER], { env, stdio: 'inherit' });
      const call = async (m, p, body, raw) => { const r = await fetch(b + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* no json */ } return { status: r.status, body: j, text: t }; };
      const hk = (o) => call('POST', '/api/hook', { cwd: B, ...o });
      const cx = (o) => hk({ session_id: 'cxz', cwd: A, agent_office_source: 'codex', ...o });
      const cc = (o) => hk({ session_id: 'ccz', ...o });
      const PLAN = '```agent-office-plan\n- [qa-tester] Tarea inventada por Codex\n```', DEC = '```agent-office-decision\n- [Decisión de CODEX] ¿seguro?\n```', DEC2 = '```agent-office-decision\n- [Decisión de CLAUDE] ¿seguro?\n```';
      try {
        for (let i = 0; i < 40; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
        const st = async () => (await call('GET', '/api/state')).body;
        // 3a) provider claude: Codex se ignora
        assert.strictEqual((await cx({ hook_event_name: 'UserPromptSubmit', prompt: 'crea una función nueva de pagos por favor' })).status, 200);
        assert.ok(!(await st()).agents.some((a) => a.id.startsWith('cx:')), 'provider claude: sin agentes cx:');
        assert.ok(!(await st()).tasks.some((t) => /pagos/.test(t.title)), 'provider claude: sin tareas');
        // 4) cuerpo null
        let r = await call('PUT', '/api/settings', null, 'null'); assert.strictEqual(r.status, 200, r.text);
        r = await call('POST', '/api/codex/install', null, 'null'); assert.strictEqual(r.status, 200, r.text); assert.ok(fs.existsSync(path.join(D, '.codex', 'hooks.json')), 'usó valores por defecto (~/.codex del HOME temporal)');
        r = await call('PUT', '/api/settings', null, '5'); assert.strictEqual(r.status, 200, r.text);
        // 6) CODEX_HOME fuera de la carpeta personal: se ignora y se avisa
        const cs = (await call('GET', '/api/codex/status')).body;
        assert.ok(cs.hooks.hooksFile.startsWith(path.join(D, '.codex')), cs.hooks.hooksFile); assert.ok(cs.hooks.warnings.some((w) => /CODEX_HOME/.test(w)), JSON.stringify(cs.hooks.warnings));
        // 3) con provider both: Codex usa el tablero igual que Claude
        assert.strictEqual((await call('PUT', '/api/settings', { provider: 'both' })).status, 200);
        await cc({ hook_event_name: 'UserPromptSubmit', prompt: 'crea una función nueva de login para el sistema' }); // Claude: tarea de chat en curso, nombre «same»
        assert.ok((await st()).tasks.some((t) => t.source === 'chat' && t.status === 'doing' && t.key === 'same'), 'Claude sigue creando su tarea de chat');
        const before = (await st()).tasks.length;
        await cx({ hook_event_name: 'SessionStart', source: 'startup' });
        await cx({ hook_event_name: 'UserPromptSubmit', prompt: '/PO-Plan crea una función nueva de pagos por favor' });
        await cx({ hook_event_name: 'PostToolUse', tool_name: 'TodoWrite', tool_input: { todos: [{ content: 'todo de codex', status: 'pending' }] } });
        await cx({ hook_event_name: 'SubagentStart', agent_id: 'x1', agent_type: 'qa-tester' });
        await cx({ hook_event_name: 'SubagentStop', agent_id: 'x1', agent_type: 'qa-tester', last_assistant_message: PLAN + '\n' + DEC });
        await cx({ hook_event_name: 'Stop', last_assistant_message: PLAN + '\n' + DEC });
        let s = await st();
        assert.ok(s.agents.some((a) => a.id === 'cx:cxz' && a.source === 'codex') && s.agents.some((a) => a.parentId === 'cx:cxz'), 'el agente y su subagente de Codex sí aparecen');
        const titulos = s.tasks.map((t) => t.title);
        assert.ok(s.tasks.length > before && titulos.some((x) => /pagos/.test(x)) && titulos.some((x) => /inventada/.test(x)), 'Codex crea tarea de chat y tareas del plan: ' + JSON.stringify(titulos));
        assert.ok(s.ideas.some((i) => /pagos/.test(i.text || i.title || '')), 'el PO recibe la idea de Codex');
        // 3e) Codex nunca cierra tareas de Claude
        assert.ok(s.tasks.some((t) => t.source === 'chat' && t.status === 'doing' && t.key === 'same'), 'el cx: no cerró la tarea de Claude con el mismo nombre');
        // control: Claude con el mismo bloque sí lo procesa
        await cc({ hook_event_name: 'Stop', last_assistant_message: DEC2 });
        s = await st(); assert.ok(s.tasks.some((t) => /CLAUDE/.test(t.title)), 'Claude sigue leyendo sus bloques');
      } finally { await stopSrv(srv); }
      // 3c) reportsCwd: el del último mensaje, sea de Claude o de Codex
      const set = JSON.parse(fs.readFileSync(path.join(D, 'data', 'settings.json'), 'utf8')); assert.strictEqual(set.reportsCwd, A, 'reportsCwd es el proyecto del último mensaje: ' + set.reportsCwd);
    }

    // ---- 5, 9, 7, 6) lib/codex.js con HOME temporal
    {
      const H = T2('ao-c23-lib-'), file = path.join(H, '.codex', 'hooks.json'); fs.mkdirSync(path.dirname(file), { recursive: true });
      // 5) mensajes de Codex vs Claude
      fs.writeFileSync(file, 'roto');
      assert.throws(() => codex.installHooks({ home: H, scriptPath: '/x/agent-office-report.js' }), (e) => e.code === 'BADJSON' && /hooks\.json de Codex/.test(e.message) && !/settings\.json/.test(e.message), 'mensaje de Codex');
      fs.unlinkSync(file); fs.symlinkSync(path.join(H, 'no-existe.json'), file);
      assert.throws(() => codex.installHooks({ home: H, scriptPath: '/x/agent-office-report.js' }), (e) => e.code === 'LINK' && /hooks de Codex/.test(e.message) && !/ajustes/.test(e.message), 'enlace roto de Codex');
      fs.unlinkSync(file);
      const cl = path.join(H, 'cl.json'); fs.writeFileSync(cl, 'roto');
      assert.throws(() => hooksLib.setKey({ target: cl, root: H, key: 'k', update: () => null }), (e) => e.code === 'BADJSON' && /settings\.json/.test(e.message), 'el mensaje de Claude no cambia');
      // 9) evento ajeno que no es lista: no se toca nada
      fs.writeFileSync(file, JSON.stringify({ hooks: { Stop: 'echo hola' } })); const antes = fs.readFileSync(file, 'utf8');
      assert.throws(() => codex.installHooks({ home: H, scriptPath: '/x/agent-office-report.js' }), (e) => e.code === 'BADJSON' && /Stop/.test(e.message));
      assert.strictEqual(fs.readFileSync(file, 'utf8'), antes); assert.ok(!fs.existsSync(file + '.bak-agent-office'), 'sin respaldo ni cambios');
      assert.throws(() => codex.removeHooks({ home: H }), (e) => e.code === 'BADJSON');
      assert.strictEqual(fs.readFileSync(file, 'utf8'), antes);
      // 6) CODEX_HOME
      const hm = os.homedir();
      assert.strictEqual(codex.codexDir({ env: { CODEX_HOME: 'relativa/x' } }), path.join(hm, '.codex'));
      assert.strictEqual(codex.codexDir({ env: { CODEX_HOME: '/etc/codex' } }), path.join(hm, '.codex'));
      assert.strictEqual(codex.codexDir({ env: { CODEX_HOME: hm } }), path.join(hm, '.codex'));
      assert.strictEqual(codex.codexDir({ env: { CODEX_HOME: path.join(hm, '.otro-codex') } }), path.join(hm, '.otro-codex'));
      assert.strictEqual(codex.codexDir({ env: {} }), path.join(hm, '.codex'));
      assert.ok(codex.status({ env: { CODEX_HOME: '/etc/codex' } }).warnings.some((w) => /CODEX_HOME/.test(w)));
      assert.ok(!codex.status({ env: {} }).warnings.some((w) => /CODEX_HOME/.test(w)));
      // 7) respaldo .bak-agent-office por archivo, una sola vez
      const H2 = T2('ao-c23-toml-'), spec = (d) => [{ slug: 'qa', name: 'qa', description: d, instructions: 'hola' }], tf = path.join(H2, '.codex', 'agents', 'qa.toml');
      assert.deepStrictEqual(codex.exportAgents(spec('uno'), { home: H2 }).created, ['qa']); assert.ok(!fs.existsSync(tf + '.bak-agent-office'), 'primera vez: sin respaldo');
      codex.exportAgents(spec('uno'), { home: H2 }); assert.ok(!fs.existsSync(tf + '.bak-agent-office'), 'igual: sin respaldo');
      const v1 = fs.readFileSync(tf, 'utf8'); fs.writeFileSync(tf, v1 + '# editado por mí\n');
      codex.exportAgents(spec('uno'), { home: H2 }); assert.strictEqual(fs.readFileSync(tf + '.bak-agent-office', 'utf8'), v1 + '# editado por mí\n', 'respaldo con lo que tenía');
      codex.exportAgents(spec('dos'), { home: H2 }); assert.strictEqual(fs.readFileSync(tf + '.bak-agent-office', 'utf8'), v1 + '# editado por mí\n', 'una sola vez: no se pisa el respaldo');
      // enlace en el respaldo: no se sigue
      fs.rmSync(tf + '.bak-agent-office'); const victim = path.join(H2, 'victima.txt'); fs.writeFileSync(victim, 'intacta'); fs.symlinkSync(victim, tf + '.bak-agent-office');
      fs.writeFileSync(tf, fs.readFileSync(tf, 'utf8') + '# otra edición\n');
      codex.exportAgents(spec('tres'), { home: H2 }); assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'intacta', 'no escribe a través del enlace del respaldo');
      // agents/ es un enlace: se rechaza todo
      const H3 = T2('ao-c23-lnk-'), real = path.join(H3, 'real'); fs.mkdirSync(real); fs.mkdirSync(path.join(H3, '.codex'));
      fs.writeFileSync(path.join(real, 'z.toml'), codex.agentToml({ name: 'z', description: 'z', instructions: 'z' })); fs.symlinkSync(real, path.join(H3, '.codex', 'agents'));
      const ex = codex.exportAgents(spec('x'), { home: H3 }); assert.deepStrictEqual(ex.created, []); assert.deepStrictEqual(ex.links, ['qa']);
      assert.deepStrictEqual(codex.removeAgents({ home: H3 }), []); assert.ok(fs.existsSync(path.join(real, 'z.toml')), 'no borró a través del enlace');
      assert.deepStrictEqual(codex.listOurAgents({ home: H3 }), []);
    }

    // ---- 1, 2, 8, 11) scripts/office.js
    {
      const run = (args, port, home, extra = {}) => { const p = spawn(process.execPath, [OFFICE, ...args], { env: { ...process.env, HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: path.join(home, 'data'), OFFICE_NO_SEED: '1', ...extra }, stdio: ['ignore', 'pipe', 'pipe'] }); const r = { p, out: '', done: new Promise((res) => p.once('exit', res)) }; p.stdout.on('data', (c) => { r.out += c; }); p.stderr.on('data', (c) => { r.out += c; }); return r; };
      const get = async (port) => { try { return (await (await fetch(`http://127.0.0.1:${port}/api/state`)).json()); } catch { return null; } };
      const fin = (r) => Promise.race([r.done, wait(8000).then(() => 'colgado')]);
      // 2) puerto de otro programa: error y NADA tocado
      const other = net.createServer((s) => s.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nhi')); await new Promise((r) => other.listen(4788, '127.0.0.1', r));
      const H1 = T2('ao-c23-o1-'); const a = run(['--no-abrir', '--ia', 'ambas'], 4788, H1);
      assert.strictEqual(await fin(a), 1, a.out); assert.ok(/otro programa/.test(a.out), a.out);
      for (const x of ['.claude', '.codex', '.agent-office', 'data']) assert.ok(!fs.existsSync(path.join(H1, x)), 'tocó ' + x + ': ' + a.out);
      other.close(); if (other.closeAllConnections) other.closeAllConnections();
      // 2b) puerto de otro Agent Office: se reutiliza, no se le manda NADA (ni la IA), sin datos ni token propios; los hooks sí se instalan después
      const D2 = T2('ao-c23-srv-'); const srv = spawn(process.execPath, [SERVER], { env: { ...process.env, HOME: D2, USERPROFILE: D2, OFFICE_PORT: '4789', OFFICE_DATA: path.join(D2, 'data'), OFFICE_NO_SEED: '1' }, stdio: 'inherit' });
      try {
        assert.ok(await until(async () => (await get(4789)) !== null), 'servidor 4789');
        const H2 = T2('ao-c23-o2-'); const b = run(['--no-abrir', '--ia', 'codex'], 4789, H2);
        assert.strictEqual(await fin(b), 0, b.out); assert.ok(/no arranco otro/.test(b.out) && /Ajustes -> Tu IA/.test(b.out), b.out);
        assert.strictEqual((await get(4789)).settings.provider, 'claude', 'a un servidor ajeno no se le cambia la IA');
        assert.ok(!fs.existsSync(path.join(H2, 'data')) && !fs.existsSync(path.join(H2, '.agent-office', 'token')), 'no preparó datos ni token');
        assert.ok(fs.existsSync(path.join(H2, '.codex', 'hooks.json')) && !fs.existsSync(path.join(H2, '.claude', 'settings.json')), 'solo después instala los hooks (de Codex)');
      } finally { await stopSrv(srv); }
      // 1) servidor propio: --ia se fija en el propio proceso, incluido volver a claude; 8) el hook con enlace no se pisa; 11) sin mensaje falso
      const H3 = T2('ao-c23-o3-'); fs.mkdirSync(path.join(H3, '.agent-office'), { recursive: true });
      const victim = path.join(H3, 'victima.js'); fs.writeFileSync(victim, 'intacta'); fs.symlinkSync(victim, path.join(H3, '.agent-office', 'agent-office-report.js'));
      const c = run(['--no-abrir', '--ia', 'ambas'], 4790, H3);
      assert.ok(await until(async () => { const s = await get(4790); return s && s.settings.provider === 'both'; }), 'provider both: ' + c.out);
      assert.ok(await until(async () => /No pude instalar los hooks/.test(c.out)), 'enlace del hook: ' + c.out); assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'intacta', 'el enlace del hook no se sigue: ' + c.out);
      c.p.kill('SIGINT'); assert.strictEqual(await fin(c), 0, c.out); assert.ok(!/Cerrando/.test(c.out), 'ya no promete un mensaje que no sale');
      const d = run(['--no-abrir', '--sin-hooks', '--ia', 'claude'], 4790, H3);
      assert.ok(await until(async () => { const s = await get(4790); return s && s.settings.provider === 'claude'; }), 'vuelve a claude: ' + d.out);
      d.p.kill('SIGINT'); assert.strictEqual(await fin(d), 0, d.out);
      // sin red: office.js ya no tiene putProvider ni manda el token
      const src = fs.readFileSync(OFFICE, 'utf8'); assert.ok(!/putProvider|X-AO-Token|http\.request/.test(src), 'office.js no manda nada por red');
    }

    // ---- 1) el hook documenta su límite ; 10) interfaz limpia el mensaje
    assert.ok(/LÍMITE conocido/.test(fs.readFileSync(path.join(T.scriptsDir, '..', 'hooks', 'agent-office-report.js'), 'utf8')));
    assert.ok(/async function pvSetProvider\(v\) \{\s*pvMsg = ''/.test(fs.readFileSync(path.join(T.scriptsDir, '..', 'public', 'ui-provider.js'), 'utf8')), 'pvMsg se limpia al cambiar de opción');
  } finally { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
};
