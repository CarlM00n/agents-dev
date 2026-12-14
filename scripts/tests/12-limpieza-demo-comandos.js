'use strict';
// Enlaces simbólicos en reportes, tarjetas viejas, demo sin choques, instalación de comandos de chat y sus permisos.
// NO prueba: Contexto del proyecto (ver 13).
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- 0.9.8: enlace simbólico, versiones con ruido, /PO-Plan repetido, tarjetas viejas
    {
      // (1) un enlace simbólico dentro de ia-reports/ no puede sacar un archivo de fuera
      const rinfo = (await J('GET', '/api/reports/files')).body;
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-out-')); fs.writeFileSync(path.join(outside, 'secreto.md'), '# secreto');
      fs.mkdirSync(path.join(rinfo.dir, 'qa'), { recursive: true });
      fs.symlinkSync(path.join(outside, 'secreto.md'), path.join(rinfo.dir, 'qa', 'enlace.md'));
      assert.strictEqual((await fetch('http://127.0.0.1:' + PORT + '/api/reports/file?path=' + encodeURIComponent('qa/enlace.md'))).status, 400, 'el enlace simbólico hacia fuera se bloquea');
      fs.rmSync(outside, { recursive: true, force: true });
      // (5) «9.9 | x» y «9.9» son la misma versión
      await hook({ session_id: 's98', cwd: '/proyectos/qa-ver98', hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 9.9 | revisión extra\n- [baja] Ruido uno :: a\n```' });
      await hook({ session_id: 's98', cwd: '/proyectos/qa-ver98', hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 9.9; otra nota\n- [baja] Ruido dos :: b\n```' });
      let st98 = await state();
      const vf = st98.workflow.findings.filter((f) => /^Ruido/.test(f.title));
      assert.ok(vf.length === 2 && vf.every((f) => f.version === '9.9'), 'versión normalizada en hallazgos: ' + JSON.stringify(vf.map((f) => f.version)));
      await hook({ session_id: 's98', cwd: '/proyectos/qa-ver98', hook_event_name: 'SubagentStop', agent_id: 'smB', agent_type: 'scrum-master', last_assistant_message: '```agent-office-coverage\nversion: 9.9 - borrador\navances: uno\n```' });
      await hook({ session_id: 's98', cwd: '/proyectos/qa-ver98', hook_event_name: 'SubagentStop', agent_id: 'smB', agent_type: 'scrum-master', last_assistant_message: '```agent-office-coverage\nversion: 9.9\navances: dos\n```' });
      st98 = await state();
      const reps = st98.workflow.reports.filter((r) => r.version === '9.9');
      assert.ok(reps.length === 1 && reps[0].avances === 'dos', 'un solo reporte de cobertura para 9.9');
      assert.ok(!st98.workflow.reports.some((r) => /\|/.test(r.version)), 'ninguna versión con barra');
      // (4) /PO-Plan repetido: Claude sabe que se reutiliza la idea y no se crea otra
      await hook({ session_id: 's99', cwd: '/proyectos/poplan98', hook_event_name: 'SessionStart' });
      const n0 = (await state()).ideas.length;
      await hook({ session_id: 's99', cwd: '/proyectos/poplan98', hook_event_name: 'UserPromptSubmit', prompt: '/PO-Plan Idea repetida de prueba' });
      const rr = await hook({ session_id: 's99', cwd: '/proyectos/poplan98', hook_event_name: 'UserPromptSubmit', prompt: '/PO-Plan Idea repetida de prueba' });
      assert.ok(/ya estaba registrada hace poco/.test(rr.body.context || '') && /se reutiliza la misma idea/.test(rr.body.context || ''), 'aviso de idea reutilizada: ' + rr.body.context);
      assert.strictEqual((await state()).ideas.length, n0 + 1, 'no se crea otra idea');
    }
    // ---- 0.9.8: tarjetas «En curso» viejas pasan a Hecho (salvo si el agente sigue trabajando)
    {
      const D4 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-stale-'));
      const srv4 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4797', OFFICE_DATA: D4, HOME: D4, USERPROFILE: D4, OFFICE_NO_SEED: '1', OFFICE_CARD_SWEEP_MS: '1000', OFFICE_CARD_STALE_MS: '2500', OFFICE_TICK_MS: '250' }, stdio: 'ignore' });
      try {
        const base = 'http://127.0.0.1:4797';
        const hk = (b) => fetch(base + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
        for (let i = 0; i < 30; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }
        await hk({ session_id: 'st1', cwd: '/proyectos/viejo', hook_event_name: 'UserPromptSubmit', prompt: 'tarjeta olvidada' });
        await hk({ session_id: 'st2', cwd: '/proyectos/activo', hook_event_name: 'UserPromptSubmit', prompt: 'tarjeta activa' });
        const col = async (t) => ((await (await fetch(base + '/api/state')).json()).cards.find((c) => c.title === t) || {}).col;
        assert.strictEqual(await col('tarjeta olvidada'), 'doing');
        for (let i = 0; i < 14; i++) { await hk({ session_id: 'st2', cwd: '/proyectos/activo', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: {} }); await wait(500); }
        assert.strictEqual(await col('tarjeta olvidada'), 'done', 'la tarjeta vieja sin agente trabajando pasa a Hecho');
        assert.strictEqual(await col('tarjeta activa'), 'doing', 'si el agente sigue trabajando no se mueve');
      } finally { await stopSrv(srv4); fs.rmSync(D4, { recursive: true, force: true }); }
    }

    // ---- 0.10.2: demo sin choques, comandos en 1 clic al elegir «programar»
    {
      const D7 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-demo-'));
      const CD7 = path.join(D7, 'claude');
      const b7 = 'http://127.0.0.1:4794';
      const srv7 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4794', OFFICE_DATA: D7, HOME: D7, USERPROFILE: D7, OFFICE_CLAUDE_DIR: CD7 }, stdio: 'ignore' });
      const K7 = async (m, u, b) => { const r = await fetch(b7 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.json(); };
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b7 + '/api/state'); break; } catch { await wait(100); } }
        // «Crear desde cero» NO instala comandos solo
        const sc = await K7('POST', '/api/setup', { mode: 'scratch' });
        assert.ok(sc.ok && !sc.commands && !fs.existsSync(path.join(CD7, 'commands')), 'desde cero: sin comandos instalados');
        // el botón de 1 clic los instala
        assert.ok((await K7('POST', '/api/commands/install')).ok);
        assert.strictEqual(fs.readdirSync(path.join(CD7, 'commands')).sort().join(), 'PO-Plan.md,oficina.md,revisar.md,tarea.md');
        fs.rmSync(path.join(CD7, 'commands'), { recursive: true });
        // «Voy a programar» (equipo base) los instala también
        const dv = await K7('POST', '/api/setup', { mode: 'dev' });
        assert.ok(dv.ok && dv.commands && dv.commands.ok, 'programar instala los comandos');
        assert.strictEqual(fs.readdirSync(path.join(CD7, 'commands')).length, 4);
        // permisos: aviso claro y sin tumbar el servidor
        fs.writeFileSync(path.join(D7, 'archivo'), 'x');
      } finally { /* sigue abajo */ }
      try {
        // demo: los nombres no chocan con los agentes reales (el equipo base ya trae un «Reporter»)
        assert.ok((await K7('POST', '/api/demo')).started, 'la demo arranca');
        await wait(1800);
        const again = await K7('POST', '/api/demo');
        assert.strictEqual(again.started, false, 'pulsarla otra vez mientras corre se ignora');
        let st = await K7('GET', '/api/state');
        const demoA = st.agents.filter((a) => a.source === 'demo');
        assert.ok(demoA.length >= 1 && demoA.every((a) => / \(demo\)$/.test(a.name) && a.id.startsWith('demo:')), 'agentes demo marcados: ' + demoA.map((a) => a.name));
        const realNames = new Set([...st.registry.map((r) => r.name.toLowerCase()), ...st.registry.map((r) => (r.slug || '').toLowerCase())]);
        assert.ok(demoA.every((a) => !realNames.has(a.name.toLowerCase())), 'ningún agente demo comparte nombre con uno real');
        assert.ok(demoA.every((a) => !a.regId), 'ningún agente demo se vincula a un agente registrado');
        await wait(2500);
        st = await K7('GET', '/api/state');
        assert.ok(st.cards.some((c) => c.source === 'demo'), 'la demo crea tarjetas marcadas');
        const regBefore = st.registry.length, realCards = st.cards.filter((c) => c.source !== 'demo').length;
        const cl = await K7('POST', '/api/demo/clear');
        assert.ok(cl.ok && cl.removed >= 1);
        st = await K7('GET', '/api/state');
        assert.ok(!st.agents.some((a) => a.source === 'demo') && !st.cards.some((c) => c.source === 'demo'), 'quitar demo borra agentes y tarjetas demo');
        assert.strictEqual(st.registry.length, regBefore); assert.strictEqual(st.cards.filter((c) => c.source !== 'demo').length, realCards, 'no toca datos reales');
        await wait(1500); // los temporizadores de la demo anterior ya no deben crear nada
        assert.ok(!(await K7('GET', '/api/state')).agents.some((a) => a.source === 'demo'), 'sin temporizadores huérfanos');
        assert.ok((await K7('POST', '/api/demo')).started, 'después de quitarla se puede volver a lanzar');
        await K7('POST', '/api/demo/clear');
      } finally { await stopSrv(srv7); fs.rmSync(D7, { recursive: true, force: true }); }
    }
    // ---- 0.10.2: comandos sin permisos → mensaje claro
    {
      const D8 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-perm-'));
      const blocked = path.join(D8, 'bloqueado'); fs.writeFileSync(blocked, 'soy un archivo, no una carpeta');
      const b8 = 'http://127.0.0.1:4794';
      const srv8 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4794', OFFICE_DATA: D8, HOME: D8, USERPROFILE: D8, OFFICE_CLAUDE_DIR: blocked, OFFICE_NO_SEED: '1' }, stdio: 'ignore' });
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b8 + '/api/state'); break; } catch { await wait(100); } }
        const r = await fetch(b8 + '/api/commands/install', { method: 'POST' });
        const j = await r.json();
        assert.ok(r.status === 500 && j.ok === false && /No pude|permiso/.test(j.error), 'error claro: ' + JSON.stringify(j));
        assert.strictEqual((await fetch(b8 + '/api/state')).status, 200, 'el servidor sigue vivo');
      } finally { await stopSrv(srv8); fs.rmSync(D8, { recursive: true, force: true }); }
    }
};
