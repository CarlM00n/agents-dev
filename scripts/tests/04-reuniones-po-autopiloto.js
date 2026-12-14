'use strict';
// Reuniones (programación, tabla, acuerdos), tareas sin asignar, ideas y plan del PO, y el autopiloto.
// NO prueba: El flujo de calidad completo ni los reportes .md.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
  let s; // «s» se reasigna en este archivo (antes era compartida entre bloques)
  const loose = T.loose; // viene de 03-pendientes-y-registro.js
    // 5d) Reuniones: programación, aviso, informe en tabla, notas, acuerdos que crean tareas e historial
    s = await state();
    assert.deepStrictEqual(s.meetings.schedule.map((m) => m.type), ['daily', 'planning', 'review', 'retro']);
    assert.ok(s.meetings.schedule.every((m) => !m.enabled), 'vienen apagadas');
    assert.strictEqual((await J('PUT', '/api/meetings/schedule', { schedule: 'x' })).status, 400);
    const nowD = new Date(), hhmm = String(nowD.getHours()).padStart(2, '0') + ':' + String(nowD.getMinutes()).padStart(2, '0');
    await J('PUT', '/api/meetings/schedule', { schedule: [{ id: 'm-daily', type: 'daily', name: 'Daily', days: [0, 1, 2, 3, 4, 5, 6], time: hhmm, enabled: true }, { id: 'bad', type: 'otra', time: '09:00' }, { id: 'bad2', type: 'daily', time: '25:00' }] });
    await wait(900);
    s = await state();
    assert.strictEqual(s.meetings.schedule.length, 1, 'descarta reuniones inválidas');
    assert.strictEqual(s.meetings.due.length, 1, 'llegó la hora: queda un aviso'); assert.strictEqual(s.meetings.due[0].type, 'daily');
    await wait(700); assert.strictEqual((await state()).meetings.due.length, 1, 'no repite el aviso el mismo día');
    assert.strictEqual((await J('POST', '/api/meetings/start', { type: 'otra' })).status, 400);
    const started = await J('POST', '/api/meetings/start', { type: 'daily', dueId: s.meetings.due[0].id });
    assert.strictEqual(started.status, 200); assert.strictEqual((await state()).meetings.due.length, 0, 'al iniciar se quita el aviso');
    const row = started.body.rows.find((r) => r.key === 'api-pagos');
    assert.ok(row && row.actions >= 0 && Array.isArray(row.done) && Array.isArray(row.todo), 'fila por agente');
    const tQa = started.body.rows.find((r) => r.key === 'tests-login');
    assert.ok(tQa && tQa.team === 'qa' && tQa.doing.includes('Escribir pruebas') === false, 'agrupa por equipo');
    const agr = await J('POST', '/api/meetings/active/agreements', { text: 'Corregir el test del login', agent: 'cc:s1' });
    assert.strictEqual(agr.status, 200); assert.strictEqual(agr.body.agreement.key, 'tests-login');
    assert.ok((await state()).tasks.some((t) => t.id === agr.body.agreement.taskId && t.title === 'Corregir el test del login'), 'el acuerdo crea la tarea');
    await J('PATCH', '/api/meetings/active', { notes: 'Todo bien salvo el login.' });
    const second = await J('POST', '/api/meetings/start', { type: 'review' });
    assert.strictEqual(second.body.active.type, 'daily', 'solo una reunión a la vez');
    const closed = await J('POST', '/api/meetings/close', {});
    assert.strictEqual(closed.status, 200); assert.ok(closed.body.md.includes('| Agente | Puesto |') && closed.body.md.includes('Todo bien salvo el login.') && closed.body.md.includes('Corregir el test del login'), closed.body.md);
    const histo = (await J('GET', '/api/meetings')).body;
    assert.strictEqual(histo.history.length, 1); assert.strictEqual(histo.active, null);
    assert.ok((await J('GET', '/api/meetings/history/' + closed.body.id)).body.rows.length > 0);
    assert.strictEqual((await J('DELETE', '/api/meetings/history/' + closed.body.id)).status, 200);

    // 5e) Tareas sin asignar, reasignación y Product Owner (ideas -> consulta al squad -> plan -> tareas asignadas)
    s = await state();
    assert.ok(!s.tasks.some((t) => t.id === loose.body.task.id && t.key !== ''));
    const dev = await J('POST', '/api/registry', { name: 'Dev Backend', kind: 'sub', role: 'dev', parent: 'proyecto-x' });
    const qa2 = await J('POST', '/api/registry', { name: 'QA Pagos', kind: 'sub', role: 'qa', parent: 'proyecto-x' });
    const reassign = await J('PATCH', '/api/tasks/' + loose.body.task.id, { agent: 'reg:' + dev.body.entry.id });
    assert.strictEqual(reassign.status, 200);
    assert.strictEqual((await state()).tasks.find((t) => t.id === loose.body.task.id).key, 'dev-backend', 'se asigna a un agente en espera');
    await J('PATCH', '/api/tasks/' + loose.body.task.id, { key: '' });
    assert.strictEqual((await state()).tasks.find((t) => t.id === loose.body.task.id).key, '', 'se puede dejar sin asignar');
    await J('DELETE', '/api/tasks/' + loose.body.task.id);
    // sin PO registrado la idea igual se crea; con PO, el brief nombra al PO y al squad
    assert.strictEqual((await J('POST', '/api/ideas', { title: '' })).status, 400);
    const po = await J('POST', '/api/registry', { name: 'PO Principal', kind: 'sub', role: 'po', parent: 'proyecto-x' });
    const idea = await J('POST', '/api/ideas', { title: 'Permitir pagos con QR', text: 'Que el cliente pague escaneando un QR.' });
    assert.strictEqual(idea.status, 200); assert.strictEqual(idea.body.hasPO, true);
    const brief = (await J('GET', '/api/ideas/' + idea.body.idea.id + '/prompt')).body.prompt;
    assert.ok(brief.includes('subagent_type "po-principal"') && brief.includes('subagent_type "dev-backend" (Desarrollador)') && brief.includes('subagent_type "qa-pagos"') && !brief.includes('- subagent_type "po-principal"'), brief);
    assert.ok(brief.includes('```agent-office-plan') && brief.includes('idea: ' + idea.body.idea.id));
    // otro proyecto no recibe la idea; el proyecto del PO sí, una sola vez
    const none = (await hook({ session_id: 's20', cwd: '/proyectos/otro', hook_event_name: 'UserPromptSubmit', prompt: 'hola' })).body.context || '';
    assert.ok(!none.includes('Permitir pagos con QR'), 'la idea solo va al agente del PO');
    const got = (await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'UserPromptSubmit', prompt: 'hola' })).body.context || '';
    assert.ok(got.includes('Permitir pagos con QR') && got.includes('agent-office-plan'), 'el agente principal recibe la idea');
    assert.strictEqual((await state()).ideas.find((i) => i.id === idea.body.idea.id).status, 'analyzing');
    const got2 = (await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'UserPromptSubmit', prompt: 'otra' })).body.context || '';
    assert.ok(!got2.includes('Permitir pagos con QR'), 'no se entrega dos veces');
    // el squad opina (resultado de cada subagente) y el PO cierra con el bloque del plan
    const subStop = (type, agentId, msg) => hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'SubagentStop', agent_id: agentId, agent_type: type, last_assistant_message: msg });
    await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'SubagentStart', agent_id: 'q1', agent_type: 'qa-pagos' });
    await subStop('qa-pagos', 'q1', 'Riesgo: QR caducado. Mejora: probar expiración. Lo resolvería con un test de integración.');
    s = await state();
    assert.ok(s.ideas.find((i) => i.id === idea.body.idea.id).opinions.some((o) => o.key === 'qa-pagos' && o.text.includes('QR caducado')), 'queda su opinión');
    assert.ok(!s.ideas.find((i) => i.id === idea.body.idea.id).opinions.some((o) => o.key === 'po-principal'), 'el PO no cuenta como opinión del squad');
    const plan = 'Plan listo.\n```agent-office-plan\nidea: ' + idea.body.idea.id + '\n- [dev-backend] Crear endpoint /pagos/qr\n- [qa] Probar expiración del QR\n- [desconocido] Revisar textos legales\n```\nFin.';
    await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'SubagentStart', agent_id: 'p1', agent_type: 'po-principal' });
    await subStop('po-principal', 'p1', plan);
    s = await state();
    const planned = s.ideas.find((i) => i.id === idea.body.idea.id);
    assert.strictEqual(planned.status, 'planned'); assert.strictEqual(planned.taskIds.length, 3);
    const byIdea = s.tasks.filter((t) => t.ideaId === idea.body.idea.id);
    assert.strictEqual(byIdea.find((t) => t.title === 'Crear endpoint /pagos/qr').key, 'dev-backend', 'asignada por slug');
    assert.strictEqual(byIdea.find((t) => t.title === 'Probar expiración del QR').key, 'qa-pagos', 'asignada por puesto (QA)');
    assert.strictEqual(byIdea.find((t) => t.title === 'Revisar textos legales').key, '', 'desconocido queda sin asignar');
    assert.ok(byIdea.every((t) => t.source === 'po' && t.status === 'todo'));
    await subStop('po-principal', 'p1', plan); // repetirlo no duplica
    assert.strictEqual((await state()).tasks.filter((t) => t.ideaId === idea.body.idea.id).length, 3, 'sin duplicados');
    // pegar a mano la respuesta de Claude
    const idea2 = await J('POST', '/api/ideas', { title: 'Modo oscuro' });
    assert.strictEqual((await J('POST', '/api/ideas/' + idea2.body.idea.id + '/plan', { text: 'sin bloque' })).status, 400);
    assert.strictEqual((await J('POST', '/api/ideas/' + idea2.body.idea.id + '/plan', { text: '```agent-office-plan\n- [dev-backend] Añadir tema oscuro\n```' })).body.created, 1);
    // las tareas del PO llegan al agente principal como delegación
    const del = (await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'UserPromptSubmit', prompt: 'ejecuta' })).body.context || '';
    assert.ok(del.includes('subagent_type "dev-backend"') && del.includes('Crear endpoint /pagos/qr') && del.includes('subagent_type "qa-pagos"') && !del.includes('Revisar textos legales'), del);
    // convertir una tarea suelta en idea
    const lt = await J('POST', '/api/tasks', { title: 'Mejorar el login' });
    const conv = await J('POST', '/api/ideas', { fromTask: lt.body.task.id });
    assert.strictEqual(conv.body.idea.title, 'Mejorar el login'); assert.ok(!(await state()).tasks.some((t) => t.id === lt.body.task.id));

    // 5f) Autopiloto: al detenerse Claude, si hay pendientes recién asignados, se le pide que continúe (una sola vez)
    await J('POST', '/api/tasks', { agent: 'cc:s21', title: 'Actualizar el README' });
    const stopOff = await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'Stop' });
    assert.strictEqual(stopOff.body.hookOutput, undefined, 'apagado: no interviene');
    assert.strictEqual((await J('PUT', '/api/settings', { autopilot: true })).body.autopilot, true);
    assert.strictEqual((await state()).settings.autopilot, true);
    const stopOn = await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'Stop' });
    assert.strictEqual(stopOn.body.hookOutput.decision, 'block'); assert.ok(stopOn.body.hookOutput.reason.includes('Actualizar el README'));
    const again2 = await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'Stop' });
    assert.strictEqual(again2.body.hookOutput, undefined, 'no entra en bucle');
    await J('POST', '/api/tasks', { agent: 'cc:s21', title: 'Otra más' });
    await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'UserPromptSubmit', prompt: 'x' });
    await J('POST', '/api/tasks', { agent: 'cc:s21', title: 'Y otra' });
    assert.strictEqual((await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'Stop', stop_hook_active: true })).body.hookOutput, undefined, 'respeta stop_hook_active');
    // el script real imprime el JSON que Claude Code espera
    await J('POST', '/api/tasks', { agent: 'cc:s21', title: 'Una final' });
    await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'UserPromptSubmit', prompt: 'y' }); // limpia la ronda
    await J('POST', '/api/tasks', { agent: 'cc:s21', title: 'Tarea para el script' });
    const realStop = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'agent-office-report.js'), String(PORT)], { input: JSON.stringify({ hook_event_name: 'Stop', session_id: 's21', cwd: '/proyectos/proyecto-x' }), encoding: 'utf8' });
    assert.strictEqual(JSON.parse(realStop.stdout).decision, 'block', realStop.stdout);
    await J('PUT', '/api/settings', { autopilot: false });

};
