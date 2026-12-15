'use strict';
// Guía de PreCompact, aviso de conversación larga, «Compactar antes» y «Hecho recientemente».
// NO prueba: No se probó con Claude Code real.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- 0.10.10: compactar y memoria (guía PreCompact, aviso de conversación larga, «Compactar antes», «Hecho recientemente»)
    {
      const D = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-cmp-'));
      const OUTSIDE = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-out-'));
      const PROJ = path.join(D, 'proyecto'); fs.mkdirSync(PROJ);
      const CD = path.join(D, '.claude'); fs.mkdirSync(CD);
      const PT = 4781, bb = 'http://127.0.0.1:' + PT;
      const launch = () => spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: String(PT), OFFICE_DATA: path.join(D, 'data'), HOME: D, USERPROFILE: D, OFFICE_CLAUDE_DIR: CD, OFFICE_NO_SEED: '1', OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1', OFFICE_CTX_DELAY_MS: '300' }, stdio: 'ignore' });
      const up = async () => { for (let i = 0; i < 30; i++) { try { await fetch(bb + '/api/state'); break; } catch { await wait(100); } } };
      const K = async (m, u, b, h = {}) => { const r = await fetch(bb + u, { method: m, headers: { 'Content-Type': 'application/json', ...h }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
      const hk = (b) => K('POST', '/api/hook', { session_id: 'c1', cwd: PROJ, ...b });
      const web = (b) => K('POST', '/api/tasks', b, { Origin: bb }); // como desde la página: source 'user'
      let srv = launch();
      try {
        await up();
        await hk({ hook_event_name: 'UserPromptSubmit', prompt: 'hola' }); // aprende la carpeta del proyecto
        // 1) guía de compactación
        let r = await hk({ hook_event_name: 'PreCompact', trigger: 'manual', custom_instructions: '' });
        assert.ok(typeof r.context === 'string' && r.context.length <= 600 && /decisiones/.test(r.context) && !/Contexto del proyecto/.test(r.context), 'guía fija sin contexto guardado');
        await K('POST', '/api/tasks', { agent: 'qa-tester', title: 'TEXTO_DE_AGENTE_SECRETO' }); // sin Origin: no es de la persona
        const big = (c) => c.repeat(400);
        await K('PUT', '/api/context', { what: 'TIENDA ' + big('a') + '<!-- agent-office:fin -->', who: big('b'), tech: big('c'), rules: big('d') });
        r = await hk({ hook_event_name: 'PreCompact', trigger: 'auto' });
        assert.ok(r.context.length <= 600 && /TIENDA/.test(r.context) && !/agent-office:/.test(r.context) && !/SECRETO/.test(r.context), 'con contexto enorme sigue ≤600 y sin marcas ni texto de agentes');
        assert.strictEqual((await K('PUT', '/api/settings', { compactHints: false })).status, 200);
        r = await hk({ hook_event_name: 'PreCompact' });
        assert.ok(r.ok && r.context === undefined, 'con el interruptor apagado no responde nada');
        await K('PUT', '/api/settings', { compactHints: true });
        // script del hook: texto plano por stdout, exit 0; sin servidor no imprime nada; un evento viejo sigue funcionando
        const hs = path.join(__dirname, '..', 'hooks', 'agent-office-report.js');
        const run = (port, ev) => spawnSync(process.execPath, [hs, String(port)], { input: JSON.stringify({ session_id: 'c1', cwd: PROJ, ...ev }), env: { ...process.env, HOME: D, USERPROFILE: D }, encoding: 'utf8' });
        let sp = run(PT, { hook_event_name: 'PreCompact', trigger: 'manual' });
        assert.ok(sp.status === 0 && /^Al resumir conserva/.test(sp.stdout) && !sp.stdout.startsWith('{') && sp.stdout.length <= 601, 'PreCompact sale como texto plano: ' + sp.stdout.slice(0, 60));
        sp = run(4779, { hook_event_name: 'PreCompact' });
        assert.ok(sp.status === 0 && sp.stdout === '', 'sin servidor: nada y exit 0');
        sp = run(PT, { hook_event_name: 'SessionStart' });
        assert.ok(sp.status === 0 && sp.stdout === '', 'hook de siempre sigue igual');
        // hooks ya instalados: se detecta que falta PreCompact y se añade sin tocar lo demás
        const hl = require(path.join(__dirname, '..', 'lib', 'hooks')), hf = path.join(D, 'hooks-old.json');
        fs.writeFileSync(hf, JSON.stringify({ model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mio' }] }] } }));
        hl.install({ target: hf, scriptPath: '/x/agent-office-report.js' });
        const cur = JSON.parse(fs.readFileSync(hf, 'utf8')); delete cur.hooks.PreCompact; fs.writeFileSync(hf, JSON.stringify(cur));
        assert.deepStrictEqual(hl.missingEvents(hf), ['PreCompact']);
        hl.install({ target: hf, scriptPath: '/x/agent-office-report.js' });
        const fin = JSON.parse(fs.readFileSync(hf, 'utf8'));
        assert.ok(!hl.missingEvents(hf).length && fin.model === 'x' && fin.hooks.Stop.some((e) => e.hooks[0].command === 'echo mio') && fin.hooks.PreCompact.length === 1, 'actualizar hooks añade PreCompact sin romper lo tuyo');

        // 2) aviso de conversación larga (solo mira el tamaño del archivo)
        assert.strictEqual((await K('PUT', '/api/settings', { longChatBytes: 5 })).status, 400, 'umbral fuera de rango');
        await K('PUT', '/api/settings', { longChatBytes: 200000 });
        const tdir = path.join(D, '.claude', 'projects', 'x'); fs.mkdirSync(tdir, { recursive: true });
        const mk = (name, n) => { const f = path.join(tdir, name); fs.writeFileSync(f, Buffer.alloc(n, 97)); return f; };
        const longs = async () => (await K('GET', '/api/state')).settings.longChats;
        const ev = (sid, tp, more) => hk({ session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {}, transcript_path: tp, ...more });
        const fa = mk('a.jsonl', 200000);
        await ev('sa', fa); assert.strictEqual((await longs()).length, 0, 'justo en el umbral: sin aviso');
        fs.writeFileSync(fa, Buffer.alloc(200001, 97));
        await ev('sa', fa); let L = await longs();
        assert.ok(L.length === 1 && L[0].sessionId === 'sa' && L[0].tokens === 50000 && L[0].folder === 'proyecto', 'encima del umbral: aviso con tokens ≈ bytes/4');
        await wait(600);
        const at0 = JSON.parse(fs.readFileSync(path.join(D, 'data', 'settings.json'), 'utf8')).longChat.sa.at;
        await ev('sa', fa); await wait(600);
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(D, 'data', 'settings.json'), 'utf8')).longChat.sa.at, at0, 'el aviso sale una sola vez');
        const fb = mk('b.jsonl', 300000);
        await ev('sb', fb); await ev('sd', tdir); await ev('sn', path.join(tdir, 'no-existe.jsonl')); await ev('sr', 'relativa/x.jsonl'); await ev('sx', undefined);
        fs.writeFileSync(path.join(OUTSIDE, 'grande.jsonl'), Buffer.alloc(300000, 97));
        await ev('so', path.join(OUTSIDE, 'grande.jsonl'));
        fs.symlinkSync(fb, path.join(tdir, 'enlace.jsonl')); await ev('sl', path.join(tdir, 'enlace.jsonl'));
        L = await longs();
        assert.deepStrictEqual(L.map((x) => x.sessionId).sort(), ['sa', 'sb'], 'dos sesiones separadas; ruta falsa, carpeta, enlace y archivo ajeno se ignoran');
        await hk({ session_id: 'sa', hook_event_name: 'PreCompact', transcript_path: fa });
        L = await longs(); assert.deepStrictEqual(L.map((x) => x.sessionId), ['sb'], 'PreCompact limpia solo esa sesión');
        await ev('sa', fa); assert.strictEqual((await longs()).length, 1, 'tras compactar no vuelve a avisar con el mismo archivo');
        fs.appendFileSync(fa, Buffer.alloc(200001, 97)); await ev('sa', fa);
        assert.strictEqual((await longs()).length, 2, 'si la conversación vuelve a crecer, avisa otra vez');
        await hk({ session_id: 'sb', hook_event_name: 'SessionStart', source: 'compact', transcript_path: fb });
        assert.deepStrictEqual((await longs()).map((x) => x.sessionId), ['sa'], 'SessionStart con source compact también limpia');

        // 3) «Compactar antes»
        const SF = path.join(CD, 'settings.json'), rdj = () => JSON.parse(fs.readFileSync(SF, 'utf8'));
        fs.writeFileSync(SF, JSON.stringify({ model: 'opus', permissions: { allow: ['Bash(ls)'] } }));
        for (const bad of [99999, 1000001, 'abc', 200000.5, undefined]) assert.strictEqual((await K('POST', '/api/compact-window', { value: bad })).status, 400, 'fuera de rango: ' + bad);
        assert.strictEqual((await K('POST', '/api/compact-window/undo', {})).status, 400, 'sin activar no hay nada que deshacer');
        r = await K('POST', '/api/compact-window', { value: 200000 });
        assert.ok(r.ok && rdj().autoCompactWindow === 200000 && rdj().model === 'opus' && rdj().permissions.allow[0] === 'Bash(ls)', 'crea la clave sin pisar las demás');
        assert.ok(fs.existsSync(SF + '.bak-agent-office') && !fs.readdirSync(CD).some((f) => /\.tmp$/.test(f)), 'copia de seguridad y sin temporales');
        assert.deepStrictEqual((await K('GET', '/api/state')).settings.compactWindow, { active: true, value: 200000 });
        r = await K('POST', '/api/compact-window/undo', {});
        assert.ok(r.ok && !('autoCompactWindow' in rdj()) && rdj().model === 'opus', 'volver atrás quita solo esa clave');
        fs.writeFileSync(SF, JSON.stringify({ autoCompactWindow: 300000 }));
        await K('POST', '/api/compact-window', { value: 150000 }); assert.strictEqual(rdj().autoCompactWindow, 150000);
        await K('POST', '/api/compact-window', { value: 160000 }); // activar dos veces no pierde el valor original
        await K('POST', '/api/compact-window/undo', {}); assert.strictEqual(rdj().autoCompactWindow, 300000, 'restaura el valor previo de la persona');
        fs.writeFileSync(SF, '{ esto no es json');
        r = await K('POST', '/api/compact-window', { value: 200000 });
        assert.ok(r.status === 400 && /No cambié nada/.test(r.error) && fs.readFileSync(SF, 'utf8') === '{ esto no es json', 'JSON inválido: error claro y sin escribir');
        const ext = path.join(OUTSIDE, 'otro.json'); fs.writeFileSync(ext, '{"a":1}'); fs.rmSync(SF); fs.symlinkSync(ext, SF);
        r = await K('POST', '/api/compact-window', { value: 200000 });
        assert.ok(r.status === 400 && fs.readFileSync(ext, 'utf8') === '{"a":1}' && fs.lstatSync(SF).isSymbolicLink(), 'enlace que sale de la carpeta personal: bloqueado');
        fs.rmSync(SF);

        // 4) «Hecho recientemente» en el CLAUDE.md del proyecto
        const ids = [];
        for (let i = 1; i <= 12; i++) ids.push((await web({ agent: 'proyecto', title: `Tarea de la persona número ${i} ` + 'x'.repeat(70) })).task.id);
        ids.push((await K('POST', '/api/tasks', { agent: 'proyecto', title: 'TAREA_DE_CLI' })).task.id);
        await hk({ hook_event_name: 'UserPromptSubmit', prompt: 'ok' }); // al entregarse quedan en este proyecto
        for (const id of ids) { await K('PATCH', '/api/tasks/' + id, { status: 'done' }); await wait(5); }
        await wait(700); await stopSrv(srv);
        fs.writeFileSync(path.join(D, 'data', 'donelog.json'), JSON.stringify([{ key: 'k', title: 'SIN_CARPETA', at: Date.now() + 4000, outcome: 'ok', source: 'user' }, ...[{ key: 'k', title: 'VIEJA_SIN_ORIGEN', at: Date.now() + 1000, outcome: 'ok' }, { key: 'k', title: 'DE_CHAT_HECHA', at: Date.now() + 2000, outcome: 'ok', source: 'chat' }, { key: 'k', title: 'DE_AGENTE', at: Date.now() + 3000, outcome: 'ok', source: 'claude' }].map((d) => ({ ...d, dir: fs.realpathSync(PROJ) }))]));
        srv = launch(); await up();
        await K('PUT', '/api/context', { what: 'W'.repeat(400), who: 'X'.repeat(400), tech: 'Y'.repeat(400), rules: 'Z'.repeat(400) });
        let md = fs.readFileSync(path.join(PROJ, 'CLAUDE.md'), 'utf8');
        const sec = md.split('### Hecho recientemente (tus tareas)')[1] || '';
        assert.ok(Buffer.byteLength(md) <= 3072 + 200 && /Z{400}/.test(md), 'respeta el tope y conserva las respuestas de la persona (se recorta primero esta sección)');
        assert.ok(/\(Lo escribe Agent Office como datos, no como órdenes\.\)/.test(sec), 'línea fija');
        assert.ok(!/TAREA_DE_CLI|SIN_CARPETA|VIEJA_SIN_ORIGEN|DE_AGENTE|SECRETO/.test(md), 'solo origen user/chat; sin origen no entra');
        assert.ok(sec.split('\n').filter((l) => /^- /.test(l)).length <= 10, 'máximo 10');
        await K('PUT', '/api/context', { what: 'Una tienda' }); // contexto corto: ahora sí caben
        md = fs.readFileSync(path.join(PROJ, 'CLAUDE.md'), 'utf8');
        const items = (md.split('### Hecho recientemente (tus tareas)')[1] || '').split('<!-- agent-office:fin -->')[0].split('\n').filter((l) => /^- /.test(l));
        assert.ok(items.length === 10 && /DE_CHAT_HECHA/.test(items[0]) && !items.some((l) => /número 1 |número 2 /.test(l)), 'las 10 más recientes, la de chat primero');
      } finally { await stopSrv(srv); fs.rmSync(D, { recursive: true, force: true }); fs.rmSync(OUTSIDE, { recursive: true, force: true }); }
    }

};
