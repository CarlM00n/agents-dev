'use strict';
// Subagentes en segundo plano, limpieza de ideas y menos tokens.
// NO prueba: Compactar ni reportes .md.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- 0.10.6: segundo plano, limpieza de ideas y menos tokens
    {
      const D8 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-bg-'));
      const b8 = 'http://127.0.0.1:4786';
      const launch8 = () => spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4786', OFFICE_DATA: path.join(D8, 'data'), HOME: D8, USERPROFILE: D8, OFFICE_KEEP_DONE: '1', OFFICE_NO_SEED: '1', OFFICE_BG_CAP_MS: '1500', OFFICE_IDEA_DONE_MS: '800', OFFICE_IDEA_ANALYZING_MS: '2500', OFFICE_REPORT_DELAY_MS: '100' }, stdio: 'ignore' });
      const K8 = async (m, u, b) => (await fetch(b8 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json();
      const hk8 = (sid, o) => K8('POST', '/api/hook', { session_id: sid, cwd: '/proyectos/' + sid, ...o });
      const up8 = async () => { for (let i = 0; i < 40; i++) { try { await fetch(b8 + '/api/state'); return; } catch { await wait(100); } } };
      const work = async (sid) => { await hk8(sid, { hook_event_name: 'SessionStart' }); await hk8(sid, { hook_event_name: 'UserPromptSubmit', prompt: 'Implementa el login con tokens nuevos por favor' }); };
      const chatT = async (sid) => (await K8('GET', '/api/state')).tasks.find((t) => t.source === 'chat' && t.key === sid);
      let srv8 = launch8();
      try {
        await up8();
        await K8('PUT', '/api/settings', { ecoMode: false });
        // 1) Stop con un subagente en segundo plano: la tarea sigue «doing» y aparece su subtarea
        await work('bg1');
        await hk8('bg1', { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'u1', tool_input: { description: 'Revisar selectores', subagent_type: 'qa-reviewer', run_in_background: true } });
        await hk8('bg1', { hook_event_name: 'PostToolUse', tool_name: 'Task', tool_use_id: 'u1', tool_input: { run_in_background: true } });
        await hk8('bg1', { hook_event_name: 'SubagentStart', agent_id: 'ag1', agent_type: 'qa-reviewer' });
        await hk8('bg1', { hook_event_name: 'Stop', last_assistant_message: 'Lancé la revisión.' });
        let st = await K8('GET', '/api/state'), t1 = await chatT('bg1');
        let sub1 = st.tasks.find((t) => t.source === 'subagent' && t.parentId === (t1 && t1.id));
        assert.ok(t1 && t1.status === 'doing' && /segundo plano/.test(t1.summary), 'Stop con subagente vivo: la tarea sigue en curso con nota: ' + JSON.stringify(t1));
        assert.ok(sub1 && sub1.status === 'doing' && /Revisar selectores/.test(sub1.title), 'aparece la subtarea del subagente');
        assert.ok(st.agents.some((a) => a.kind === 'sub' && a.status === 'working'), 'el subagente sigue trabajando (no se cerró)');
        await hk8('bg1', { hook_event_name: 'SubagentStop', agent_id: 'ag1', agent_type: 'qa-reviewer', last_assistant_message: 'Todo revisado.' });
        st = await K8('GET', '/api/state'); t1 = await chatT('bg1');
        assert.strictEqual(t1.status, 'done', 'el SubagentStop del último cierra la tarea'); assert.ok(/Todo revisado/.test(t1.summary), 'con el resumen del último mensaje');
        assert.strictEqual(st.tasks.find((t) => t.id === sub1.id).status, 'done', 'la subtarea también se cierra');
        // 2) dos subagentes: solo se cierra con el segundo SubagentStop
        await work('bg2');
        for (const id of ['x1', 'x2']) await hk8('bg2', { hook_event_name: 'SubagentStart', agent_id: id, agent_type: 'general-purpose' });
        await hk8('bg2', { hook_event_name: 'Stop', last_assistant_message: 'Lancé dos.' });
        st = await K8('GET', '/api/state');
        assert.strictEqual(st.tasks.filter((t) => t.source === 'subagent' && t.status === 'doing').length, 2, 'una subtarea por subagente activo');
        await hk8('bg2', { hook_event_name: 'SubagentStop', agent_id: 'x1', agent_type: 'general-purpose', last_assistant_message: 'uno' });
        assert.strictEqual((await chatT('bg2')).status, 'doing', 'con uno abierto la tarea sigue');
        await hk8('bg2', { hook_event_name: 'SubagentStop', agent_id: 'x2', agent_type: 'general-purpose', last_assistant_message: 'dos' });
        assert.strictEqual((await chatT('bg2')).status, 'done', 'con el segundo se cierra');
        // 3) sin subagentes: se cierra en el Stop como siempre
        await work('bg3'); await hk8('bg3', { hook_event_name: 'Stop', last_assistant_message: 'Hecho.' });
        assert.strictEqual((await chatT('bg3')).status, 'done', 'sin subagentes se cierra en el Stop');
        // 4) sin eventos (tope corto): se cierra solo
        await work('bg4'); await hk8('bg4', { hook_event_name: 'SubagentStart', agent_id: 'z1', agent_type: 'general-purpose' });
        await hk8('bg4', { hook_event_name: 'Stop', last_assistant_message: 'Lancé uno.' });
        assert.strictEqual((await chatT('bg4')).status, 'doing', 'bg4 queda en segundo plano');
        // 5) tras reiniciar el servidor sin subagente vivo, no queda eterna
        await work('bg5'); await hk8('bg5', { hook_event_name: 'SubagentStart', agent_id: 'r1', agent_type: 'general-purpose' });
        await hk8('bg5', { hook_event_name: 'Stop', last_assistant_message: 'Lancé uno.' });

        // 6) ideas: limpieza automática (los .md se quedan) y menos tokens
        const mk = async (title, text) => (await K8('POST', '/api/ideas', { title, text })).idea;
        await K8('PUT', '/api/settings', { ecoMode: true });
        const big = await mk('Idea larga', 'z'.repeat(900));
        const ctxE = (await hk8('ag', { hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).context || '';
        assert.ok(ctxE.includes('z'.repeat(400)) && !ctxE.includes('z'.repeat(401)), 'ahorro: el texto de la idea va a 400 caracteres');
        await K8('PUT', '/api/ideas/' + big.id, { status: 'done' }); // para limpiar
        await K8('PUT', '/api/settings', { ecoMode: false });
        const full = await mk('Idea larga 2', 'w'.repeat(900));
        const ctxF = (await hk8('ag2', { hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).context || '';
        assert.ok(ctxF.includes('w'.repeat(900)), 'sin ahorro el texto va completo');
        await K8('PUT', '/api/ideas/' + full.id, { status: 'done' });
        const planned = await mk('Idea con plan', 'hacer algo'), anal = await mk('Idea sin plan', 'otra cosa');
        await hk8('ag3', { hook_event_name: 'UserPromptSubmit', prompt: 'sigue' });
        await hk8('ag3', { hook_event_name: 'Stop', last_assistant_message: '```agent-office-plan\nidea: ' + planned.id + '\n- [qa-tester] Probar lo planeado\n```' });
        let sti = await K8('GET', '/api/state');
        assert.strictEqual(sti.ideas.find((i) => i.id === planned.id).status, 'planned', 'la idea quedó planificada');
        assert.ok(sti.ideas.find((i) => i.id === anal.id).status === 'analyzing', 'la otra sigue analizándose');
        // 7) menos tokens: las opiniones no se reenvían y el autopiloto no repite lo ya entregado
        await K8('PUT', '/api/settings', { ecoMode: true, autopilot: true });
        await K8('POST', '/api/registry', { name: 'qa-x', kind: 'sub' });
        const idO = await mk('Idea para opinar', 'algo'); await hk8('op', { hook_event_name: 'UserPromptSubmit', prompt: 'sigue' });
        await hk8('op', { hook_event_name: 'SubagentStart', agent_id: 'q1', agent_type: 'qa-x' });
        await hk8('op', { hook_event_name: 'SubagentStop', agent_id: 'q1', agent_type: 'qa-x', last_assistant_message: 'OPINIONSECRETA riesgo alto' });
        sti = await K8('GET', '/api/state');
        assert.ok(sti.ideas.some((i) => (i.opinions || []).some((o) => /OPINIONSECRETA/.test(o.text))), 'la opinión se guarda para el reporte');
        await K8('POST', '/api/tasks', { agent: 'op', title: 'Tarea uno entregada' });
        const ctxO = (await hk8('op', { hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).context || '';
        assert.ok(/Tarea uno entregada/.test(ctxO) && !/OPINIONSECRETA/.test(ctxO), 'el contexto de tareas no lleva las opiniones');
        await K8('POST', '/api/tasks', { agent: 'op', title: 'Tarea dos nueva' });
        const stopO = await hk8('op', { hook_event_name: 'Stop', last_assistant_message: 'ok' });
        const reason = (stopO.hookOutput && stopO.hookOutput.reason) || '';
        assert.ok(/Tarea dos nueva/.test(reason) && !/Tarea uno entregada/.test(reason), 'el autopiloto solo trae lo nuevo, no repite lo entregado: ' + reason);
        await K8('PUT', '/api/ideas/' + idO.id, { status: 'done' });

        const newIdea = await mk('Idea sin entregar', 'se queda'); // «new» sin entregar: nunca se limpia
        await wait(12000);
        sti = await K8('GET', '/api/state');
        assert.ok(!sti.ideas.some((i) => i.id === planned.id), 'idea planificada: se limpia a los 2 min (aquí 0,8 s)');
        assert.ok(!sti.ideas.some((i) => i.id === anal.id), 'idea en análisis: se limpia a los 10 min (aquí 2,5 s)');
        assert.ok(!sti.ideas.some((i) => i.id === full.id), 'idea hecha: se limpia');
        assert.ok(sti.ideas.some((i) => i.id === newIdea.id && i.status === 'new'), 'idea nueva sin entregar: nunca se limpia');
        assert.ok(sti.tasks.some((t) => t.title === 'Probar lo planeado' && t.ideaId === planned.id), 'las tareas de la idea limpiada siguen en el tablero');
        const planDir = path.join(D8, 'data', 'ia-reports', 'planes');
        assert.ok(fs.readdirSync(planDir).some((n) => /^idea-con-plan/.test(n) && !/idea-idea-/.test(n)), 'el reporte .md de la idea limpiada sigue en disco: ' + fs.readdirSync(planDir));
        await K8('POST', '/api/tasks', { agent: 'nadie', title: 'fuerza guardado' }); await wait(1800);
        assert.ok(/planes\/idea-con-plan/.test(fs.readFileSync(path.join(D8, 'data', 'ia-reports', 'README.md'), 'utf8')), 'el índice sigue listando el reporte de la idea limpiada');
        // segundo plano: el tope cerró bg4 y bg5 (bg5 tras reiniciar el servidor, sin subagente vivo)
        assert.strictEqual((await chatT('bg4')).status, 'done', 'sin eventos 30 min (aquí 1,5 s) se cierra');
        assert.ok(/Se cerró sola/.test((await chatT('bg4')).summary), 'con nota de que se cerró sola');
        await stopSrv(srv8); srv8 = launch8(); await up8();
        const t5 = await chatT('bg5');
        assert.ok(t5 && t5.status === 'done', 'bg5 también se cerró por el tope');
      } finally { await stopSrv(srv8); fs.rmSync(D8, { recursive: true, force: true }); }
    }

};
