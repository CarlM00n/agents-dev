'use strict';
// Sesiones con la misma carpeta final, plan tardío con id borrado y agente Diseñador UX/UI.
// NO prueba: El resto del flujo de calidad.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- 0.10.8: sesiones con la misma carpeta final, plan tardío con id borrado y Diseñador UX/UI
    {
      const D9 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-ux-'));
      const b9 = 'http://127.0.0.1:4790';
      const launch9 = () => spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4790', OFFICE_DATA: path.join(D9, 'data'), HOME: D9, USERPROFILE: D9, OFFICE_KEEP_DONE: '1', OFFICE_CLAUDE_DIR: path.join(D9, '.claude') }, stdio: 'ignore' });
      const K9 = async (m, u, b) => (await fetch(b9 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json();
      const hk9 = (sid, cwd, o) => K9('POST', '/api/hook', { session_id: sid, cwd, ...o });
      const up9 = async () => { for (let i = 0; i < 40; i++) { try { await fetch(b9 + '/api/state'); return; } catch { await wait(100); } } };
      let srv9 = launch9();
      try {
        await up9();
        await K9('PUT', '/api/settings', { ecoMode: false });
        fs.mkdirSync(path.join(D9, 'x', 'app'), { recursive: true }); fs.mkdirSync(path.join(D9, 'y', 'app'), { recursive: true });
        const cA = path.join(D9, 'x', 'app'), cB = path.join(D9, 'y', 'app');
        // A1) misma carpeta final, distinta sesión: el Stop de una no cierra la tarea de la otra
        for (const [sid, cwd] of [['ses-a', cA], ['ses-b', cB]]) { await hk9(sid, cwd, { hook_event_name: 'SessionStart' }); await hk9(sid, cwd, { hook_event_name: 'UserPromptSubmit', prompt: 'Implementa el login con tokens nuevos por favor' }); }
        const chatOf = async (sid) => (await K9('GET', '/api/state')).tasks.filter((t) => t.source === 'chat');
        let ch = await chatOf();
        assert.strictEqual(ch.length >= 2 && ch.every((t) => t.status === 'doing'), true, 'dos tareas de chat en curso: ' + JSON.stringify(ch.map((t) => [t.key, t.status])));
        await hk9('ses-b', cB, { hook_event_name: 'SubagentStop', agent_type: 'general-purpose', last_assistant_message: 'x' });
        ch = await chatOf(); assert.ok(ch.every((t) => t.status === 'doing'), 'SubagentStop de otra sesión no cierra nada');
        await hk9('ses-a', cA, { hook_event_name: 'Stop', last_assistant_message: 'Listo A.' });
        ch = await chatOf();
        assert.strictEqual(ch.filter((t) => t.status === 'done').length, 1, 'el Stop de A cierra solo una tarea: ' + JSON.stringify(ch.map((t) => [t.deliveredTo, t.status])));
        assert.ok(ch.find((t) => t.status === 'doing'), 'la tarea de B sigue en curso');
        await hk9('ses-b', cB, { hook_event_name: 'Stop', last_assistant_message: 'Listo B.' });
        assert.ok((await chatOf()).every((t) => t.status === 'done'), 'el Stop de B cierra la suya');
        // A1) una tarea asignada a mano por nombre (sin sesión) se sigue cerrando por nombre
        const man = (await K9('POST', '/api/tasks', { agent: 'app', title: 'Tarea manual por nombre' })).task;
        await K9('PATCH', '/api/tasks/' + man.id, { status: 'doing' });
        await hk9('ses-a', cA, { hook_event_name: 'Stop', last_assistant_message: 'Fin.' });
        assert.strictEqual((await K9('GET', '/api/state')).tasks.find((t) => t.id === man.id).status, 'done', 'sin deliveredTo se cierra por nombre como antes');
        // A2) plan tardío con idea borrada: no cae en otra idea «analyzing»
        const iOther = (await K9('POST', '/api/ideas', { title: 'Otra idea abierta', text: 'algo' })).idea;
        await hk9('ses-c', cA, { hook_event_name: 'UserPromptSubmit', prompt: 'sigue' }); // la entrega: queda «analyzing»
        assert.strictEqual((await K9('GET', '/api/state')).ideas.find((i) => i.id === iOther.id).status, 'analyzing');
        await hk9('ses-c', cA, { hook_event_name: 'Stop', last_assistant_message: '```agent-office-plan\nidea: i-ya-limpiada\n- [qa-tester] Probar plan tardío\n```' });
        let s9 = await K9('GET', '/api/state');
        assert.strictEqual(s9.ideas.find((i) => i.id === iOther.id).status, 'analyzing', 'la otra idea no cambia de estado');
        const late = s9.tasks.find((t) => t.title === 'Probar plan tardío');
        assert.ok(late && !late.ideaId, 'las tareas se crean sin idea: ' + JSON.stringify(late));
        await hk9('ses-c', cA, { hook_event_name: 'Stop', last_assistant_message: '```agent-office-plan\n- [qa-tester] Probar sin id\n```' });
        s9 = await K9('GET', '/api/state');
        assert.strictEqual((s9.tasks.find((t) => t.title === 'Probar sin id') || {}).ideaId, iOther.id, 'sin id en el bloque, el fallback sigue valiendo');
        // B) Diseñador UX/UI
        const sd = await K9('POST', '/api/setup', { mode: 'dev' });
        assert.ok(sd.ok && sd.agents === 8, 'equipo base de 8: ' + sd.agents);
        let st = await K9('GET', '/api/state');
        const ux = st.registry.find((r) => r.slug === 'disenador-ux-ui');
        assert.ok(ux && ux.role === 'ux' && ux.team === 'auto' && st.config.assignments['disenador-ux-ui'] === 'ux', 'el diseñador existe con puesto ux: ' + JSON.stringify(ux));
        assert.ok(st.config.roles.some((r) => r.id === 'ux' && r.name === 'Diseñador UX/UI' && r.emoji === '🎨'), 'existe el puesto ux');
        assert.ok(ux.duties.length >= 3 && /SOLO tareas de diseño de interfaz/.test(ux.instructions), 'tiene actividades e instrucciones');
        const uxFile = fs.readFileSync(path.join(D9, '.claude', 'agents', 'disenador-ux-ui.md'), 'utf8');
        assert.ok(!/^model:/m.test(uxFile) && /SOLO tareas de diseño/.test(uxFile), 'su archivo no fija modelo');
        const uxCtx = await K9('POST', '/api/registry', { name: 'Otro diseño', kind: 'sub', role: 'ux' });
        assert.ok(!(uxCtx.warning || uxCtx.warn || uxCtx.duplicateRole), 'un segundo ux no da aviso de puesto único');
        // enrutado
        const r1 = (await K9('POST', '/api/tasks', { title: 'Rediseñar la pantalla de login para móvil' })).task;
        const r2 = (await K9('POST', '/api/tasks', { title: 'Corregir endpoint /pagos' })).task;
        st = await K9('GET', '/api/state');
        const g1 = st.tasks.find((t) => t.id === r1.id), g2 = st.tasks.find((t) => t.id === r2.id);
        assert.ok(g1.key === 'disenador-ux-ui' || g1.key === 'otro-diseno', 'diseño → puesto ux: ' + g1.key + ' ' + g1.routeNote);
        assert.ok(g2.key && roleOf(st, g2.key) !== 'ux', 'backend no va al diseñador: ' + g2.key);
        // onTaskDone: Probar para QA; sin seguridad
        const f1 = (await K9('POST', '/api/tasks', { agent: 'disenador-ux-ui', title: 'Pulir el menú lateral' })).task;
        await K9('PATCH', '/api/tasks/' + f1.id, { status: 'done' });
        st = await K9('GET', '/api/state');
        const pq = st.tasks.find((t) => t.kind === 'verify' && t.parentId === f1.id);
        assert.ok(pq && pq.key === 'qa-tester' && /^Probar:/.test(pq.title) && /responsive/.test(pq.detail) && /diseñador UX\/UI/.test(pq.detail), 'QA recibe «Probar:» con responsive');
        assert.ok(!st.tasks.some((t) => t.kind === 'security' && t.parentId === f1.id), 'sin seguridad en un cambio de diseño');
        const f2 = (await K9('POST', '/api/tasks', { agent: 'disenador-ux-ui', title: 'Pantalla que muestra datos personales' })).task;
        await K9('PATCH', '/api/tasks/' + f2.id, { status: 'done' });
        assert.ok((await K9('GET', '/api/state')).tasks.some((t) => t.kind === 'security' && t.parentId === f2.id), 'si menciona datos, sí pasa por Ciberseguridad');
        // migración: equipo base de 7 recibe al diseñador una sola vez
        await wait(700); await stopSrv(srv9);
        const rj = path.join(D9, 'data', 'registry.json'), sj = path.join(D9, 'data', 'settings.json'), cj = path.join(D9, 'data', 'config.json');
        fs.writeFileSync(rj, JSON.stringify(JSON.parse(fs.readFileSync(rj, 'utf8')).filter((r) => r.slug !== 'disenador-ux-ui' && r.name !== 'Otro diseño')));
        const set0 = JSON.parse(fs.readFileSync(sj, 'utf8')); delete set0.uxAdded; fs.writeFileSync(sj, JSON.stringify(set0));
        const cfg0 = JSON.parse(fs.readFileSync(cj, 'utf8')); cfg0.roles = cfg0.roles.filter((r) => r.id !== 'ux'); delete cfg0.assignments['disenador-ux-ui']; fs.writeFileSync(cj, JSON.stringify(cfg0));
        srv9 = launch9(); await up9();
        st = await K9('GET', '/api/state');
        assert.strictEqual(st.registry.filter((r) => r.slug === 'disenador-ux-ui').length, 1, 'la migración añade al diseñador');
        assert.ok(st.config.roles.some((r) => r.id === 'ux') && st.registry.filter((r) => r.kind === 'sub').length === 8, 'quedan 8');
        await wait(700); await stopSrv(srv9); srv9 = launch9(); await up9();
        assert.strictEqual((await K9('GET', '/api/state')).registry.filter((r) => r.slug === 'disenador-ux-ui').length, 1, 'sin duplicar al reiniciar');
      } finally { await stopSrv(srv9); fs.rmSync(D9, { recursive: true, force: true }); }
    }

};
