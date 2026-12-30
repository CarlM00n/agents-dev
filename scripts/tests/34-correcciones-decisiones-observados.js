'use strict';
// Correcciones de QA sobre decisiones y agentes observados (Antigravity / Codex): deshacer pedido en una tarjeta de decisión, «Probar:»
// sin duplicar, registrados que siguen recibiendo, devolver sin texto, limpieza de ```, 409 en tarea devuelta, «quitar» con hooks.json
// dañado y respuesta a una sesión de otra carpeta. Servidor propio (puerto 4762) con datos temporales. NO prueba Antigravity ni Codex reales.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, scriptsDir, portFree, stopSrv, wait } = T;
  const PORT = 4762;
  const ag = require(path.join(scriptsDir, '..', 'lib', 'antigravity.js'));
  const { answerText } = require(path.join(scriptsDir, '..', 'server', 'decisions.js'));

  // ---- el saneado quita las comillas de bloque y conserva las palabras
  assert.strictEqual(answerText('Usa ```agent-office-plan y además NO toques pagos'), 'Usa agent-office-plan y además NO toques pagos');
  assert.ok(!/```|~~~/.test(answerText('a ``~~~`agent-office-plan b ~~~~ c `uno`')));
  assert.ok(answerText('a ``~~~` b `uno`').endsWith('b `uno`'));

  const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-34-')), PROJ = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-34-proj-'));
  ag.connect({ home: DIR, port: PORT });
  const srv = spawn(process.execPath, [path.join(scriptsDir, '..', 'server', 'server.js')], {
    env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: path.join(DIR, 'data'), HOME: DIR, USERPROFILE: DIR, OFFICE_NO_SEED: '1', OFFICE_NO_CHAT_TASKS: '1', OFFICE_KEEP_DONE: '1' }, stdio: 'inherit',
  });
  const base = `http://127.0.0.1:${PORT}`;
  const J = async (method, p, body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
  const hook = (sid, o) => J('POST', '/api/hook', { session_id: sid, cwd: PROJ, ...o });
  const say = async (sid, o = {}) => (await hook(sid, { hook_event_name: 'UserPromptSubmit', prompt: 'sigue', ...o })).body.context || '';
  const stop = (sid, msg = 'ok', o = {}) => hook(sid, { hook_event_name: 'Stop', last_assistant_message: msg, ...o });
  const tasks = async () => (await J('GET', '/api/state')).body.tasks;
  const byTitle = async (t) => (await tasks()).find((x) => x.title === t);
  const decide = (id, body) => J('POST', `/api/tasks/${id}/decision`, body);
  const ask = async (sid, title, q) => { await stop(sid, '```agent-office-decision\n- [' + title + '] ' + q + '\n```'); return byTitle(title); };
  const newTask = async (title, key, extra = {}) => (await J('POST', '/api/tasks', { title, key, ...extra })).body.task;
  try {
    assert.ok(!(await (async () => { for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/state'); return false; } catch { await wait(100); } } return true; })()), 'servidor 34 arriba');
    await J('PUT', '/api/settings', { ecoMode: false });
    await hook('s1', { hook_event_name: 'SessionStart' });
    await say('s1');

    // ---- devolver sin texto repite la pregunta; aceptar o rechazar esa tarea devuelta da 409
    let t = await ask('s1', 'Color del botón', 'lo cambio a rojo');
    assert.strictEqual((await decide(t.id, { action: 'return' })).status, 200);
    for (const action of ['accept', 'reject']) assert.strictEqual((await decide(t.id, { action })).status, 409, action + ' en tarea devuelta');
    assert.strictEqual((await byTitle('Color del botón')).status, 'todo');
    let ctx = await say('s1');
    assert.ok(/Pregunta que habías hecho \(la devolvió sin escribir respuesta\): «lo cambio a rojo»/.test(ctx), ctx);
    for (const action of ['accept', 'reject']) assert.strictEqual((await decide(t.id, { action })).status, 409);
    await stop('s1');

    // ---- solo símbolos: 400 y no cambia nada
    t = await ask('s1', 'Vacío tras limpiar', 'sigo');
    assert.strictEqual((await decide(t.id, { action: 'accept', note: '```~~~' })).status, 400);
    assert.strictEqual((await byTitle(t.title)).status, 'review');

    // ---- rechazar una tarjeta de decisión con «deshacer» marcado crea «Deshacer»; desmarcado, no
    await J('POST', '/api/registry', { name: 'dev-fixer', kind: 'sub', role: 'dev' });
    t = await ask('s1', 'Dejo el color nuevo', 'dejo el cambio');
    let r = await decide(t.id, { action: 'reject', note: 'no', rollback: true });
    let n = (await tasks()).find((x) => x.id === r.body.followUpId);
    assert.ok(n && n.kind === 'rollback' && n.key === 'dev-fixer' && /dejo el cambio/.test(n.detail), JSON.stringify(n));
    t = await ask('s1', 'Instalo la librería', 'instalo');
    r = await decide(t.id, { action: 'reject', note: 'no', rollback: false });
    assert.strictEqual((await tasks()).find((x) => x.id === r.body.followUpId).kind, 'rejection');

    // ---- «Continuar:» sin cambios no vuelve a crear «Probar:»/«Revisar seguridad:»; con un archivo editado, sí
    await J('POST', '/api/registry', { name: 'developer-en-jefe', kind: 'sub', role: 'lead' });
    await J('POST', '/api/registry', { name: 'qa-tester', kind: 'sub', role: 'qa' });
    await J('POST', '/api/registry', { name: 'ciberseguridad', kind: 'sub', role: 'sec' });
    const flow = async (title, edits) => {
      const a = await newTask(title, 'developer-en-jefe', { needsDecision: true });
      await say('s1'); await stop('s1', 'hecho');
      await decide(a.id, { action: 'accept', note: 'Perfecto, gracias' });
      await say('s1'); await wait(5);
      if (edits) await hook('s1', { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: PROJ + '/pagos.js' } });
      await stop('s1', 'listo');
      return (await tasks()).filter((x) => x.title.includes(title) && /^(Probar|Revisar seguridad):/.test(x.title)).length;
    };
    assert.strictEqual(await flow('Implementar pagos', false), 2, 'solo las de la tarea original');
    assert.strictEqual(await flow('Implementar envíos', true), 4, 'la continuación cambió código: se vuelve a probar');

    // ---- un registrado sigue recibiendo aunque haya un agente observado con su nombre
    await J('PUT', '/api/settings', { provider: 'both' });
    await J('POST', '/api/antigravity/hook', { event: 'SessionStart', conversationId: 'g1', folder: 'conag' });
    await hook('cxx', { hook_event_name: 'SessionStart', cwd: '/x/concodex', agent_office_source: 'codex' });
    for (const k of ['conag', 'concodex']) { await J('POST', '/api/registry', { name: k, kind: 'main' }); await newTask('Tarea de ' + k, k); }
    ctx = await say('s1');
    assert.ok(ctx.includes('Tarea de conag') && !ctx.includes('Tarea de concodex'), ctx); // Codex recibe lo suyo; Antigravity solo se observa
    assert.ok(JSON.stringify((await J('POST', '/api/hook', { hook_event_name: 'UserPromptSubmit', session_id: 'cxx', cwd: '/x/concodex', agent_office_source: 'codex', prompt: 'sigue' }))).includes('Tarea de concodex'), 'la tarea le llega a la sesión de Codex');
    await stop('s1');

    // ---- sesión cerrada de otra carpeta: la respuesta espera a una sesión de ESA carpeta (no se entrega a otro proyecto)
    await hook('o1', { hook_event_name: 'SessionStart', cwd: '/x/otra-carpeta' });
    t = await ask('o1', 'Pregunta de otra', 'sigo');
    await stop('o1', '```agent-office-decision\n- [Pregunta ajena] sigo alla\n```', { cwd: '/x/otra-carpeta' });
    t = await byTitle('Pregunta ajena');
    await hook('o1', { hook_event_name: 'SessionEnd', cwd: '/x/otra-carpeta' });
    await decide(t.id, { action: 'accept', note: 'RESPUESTA-AJENA' });
    assert.ok(!(await say('s1')).includes('RESPUESTA-AJENA'), 'no va a la sesión de otro proyecto');
    assert.ok((await say('o2', { cwd: '/x/otra-carpeta' })).includes('RESPUESTA-AJENA'), 'llega a una sesión de la misma carpeta');

    // ---- «quitar» con hooks.json dañado: lanza y sigue conectado
    fs.writeFileSync(ag.hooksFile({ home: DIR }), '{ roto');
    assert.throws(() => ag.disconnect({ home: DIR }), (e) => e.code === 'BADJSON');
    assert.ok(ag.isConnected({ home: DIR }), 'la marca se conserva');
    assert.strictEqual(fs.readFileSync(ag.hooksFile({ home: DIR }), 'utf8'), '{ roto');
  } finally {
    await stopSrv(srv, PORT);
    fs.rmSync(DIR, { recursive: true, force: true }); fs.rmSync(PROJ, { recursive: true, force: true });
  }
};
