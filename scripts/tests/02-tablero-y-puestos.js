'use strict';
// Tablero, equipos, layout, estilos por equipo y puestos (automáticos, manuales y editables).
// NO prueba: Flujos de agentes ni reuniones.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
  let s; // «s» se reasigna en este archivo (antes era compartida entre bloques)
    // 4) Tablero, equipos y layout
    await J('POST', '/api/cards', { title: 'Tarjeta manual', col: 'todo' });
    s = await state();
    const manual = s.cards.find((c) => c.title === 'Tarjeta manual');
    await J('PATCH', '/api/cards/' + manual.id, { col: 'discarded' });
    assert.strictEqual((await state()).cards.find((c) => c.id === manual.id).col, 'discarded');
    await J('DELETE', '/api/cards/' + manual.id);
    assert.ok(!(await state()).cards.some((c) => c.id === manual.id));

    await J('PATCH', '/api/agents/' + encodeURIComponent('cc:s2'), { team: 'rep' });
    assert.strictEqual((await state()).agents.find((a) => a.id === 'cc:s2').team, 'rep');

    const bad = await J('PUT', '/api/config', { teams: [{ id: 'x', name: 'X', color: 'rojo' }], columns: [{ id: 'a', name: 'A' }] });
    assert.strictEqual(bad.status, 400, 'una config inválida debe rechazarse');
    const lay = await J('PUT', '/api/layout', { rooms: [{ id: 'r1', team: 'qa', x: 2, y: 2, w: 99, h: 1 }] });
    assert.strictEqual(lay.status, 200);
    const room = (await state()).layout.rooms[0];
    assert.strictEqual(room.w, 20, 'el ancho se limita a 20');
    assert.strictEqual(room.h, 3, 'el alto mínimo es 3');

    // 4b) Estilos por equipo: valores por defecto distintos, validación y migración
    s = await state();
    const tq = s.config.teams.find((t) => t.id === 'qa'), tr = s.config.teams.find((t) => t.id === 'rep');
    assert.strictEqual(tq.style.accessory, 'glasses'); assert.strictEqual(tr.style.hair, 'long');
    assert.ok(s.styleOptions.hair.includes('cap') && s.styleOptions.decor.includes('bookshelf'), 'el servidor publica las opciones');
    const cfg2 = { columns: s.config.columns, teams: s.config.teams.map((t) => (t.id === 'qa'
      ? { ...t, style: { hair: 'cap', accessory: 'MALO', desk: 'dark', monitor: 'dual', floor: 'wood', decor: ['plant', 'plant', 'ovni', 'lamp'] } } : t)) };
    assert.strictEqual((await J('PUT', '/api/config', cfg2)).status, 200);
    const q2 = (await state()).config.teams.find((t) => t.id === 'qa').style;
    assert.strictEqual(q2.hair, 'cap'); assert.strictEqual(q2.accessory, 'glasses', 'valor inválido -> por defecto');
    assert.deepStrictEqual(q2.decor, ['plant', 'lamp'], 'decoración sin repetidos ni inventos');
    const cfg3 = { columns: s.config.columns, teams: s.config.teams.map(({ style, ...t }) => t) }; // configuración antigua, sin estilo
    assert.strictEqual((await J('PUT', '/api/config', cfg3)).status, 200);
    assert.ok((await state()).config.teams.every((t) => t.style && t.style.hair), 'sin estilo -> se completa solo');

    // 4c) Puestos: automáticos, manuales (y recordados), por API y editables
    s = await state();
    assert.strictEqual(s.agents.find((a) => a.id === 'cc:s3:tu:tuA').role, 'qa', 'qa-reviewer -> puesto QA');
    assert.strictEqual(s.agents.find((a) => a.id === 'cc:s3:tu:tuB').role, '', 'sin pista -> sin puesto');
    assert.ok(s.config.roles.some((r) => r.id === 'scrum' && r.name === 'Scrum Master'), 'puestos por defecto');
    assert.strictEqual((await J('PATCH', '/api/agents/' + encodeURIComponent('cc:s3:tu:tuB'), { role: 'nope' })).status, 400);
    assert.strictEqual((await J('PATCH', '/api/agents/' + encodeURIComponent('cc:s3:tu:tuB'), { role: 'dev' })).status, 200);
    s = await state();
    assert.strictEqual(s.agents.find((a) => a.id === 'cc:s3:tu:tuB').role, 'dev');
    assert.strictEqual(s.config.assignments['general-purpose'], 'dev', 'se recuerda por tipo de subagente');
    await hook({ session_id: 's5', cwd: '/proyectos/otro', hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'tuC', tool_input: { description: 'Otra tarea', subagent_type: 'general-purpose' } });
    assert.strictEqual((await state()).agents.find((a) => a.id === 'cc:s5:tu:tuC').role, 'dev', 'un subagente nuevo del mismo tipo hereda el puesto');
    await J('PATCH', '/api/agents/' + encodeURIComponent('cc:s5:tu:tuC'), { role: '' });
    assert.strictEqual((await state()).agents.find((a) => a.id === 'cc:s5:tu:tuC').role, '', 'quitar el puesto');
    await J('POST', '/api/event', { agent: 'Lucía', role: 'Scrum Master', status: 'idle' });
    const luc = (await state()).agents.find((a) => a.name === 'Lucía');
    assert.strictEqual(luc.role, 'scrum', 'la API acepta el nombre del puesto'); assert.strictEqual(luc.team, 'general');
    // un puesto con sala propia sienta al agente en ella
    await J('POST', '/api/event', { agent: 'Pau', role: 'qa', status: 'idle' });
    assert.strictEqual((await state()).agents.find((a) => a.name === 'Pau').team, 'qa', 'el puesto QA lo lleva a la sala QA');
    // editar puestos
    await J('PATCH', '/api/agents/' + encodeURIComponent('api:Lucía'), { role: 'po' });
    s = await state();
    assert.strictEqual((await J('PUT', '/api/config', { columns: s.config.columns, teams: s.config.teams, roles: 'x' })).status, 400);
    const roles2 = [...s.config.roles, { id: 'chef', name: 'Chef', emoji: '🍳', match: 'chef', team: '', accessory: 'sombrero-raro' }];
    assert.strictEqual((await J('PUT', '/api/config', { columns: s.config.columns, teams: s.config.teams, roles: roles2 })).status, 200);
    const chef = (await state()).config.roles.find((r) => r.id === 'chef');
    assert.ok(chef && chef.accessory === '', 'accesorio inválido se ignora');
    assert.strictEqual((await state()).config.assignments['Lucía'], 'po', 'las asignaciones se conservan al editar ajustes');

};
