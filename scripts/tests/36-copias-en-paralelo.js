'use strict';
// Copias en paralelo: segundo plano por defecto, cada tarea atada a su instancia, sugerencias, nombre «Clon», aviso de mismo
// archivo, nada pasa a Hecho sin aviso de fin y candado de las pruebas. NO prueba: la pantalla (aún no existe).
// Usa un servidor propio (puerto 4758) con datos y HOME temporales.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, wait, stopSrv } = T;
  const __dirname = T.scriptsDir;
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-par-'));
  const b = 'http://127.0.0.1:4758';
  const repo = path.join(D, 'repo'), plain = path.join(D, 'sin-git');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true }); fs.mkdirSync(plain);
  fs.mkdirSync(path.join(D, '.claude', 'agents'), { recursive: true });
  const launch = (extra) => spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4758', OFFICE_DATA: path.join(D, 'data'), HOME: D, USERPROFILE: D, OFFICE_KEEP_DONE: '1', OFFICE_NO_SEED: '1', OFFICE_NO_CHAT_TASKS: '1', ...extra }, stdio: 'ignore' });
  const K = async (m, u, body) => (await fetch(b + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const up = async () => { for (let i = 0; i < 40; i++) { try { await fetch(b + '/api/state'); return; } catch { await wait(100); } } };
  const st = () => K('GET', '/api/state');
  const hk = (sid, o, cwd) => K('POST', '/api/hook', { session_id: sid, cwd: cwd || repo, ...o });
  const task = async (key, title, extra) => (await K('POST', '/api/tasks', { key, title, ...extra })).task;
  const one = async (id) => (await st()).tasks.find((t) => t.id === id);
  const say = async (sid, cwd) => (await hk(sid, { hook_event_name: 'UserPromptSubmit', prompt: 'Adelante con los pendientes' }, cwd)).context || '';
  const pre = (sid, tu, type, prompt) => hk(sid, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: tu, tool_input: { description: 'Trabajo ' + tu, prompt, subagent_type: type } });
  const post = (sid, tu, agentId, status = 'async_launched') => hk(sid, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: tu, tool_input: {}, tool_response: { status, agentId } });
  const start = (sid, id, type) => hk(sid, { hook_event_name: 'SubagentStart', agent_id: id, agent_type: type });
  const stop = (sid, id, type, msg = 'Listo.') => hk(sid, { hook_event_name: 'SubagentStop', agent_id: id, agent_type: type, last_assistant_message: msg });
  const edit = (sid, id, type, file) => hk(sid, { hook_event_name: 'PostToolUse', tool_name: 'Edit', agent_id: id, agent_type: type, tool_input: { file_path: file } });
  const m = (t) => `[tarea:${t.id}]`;
  const probar = async (title) => (await st()).tasks.filter((t) => t.title === 'Probar: ' + title).length;

  let srv = launch();
  try {
    await up();
    await K('PUT', '/api/settings', { ecoMode: false, autoRoute: false });
    for (const [name, role] of [['pintor', 'ux'], ['jefe', 'lead'], ['probador', 'qa']]) {
      await K('POST', '/api/registry', { name, kind: 'sub', role });
      fs.writeFileSync(path.join(D, '.claude', 'agents', name + '.md'), `---\nname: ${name}\n---\n`);
    }

    // 1) segundo plano por defecto (sin run_in_background): no se cierra al lanzarse
    let a = await task('pintor', 'Rediseñar la portada'), c = await task('pintor', 'Rediseñar el menu lateral');
    let ctx = await say('p1');
    assert.ok(!/Sugerencia de Agent Office/.test(ctx), 'opción apagada: sin sugerencia en el contexto');
    let s = await st();
    assert.strictEqual(s.settings.parallelCopies, false, 'apagada por defecto');
    let sug = s.parallel.suggestions.find((x) => x.key === 'pintor');
    assert.ok(sug && sug.ok && /activar/.test(sug.text) && /tokens/.test(sug.text) && sug.worktree === true, 'apagada: sugiere activarla y avisa del gasto: ' + JSON.stringify(sug));
    await K('PUT', '/api/settings', { parallelCopies: true });
    await pre('p1', 'u1', 'pintor', 'Haz la portada ' + m(a)); await pre('p1', 'u2', 'pintor', 'Haz el menu ' + m(c));
    await K('PUT', '/api/settings', { parallelCopies: false });
    // SubagentStart llega en orden inverso: PostToolUse lo corrige
    await start('p1', 'AG2', 'pintor'); await start('p1', 'AG1', 'pintor');
    await post('p1', 'u1', 'AG1'); await post('p1', 'u2', 'AG2');
    s = await st();
    assert.strictEqual(s.agents.filter((x) => x.kind === 'sub' && x.status === 'working' && x.subagentType === 'pintor').length, 2, 'los lanzados en segundo plano siguen trabajando');
    assert.ok(!s.agents.some((x) => x.clone), 'apagada: nadie se llama Clon');
    assert.strictEqual(s.parallel.suggestions.length, 0, 'ya hay dos trabajando: no se sugiere nada');

    // 2) nombre «Clon» solo con la opción encendida; aviso de mismo archivo
    await K('PUT', '/api/settings', { parallelCopies: true });
    s = await st();
    assert.deepStrictEqual(s.agents.filter((x) => x.clone).map((x) => x.name), ['pintor Clon']);
    await edit('p1', 'AG1', 'pintor', repo + '/portada.css'); await edit('p1', 'AG1', 'pintor', repo + '/comun.css'); await edit('p1', 'AG2', 'pintor', repo + '/comun.css');
    s = await st();
    assert.ok(s.parallel.warnings.length === 1 && /comun\.css/.test(s.parallel.warnings[0].text) && /Bash/.test(s.parallel.warnings[0].text), 'aviso de mismo archivo: ' + JSON.stringify(s.parallel.warnings));
    await K('PUT', '/api/settings', { parallelCopies: false });
    assert.ok(!(await st()).agents.some((x) => x.clone || /Clon/.test(x.name)), 'al apagar no quedan clones');

    // 3) terminar una NO cierra la tarea de la otra ni le lanza QA
    await K('PUT', '/api/settings', { parallelCopies: true });
    await hk('p1', { hook_event_name: 'Stop', last_assistant_message: 'Lancé dos.' });
    await stop('p1', 'AG1', 'pintor', 'Portada lista.');
    assert.strictEqual((await one(a.id)).status, 'done');
    assert.ok(/comun\.css/.test((await one(a.id)).actions), 'el resumen es de SU instancia');
    assert.strictEqual((await one(c.id)).status, 'doing', 'la tarea de la otra sigue en curso');
    assert.strictEqual(await probar(a.title), 1); assert.strictEqual(await probar(c.title), 0, 'sin QA para la que no ha terminado');
    await stop('p1', 'AG2', 'pintor', 'Menu listo.');
    assert.strictEqual((await one(c.id)).status, 'done'); assert.strictEqual(await probar(c.title), 1);

    // 4) primer plano: el SubagentStop llega antes de saber quién es quién → se espera a PostToolUse
    a = await task('pintor', 'Ajustar colores del tema'); c = await task('pintor', 'Ajustar tipografia global'); await say('p2');
    await pre('p2', 'f1', 'pintor', 'Colores ' + m(a)); await pre('p2', 'f2', 'pintor', 'Tipografia ' + m(c));
    await start('p2', 'F2', 'pintor'); await start('p2', 'F1', 'pintor');
    await stop('p2', 'F1', 'pintor');
    assert.strictEqual((await one(c.id)).status, 'doing', 'no se cierra la tarea equivocada');
    await post('p2', 'f1', 'F1', 'completed');
    assert.strictEqual((await one(a.id)).status, 'done'); assert.strictEqual((await one(c.id)).status, 'doing');
    await stop('p2', 'F2', 'pintor'); await post('p2', 'f2', 'F2', 'completed');
    assert.strictEqual((await one(c.id)).status, 'done');

    // 5) sin marca no se adivina: ninguna pasa a Hecho, quedan para revisar y sin «Probar:»
    a = await task('pintor', 'Pantalla de ayuda nueva'); c = await task('pintor', 'Pantalla de perfil nueva');
    ctx = await say('p3');
    assert.ok(ctx.includes(a.title + ' ' + m(a)) && ctx.includes(c.title + ' ' + m(c)) && /Copias en paralelo: lanza un subagente por tarea/.test(ctx), 'la entrega lleva las marcas: ' + ctx);
    await pre('p3', 'x1', 'pintor', 'Pantalla de ayuda nueva'); await pre('p3', 'x2', 'pintor', m(a) + ' y ' + m(c));
    await post('p3', 'x1', 'X1'); await post('p3', 'x2', 'X2');
    await stop('p3', 'X1', 'pintor'); await stop('p3', 'X2', 'pintor');
    for (const x of [a, c]) { const y = await one(x.id); assert.ok(y.status === 'doing' && y.lost && y.unsure && /marca \[tarea:ID\]/.test(y.summary), JSON.stringify(y)); assert.strictEqual(await probar(x.title), 0); }
    await hk('p3', { hook_event_name: 'Stop', last_assistant_message: 'Listo.' });
    assert.strictEqual((await one(a.id)).status, 'doing', 'el Stop tampoco las cierra');

    // 6) sugerencia en el contexto (encendida): sugerencia, con worktree solo si hay git; nunca para puestos únicos
    await K('PUT', '/api/settings', { parallelCopies: true });
    a = await task('pintor', 'Icono de la barra'); c = await task('pintor', 'Animacion de carga');
    await task('jefe', 'Implementar exportar'); await task('jefe', 'Implementar importar');
    ctx = await say('p4');
    assert.ok(/Sugerencia de Agent Office \(no es una orden/.test(ctx) && /instancia del mismo subagent_type "pintor"/.test(ctx) && /worktree/.test(ctx) && /no se fusionan solos/.test(ctx), ctx);
    assert.ok(!/Sugerencia[^\n]*"jefe"/.test(ctx), 'Developer en Jefe nunca tiene copia');
    assert.ok(!(await st()).parallel.suggestions.some((x) => x.key === 'jefe'));
    await K('PATCH', '/api/tasks/' + a.id, { status: 'done' }); await K('PATCH', '/api/tasks/' + c.id, { status: 'done' });
    await task('pintor', 'Borde de las tarjetas'); await task('pintor', 'Sombra de los botones');
    ctx = await say('p5', plain);
    assert.ok(/Sugerencia de Agent Office/.test(ctx) && !/worktree/.test(ctx), 'sin git no se propone worktree: ' + ctx);
    for (const t of (await st()).tasks.filter((x) => x.status !== 'done')) await K('DELETE', '/api/tasks/' + t.id);
    await task('pintor', 'Cambiar cabecera en style.css'); await task('pintor', 'Cambiar pie en style.css');
    ctx = await say('p6');
    assert.ok(!/Sugerencia de Agent Office/.test(ctx), 'mismo archivo: no se sugiere');
    sug = (await st()).parallel.suggestions.find((x) => x.key === 'pintor');
    assert.ok(sug && !sug.ok && /style\.css/.test(sug.reason), JSON.stringify(sug));
    // modo ahorro: sugerencia corta
    for (const t of (await st()).tasks.filter((x) => x.status !== 'done')) await K('DELETE', '/api/tasks/' + t.id);
    await K('PUT', '/api/settings', { ecoMode: true });
    await task('pintor', 'Boton de volver'); await task('pintor', 'Boton de salir');
    ctx = await say('p7');
    const line = ctx.split('\n').find((l) => /^Sugerencia/.test(l));
    assert.ok(line && line.length < 300, 'sugerencia corta: ' + line);
    await K('PUT', '/api/settings', { ecoMode: false });

    // 7) sin SubagentStop nada pasa a Hecho: ni al cerrar la sesión…
    for (const t of (await st()).tasks.filter((x) => x.status !== 'done')) await K('DELETE', '/api/tasks/' + t.id);
    a = await task('pintor', 'Modo oscuro completo'); await say('p8');
    await pre('p8', 'z1', 'pintor', 'Modo oscuro completo'); await post('p8', 'z1', 'Z1');
    await hk('p8', { hook_event_name: 'SessionEnd' });
    assert.ok((await one(a.id)).status === 'doing' && (await one(a.id)).lost === true, JSON.stringify(await one(a.id)));
    // …ni al dejar de dar señales, ni al reiniciar
    c = await task('pintor', 'Vista de calendario'); await say('p9');
    await pre('p9', 'z2', 'pintor', m(c)); await post('p9', 'z2', 'Z2');
    await K('PUT', '/api/settings', { parallelCopies: true });
    await wait(500); await stopSrv(srv); srv = launch({ OFFICE_BG_CAP_MS: '1500' }); await up();
    let t = await one(c.id);
    assert.ok(t.status === 'doing' && t.lost && /no se marcó como hecha/.test(t.summary), JSON.stringify(t));
    assert.ok(!(await st()).agents.some((x) => x.clone), 'sin clones fantasma al reiniciar');
    await stop('p9', 'Z2', 'pintor', 'Calendario listo.');
    assert.strictEqual((await one(c.id)).status, 'done', 'si el aviso llega tarde, se cierra la suya');
    assert.ok((await one(a.id)).status === 'doing', 'la otra no se toca');
    const d = await task('pintor', 'Vista de agenda'); await say('p10');
    await pre('p10', 'z3', 'pintor', m(d)); await post('p10', 'z3', 'Z3');
    await hk('p10', { hook_event_name: 'Stop', last_assistant_message: 'Lancé uno.' });
    await wait(7000); // tope corto de segundo plano + barrido de 5 s
    t = await one(d.id);
    assert.ok(t.status === 'doing' && t.lost, 'tope de tiempo: no pasa a Hecho: ' + JSON.stringify(t));

    // 7b) parentesco: las hermanas de un mismo plan SÍ pueden ir a la vez; madre/abuela y subtarea NO
    const family = async (tasks) => {
      await wait(500); await stopSrv(srv);
      fs.writeFileSync(path.join(D, 'data', 'tasks.json'), JSON.stringify(tasks.map((x) => ({ key: 'pintor', source: 'po', status: 'todo', createdAt: Date.now(), updatedAt: Date.now(), delivered: false, ...x }))));
      srv = launch(); await up();
      return (await st()).parallel.suggestions.find((x) => x.key === 'pintor');
    };
    let fam = await family([{ id: 'h1', title: 'Hermana uno', status: 'doing', parentId: 'plan', rootId: 'plan' }, { id: 'h2', title: 'Hermana dos', parentId: 'plan', rootId: 'plan' }]);
    assert.ok(fam && fam.ok, 'hermanas del mismo plan: se sugiere: ' + JSON.stringify(fam));
    fam = await family([{ id: 'm', title: 'Tarea madre', status: 'doing' }, { id: 'h', title: 'Tarea hija', parentId: 'm', rootId: 'm' }]);
    assert.ok(fam && !fam.ok && /continuación/.test(fam.reason), 'hija directa: no: ' + JSON.stringify(fam));
    fam = await family([{ id: 'n', title: 'Tarea nieta', status: 'doing', parentId: 'medio', rootId: 'a' }, { id: 'a', title: 'Tarea abuela' }, { id: 'medio', key: 'otro', title: 'Tarea intermedia', parentId: 'a', rootId: 'a' }]);
    assert.ok(fam && !fam.ok && /continuación/.test(fam.reason), 'antecesora: no: ' + JSON.stringify(fam));

    // 7c) hallazgos de QA sobre atar, avisar y cerrar
    const clean = async () => { await wait(500); await stopSrv(srv); fs.writeFileSync(path.join(D, 'data', 'tasks.json'), '[]'); srv = launch(); await up(); await K('PUT', '/api/settings', { parallelCopies: true, ecoMode: false }); };
    const bg = async (sid, tu, id, prompt) => { await pre(sid, tu, 'pintor', prompt); await start(sid, id, 'pintor'); await post(sid, tu, id); };
    const pair = async (x, y) => [await task('pintor', x), await task('pintor', y)];
    const end = (sid) => hk(sid, { hook_event_name: 'Stop', last_assistant_message: 'Listo.' });

    // 14 formas de nombrar la tarea de la otra: ya no se interpreta nada. A termina antes de que exista B
    await clean();
    const PHRASES = ['Haz «Portada de inicio». No toques «Menu de opciones».', 'Portada de inicio. No toques Menu de opciones', 'No toques Menu de opciones. Haz la portada', 'Portada de inicio. Ignora la tarea Menu de opciones', 'Portada de inicio (Menu de opciones lo hace otro)', 'Portada de inicio. La tarea «Menu de opciones» la hace tu compañera', 'Portada de inicio. Deja «Menu de opciones» como está', 'Portada de inicio. No toques lo siguiente:\n- Menu de opciones', 'Portada de inicio. No toques la otra tarea:\nMenu de opciones', 'Portada de inicio. Do not touch "Menu de opciones"', 'Portada de inicio. «Menu de opciones»: no la toques', 'Haz lo de la portada. «Menu de opciones» es de otro agente', 'Haz lo de la portada. Otra copia se encarga de Menu de opciones', 'Portada de inicio. Fuera de alcance: Menu de opciones'];
    assert.strictEqual(PHRASES.length, 14);
    for (const [i, phrase] of PHRASES.entries()) {
      for (const t of (await st()).tasks) await K('DELETE', '/api/tasks/' + t.id);
      [a, c] = await pair('Portada de inicio', 'Menu de opciones'); await say('f' + i);
      await bg('f' + i, 'a', 'FA' + i, phrase); await stop('f' + i, 'FA' + i, 'pintor');
      let all = (await st()).tasks;
      assert.ok([a, c].every((x) => all.some((y) => y.id === x.id && y.status === 'doing' && y.lost)) && !all.some((y) => /^Probar:/.test(y.title)), phrase + ' → ' + JSON.stringify(all));
      await bg('f' + i, 'b', 'FB' + i, m(c)); assert.ok((await one(c.id)).inst && !(await one(c.id)).lost, 'B reclama la suya: ' + phrase);
      await stop('f' + i, 'FB' + i, 'pintor');
      assert.deepStrictEqual([(await one(a.id)).status, (await one(c.id)).status], ['doing', 'done'], phrase);
    }

    // una sola tarea, u opción apagada: como siempre (sin marcas)
    for (const on of [true, false]) {
      await clean(); await K('PUT', '/api/settings', { parallelCopies: on });
      const list = [await task('pintor', 'Portada de inicio')]; if (!on) list.push(await task('pintor', 'Menu de opciones'));
      ctx = await say('s' + on);
      assert.ok(!/\[tarea:/.test(ctx), 'sin marcas: ' + ctx);
      await bg('s' + on, 'a', 'S' + on, 'haz el trabajo'); await stop('s' + on, 'S' + on, 'pintor');
      for (const x of list) assert.strictEqual((await one(x.id)).status, 'done', 'como antes, opción ' + on);
    }

    // sin SubagentStop de una, lo no atado no pasa a Hecho al acabar la otra, ni la subtarea de segundo plano
    await clean(); [a, c] = await pair('Logo', 'Menu'); await say('q3');
    await bg('q3', 'a', 'QD', 'lo del icono'); await pre('q3', 'b', 'pintor', 'lo otro');
    await stop('q3', 'QD', 'pintor'); await end('q3');
    let now = (await st()).tasks;
    assert.ok([a, c].every((x) => now.find((y) => y.id === x.id).lost), 'sin aviso: ' + JSON.stringify(now));
    assert.ok(!now.some((x) => /^Probar:/.test(x.title)), 'sin QA');
    // «Ya está hecha» limpia la nota: no llega a «Probar:»
    await K('PATCH', '/api/tasks/' + a.id, { status: 'done' });
    now = (await st()).tasks;
    assert.ok(!now.find((x) => x.id === a.id).summary && !now.some((x) => /no se marcó/.test(x.detail || '')), JSON.stringify(now));
    await K('PATCH', '/api/tasks/' + c.id, { status: 'todo' });
    assert.ok(!(await one(c.id)).summary, 'a Por hacer: sin nota');
    await clean(); await task('pintor', 'Galeria de fotos'); await say('q4');
    await bg('q4', 'a', 'QE', 'Galeria de fotos'); await end('q4');
    await hk('q4', { hook_event_name: 'SessionEnd' });
    let sub = (await st()).tasks.find((x) => x.source === 'subagent');
    assert.ok(sub && sub.status === 'doing' && sub.lost, 'subtarea perdida: ' + JSON.stringify(sub));

    // sin agentId no se cruzan los resúmenes
    await clean(); [a, c] = await pair('Portada de inicio', 'Menu de opciones'); await say('q5');
    await pre('q5', 'a', 'pintor', m(a)); await pre('q5', 'b', 'pintor', m(c));
    await start('q5', 'QG', 'pintor'); await start('q5', 'QF', 'pintor'); await stop('q5', 'QG', 'pintor', 'Hice el MENU.'); await end('q5');
    assert.deepStrictEqual([(await one(a.id)).status, (await one(c.id)).status], ['doing', 'doing'], 'fin dudoso: no se cierra');
    await post('q5', 'a', undefined, 'completed');
    assert.ok(!/MENU/.test((await one(a.id)).summary || ''), 'resumen ajeno');

    // la sugerencia llega en el siguiente mensaje aunque no haya nada nuevo; una sola vez, solo de esta sesión y con las marcas
    await clean(); await K('PUT', '/api/settings', { parallelCopies: false });
    [a, c] = await pair('Ficha «uno»\n"rota" mi_var *x* ~y~', 'Listado de precios'); await say('q6');
    await K('PUT', '/api/settings', { parallelCopies: true });
    assert.strictEqual(await say('otra'), '', 'otra sesión no ve esos títulos');
    ctx = await say('q6');
    assert.ok(/Sugerencia de Agent Office/.test(ctx) && ctx.includes(`«Ficha uno "rota" mi_var *x* ~y~» ${m(a)} y «Listado de precios» ${m(c)}`), ctx);
    assert.strictEqual(await say('q6'), '', 'una vez por pareja');

    // más de original + 1: aviso
    await clean(); await say('q7');
    for (const n of ['1', '2', '3']) await bg('q7', n, 'QH' + n, 'algo ' + n);
    s = await st();
    assert.ok(s.parallel.warnings.some((w) => /3 instancias de pintor/.test(w.text)), JSON.stringify(s.parallel.warnings));
  } finally { await stopSrv(srv); fs.rmSync(D, { recursive: true, force: true }); }

  // 8) candado de las pruebas: una segunda ejecución avisa claro
  const env = { ...process.env }; delete env.AGENT_OFFICE_TEST_LOCK;
  const r = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(__dirname, 'tests', 'lock.js'))}).lockTests()`], { env, encoding: 'utf8' });
  assert.ok(r.status === 1 && /otras pruebas/.test(r.stderr), 'candado: ' + r.status + ' ' + r.stderr);
};
