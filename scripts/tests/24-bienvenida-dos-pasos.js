'use strict';
// Bienvenida de DOS PASOS (backend): paso 1 «¿Qué IA usas?» (claude | codex | both | none) y paso 2 «Voy a programar / desde cero».
// Cubre: migración de usuarios antiguos (no se les pregunta), estado por IA, elegir IA atómico, «none» diferido y materializado al conectar,
// idempotencia, equipo en .toml sin tocar ~/.claude, errores de escritura visibles, comandos omitidos con aviso, y office.js sin hooks de Claude con codex/none.
// Puertos 4791–4795. HOME/CODEX_HOME temporales SIEMPRE. NO prueba: Claude Code ni Codex reales, ni VS Code, ni el navegador.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait, stopSrv } = T;
  const SERVER = path.join(T.scriptsDir, '..', 'server', 'server.js'), OFFICE = path.join(T.scriptsDir, 'office.js');
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const dirs = [];
  const mk = (n) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), n)); dirs.push(d); return d; };
  const cleanEnv = () => { const e = { ...process.env }; delete e.CODEX_HOME; delete e.OFFICE_CLAUDE_DIR; delete e.OFFICE_NO_SEED; delete e.OFFICE_NO_CHAT_TASKS; return e; };
  // servidor aparte SIN OFFICE_NO_SEED (para que exista la pregunta de primer uso)
  const boot = async (home, port, preset) => {
    const data = path.join(home, 'data'); fs.mkdirSync(data, { recursive: true });
    for (const [f, v] of Object.entries(preset || {})) fs.writeFileSync(path.join(data, f), JSON.stringify(v));
    const srv = spawn(process.execPath, [SERVER], { env: { ...cleanEnv(), HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: data, OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1', OFFICE_NO_AUTH: '1', PATH: '/nonexistent-ao' }, stdio: 'inherit' });
    const b = `http://127.0.0.1:${port}`;
    const call = async (m, p, body) => { const r = await fetch(b + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* no json */ } return { status: r.status, body: j, text: t }; };
    for (let i = 0; i < 50; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
    return { srv, call, st: async () => (await call('GET', '/api/state')).body, data };
  };
  const ls = (d) => { try { return fs.readdirSync(d); } catch { return null; } };
  const onDisk = (data) => JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'));
  const mds = (d) => (ls(d) || []).filter((f) => f.endsWith('.md')), tomls = (d) => (ls(d) || []).filter((f) => f.endsWith('.toml'));
  const stop = [];
  try {
    // ---- 1) migración: quien ya usaba Agent Office NO ve la pregunta y no cambia nada
    for (const [i, [nombre, preset, esperado]] of [
      ['equipo ya creado, sin IA elegida', { 'settings.json': { teamSeeded: true, setupMode: 'dev' } }, 'claude'],
      ['IA ya elegida (codex)', { 'settings.json': { provider: 'codex' } }, 'codex'],
      ['solo tareas guardadas', { 'tasks.json': [{ id: 't1', key: '', title: 'algo viejo', status: 'todo', source: 'user', createdAt: 1, updatedAt: 1, delivered: false }] }, 'claude'],
      ['solo registro de agentes', { 'registry.json': [{ id: 'g1', name: 'Mi agente', kind: 'sub', role: 'qa', slug: 'mi-agente', instructions: 'x', duties: [], commands: [] }] }, 'claude'],
    ].entries()) {
      const H = mk('ao-c24m-'), o = await boot(H, 4791, preset); stop.push(o.srv);
      try {
        const s = (await o.st()).settings;
        assert.strictEqual(s.providerChosen, true, nombre + ': providerChosen');
        assert.strictEqual(s.needsProvider, false, nombre + ': no pregunta');
        assert.strictEqual(s.provider, esperado, nombre + ': su IA no cambia');
        assert.strictEqual(s.needsSetup, i === 0 || i === 3 ? false : true, nombre + ': el paso 2 sigue como siempre (con equipo o registro no se pregunta)');
        assert.ok(!fs.existsSync(path.join(H, '.codex')), nombre + ': no se creó ~/.codex');
      } finally { await stopSrv(o.srv); }
    }

    // ---- 2) primer uso: paso 1 (estado por IA, elegir, inválidos y «none»)
    {
      const H = mk('ao-c24a-'), o = await boot(H, 4791); stop.push(o.srv);
      try {
        const s0 = (await o.st()).settings;
        assert.deepStrictEqual([s0.needsProvider, s0.providerChosen, s0.provider, s0.needsSetup], [true, false, 'claude', true], 'primer uso: pregunta el paso 1 y luego el 2');
        let r = await o.call('GET', '/api/provider/status');
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.body.ias.claude.state, 'not-found'); assert.strictEqual(r.body.ias.codex.state, 'not-found');
        fs.mkdirSync(path.join(H, '.claude')); fs.mkdirSync(path.join(H, '.codex'));
        r = await o.call('GET', '/api/provider/status');
        assert.strictEqual(r.body.ias.claude.state, 'needs-install', 'existe ~/.claude pero faltan los hooks');
        assert.strictEqual(r.body.ias.codex.state, 'needs-install');
        assert.ok(r.body.ias.claude.label && r.body.ias.codex.label, 'etiquetas en español');
        // inválido: no guarda nada
        r = await o.call('POST', '/api/provider', { provider: 'gemini' }); assert.strictEqual(r.status, 400);
        r = await o.call('POST', '/api/provider', {}); assert.strictEqual(r.status, 400);
        r = await o.call('PUT', '/api/settings', { provider: 'gemini', autopilot: true }); assert.strictEqual(r.status, 400);
        assert.strictEqual((await o.st()).settings.providerChosen, false, 'un valor inválido no guarda nada a medias');
        assert.ok(!fs.existsSync(path.join(o.data, 'settings.json')) || onDisk(o.data).providerChosen !== true);
        // «Aún no tengo ninguna»
        r = await o.call('POST', '/api/provider/connect', { provider: 'none' }); assert.strictEqual(r.status, 400); assert.ok(/nada que conectar/.test(r.body.error));
        r = await o.call('POST', '/api/provider', { provider: 'none' });
        assert.deepStrictEqual([r.status, r.body.ok, r.body.provider, r.body.providerChosen], [200, true, 'none', true]);
        await until(() => fs.existsSync(path.join(o.data, 'settings.json')) && onDisk(o.data).providerChosen === true); const d = onDisk(o.data); assert.deepStrictEqual([d.provider, d.providerChosen], ['none', true], 'provider y providerChosen en el mismo guardado');
        const s1 = (await o.st()).settings; assert.deepStrictEqual([s1.provider, s1.needsProvider], ['none', false]);
        assert.ok(/Claude Code/.test(s1.commandsNotice), 'aviso de comandos con none');
        // Codex se ignora con none (como con claude)
        await o.call('POST', '/api/hook', { hook_event_name: 'UserPromptSubmit', session_id: 'cxn', cwd: '/tmp/x-none', agent_office_source: 'codex', prompt: 'haz algo' });
        assert.ok(!(await o.st()).agents.some((a) => a.id.startsWith('cx:')), 'none ignora a Codex');
        // sin IA conectada: PUT acepta none y todo sigue igual
        assert.strictEqual((await o.call('PUT', '/api/settings', { provider: 'none' })).status, 200);

        // ---- 3) «none» diferido: el equipo se guarda en el estado, sin archivos
        r = await o.call('POST', '/api/setup', { mode: 'dev' });
        assert.strictEqual(r.status, 200, r.text);
        assert.deepStrictEqual([r.body.deferred, r.body.agents, r.body.provider], [true, 8, 'none']);
        assert.ok(/cuando conectes/.test(r.body.notice), r.body.notice);
        assert.ok(r.body.commands.skipped && /Claude Code/.test(r.body.commandsNotice), 'comandos omitidos con aviso');
        assert.ok(!fs.existsSync(path.join(H, '.claude', 'agents')) && !fs.existsSync(path.join(H, '.claude', 'commands')), 'none no escribe archivos de Claude');
        assert.ok(!fs.existsSync(path.join(H, '.codex', 'agents')), 'none no escribe archivos de Codex');
        assert.strictEqual((await o.st()).settings.pendingExport, true);
        // idempotente: otra llamada no duplica
        r = await o.call('POST', '/api/setup', { mode: 'dev' }); assert.strictEqual(r.body.agents, 8);
        assert.strictEqual((await o.st()).registry.filter((x) => x.kind === 'sub').length, 8);
        // al elegir Codex se materializa (.toml), sin tocar ~/.claude/agents
        r = await o.call('POST', '/api/provider', { provider: 'codex' });
        assert.strictEqual(r.status, 200, r.text); assert.strictEqual(r.body.export.ok, true);
        const tdir = path.join(H, '.codex', 'agents');
        assert.strictEqual(tomls(tdir).length, 8, 'ocho .toml: ' + tomls(tdir));
        const toml = fs.readFileSync(path.join(tdir, 'developer-en-jefe.toml'), 'utf8');
        assert.ok(/^name = "developer-en-jefe"/m.test(toml) && /developer_instructions/.test(toml) && !/^model\s*=/m.test(toml), 'toml válido y sin model');
        assert.ok(!fs.existsSync(path.join(H, '.claude', 'agents')), 'con Codex no se crea ~/.claude/agents');
        assert.ok(!fs.existsSync(path.join(H, '.claude', 'commands')), 'con Codex no se instalan comandos');
        assert.strictEqual((await o.st()).settings.pendingExport, false);
        // idempotente: repetir el paso 2 y la elección no duplica ni deja respaldos
        await o.call('POST', '/api/setup', { mode: 'dev' }); await o.call('POST', '/api/provider', { provider: 'codex' });
        assert.strictEqual(tomls(tdir).length, 8); assert.ok(!(ls(tdir) || []).some((f) => /bak/.test(f)), 'sin .bak al repetir');
        // comandos con Codex: skills en ~/.agents/skills, sin tocar ~/.claude
        r = await o.call('GET', '/api/commands'); assert.ok(r.body.available && r.body.commands.every((c) => c.ia === 'codex'), 'comandos de Codex');
        r = await o.call('POST', '/api/commands/install'); assert.strictEqual(r.status, 200, r.text); assert.deepStrictEqual(r.body.ias, ['codex']);
        assert.ok(fs.existsSync(path.join(H, '.agents', 'skills', 'po-plan', 'SKILL.md')) && !fs.existsSync(path.join(H, '.claude', 'commands')));
        // conectar Codex: solo ~/.codex/hooks.json, nunca ~/.claude
        r = await o.call('POST', '/api/provider/connect', {}); assert.strictEqual(r.status, 200, r.text);
        assert.ok(r.body.results.codex.ok && !r.body.results.claude, JSON.stringify(Object.keys(r.body.results)));
        assert.ok(fs.existsSync(path.join(H, '.codex', 'hooks.json')) && !fs.existsSync(path.join(H, '.claude', 'settings.json')));
        assert.strictEqual(r.body.status.ias.codex.state, 'connected');
        // pasar a «las dos»: aparecen los .md de Claude sin duplicar los .toml
        r = await o.call('PUT', '/api/settings', { provider: 'both' }); assert.strictEqual(r.status, 200); assert.strictEqual(r.body.export.ok, true);
        assert.strictEqual(mds(path.join(H, '.claude', 'agents')).length, 8); assert.strictEqual(tomls(tdir).length, 8);
        r = await o.call('POST', '/api/provider/connect', { provider: 'claude' }); assert.strictEqual(r.status, 200, r.text);
        assert.strictEqual(r.body.status.ias.claude.state, 'connected');
        const cs = JSON.parse(fs.readFileSync(path.join(H, '.claude', 'settings.json'), 'utf8'));
        assert.ok(cs.hooks.Stop && cs.hooks.PreCompact && JSON.stringify(cs.hooks).includes('agent-office-report.js'));
        assert.strictEqual((await o.call('POST', '/api/provider/connect', { provider: 'claude' })).body.results.claude.changed, false, 'conectar otra vez no cambia nada');
        // «Voy a programar» con Claude: comandos sí
        assert.strictEqual((await o.call('POST', '/api/provider', { provider: 'claude' })).status, 200);
        r = await o.call('POST', '/api/setup', { mode: 'dev' }); assert.ok(r.body.commands.ok, JSON.stringify(r.body.commands));
        assert.ok(fs.existsSync(path.join(H, '.claude', 'commands', 'PO-Plan.md')));
        assert.strictEqual((await o.st()).settings.commandsNotice, '');
      } finally { await stopSrv(o.srv); }
    }

    // ---- 4) usuario nuevo con Codex desde el principio: nada de ~/.claude, tampoco tras reiniciar
    {
      const H = mk('ao-c24b-'); let o = await boot(H, 4792); stop.push(o.srv);
      try {
        assert.strictEqual((await o.call('POST', '/api/provider', { provider: 'codex' })).status, 200);
        const r = await o.call('POST', '/api/setup', { mode: 'dev' });
        assert.strictEqual(r.status, 200, r.text); assert.strictEqual(r.body.deferred, false); assert.strictEqual(r.body.files.codex.created.length, 8);
        assert.ok(!r.body.files.claude, 'no se menciona Claude');
        assert.strictEqual(tomls(path.join(H, '.codex', 'agents')).length, 8);
        assert.ok(!fs.existsSync(path.join(H, '.claude')), '~/.claude no existe');
        await stopSrv(o.srv); o = await boot(H, 4792); stop.push(o.srv); // al reiniciar tampoco se toca ~/.claude
        const s = (await o.st()).settings;
        assert.deepStrictEqual([s.provider, s.providerChosen, s.needsProvider, s.needsSetup], ['codex', true, false, false]);
        assert.ok(!fs.existsSync(path.join(H, '.claude')), 'tras reiniciar tampoco');
        assert.strictEqual((await o.call('POST', '/api/setup', { mode: 'scratch' })).status, 200);
      } finally { await stopSrv(o.srv); }
    }

    // ---- 5) errores de escritura visibles (nunca éxito falso)
    {
      const H = mk('ao-c24c-'), OUT = mk('ao-c24out-'); const o = await boot(H, 4793); stop.push(o.srv);
      try {
        assert.strictEqual((await o.call('POST', '/api/provider', { provider: 'claude' })).status, 200);
        // enlace simbólico que sale de la carpeta personal
        fs.mkdirSync(path.join(H, '.claude')); fs.symlinkSync(OUT, path.join(H, '.claude', 'agents'));
        let r = await o.call('POST', '/api/setup', { mode: 'dev' });
        assert.strictEqual(r.status, 409, r.text); assert.strictEqual(r.body.ok, false); assert.strictEqual(r.body.teamCreated, true);
        assert.ok(/enlace simb/.test(r.body.error), r.body.error);
        assert.deepStrictEqual(ls(OUT), [], 'no escribió a través del enlace');
        assert.strictEqual((await o.st()).settings.pendingExport, true, 'queda pendiente para reintentar');
        fs.unlinkSync(path.join(H, '.claude', 'agents'));
        // sin permiso de escritura
        if (process.getuid && process.getuid() !== 0) {
          fs.mkdirSync(path.join(H, '.claude', 'agents')); fs.chmodSync(path.join(H, '.claude', 'agents'), 0o555);
          r = await o.call('POST', '/api/setup', { mode: 'dev' });
          assert.strictEqual(r.status, 500, r.text); assert.ok(/permiso/.test(r.body.error), r.body.error);
          fs.chmodSync(path.join(H, '.claude', 'agents'), 0o755);
        }
        // arreglado: se vuelve a intentar sin duplicar
        r = await o.call('POST', '/api/setup', { mode: 'dev' }); assert.strictEqual(r.status, 200, r.text);
        assert.strictEqual(mds(path.join(H, '.claude', 'agents')).length, 8); assert.strictEqual((await o.st()).registry.filter((x) => x.kind === 'sub').length, 8);
        assert.strictEqual((await o.st()).settings.pendingExport, false);
        // Codex: carpeta de agentes que es un enlace
        assert.strictEqual((await o.call('PUT', '/api/settings', { provider: 'codex' })).status, 200);
        fs.rmSync(path.join(H, '.codex', 'agents'), { recursive: true, force: true }); fs.mkdirSync(path.join(H, '.codex'), { recursive: true }); fs.symlinkSync(OUT, path.join(H, '.codex', 'agents'));
        r = await o.call('POST', '/api/setup', { mode: 'dev' }); assert.strictEqual(r.status, 409, r.text); assert.ok(/enlace simb/.test(r.body.error));
        assert.deepStrictEqual(ls(OUT), []);
        // conectar con un settings.json ilegible: error claro y no se toca
        fs.mkdirSync(path.join(H, '.claude'), { recursive: true }); fs.writeFileSync(path.join(H, '.claude', 'settings.json'), '{ esto no es json');
        await o.call('PUT', '/api/settings', { provider: 'claude' });
        r = await o.call('POST', '/api/provider/connect', {}); assert.strictEqual(r.status, 400, r.text); assert.strictEqual(r.body.ok, false); assert.ok(/No cambié nada/.test(r.body.error));
        assert.strictEqual(fs.readFileSync(path.join(H, '.claude', 'settings.json'), 'utf8'), '{ esto no es json');
        // conectar conservando los hooks ajenos
        fs.writeFileSync(path.join(H, '.claude', 'settings.json'), JSON.stringify({ model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mio' }] }] } }));
        r = await o.call('POST', '/api/provider/connect', {}); assert.strictEqual(r.status, 200, r.text);
        const js = JSON.parse(fs.readFileSync(path.join(H, '.claude', 'settings.json'), 'utf8'));
        assert.strictEqual(js.model, 'x'); assert.ok(js.hooks.Stop.some((g) => g.hooks[0].command === 'echo mio') && js.hooks.Stop.length === 2);
      } finally { await stopSrv(o.srv); }
    }

    // ---- 6) office.js: con codex / ninguna no se tocan los hooks de Claude; --ia marca providerChosen
    {
      const run = (args, port, home, extra = {}) => { const p = spawn(process.execPath, [OFFICE, ...args], { env: { ...cleanEnv(), HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: path.join(home, 'data'), ...extra }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { out += c; }); return { p, get out() { return out; } }; };
      const up = async (port) => until(async () => { try { return (await fetch(`http://127.0.0.1:${port}/`)).status === 200; } catch { return false; } });
      for (const [ia, extra] of [['codex'], ['ninguna']]) {
        const H = mk('ao-c24o-'), a = run(['--no-abrir', '--ia', ia], 4794, H); stop.push(a.p);
        try {
          assert.ok(await up(4794), a.out);
          const s = JSON.parse(await (await fetch('http://127.0.0.1:4794/api/state')).text()).settings;
          assert.deepStrictEqual([s.provider, s.providerChosen], [ia === 'codex' ? 'codex' : 'none', true], a.out);
          assert.ok(!fs.existsSync(path.join(H, '.claude')), `--ia ${ia} no debe tocar ~/.claude: ${a.out}`);
          assert.strictEqual(fs.existsSync(path.join(H, '.codex', 'hooks.json')), ia === 'codex');
        } finally { a.p.kill(); await new Promise((r) => { a.p.once('exit', r); setTimeout(r, 3000); }); }
      }
      { // sin --ia pero con Codex ya elegido en los datos: tampoco se tocan los hooks de Claude
        const H = mk('ao-c24p-'); fs.mkdirSync(path.join(H, 'data'), { recursive: true }); fs.writeFileSync(path.join(H, 'data', 'settings.json'), JSON.stringify({ provider: 'codex', providerChosen: true }));
        const a = run(['--no-abrir'], 4794, H); stop.push(a.p);
        try { assert.ok(await up(4794), a.out); assert.ok(!fs.existsSync(path.join(H, '.claude')), a.out); assert.ok(fs.existsSync(path.join(H, '.codex', 'hooks.json')), a.out); assert.ok(a.out.includes('~/.codex/hooks.json') && !a.out.includes(H), 'office.js muestra la ruta de hooks.json con ~: ' + a.out); } finally { a.p.kill(); await new Promise((r) => { a.p.once('exit', r); setTimeout(r, 3000); }); }
      }
      { // --ia claude (el flujo de siempre): hooks de Claude y providerChosen
        const H = mk('ao-c24q-'), a = run(['--no-abrir', '--ia', 'claude'], 4794, H); stop.push(a.p);
        try {
          assert.ok(await up(4794), a.out);
          assert.ok(fs.existsSync(path.join(H, '.claude', 'settings.json')), a.out);
          assert.strictEqual(JSON.parse(await (await fetch('http://127.0.0.1:4794/api/state')).text()).settings.providerChosen, true);
        } finally { a.p.kill(); await new Promise((r) => { a.p.once('exit', r); setTimeout(r, 3000); }); }
      }
    }
  } finally {
    for (const p of stop) { try { p.kill(); } catch { /* ya salió */ } }
    for (const d of dirs) { try { fs.chmodSync(path.join(d, '.claude', 'agents'), 0o755); } catch { /* no existe */ } fs.rmSync(d, { recursive: true, force: true }); }
  }
};
