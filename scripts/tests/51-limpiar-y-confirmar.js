'use strict';
// Tablero: «Limpiar todo» (con Deshacer) y la pregunta «¿Ya terminó?» en tareas sin señales.
// NO prueba: los botones en el navegador.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait, stopSrv } = T;
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-clear-'));
  const b = 'http://127.0.0.1:4797';
  const srv = spawn(process.execPath, [path.join(T.scriptsDir, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4797', OFFICE_DATA: path.join(H, 'data'), HOME: H, USERPROFILE: H, OFFICE_NO_SEED: '1', OFFICE_NO_AUTH: '1', OFFICE_TICK_MS: '100', OFFICE_ASK_MS: '400' }, stdio: 'ignore' });
  const K = async (m, u, body) => { const r = await fetch(b + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
  const tasks = async () => (await K('GET', '/api/tasks')).tasks;
  const until = async (fn) => { for (let i = 0; i < 80; i++) { const v = await fn(); if (v) return v; await wait(100); } return null; };
  try {
    for (let i = 0; i < 30; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
    const { task } = await K('POST', '/api/tasks', { title: 'Algo en el aire' });
    await K('POST', '/api/tasks', { title: 'Por hacer' });
    await K('PATCH', '/api/tasks/' + task.id, { status: 'doing' });
    assert.ok(await until(async () => (await tasks()).find((t) => t.id === task.id && t.ask)), 'pregunta si terminó');
    assert.ok((await tasks()).every((t) => t.status !== 'done' && (t.id === task.id || !t.ask)), 'no la cierra sola ni pregunta por las demás');
    await K('PATCH', '/api/tasks/' + task.id, { alive: true });
    assert.ok(!(await tasks()).find((t) => t.id === task.id).ask, 'al responder se retira');
    assert.ok(await until(async () => (await tasks()).find((t) => t.id === task.id && t.ask)), 'vuelve a preguntar (reintento)');
    // limpiar todo y deshacer
    let r = await K('POST', '/api/tasks/clear', { scope: 'all' });
    assert.strictEqual(r.removed, 2); assert.strictEqual((await tasks()).length, 0);
    r = await K('POST', '/api/tasks/clear', { scope: 'all' }); assert.strictEqual(r.removed, 0, 'vacío no pisa la copia');
    r = await K('POST', '/api/tasks/restore'); assert.strictEqual(r.restored, 2); assert.strictEqual((await tasks()).length, 2);
    r = await K('POST', '/api/tasks/restore'); assert.strictEqual(r.restored, 0, 'no duplica');
    // sin «scope» sigue quitando solo Hecho
    await K('POST', '/api/tasks/clear'); assert.strictEqual((await tasks()).length, 2);
  } finally { await stopSrv(srv); fs.rmSync(H, { recursive: true, force: true }); }
};
