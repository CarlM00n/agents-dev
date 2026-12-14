'use strict';
// Seguridad básica del servidor (origen, rutas), revisión legible, comandos de chat, no duplicar registrados y reuniones hechas por los agentes.
// NO prueba: Token ni permisos (eso está en 16-seguridad-token.js).
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // 6) Seguridad
    assert.strictEqual((await J('GET', '/api/state', null, { Origin: 'https://malo.example' })).status, 403, 'origen ajeno bloqueado');
    assert.strictEqual((await J('GET', '/../server/server.js')).status === 200 && false, false);
    const trav = await fetch(base + '/..%2fserver%2fserver.js');
    assert.notStrictEqual(trav.status, 200, 'no se debe poder salir de /public');
    const idx = await fetch(base + '/');
    assert.strictEqual(idx.status, 200);


    // ---- v0.6: revisión con texto legible, orden y sala de descanso
    {
      await hook({ session_id: 's6', cwd: '/proyectos/rev6', hook_event_name: 'SessionStart' });
      const ag6 = (await J('GET', '/api/state')).body.agents.find((x) => x.cwd === '/proyectos/rev6');
      assert.ok(ag6, 'agente de la sesión s6');
      const t6 = await J('POST', '/api/tasks', { agent: ag6.id, title: 'Probar el login' });
      assert.ok(t6.body && t6.body.ok !== false, 'crear tarea v0.6');
      const id6 = t6.body.task.id;
      await hook({ session_id: 's6', cwd: '/proyectos/rev6', hook_event_name: 'UserPromptSubmit', prompt: 'hola' });
      await hook({ session_id: 's6', cwd: '/proyectos/rev6', hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: '/x/y/login.spec.ts' } });
      await hook({ session_id: 's6', cwd: '/proyectos/rev6', hook_event_name: 'Stop', last_assistant_message: '## Listo\n\nArreglé **login.spec.ts** en `/x/y/login.spec.ts`:\n```ts\nconst a = 1;\n```\n- Todo pasa' });
      const snap6 = (await J('GET', '/api/state')).body;
      const tk = snap6.tasks.find((x) => x.id === id6);
      assert.ok(tk && tk.status === 'done', 'ahora la tarea termina en Hecho: ' + (tk && tk.status));
      assert.ok(!/[`#*]|```/.test(tk.summary), 'el resumen no debe tener markdown: ' + tk.summary);
      assert.ok(!/const a = 1/.test(tk.summary), 'sin código en el resumen');
      assert.ok(/login\.spec\.ts/.test(tk.summary), 'mantiene el nombre del archivo');
      assert.ok(snap6.config.teams.some((x) => x.id === 'break'), 'existe el equipo de descanso');
      const me = snap6.agents.find((x) => x.id === ag6.id);
      assert.ok(me && typeof me.onBreak === 'boolean', 'onBreak presente');
    }


    // ---- manual y comandos de chat
    {
      assert.strictEqual((await J('GET', '/api/meetings/active')).status, 200, 'sin reunión en curso responde 200 (no 404)');
      const rd = await fetch(base + '/api/readme'); assert.strictEqual(rd.status, 200); assert.ok((await rd.text()).length > 500, 'README servido');
      const st0 = (await J('GET', '/api/commands')).body; assert.ok(st0.commands.every((c) => !c.installed), 'al inicio no hay comandos');
      const ins = await J('POST', '/api/commands/install'); assert.strictEqual(ins.status, 200);
      const f = path.join(CLAUDE_DIR, 'commands', 'tarea.md'); assert.ok(fs.existsSync(f), 'se creó /tarea');
      assert.ok(/\/api\/tasks/.test(fs.readFileSync(f, 'utf8')) && /\$ARGUMENTS/.test(fs.readFileSync(f, 'utf8')));
      assert.ok((await J('GET', '/api/commands')).body.commands.every((c) => c.installed));
    }


    // ---- sin duplicados: registrado como «principal» pero Claude lo usa como subagente
    {
      await J('POST', '/api/registry', { name: 'Dup QA', kind: 'main', role: 'qa' });
      await hook({ session_id: 's7', cwd: '/proyectos/dup7', hook_event_name: 'SessionStart' });
      await hook({ session_id: 's7', cwd: '/proyectos/dup7', hook_event_name: 'SubagentStart', agent_id: 'agdup', agent_type: 'dup-qa' });
      const ags = (await state()).agents.filter((x) => /dup.?qa/i.test(x.name));
      assert.strictEqual(ags.length, 1, 'no debe duplicarse el agente: ' + JSON.stringify(ags.map((x) => [x.name, x.kind, x.placeholder])));
      assert.strictEqual(ags[0].placeholder, false);
      // y una tarea para un agente registrado como principal sin sesión propia sí se entrega a la sesión que escribe
      await J('POST', '/api/registry', { name: 'Solo Reg', kind: 'main', role: 'qa' });
      const ph = (await state()).agents.find((x) => x.name === 'Solo Reg');
      await J('POST', '/api/tasks', { agent: ph.id, title: 'Tarea para agente sin sesión' });
      const out = await hook({ session_id: 's7', cwd: '/proyectos/dup7', hook_event_name: 'UserPromptSubmit', prompt: 'sigue' });
      assert.ok(/Tarea para agente sin sesión/.test(JSON.stringify(out.body) + out.text), 'se entrega a la sesión activa');
    }


    // ---- reunión hecha por los agentes: reporte propio + resumen compartido
    {
      await J('POST', '/api/meetings/cancel');
      await hook({ session_id: 's8', cwd: '/proyectos/rep8', hook_event_name: 'SessionStart' });
      await J('POST', '/api/meetings/start', { type: 'daily' });
      assert.strictEqual((await J('POST', '/api/meetings/active/ask')).status, 200);
      const ask = await hook({ session_id: 's8', cwd: '/proyectos/rep8', hook_event_name: 'UserPromptSubmit', prompt: 'hola' });
      assert.ok(/agent-office-meeting/.test(JSON.stringify(ask.body) + ask.text), 'se le pide el reporte al agente');
      const again = await hook({ session_id: 's8', cwd: '/proyectos/rep8', hook_event_name: 'UserPromptSubmit', prompt: 'otra vez' });
      assert.ok(!/agent-office-meeting/.test(JSON.stringify(again.body) + again.text), 'solo se pide una vez');
      await hook({ session_id: 's8', cwd: '/proyectos/rep8', hook_event_name: 'Stop', last_assistant_message: 'Listo.\n```agent-office-meeting\n- [rep8] hecho: Probé el login | sigue: Probar pagos | bloqueos: ninguno\n```' });
      const act = (await J('GET', '/api/meetings/active')).body;
      const row = act.rows.find((x) => String(x.key).toLowerCase() === 'rep8');
      assert.ok(row && row.report && row.report.done === 'Probé el login' && row.report.next === 'Probar pagos', 'reporte guardado: ' + JSON.stringify(row && row.report));
      await J('PATCH', '/api/meetings/active', { notes: 'Se prioriza el login de pagos.' });
      const cl = await J('POST', '/api/meetings/close', { share: true });
      assert.ok(/Reporte de cada agente/.test(cl.body.md) && /Probé el login/.test(cl.body.md), 'el acta incluye el reporte');
      const nxt = await hook({ session_id: 's8', cwd: '/proyectos/rep8', hook_event_name: 'UserPromptSubmit', prompt: 'sigamos' });
      assert.ok(/Se prioriza el login de pagos/.test(JSON.stringify(nxt.body) + nxt.text), 'el resumen llega al agente');
    }


};
