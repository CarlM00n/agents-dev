'use strict';
// Ronda de correcciones DE SERVIDOR tras la revisión de QA y de Ciberseguridad (una prueba por arreglo):
//  1 Codex no crea segundo plano · 2 enlaces simbólicos en office.js / quitar hooks · 3 CODEX_HOME con enlace · 4 exportError/exportNotice en PUT /api/settings
//  5 respaldos numerados · 6 caracteres de control y marca de Codex · 7 summary por IA en connect · 8 office.js sin IA elegida · 9 «Crear todos» y «Crear archivo» según la IA
//  10 «~» en vez de la ruta completa · 11 nosniff.
// Puertos 4792–4795. HOME/CODEX_HOME temporales SIEMPRE. NO prueba: Claude Code ni Codex reales, VS Code (los enlaces de la extensión están en ext-test.js) ni el navegador.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait, stopSrv } = T;
  const ROOT = path.join(T.scriptsDir, '..');
  const SERVER = path.join(ROOT, 'server', 'server.js'), OFFICE = path.join(T.scriptsDir, 'office.js');
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const dirs = [];
  const mk = (n) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), n)); dirs.push(d); return d; };
  const cleanEnv = () => { const e = { ...process.env }; delete e.CODEX_HOME; delete e.OFFICE_CLAUDE_DIR; delete e.OFFICE_NO_SEED; delete e.OFFICE_NO_CHAT_TASKS; return e; };
  const boot = async (home, port, extraEnv) => {
    const data = path.join(home, 'data'); fs.mkdirSync(data, { recursive: true });
    const srv = spawn(process.execPath, [SERVER], { env: { ...cleanEnv(), HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: data, OFFICE_KEEP_DONE: '1', OFFICE_NO_AUTH: '1', PATH: '/nonexistent-ao', ...(extraEnv || {}) }, stdio: 'inherit' });
    const b = `http://127.0.0.1:${port}`;
    const call = async (m, p, body) => { const r = await fetch(b + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* no json */ } return { status: r.status, body: j, text: t, headers: r.headers }; };
    for (let i = 0; i < 50; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
    return { srv, call, b, st: async () => (await call('GET', '/api/state')).body };
  };
  const runOffice = (args, port, home, extra = {}) => {
    const p = spawn(process.execPath, [OFFICE, ...args], { env: { ...cleanEnv(), HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: path.join(home, 'data'), ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { out += c; });
    return { p, get out() { return out; }, done: new Promise((res) => p.once('exit', (code) => res(code))) };
  };
  const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  const rd = (f) => fs.readFileSync(f, 'utf8');
  try {
    // ---- 11) nosniff en la página y en la API (servidor principal de las pruebas)
    for (const p of ['/', '/app.js', '/api/state']) {
      const r = await fetch(T.base + p); assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff', p); await r.arrayBuffer();
    }

    // ---- 6) caracteres de control y marca de Codex (sin servidor)
    {
      const { subagentFile, AGENT_MARK } = require(path.join(ROOT, 'server', 'agent-files.js'));
      const { agentSpecs } = require(path.join(ROOT, 'server', 'codex.js'));
      const reg = { kind: 'sub', slug: 'x-agent', name: 'X\u0007Agent', role: '', instructions: 'hola\u0001 mundo\r\nlinea ' + AGENT_MARK + ' dentro\u007f', duties: ['a\u0000b'], commands: ['c\u001fd'] };
      const md = subagentFile(reg);
      assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r]/.test(md), 'el .md no lleva caracteres de control');
      assert.ok(md.includes('hola mundo\nlinea ') && md.includes('- ab') && md.includes('- cd') && md.includes('XAgent'));
      assert.strictEqual(md.split(AGENT_MARK).length - 1, 2, 'la marca del texto y la del final');
      const spec = agentSpecs([reg])[0];
      assert.strictEqual(spec.instructions.split(AGENT_MARK).length - 1, 1, 'solo se quita la marca del final, no la del texto');
      assert.ok(spec.instructions.includes('linea ' + AGENT_MARK + ' dentro'), spec.instructions);
    }

    // ---- 3) CODEX_HOME que es un enlace hacia fuera: se ignora (sin servidor y con servidor)
    {
      const H = mk('ao-c26h-'), OUT = mk('ao-c26o-');
      const codex = require(path.join(ROOT, 'lib', 'codex.js'));
      const oldHome = process.env.HOME; process.env.HOME = H;
      try {
        fs.symlinkSync(OUT, path.join(H, 'enlace-a-fuera')); fs.mkdirSync(path.join(H, 'real'));
        const env = { CODEX_HOME: path.join(H, 'enlace-a-fuera') };
        assert.strictEqual(codex.codexHomeOk(env).ok, false, 'enlace fuera de home');
        assert.strictEqual(codex.codexDir({ env }), path.join(H, '.codex'));
        assert.strictEqual(codex.codexHomeOk({ CODEX_HOME: path.join(H, 'real') }).ok, true, 'una carpeta real dentro de home sí vale');
        fs.symlinkSync(path.join(H, 'real'), path.join(H, 'enlace-dentro'));
        assert.strictEqual(codex.codexHomeOk({ CODEX_HOME: path.join(H, 'enlace-dentro') }).ok, true, 'un enlace que se queda dentro de home sí vale');
        const r = codex.exportAgents([{ slug: 'uno', name: 'uno', description: 'd', instructions: 'i' }], { env });
        assert.deepStrictEqual(r.created, ['uno']); assert.deepStrictEqual(ls(OUT), [], 'no escribió fuera de home');
        assert.ok(fs.existsSync(path.join(H, '.codex', 'agents', 'uno.toml')));
      } finally { process.env.HOME = oldHome; }
      const H2 = mk('ao-c26s-'), OUT2 = mk('ao-c26t-'); fs.symlinkSync(OUT2, path.join(H2, 'enlace-a-fuera'));
      const o = await boot(H2, 4792, { CODEX_HOME: path.join(H2, 'enlace-a-fuera') });
      try {
        const cs = (await o.call('GET', '/api/codex/status')).body;
        assert.ok(cs.hooks.hooksFile.startsWith(path.join(H2, '.codex')) && cs.hooks.warnings.some((w) => /CODEX_HOME/.test(w)), JSON.stringify(cs.hooks));
        assert.strictEqual((await o.call('POST', '/api/codex/install', { agents: true })).status, 200);
        assert.deepStrictEqual(ls(OUT2), [], 'nada fuera de home'); assert.ok(fs.existsSync(path.join(H2, '.codex', 'hooks.json')));

        // ---- 1) Codex no marca segundo plano ni crea subtareas (provider codex y both); Claude sigue igual
        const hk = (o2) => o.call('POST', '/api/hook', { cwd: path.join(H2, 'proy'), ...o2 });
        const cx = (o2) => hk({ session_id: 'cxz', agent_office_source: 'codex', ...o2 });
        const cc = (o2) => hk({ session_id: 'ccz', ...o2 });
        for (const prov of ['codex', 'both']) {
          assert.strictEqual((await o.call('PUT', '/api/settings', { provider: prov })).status, 200);
          const before = (await o.st()).tasks.length;
          await cx({ hook_event_name: 'SessionStart', source: 'startup' });
          await cx({ hook_event_name: 'UserPromptSubmit', prompt: 'haz algo nuevo ' + prov });
          await cx({ hook_event_name: 'SubagentStart', agent_id: 'cxa-' + prov, agent_type: 'qa-tester' });
          await cx({ hook_event_name: 'Stop', last_assistant_message: 'listo' });
          const s = await o.st();
          assert.ok(s.tasks.length >= before && s.tasks.some((t) => t.source === 'chat' && t.title.includes(prov)), prov + ': Codex crea su tarea de chat: ' + JSON.stringify(s.tasks.map((t) => t.title)));
          assert.ok(!s.tasks.some((t) => t.source === 'subagent'), prov + ': sin subtareas de segundo plano');
          const m = s.agents.find((a) => a.id === 'cx:cxz'); assert.ok(m && !m.bg, prov + ': el agente de Codex no queda en segundo plano');
          assert.ok(s.agents.filter((a) => a.parentId === 'cx:cxz').every((a) => a.status === 'done'), prov + ': su subagente se cierra con el Stop');
        }
        // control: con Claude el segundo plano sigue funcionando
        await cc({ hook_event_name: 'UserPromptSubmit', prompt: 'crea una función nueva de login para el sistema' });
        await cc({ hook_event_name: 'SubagentStart', agent_id: 'cca1', agent_type: 'qa-tester' });
        await cc({ hook_event_name: 'Stop', last_assistant_message: 'sigo' });
        assert.ok((await o.st()).tasks.some((t) => t.source === 'subagent' && /segundo plano/i.test(t.title)), 'Claude sí crea su subtarea en segundo plano');
      } finally { await stopSrv(o.srv); }
    }

    // ---- 4, 5, 9) equipo, respaldos numerados y «Crear todos» según la IA
    {
      const H = mk('ao-c26b-'), OUT = mk('ao-c26ob-');
      const o = await boot(H, 4793);
      const AG = path.join(H, '.claude', 'agents'), TG = path.join(H, '.codex', 'agents');
      const mds = () => ls(AG).filter((f) => f.endsWith('.md')), tomls = () => ls(TG).filter((f) => f.endsWith('.toml'));
      try {
        assert.strictEqual((await o.call('POST', '/api/provider', { provider: 'claude' })).status, 200);
        assert.strictEqual((await o.call('POST', '/api/setup', { mode: 'dev' })).status, 200);
        const base = mds().length; assert.ok(base >= 8, 'equipo base creado: ' + base);
        const f = path.join(AG, 'developer-en-jefe.md'), orig = rd(f);
        // 5) editar a mano dos veces: las dos versiones quedan respaldadas, sin pisarse
        fs.writeFileSync(f, orig + '\nEDICION-UNO\n');
        let r = await o.call('POST', '/api/registry/export-all'); assert.strictEqual(r.status, 200, r.text);
        assert.ok(r.body.ok && r.body.created.includes('developer-en-jefe') && r.body.dir, 'respuesta de Claude igual que siempre: ' + r.text);
        assert.strictEqual(rd(f), orig, 'se regeneró'); assert.strictEqual(rd(f + '.bak-agent-office'), orig + '\nEDICION-UNO\n');
        fs.writeFileSync(f, orig + '\nEDICION-DOS\n');
        await o.call('POST', '/api/registry/export-all');
        assert.strictEqual(rd(f + '.bak-agent-office'), orig + '\nEDICION-UNO\n', 'la primera no se pisó');
        assert.strictEqual(rd(f + '.bak-agent-office.1'), orig + '\nEDICION-DOS\n', 'la segunda en el siguiente número');
        await o.call('POST', '/api/registry/export-all'); assert.ok(!fs.existsSync(f + '.bak-agent-office.2'), 'sin cambios no hay respaldo nuevo');
        // un archivo sin la marca y un enlace nunca se tocan
        const alien = path.join(AG, 'dev-fixer.md'); fs.writeFileSync(alien, '---\nname: dev-fixer\n---\nmío\n');
        const lnk = path.join(AG, 'qa-tester.md'); fs.rmSync(lnk); fs.writeFileSync(path.join(OUT, 'x.md'), 'fuera'); fs.symlinkSync(path.join(OUT, 'x.md'), lnk);
        r = await o.call('POST', '/api/registry/export-all');
        assert.strictEqual(rd(alien), '---\nname: dev-fixer\n---\nmío\n'); assert.ok(!fs.existsSync(alien + '.bak-agent-office'), 'ajeno sin respaldo ni cambios');
        assert.strictEqual(rd(path.join(OUT, 'x.md')), 'fuera', 'no escribió a través del enlace'); assert.ok(!fs.existsSync(lnk + '.bak-agent-office'), 'enlace sin respaldo');
        assert.ok(r.body.skipped.includes('dev-fixer') && r.body.skipped.includes('qa-tester'));
        fs.rmSync(lnk); fs.rmSync(alien);

        // 9) «Crear todos» sigue la IA elegida
        const keep = () => mds().map((x) => [x, rd(path.join(AG, x))]);
        assert.strictEqual((await o.call('PUT', '/api/settings', { provider: 'codex' })).status, 200);
        fs.rmSync(TG, { recursive: true, force: true }); const mdBefore = keep();
        r = await o.call('POST', '/api/registry/export-all'); assert.strictEqual(r.status, 200, r.text);
        assert.strictEqual(r.body.provider, 'codex'); assert.ok(r.body.files.codex.created.length >= 8 && !r.body.files.claude, r.text);
        assert.ok(tomls().length >= 8, 'codex: .toml'); assert.deepStrictEqual(keep(), mdBefore, 'codex: los .md de Claude no se tocan');
        // 5) y en Codex: dos ediciones a mano, dos respaldos
        const tf = path.join(TG, 'developer-en-jefe.toml'), t0 = rd(tf);
        fs.writeFileSync(tf, t0 + '# EDIT-UNO\n'); await o.call('POST', '/api/registry/export-all');
        fs.writeFileSync(tf, t0 + '# EDIT-DOS\n'); await o.call('POST', '/api/registry/export-all');
        assert.strictEqual(rd(tf), t0); assert.strictEqual(rd(tf + '.bak-agent-office'), t0 + '# EDIT-UNO\n'); assert.strictEqual(rd(tf + '.bak-agent-office.1'), t0 + '# EDIT-DOS\n');
        // agente creado a mano: «Crear archivo» según la IA
        const mine = (await o.call('POST', '/api/registry', { kind: 'sub', name: 'Mi Agente Manual', instructions: 'Haz cosas.' })).body.entry;
        r = await o.call('POST', `/api/registry/${mine.id}/export`, {}); assert.strictEqual(r.status, 200, r.text);
        assert.ok(fs.existsSync(path.join(TG, 'mi-agente-manual.toml')) && !fs.existsSync(path.join(AG, 'mi-agente-manual.md')), 'codex: solo .toml');
        assert.ok(/mi-agente-manual\.toml$/.test(r.body.path) && r.body.path.startsWith('~'), r.body.path);
        fs.rmSync(path.join(TG, 'mi-agente-manual.toml'));
        assert.strictEqual((await o.call('PUT', '/api/settings', { provider: 'both' })).status, 200);
        fs.rmSync(TG, { recursive: true, force: true }); fs.rmSync(path.join(AG, 'developer-en-jefe.md'));
        r = await o.call('POST', '/api/registry/export-all'); assert.strictEqual(r.status, 200, r.text);
        assert.ok(r.body.files.claude.created.includes('developer-en-jefe') && r.body.files.codex.created.length >= 8, 'both: los dos: ' + r.text);
        fs.rmSync(path.join(TG, 'mi-agente-manual.toml'), { force: true });
        r = await o.call('POST', `/api/registry/${mine.id}/export`, {}); assert.strictEqual(r.status, 200, r.text);
        assert.ok(fs.existsSync(path.join(TG, 'mi-agente-manual.toml')) && fs.existsSync(path.join(AG, 'mi-agente-manual.md')), 'both: .md y .toml');
        assert.strictEqual((await o.call('PUT', '/api/settings', { provider: 'claude' })).status, 200);
        fs.rmSync(path.join(TG, 'mi-agente-manual.toml')); fs.rmSync(path.join(AG, 'mi-agente-manual.md'));
        r = await o.call('POST', `/api/registry/${mine.id}/export`, {}); assert.strictEqual(r.status, 200, r.text);
        assert.ok(fs.existsSync(path.join(AG, 'mi-agente-manual.md')) && !fs.existsSync(path.join(TG, 'mi-agente-manual.toml')), 'claude: solo .md (igual que siempre)');
        // none: aviso claro, no escribe nada
        assert.strictEqual((await o.call('PUT', '/api/settings', { provider: 'none' })).status, 200);
        fs.rmSync(TG, { recursive: true, force: true }); fs.rmSync(path.join(AG, 'dev-fixer.md')); const mdN = keep();
        r = await o.call('POST', '/api/registry/export-all'); assert.strictEqual(r.status, 200, r.text);
        assert.ok(r.body.deferred && /Aún no tengo ninguna/.test(r.body.notice) && !r.body.created.length, r.text);
        assert.ok(!fs.existsSync(TG) && !fs.existsSync(path.join(AG, 'dev-fixer.md')) && JSON.stringify(keep()) === JSON.stringify(mdN), 'none: no escribió nada');
        r = await o.call('POST', `/api/registry/${mine.id}/export`, {}); assert.strictEqual(r.status, 400, r.text); assert.ok(r.body.deferred && /Aún no tengo ninguna/.test(r.body.error));

        // 4) PUT /api/settings con provider: el error y el aviso de la exportación llegan en campos claros
        const ql = path.join(AG, 'qa-tester.md'); fs.rmSync(ql, { force: true }); fs.symlinkSync(path.join(OUT, 'x.md'), ql);
        fs.mkdirSync(TG, { recursive: true }); fs.writeFileSync(path.join(TG, 'dev-fixer.toml'), 'name = "mío"\n');
        r = await o.call('PUT', '/api/settings', { provider: 'both' }); assert.strictEqual(r.status, 200, r.text);
        assert.strictEqual(r.body.exportOk, false);
        assert.ok(/enlaces simbólicos/.test(r.body.exportError) && /qa-tester/.test(r.body.exportError) && !/es un enlace\b/.test(r.body.exportError), 'texto de enlace de archivo: ' + r.body.exportError);
        assert.ok(/dev-fixer/.test(r.body.exportNotice), 'aviso del archivo ajeno: ' + r.body.exportNotice);
        assert.ok(r.body.export && r.body.export.errors.length, 'export sigue en la respuesta');
        assert.strictEqual(rd(path.join(OUT, 'x.md')), 'fuera'); assert.strictEqual(rd(path.join(TG, 'dev-fixer.toml')), 'name = "mío"\n');
        // si el enlace es la carpeta, el texto lo dice
        fs.rmSync(ql); fs.rmSync(AG, { recursive: true, force: true }); fs.symlinkSync(OUT, AG);
        assert.strictEqual((await o.call('PUT', '/api/settings', { provider: 'claude' })).status, 200);
        r = await o.call('PUT', '/api/settings', { provider: 'both' });
        assert.ok(/enlace simbólico/.test(r.body.exportError) && /carpeta|está dentro/.test(r.body.exportError), r.body.exportError);
        assert.ok(!ls(OUT).some((x) => x.endsWith('.md') && x !== 'x.md'), 'no escribió a través del enlace de la carpeta');
      } finally { await stopSrv(o.srv); }
    }

    // ---- 7, 10) connect con both: una IA falla y la otra no -> summary; rutas con «~»
    {
      const H = mk('ao-c26c-'), OUT = mk('ao-c26oc-');
      const o = await boot(H, 4794);
      try {
        const st = (await o.call('GET', '/api/provider/status')); assert.strictEqual(st.status, 200);
        assert.ok(!st.text.includes(H), 'status sin la ruta completa'); assert.ok(st.body.ias.claude.settingsFile.startsWith('~/') && st.body.ias.codex.hooksFile.startsWith('~/'), st.text);
        fs.mkdirSync(path.join(H, '.claude')); fs.writeFileSync(path.join(OUT, 'evil.json'), '{"x":1}'); fs.symlinkSync(path.join(OUT, 'evil.json'), path.join(H, '.claude', 'settings.json'));
        let r = await o.call('POST', '/api/provider/connect', { provider: 'both' });
        assert.strictEqual(r.status, 400, r.text); assert.strictEqual(r.body.ok, false);
        assert.ok(/Claude Code: no se pudo conectar\./.test(r.body.summary) && /Codex: conectado\./.test(r.body.summary), r.body.summary);
        assert.ok(r.body.error && r.body.results.claude.code === 'LINK' && r.body.results.codex.ok, 'error y results se mantienen');
        assert.strictEqual(rd(path.join(OUT, 'evil.json')), '{"x":1}', 'no escribió a través del enlace');
        assert.ok(!r.text.includes(H), 'connect sin la ruta completa: ' + r.text);
        fs.rmSync(path.join(H, '.claude', 'settings.json'));
        r = await o.call('POST', '/api/provider/connect', { provider: 'both' }); assert.strictEqual(r.status, 200, r.text);
        assert.ok(/Claude Code: conectado\. Codex: conectado\./.test(r.body.summary), r.body.summary);
        assert.ok(r.body.results.claude.file.startsWith('~/') && r.body.results.codex.file.startsWith('~/') && !r.text.includes(H), r.text);
      } finally { await stopSrv(o.srv); }
    }

    // ---- 2, 8) office.js: enlaces y primer uso sin IA elegida
    {
      const H = mk('ao-c26d-'), OUT = mk('ao-c26od-');
      fs.mkdirSync(path.join(H, '.claude')); fs.writeFileSync(path.join(OUT, 'evil.json'), '{"x":1}'); fs.symlinkSync(path.join(OUT, 'evil.json'), path.join(H, '.claude', 'settings.json'));
      const a = runOffice(['--no-abrir', '--ia', 'claude'], 4795, H, { OFFICE_NO_SEED: '1' });
      assert.ok(await until(() => /No pude instalar los hooks/.test(a.out)), 'enlace de settings.json: ' + a.out);
      assert.ok(/enlace/.test(a.out), a.out); assert.strictEqual(rd(path.join(OUT, 'evil.json')), '{"x":1}', 'office.js no escribió a través del enlace');
      a.p.kill('SIGINT'); await a.done;
      // 8) primer uso sin elegir y sin --ia: no instala nada de Claude
      const H2 = mk('ao-c26e-');
      const b = runOffice(['--no-abrir'], 4795, H2);
      assert.ok(await until(() => /Elige tu IA en la página y pulsa Conectar/.test(b.out)), 'aviso: ' + b.out);
      assert.ok(!fs.existsSync(path.join(H2, '.claude', 'settings.json')) && !fs.existsSync(path.join(H2, '.codex', 'hooks.json')), 'no instaló hooks');
      b.p.kill('SIGINT'); await b.done;
      // IA ya elegida (usuario antiguo): como hoy
      const H3 = mk('ao-c26f-'); fs.mkdirSync(path.join(H3, 'data')); fs.writeFileSync(path.join(H3, 'data', 'settings.json'), JSON.stringify({ provider: 'claude', providerChosen: true }));
      const c = runOffice(['--no-abrir'], 4795, H3);
      assert.ok(await until(() => /Hooks listos/.test(c.out)), 'respeta su IA: ' + c.out); assert.ok(fs.existsSync(path.join(H3, '.claude', 'settings.json')));
      c.p.kill('SIGINT'); await c.done;
      // --ia X como hoy (sin elegir antes)
      const H4 = mk('ao-c26g-');
      const d = runOffice(['--no-abrir', '--ia', 'claude'], 4795, H4);
      assert.ok(await until(() => /Hooks listos/.test(d.out)), '--ia claude: ' + d.out);
      d.p.kill('SIGINT'); await d.done;
      // quitar hooks con enlace (lib): removeSafe
      const hl = require(path.join(ROOT, 'lib', 'hooks.js')); const H5 = mk('ao-c26r-'), OUT5 = mk('ao-c26or-');
      const f5 = path.join(OUT5, 'ajeno.json'); fs.writeFileSync(f5, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "/x/agent-office-report.js"' }] }] } }));
      fs.mkdirSync(path.join(H5, '.claude')); fs.symlinkSync(f5, path.join(H5, '.claude', 'settings.json'));
      assert.throws(() => hl.removeSafe({ target: path.join(H5, '.claude', 'settings.json'), root: H5 }), (e) => e.code === 'LINK');
      assert.throws(() => hl.installSafe({ target: path.join(H5, '.claude', 'settings.json'), root: H5, scriptPath: '/x/agent-office-report.js' }), (e) => e.code === 'LINK');
      assert.ok(rd(f5).includes('agent-office-report.js'), 'removeSafe no tocó el archivo de fuera');
      fs.rmSync(path.join(H5, '.claude', 'settings.json')); fs.writeFileSync(path.join(H5, '.claude', 'settings.json'), JSON.stringify({ model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mio' }] }, { hooks: [{ type: 'command', command: 'node "/x/agent-office-report.js"' }] }], Otro: [{ hooks: [{ type: 'command', command: 'node "/x/agent-office-report.js"' }] }] } }));
      assert.strictEqual(hl.removeSafe({ target: path.join(H5, '.claude', 'settings.json'), root: H5 }).changed, true);
      const after = JSON.parse(rd(path.join(H5, '.claude', 'settings.json')));
      assert.strictEqual(after.model, 'x'); assert.deepStrictEqual(Object.keys(after.hooks), ['Stop']); assert.strictEqual(after.hooks.Stop.length, 1); assert.ok(after.hooks.Stop[0].hooks[0].command === 'echo mio', 'lo ajeno se conserva');
      assert.strictEqual(hl.removeSafe({ target: path.join(H5, '.claude', 'settings.json'), root: H5 }).changed, false, 'sin nada nuestro no escribe');
    }
  } finally { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
};
