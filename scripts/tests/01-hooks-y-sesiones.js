'use strict';
// Sesiones de Claude Code por hooks (prompt, herramientas, subagentes con agent_id, TodoWrite), el script real de hooks y la API genérica de eventos.
// NO prueba: Las demás áreas del tablero ni la interfaz.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // 1) Sesión de Claude Code: prompt -> herramienta -> subagente -> todos -> fin
    await hook({ hook_event_name: 'SessionStart' });
    await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Crear pruebas del login' });
    await hook({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: '/x/login.spec.ts' } });
    let s = await state();
    let main = s.agents.find((a) => a.id === 'cc:s1');
    assert.strictEqual(main.status, 'working');
    assert.strictEqual(main.tool, 'Edit');
    assert.strictEqual(main.detail, 'login.spec.ts');
    assert.strictEqual(main.team, 'qa', 'la carpeta "tests-login" debe caer en el equipo QA');

    await hook({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: '/x/login.spec.ts' } });
    await hook({ hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'tu1', tool_input: { description: 'Revisar selectores', subagent_type: 'qa-reviewer' } });
    s = await state();
    const sub = s.agents.find((a) => a.kind === 'sub');
    assert.ok(sub, 'debe aparecer un subagente');
    assert.strictEqual(sub.parentId, 'cc:s1');
    assert.strictEqual(sub.status, 'working');
    await hook({ hook_event_name: 'PostToolUse', tool_name: 'Task', tool_use_id: 'tu1', tool_input: {} });
    s = await state();
    assert.strictEqual(s.agents.find((a) => a.kind === 'sub').status, 'done');

    await hook({ hook_event_name: 'PostToolUse', tool_name: 'TodoWrite', tool_input: { todos: [
      { content: 'Escribir caso feliz', status: 'completed' },
      { content: 'Escribir caso inválido', status: 'in_progress' },
      { content: 'Subir reporte', status: 'pending' },
    ] } });
    s = await state();
    const col = (t) => s.cards.find((c) => c.title === t).col;
    assert.strictEqual(col('Escribir caso feliz'), 'done');
    assert.strictEqual(col('Escribir caso inválido'), 'doing');
    assert.strictEqual(col('Subir reporte'), 'todo');

    await hook({ hook_event_name: 'Notification', message: 'Claude necesita permiso' });
    assert.strictEqual((await state()).agents.find((a) => a.id === 'cc:s1').status, 'waiting');

    await hook({ hook_event_name: 'Stop' });
    s = await state();
    assert.strictEqual(s.agents.find((a) => a.id === 'cc:s1').status, 'idle');
    assert.strictEqual(s.cards.find((c) => c.title === 'Crear pruebas del login').col, 'review');

    // 1b) Subagentes con agent_id: lanzamiento + SubagentStart se UNEN (no se duplican)
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'UserPromptSubmit', prompt: 'Probar API' });
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'tuA', tool_input: { description: 'Revisar auth', subagent_type: 'qa-reviewer' } });
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'tuB', tool_input: { description: 'Escribir mocks', subagent_type: 'general-purpose' } });
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'SubagentStart', agent_id: 'A1', agent_type: 'qa-reviewer' });
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'SubagentStart', agent_id: 'B1', agent_type: 'general-purpose' });
    s = await state();
    let subs = s.agents.filter((a) => a.kind === 'sub' && a.id.startsWith('cc:s3'));
    assert.strictEqual(subs.length, 2, 'dos lanzamientos = dos personajes (sin duplicados): ' + subs.map((x) => x.id));
    // las herramientas de cada subagente se le atribuyen a él, no al principal
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/x/auth.ts' }, agent_id: 'A1', agent_type: 'qa-reviewer' });
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: '/x/auth.ts' }, agent_id: 'A1', agent_type: 'qa-reviewer' });
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: '/x/mock.ts' }, agent_id: 'B1', agent_type: 'general-purpose' });
    s = await state();
    const sa = s.agents.find((a) => a.id === 'cc:s3:tu:tuA'), sb = s.agents.find((a) => a.id === 'cc:s3:tu:tuB'), m3 = s.agents.find((a) => a.id === 'cc:s3');
    assert.strictEqual(sa.tools, 1, 'el Read de A1 cuenta para el revisor');
    assert.strictEqual(sb.tools, 1, 'el Write de B1 cuenta para el de mocks');
    assert.strictEqual(m3.tools, 0, 'el agente principal no se lleva las acciones de sus subagentes');
    // SubagentStop guarda el resultado y cierra solo a ese subagente
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'SubagentStop', agent_id: 'A1', agent_type: 'qa-reviewer', last_assistant_message: 'Encontré 2 selectores frágiles.' });
    s = await state();
    assert.strictEqual(s.agents.find((a) => a.id === 'cc:s3:tu:tuA').status, 'done');
    assert.ok(s.agents.find((a) => a.id === 'cc:s3:tu:tuA').result.includes('selectores frágiles'), 'se guarda el resultado');
    assert.notStrictEqual(s.agents.find((a) => a.id === 'cc:s3:tu:tuB').status, 'done', 'el otro sigue trabajando');
    // un SubagentStop de un agent_id desconocido (agentes internos) no inventa personajes
    const before = (await state()).agents.length;
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'SubagentStop', agent_id: 'FANTASMA', agent_type: '' });
    assert.strictEqual((await state()).agents.length, before, 'SubagentStop desconocido se ignora');
    // herramienta bajo un agent_id sin lanzamiento ni SubagentStart (bug conocido): aparece como subagente, no se pierde
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, agent_id: 'ZZ9', agent_type: '' });
    s = await state();
    const orf = s.agents.find((a) => a.id === 'cc:s3:a:ZZ9');
    assert.ok(orf && orf.kind === 'sub' && orf.parentId === 'cc:s3', 'subagente huérfano visible');
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'Stop' });
    s = await state();
    // 0.10.6: los que siguen trabajando (sin SubagentStop) quedan en segundo plano; se cierran con su propio SubagentStop
    assert.ok(s.agents.filter((a) => a.id.startsWith('cc:s3') && a.kind === 'sub' && a.status === 'working').length === 2, 'al terminar el principal, los subagentes vivos siguen en segundo plano');
    for (const [id, ty] of [['B1', 'general-purpose'], ['ZZ9', '']]) await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'SubagentStop', agent_id: id, agent_type: ty });
    s = await state();
    assert.ok(s.agents.filter((a) => a.id.startsWith('cc:s3') && a.kind === 'sub').every((a) => a.status === 'done'), 'con su SubagentStop se cierran todos los subagentes');
    // PostToolUse(Task) tardío no rompe nada
    await hook({ session_id: 's3', cwd: '/proyectos/tests-api', hook_event_name: 'PostToolUse', tool_name: 'Task', tool_use_id: 'tuB', tool_input: {} });
    // compatibilidad: versiones sin agent_id en los eventos de herramienta -> se cuentan en el principal
    await hook({ session_id: 's4', cwd: '/proyectos/viejo', hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: '/x/a.js' } });
    assert.strictEqual((await state()).agents.find((a) => a.id === 'cc:s4').tools, 1);
    const mdSub = (await J('GET', '/api/standup?hours=8&format=md')).text;
    assert.ok(mdSub.includes('Resultado') && mdSub.includes('selectores frágiles'), 'el standup incluye el resultado del subagente');

    // 2) El script real de hooks funciona y no falla aunque el servidor esté apagado
    const r1 = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'agent-office-report.js')], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's2', cwd: '/otra/carpeta' }),
      env: { ...process.env, OFFICE_PORT: String(PORT) },
    });
    assert.strictEqual(r1.status, 0);
    assert.strictEqual(r1.stdout.length, 0, 'el hook no debe imprimir nada');
    assert.ok((await state()).agents.some((a) => a.id === 'cc:s2'));
    const r2 = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'agent-office-report.js')], {
      input: '{}', env: { ...process.env, OFFICE_PORT: '4798' },
    });
    assert.strictEqual(r2.status, 0, 'sin servidor, el hook debe terminar en silencio');

    // 3) API genérica (otros agentes: Antigravity, scripts, Playwright...)
    let g = await J('POST', '/api/event', { agent: 'Auto-CI', team: 'auto', status: 'working', tool: 'Bash', detail: 'npm test', task: 'Correr CI' });
    assert.strictEqual(g.status, 200);
    g = await J('POST', '/api/event', { status: 'working' });
    assert.strictEqual(g.status, 400);
    s = await state();
    assert.strictEqual(s.agents.find((a) => a.name === 'Auto-CI').team, 'auto');

};
