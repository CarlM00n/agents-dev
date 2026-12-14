'use strict';
// Historial automático de «Hecho», /PO-Plan, subtareas por traspaso y tareas creadas desde el chat.
// NO prueba: Reuniones ni reportes .md.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- historial automático: «En revisión» pasa a «Hecho» y luego se limpia
    {
      const D3 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-sweep-'));
      const srv3 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4796', OFFICE_DATA: D3, HOME: D3, USERPROFILE: D3, OFFICE_NO_SEED: '1', OFFICE_CARD_SWEEP_MS: '1500' }, stdio: 'ignore' });
      try {
        const base = 'http://127.0.0.1:4796';
        const hk = (b) => fetch(base + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
        for (let i = 0; i < 30; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }
        await hk({ session_id: 'sw1', cwd: '/proyectos/sweep', hook_event_name: 'SessionStart' });
        await hk({ session_id: 'sw1', cwd: '/proyectos/sweep', hook_event_name: 'UserPromptSubmit', prompt: 'tarea de barrido' });
        await hk({ session_id: 'sw1', cwd: '/proyectos/sweep', hook_event_name: 'Stop' });
        const cardsNow = async () => (await (await fetch(base + '/api/state')).json()).cards.filter((c) => c.title === 'tarea de barrido');
        assert.strictEqual((await cardsNow())[0].col, 'review', 'al terminar queda en revisión');
        let col = 'review';
        for (let i = 0; i < 40 && col === 'review'; i++) { await wait(500); const c = (await cardsNow())[0]; col = c ? c.col : 'gone'; }
        assert.strictEqual(col, 'done', 'tras el tiempo sin tocar pasa a Hecho');
        let n = 1;
        for (let i = 0; i < 40 && n; i++) { await wait(500); n = (await cardsNow()).length; }
        assert.strictEqual(n, 0, 'lo Hecho sin tocar se limpia');
      } finally { await stopSrv(srv3); fs.rmSync(D3, { recursive: true, force: true }); }
    }
    // ---- /PO-Plan: el mensaje se vuelve idea del PO y Claude recibe la orden de consultar al squad
    {
      await J('POST', '/api/registry', { name: 'PO Plan', kind: 'sub', role: 'po' }).catch(() => {});
      await hook({ session_id: 's40', cwd: '/proyectos/poplan', hook_event_name: 'SessionStart' });
      const before = (await state()).ideas.length;
      const r1 = await hook({ session_id: 's40', cwd: '/proyectos/poplan', hook_event_name: 'UserPromptSubmit', prompt: '/PO-Plan Quiero un modo oscuro en la app' });
      const ctx = r1.body.context || '';
      assert.ok(/Quiero un modo oscuro/.test(ctx) && /\/PO-Plan/.test(ctx) && /OBLIGATORIO/.test(ctx) && /ANTES de planificar/.test(ctx) && /agent-office-plan/.test(ctx), '/PO-Plan entrega la orden al instante: ' + ctx);
      const st = await state();
      assert.strictEqual(st.ideas.length, before + 1, 'se creó la idea');
      assert.ok(st.ideas.find((i) => i.title === 'Quiero un modo oscuro en la app').viaCommand);
      // el atajo instalado deja un marcador: no duplica la idea
      await hook({ session_id: 's40', cwd: '/proyectos/poplan', hook_event_name: 'UserPromptSubmit', prompt: 'AGENT-OFFICE-PO-PLAN: Quiero un modo oscuro en la app\n\nEl usuario pide que el PO…' });
      assert.strictEqual((await state()).ideas.length, before + 1, 'sin duplicados');
      const r2 = await hook({ session_id: 's40', cwd: '/proyectos/poplan', hook_event_name: 'UserPromptSubmit', prompt: 'hola, sin comando' });
      assert.ok(!/OBLIGATORIO/.test(r2.body.context || ''), 'un mensaje normal no crea idea');
      assert.strictEqual((await state()).ideas.length, before + 1);
      const cmds = (await J('GET', '/api/commands')).body.commands.map((c) => c.name);
      assert.ok(cmds.includes('PO-Plan'), 'el atajo /PO-Plan se puede instalar');
    }
    // ---- subtareas por traspaso y limpieza automática de «Hecho»
    {
      const D4 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-sub-'));
      const base = 'http://127.0.0.1:4793';
      const srv4 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4793', OFFICE_DATA: D4, HOME: D4, USERPROFILE: D4 }, stdio: 'ignore' });
      const K = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.json(); };
      const tk = async () => (await K('GET', '/api/state')).tasks;
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }
        await K('POST', '/api/setup', { mode: 'dev' }); // equipo base para programar
        // tarea suelta: al llegar a Hecho se limpia al instante
        const solo = (await K('POST', '/api/tasks', { agent: 'dev-fixer', title: 'Tarea suelta' })).task;
        await K('PATCH', '/api/tasks/' + solo.id, { status: 'done' });
        assert.ok(!(await tk()).some((t) => t.id === solo.id), 'lo Hecho se limpia solo');
        // el Developer en Jefe termina → subtarea para QA
        const feat = (await K('POST', '/api/tasks', { agent: 'developer-en-jefe', title: 'Nueva pantalla' })).task;
        await K('PATCH', '/api/tasks/' + feat.id, { status: 'done' });
        let all = await tk();
        const verify = all.find((t) => t.kind === 'verify');
        assert.ok(verify && verify.parentId === feat.id && verify.rootId === feat.id && verify.key === 'qa-tester' && verify.handoffFrom === 'developer-en-jefe', 'QA recibe una subtarea de la tarea general: ' + JSON.stringify(verify));
        assert.ok(all.some((t) => t.id === feat.id && t.status === 'done'), 'la tarea general se queda mientras haya subtareas abiertas');
        // QA reporta hallazgos → subtareas para Scrum Master y PO, dentro de la misma cadena
        await K('PATCH', '/api/tasks/' + verify.id, { status: 'doing' });
        await K('POST', '/api/hook', { session_id: 'sub1', cwd: '/proyectos/qa-tester', hook_event_name: 'SessionStart' });
        await K('POST', '/api/hook', { session_id: 'sub1', cwd: '/proyectos/qa-tester', hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 2.0 | ruido\n- [baja] Texto largo :: se corta\n```' });
        all = await tk();
        const cov = all.find((t) => t.kind === 'coverage'), con = all.find((t) => t.kind === 'contingency');
        assert.ok(cov && cov.parentId === verify.id && cov.rootId === feat.id && cov.key === 'scrum-master', 'subtarea para el Scrum Master: ' + JSON.stringify(cov));
        assert.ok(con && con.parentId === verify.id && con.rootId === feat.id && con.key === 'product-owner', 'subtarea para el PO');
        // se termina todo lo de la cadena: recién ahí sale de Hecho
        for (const t of (await tk()).filter((x) => x.status !== 'done' && x.rootId === feat.id)) await K('PATCH', '/api/tasks/' + t.id, { status: 'done' });
        for (let i = 0; i < 6; i++) { const open = (await tk()).filter((t) => t.status !== 'done'); if (!open.length) break; for (const t of open) await K('PATCH', '/api/tasks/' + t.id, { status: 'done' }); }
        assert.strictEqual((await tk()).length, 0, 'terminada toda la cadena, se limpia completa: ' + JSON.stringify((await tk()).map((t) => t.title)));
        // se puede apagar
        await K('PUT', '/api/settings', { autoCleanDone: false });
        const keep = (await K('POST', '/api/tasks', { agent: 'dev-fixer', title: 'Se queda' })).task;
        await K('PATCH', '/api/tasks/' + keep.id, { status: 'done' });
        assert.ok((await tk()).some((t) => t.id === keep.id), 'con la limpieza apagada se queda');
      } finally { await stopSrv(srv4); fs.rmSync(D4, { recursive: true, force: true }); }
    }
    // ---- cada mensaje del chat crea su tarea en el tablero
    {
      const D6 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-chat-'));
      const b6 = 'http://127.0.0.1:4791';
      const srv6 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4791', OFFICE_DATA: D6, HOME: D6, USERPROFILE: D6, OFFICE_KEEP_DONE: '1' }, stdio: 'ignore' });
      const K6 = async (m, u, b) => (await fetch(b6 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json();
      const hk6 = (o) => K6('POST', '/api/hook', { session_id: 'ch1', cwd: '/proyectos/chat1', ...o });
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b6 + '/api/state'); break; } catch { await wait(100); } }
        await K6('POST', '/api/setup', { mode: 'dev' });
        await hk6({ hook_event_name: 'SessionStart' });
        await hk6({ hook_event_name: 'UserPromptSubmit', prompt: 'Necesito agregar validación al formulario de registro' });
        let ts = (await K6('GET', '/api/state')).tasks;
        const ct = ts.find((t) => t.source === 'chat');
        assert.ok(ct && ct.status === 'doing' && ct.key === 'chat1' && ct.delivered, 'el mensaje del chat crea su tarea en el tablero: ' + JSON.stringify(ct));
        // lo que no es trabajo no crea tarjeta
        for (const pr of ['sigue', 'gracias', '/clear', '/tarea qa-tester | algo largo de verdad']) await hk6({ hook_event_name: 'UserPromptSubmit', prompt: pr });
        assert.strictEqual((await K6('GET', '/api/state')).tasks.filter((t) => t.source === 'chat').length, 1, 'mensajes cortos y comandos no crean tarea');
        // al terminar Claude, la tarea pasa a Hecho con su resumen
        await hk6({ hook_event_name: 'Stop', last_assistant_message: 'Listo, agregué la validación del correo.' });
        const dn = (await K6('GET', '/api/state')).tasks.find((t) => t.id === ct.id);
        assert.ok(dn && dn.status === 'done' && /validación/.test(dn.summary), 'al terminar queda hecha con resumen');
        // /PO-Plan: su plan cuelga como subtareas de la tarea del chat
        await hk6({ hook_event_name: 'UserPromptSubmit', prompt: '/PO-Plan Quiero un modo oscuro en toda la app' });
        const pt = (await K6('GET', '/api/state')).tasks.find((t) => t.title.startsWith('PO-Plan: Quiero un modo oscuro'));
        assert.ok(pt && pt.status === 'doing', 'PO-Plan también crea su tarea');
        await hk6({ hook_event_name: 'Stop', last_assistant_message: 'Plan listo.\n```agent-office-plan\n- [qa-tester] Probar el modo oscuro\n```' });
        const sub = (await K6('GET', '/api/state')).tasks.find((t) => t.title === 'Probar el modo oscuro');
        assert.ok(sub && sub.parentId === pt.id && sub.rootId === pt.id, 'las tareas del plan son subtareas de la tarea del chat: ' + JSON.stringify(sub));
        // se puede apagar
        await K6('PUT', '/api/settings', { chatTasks: false });
        await hk6({ hook_event_name: 'UserPromptSubmit', prompt: 'Otra cosa distinta para revisar mañana' });
        assert.ok(!(await K6('GET', '/api/state')).tasks.some((t) => /Otra cosa distinta/.test(t.title)), 'apagado no crea tareas');
      } finally { await stopSrv(srv6); fs.rmSync(D6, { recursive: true, force: true }); }
    }
};
