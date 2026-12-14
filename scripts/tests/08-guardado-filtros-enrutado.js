'use strict';
// Guardado al detener el servidor, hallazgos repetidos, filtro de agentes del Tablero y enrutado de tareas al diseñador/desarrollador.
// NO prueba: Equipo base ni contexto del proyecto.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- guardado al detener el servidor + hallazgos que llegan dos veces
    {
      const D7 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-flush-'));
      const b7 = 'http://127.0.0.1:4789';
      const srv7 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4789', OFFICE_DATA: D7, HOME: D7, USERPROFILE: D7, OFFICE_NO_SEED: '1' }, stdio: 'ignore' });
      const K7 = async (m, u, b) => (await fetch(b7 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json();
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b7 + '/api/state'); break; } catch { await wait(100); } }
        const blk = 'Listo.\n```agent-office-findings\nversion: 3.0\n- [baja] Botón torcido :: se ve chueco\n```';
        await K7('POST', '/api/hook', { session_id: 'd1', cwd: '/proyectos/dup', hook_event_name: 'SubagentStop', agent_id: 'a1', agent_type: 'qa-x', last_assistant_message: blk });
        await K7('POST', '/api/hook', { session_id: 'd1', cwd: '/proyectos/dup', hook_event_name: 'Stop', last_assistant_message: blk });
        assert.strictEqual((await K7('GET', '/api/state')).workflow.findings.filter((f) => f.title === 'Botón torcido').length, 1, 'el mismo hallazgo no se duplica');
        await K7('POST', '/api/tasks', { title: 'Tarea que no debe perderse', agent: '' });
        const exited = new Promise((r) => srv7.on('exit', r));
        srv7.kill('SIGTERM'); await exited; // se detiene dentro de los 300 ms
        assert.ok(/Tarea que no debe perderse/.test(fs.readFileSync(path.join(D7, 'tasks.json'), 'utf8')), 'al detener el servidor se guarda lo pendiente');
      } finally { await stopSrv(srv7); fs.rmSync(D7, { recursive: true, force: true }); }
    }
    // ---- filtro de agentes del Tablero: lista a TODOS los agentes, no solo a los que tienen tareas hoy
    {
      const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'ui-board.js'), 'utf8');
      const i = src.indexOf("const f = $('#bFilter');"), seg = src.slice(src.lastIndexOf('// el filtro lista a TODOS', i), i + 900);
      assert.ok(/assignable\(\)/.test(seg) && /optgroup/.test(seg), 'el filtro usa a todos los agentes (assignable) agrupados por equipo');
      assert.ok(!/const keys = \[\.\.\.new Set\(\(S\.tasks/.test(seg), 'ya no se arma solo con los dueños de tareas existentes');
      assert.ok(/lc\(t\.key\) === lc\(filterKey\)/.test(src) && /lc\(t\.key\) === lc\(k\)/.test(src) && /lc\(k\) === lc\(filterKey\)/.test(src), 'el filtro y el conteo no distinguen mayúsculas');
    }
    // ---- enrutado: rendimiento y migraciones no van al diseñador; «datos» solo no dispara seguridad
    {
      const D8 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-route-'));
      const b8 = 'http://127.0.0.1:4782';
      const srv8 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4782', OFFICE_DATA: D8, HOME: D8, USERPROFILE: D8, OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1' }, stdio: 'ignore' });
      const K8 = async (m, u, b) => (await fetch(b8 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json();
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b8 + '/api/state'); break; } catch { await wait(100); } }
        await K8('POST', '/api/setup', { mode: 'dev' });
        const titles = ['Mejorar el rendimiento de la pantalla de inicio', 'Optimizar la web', 'Revisar la migración de la base de datos', 'Rediseñar la pantalla de login para móvil', 'Diseñar la tabla de datos del tablero', 'Diseñar el aviso de privacidad y datos personales'];
        for (const t of titles) await K8('POST', '/api/tasks', { title: t });
        await K8('POST', '/api/hook', { session_id: 'rt', cwd: os.tmpdir(), hook_event_name: 'UserPromptSubmit', prompt: 'hola' }); // el PO asigna por puesto
        const ts = (await K8('GET', '/api/state')).tasks, own = (t) => (ts.find((x) => x.title === t) || {}).key;
        assert.strictEqual(own(titles[0]), 'developer-en-jefe', 'rendimiento no va al diseñador: ' + own(titles[0]));
        assert.strictEqual(own(titles[1]), 'developer-en-jefe', 'optimizar la web no va al diseñador: ' + own(titles[1]));
        assert.strictEqual(own(titles[2]), 'developer-en-jefe', 'las migraciones ya tienen dueño: ' + own(titles[2]));
        assert.strictEqual(own(titles[3]), 'disenador-ux-ui', 'el diseño sigue yendo al diseñador');
        for (const t of [titles[4], titles[5]]) { const id = ts.find((x) => x.title === t).id; await K8('PATCH', '/api/tasks/' + id, { status: 'done' }); }
        const after = (await K8('GET', '/api/state')).tasks;
        assert.ok(!after.some((x) => x.kind === 'security' && /tabla de datos/.test(x.title)), '«datos» solo no dispara seguridad');
        assert.ok(after.some((x) => x.kind === 'security' && /datos personales/.test(x.title)), '«datos personales» sí dispara seguridad');
      } finally { await stopSrv(srv8); fs.rmSync(D8, { recursive: true, force: true }); }
    }
    // ---- filtro del Tablero: un dueño inexistente en dos capitalizaciones sale una sola vez
    {
      const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'ui-board.js'), 'utf8');
      assert.ok(/sin repetir «Ghost» y «ghost»/.test(src) && /known\.add\(lk\)/.test(src), 'el filtro no duplica dueños que solo cambian en mayúsculas');
    }
};
