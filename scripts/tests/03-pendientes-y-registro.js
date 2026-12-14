'use strict';
// Standup, pendientes por agente (checklist, TodoWrite, entrega por hook) y registro de agentes/subagentes con su archivo de Claude Code.
// NO prueba: Reuniones ni el flujo del PO.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
  let s; // «s» se reasigna en este archivo (antes era compartida entre bloques)
    // 5) Standup
    const md = await J('GET', '/api/standup?hours=8&format=md');
    assert.ok(md.text.includes('# Standup'));
    assert.ok(md.text.includes('login.spec.ts'), 'el standup debe listar los archivos editados');
    assert.ok(md.text.includes('QA / Testing'));
    assert.ok(md.text.includes('🧪 QA / Tester'), 'el standup muestra el puesto');

    // 5b) Pendientes por agente: checklist, espejo de TodoWrite, entrega por hook y actividad
    await hook({ session_id: 's9', cwd: '/proyectos/api-pagos', hook_event_name: 'SessionStart' });
    s = await state();
    const main9 = s.agents.find((a) => a.id === 'cc:s9');
    const mk = await J('POST', '/api/tasks', { agent: main9.id, title: 'Revisar el endpoint /pagos' });
    assert.strictEqual(mk.status, 200); assert.strictEqual(mk.body.task.key, 'api-pagos'); assert.strictEqual(mk.body.task.status, 'todo');
    assert.strictEqual((await J('POST', '/api/tasks', { agent: main9.id, title: '  ' })).status, 400, 'título vacío');
    const loose = await J('POST', '/api/tasks', { title: 'Tarea suelta' });
    T.loose = loose; // la usa 04-reuniones-po-autopiloto.js
    assert.strictEqual(loose.status, 200); assert.strictEqual(loose.body.task.key, '', 'sin agente queda sin asignar');
    // el hook real imprime los pendientes al enviar el siguiente mensaje
    const real = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'agent-office-report.js'), String(PORT)], {
      input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's9', cwd: '/proyectos/api-pagos', prompt: 'hola' }), encoding: 'utf8',
    });
    assert.ok(real.stdout.includes('Revisar el endpoint /pagos') && real.stdout.includes('Agent Office'), 'el hook imprime el pendiente: ' + real.stdout);
    let t9 = (await state()).tasks.find((t) => t.id === mk.body.task.id);
    assert.strictEqual(t9.status, 'doing'); assert.strictEqual(t9.delivered, true, 'se marca entregado');
    const again = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'agent-office-report.js'), String(PORT)], {
      input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's9', cwd: '/proyectos/api-pagos', prompt: 'otra' }), encoding: 'utf8',
    });
    assert.strictEqual(again.stdout, '', 'no se entrega dos veces');
    assert.strictEqual((await hook({ session_id: 's9', cwd: '/proyectos/api-pagos', hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: '/x/a.js' } })).body.context, undefined, 'solo UserPromptSubmit lleva contexto');
    // TodoWrite de Claude se refleja como pendientes "claude" y se actualiza sin duplicar
    const todo = (st1) => hook({ session_id: 's9', cwd: '/proyectos/api-pagos', hook_event_name: 'PostToolUse', tool_name: 'TodoWrite', tool_input: { todos: [{ content: 'Escribir pruebas', status: st1, activeForm: 'x' }, { content: 'Abrir PR', status: 'pending', activeForm: 'y' }] } });
    await todo('in_progress'); await todo('completed');
    const cl = (await state()).tasks.filter((t) => t.key === 'api-pagos' && t.source === 'claude');
    assert.strictEqual(cl.length, 2, 'sin duplicados'); assert.strictEqual(cl.find((t) => t.title === 'Escribir pruebas').status, 'done');
    // editar, volver a pendiente (se vuelve a entregar), copiar como prompt, borrar
    assert.strictEqual((await J('PATCH', '/api/tasks/' + mk.body.task.id, { status: 'nope' })).status, 400);
    await J('PATCH', '/api/tasks/' + mk.body.task.id, { status: 'todo', title: 'Revisar /pagos y /reembolsos' });
    t9 = (await state()).tasks.find((t) => t.id === mk.body.task.id);
    assert.strictEqual(t9.delivered, false); assert.strictEqual(t9.title, 'Revisar /pagos y /reembolsos');
    const pr = await J('GET', '/api/agents/cc%3As9/prompt');
    assert.ok(pr.body.prompt.includes('- [ ] Revisar /pagos y /reembolsos') && pr.body.prompt.includes('Abrir PR') && !pr.body.prompt.includes('Escribir pruebas'), 'prompt copiable solo con abiertos');
    const act = await J('GET', '/api/agents/cc%3As9/activity?limit=5');
    assert.ok(act.body.events.length > 0 && act.body.events[0].t >= act.body.events[act.body.events.length - 1].t, 'actividad reciente primero');
    const sd = await J('GET', '/api/standup?hours=8&format=md');
    assert.ok(sd.text.includes('Checklist por agente') && sd.text.includes('Abrir PR'), 'el standup incluye el checklist');
    assert.strictEqual((await J('DELETE', '/api/tasks/' + mk.body.task.id)).status, 200);
    assert.strictEqual((await J('DELETE', '/api/tasks/nope')).status, 404);
    await J('POST', '/api/tasks/clear');
    assert.ok(!(await state()).tasks.some((t) => t.status === 'done'), 'clear borra los hechos');

    // 5c) Registro de agentes y subagentes, entrega a subagentes, archivo de Claude Code
    const badKind = await J('POST', '/api/registry', { name: 'X', kind: 'otro' });
    assert.strictEqual(badKind.status, 400);
    assert.strictEqual((await J('POST', '/api/registry', { name: 'X', kind: 'sub', role: 'nope' })).status, 400, 'puesto inválido');
    const qaReg = await J('POST', '/api/registry', { name: 'Tester Pagos', kind: 'sub', role: 'qa', parent: 'api-pagos', instructions: 'Revisa los casos de pago.\nNo toques el código de producción.', task: 'Probar el flujo de reembolso' });
    assert.strictEqual(qaReg.status, 200); assert.strictEqual(qaReg.body.entry.slug, 'tester-pagos'); assert.strictEqual(qaReg.body.task.key, 'tester-pagos');
    assert.strictEqual((await J('POST', '/api/registry', { name: 'tester pagos', kind: 'sub' })).status, 409, 'no se repite');
    s = await state();
    const ph = s.agents.find((a) => a.regId === qaReg.body.entry.id);
    assert.ok(ph && ph.placeholder && ph.status === 'offline' && ph.kind === 'sub' && ph.role === 'qa' && ph.team === 'qa', 'aparece apagado, con su puesto y equipo');
    // se puede asignar tarea al agente apagado y verla en su ficha
    const t2 = await J('POST', '/api/tasks', { agent: ph.id, title: 'Revisar mensajes de error' });
    assert.strictEqual(t2.body.task.key, 'tester-pagos');
    assert.ok((await J('GET', '/api/agents/' + encodeURIComponent(ph.id) + '/prompt')).body.prompt.startsWith('Usa el subagente "tester-pagos" (QA / Tester) para:'), 'el prompt nombra al subagente');
    // el agente principal que reporta a ese proyecto recibe la delegación en su siguiente mensaje
    const ctxMsg = (await hook({ session_id: 's10', cwd: '/proyectos/api-pagos', hook_event_name: 'UserPromptSubmit', prompt: 'hola' })).body.context || '';
    assert.ok(ctxMsg.includes('subagent_type "tester-pagos" (QA / Tester): Probar el flujo de reembolso') && ctxMsg.includes('Revisar mensajes de error'), 'delegación a subagente: ' + ctxMsg);
    const other = (await hook({ session_id: 's11', cwd: '/proyectos/otro-proyecto', hook_event_name: 'UserPromptSubmit', prompt: 'hola' })).body.context || '';
    assert.ok(!other.includes('tester-pagos'), 'otro proyecto no recibe lo que no le toca');
    // cuando Claude lanza ese subagente por su nombre, se une al registrado (sin duplicar ni perder el nombre)
    await hook({ session_id: 's10', cwd: '/proyectos/api-pagos', hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'tuR', tool_input: { description: 'verificar reembolsos', subagent_type: 'tester-pagos' } });
    await hook({ session_id: 's10', cwd: '/proyectos/api-pagos', hook_event_name: 'SubagentStart', agent_id: 'agR', agent_type: 'tester-pagos' });
    await hook({ session_id: 's10', cwd: '/proyectos/api-pagos', hook_event_name: 'PostToolUse', agent_id: 'agR', agent_type: 'tester-pagos', tool_name: 'Read', tool_input: { file_path: '/p/src/refund.test.ts' } });
    s = await state();
    const live = s.agents.filter((a) => a.kind === 'sub' && a.subagentType === 'tester-pagos');
    assert.strictEqual(live.length, 1, 'un solo personaje'); assert.strictEqual(live[0].name, 'Tester Pagos'); assert.strictEqual(live[0].role, 'qa');
    assert.ok(!s.agents.some((a) => a.placeholder && a.regId === qaReg.body.entry.id), 'el apagado se oculta mientras hay uno activo');
    const actSub = (await J('GET', '/api/agents/' + encodeURIComponent(live[0].id) + '/activity')).body.events;
    assert.ok(actSub.some((e) => e.tool === 'Read' && e.full === '/p/src/refund.test.ts'), 'la actividad trae la ruta completa');
    await hook({ session_id: 's10', cwd: '/proyectos/api-pagos', hook_event_name: 'SubagentStop', agent_id: 'agR', agent_type: 'tester-pagos' }); // (0.10.6) un subagente sin SubagentStop quedaría en segundo plano
    const byKey = (await J('GET', '/api/activity?key=tester-pagos')).body.events;
    assert.ok(byKey.length >= 1 && byKey.every((e) => e.key === 'tester-pagos'), 'actividad por clave');
    await hook({ session_id: 's10', cwd: '/proyectos/api-pagos', hook_event_name: 'UserPromptSubmit', prompt: 'Revisa el pago con tarjeta' });
    const promptEv = (await J('GET', '/api/activity?key=api-pagos')).body.events.find((e) => e.type === 'prompt');
    assert.ok(promptEv && promptEv.full === 'Revisa el pago con tarjeta', 'el mensaje que recibió queda en la actividad');
    // archivo de subagente para Claude Code
    const def = await J('GET', '/api/registry/' + qaReg.body.entry.id + '/definition');
    assert.ok(def.body.content.startsWith('---\nname: tester-pagos\ndescription: "Tester Pagos (QA / Tester). Revisa los casos de pago."\n---'), def.body.content);
    const exp = await J('POST', '/api/registry/' + qaReg.body.entry.id + '/export', {});
    assert.strictEqual(exp.status, 200); assert.ok(exp.body.path.startsWith(DATA) && fs.readFileSync(exp.body.path, 'utf8').includes('No toques el código de producción.'), 'escribe ~/.claude/agents/<slug>.md');
    assert.strictEqual((await J('POST', '/api/registry/' + qaReg.body.entry.id + '/export', {})).status, 200, 'puede reescribir el suyo');
    fs.writeFileSync(exp.body.path, '---\nname: tester-pagos\n---\nmío');
    assert.strictEqual((await J('POST', '/api/registry/' + qaReg.body.entry.id + '/export', {})).status, 409, 'no pisa archivos ajenos');
    assert.strictEqual((await J('POST', '/api/registry/' + qaReg.body.entry.id + '/export', { overwrite: true })).status, 200);
    const mainReg = await J('POST', '/api/registry', { name: 'api-pagos', kind: 'main', role: 'dev' });
    assert.strictEqual((await J('POST', '/api/registry/' + mainReg.body.entry.id + '/export', {})).status, 400, 'los principales no tienen archivo');
    // cambiar puesto/equipo de un registrado y borrarlo
    await J('PATCH', '/api/agents/' + encodeURIComponent(live[0].id), { team: 'auto', role: 'devops' });
    s = await state();
    assert.strictEqual(s.registry.find((r) => r.id === qaReg.body.entry.id).team, 'auto');
    assert.strictEqual(s.agents.find((a) => a.id === live[0].id).role, 'devops');
    assert.strictEqual((await J('DELETE', '/api/registry/' + qaReg.body.entry.id + '?tasks=1')).status, 200);
    s = await state();
    assert.ok(!s.registry.some((r) => r.id === qaReg.body.entry.id) && !s.tasks.some((t) => t.key === 'tester-pagos'), 'borrado con sus tareas');

};
