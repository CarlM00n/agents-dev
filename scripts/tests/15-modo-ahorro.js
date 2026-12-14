'use strict';
// Modo ahorro (contexto corto, modelo del Reporter, estadísticas).
// NO prueba: Flujos de calidad.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- Modo ahorro (0.10.3)
    {
      const D7 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-eco-'));
      const b7 = 'http://127.0.0.1:4797';
      const srv7 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4797', OFFICE_DATA: path.join(D7, 'data'), HOME: D7, USERPROFILE: D7, OFFICE_KEEP_DONE: '1' }, stdio: 'ignore' });
      const K7 = async (m, u, b) => (await fetch(b7 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json();
      const hk7 = (o) => K7('POST', '/api/hook', { session_id: 'e1', cwd: '/proyectos/eco1', ...o });
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b7 + '/api/state'); break; } catch { await wait(100); } }
        await K7('POST', '/api/setup', { mode: 'dev' });
        assert.strictEqual((await K7('GET', '/api/state')).settings.ecoMode, true, 'el Modo ahorro viene activado');
        await hk7({ hook_event_name: 'SessionStart' });
        // con archivo: sin protocolo de puesto, detalle recortado
        await K7('POST', '/api/tasks', { agent: 'qa-tester', title: 'Probar el login', detail: 'y'.repeat(900) });
        let c = (await hk7({ hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).context || '';
        assert.ok(/Probar el login/.test(c) && !/agent-office-findings/.test(c), 'con archivo no se repite el protocolo de QA: ' + c);
        assert.ok(c.includes('y'.repeat(400)) && !c.includes('y'.repeat(401)), 'el detalle se recorta a ~400');
        assert.ok(/Decisión humana/.test(c) && c.split('\n').filter((l) => /Decisión humana/.test(l)).join('').length < 260, 'la regla de decisión va corta');
        // sin archivo: el protocolo sí se envía
        fs.rmSync(path.join(D7, '.claude', 'agents', 'qa-tester.md'), { force: true });
        await K7('POST', '/api/tasks', { agent: 'qa-tester', title: 'Probar el registro' });
        c = (await hk7({ hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).context || '';
        assert.ok(/Probar el registro/.test(c) && /agent-office-findings/.test(c), 'sin archivo se sigue enviando el protocolo: ' + c);
        // /PO-Plan: consulta corta pero obligatoria
        c = (await hk7({ hook_event_name: 'UserPromptSubmit', prompt: '/PO-Plan Quiero exportar los reportes a PDF' })).context || '';
        assert.ok(/OBLIGATORIO/.test(c) && /ANTES de planificar consulta a/.test(c) && /escenarios:/.test(c) && /agent-office-plan/.test(c) && !/Squad registrado/.test(c) && c.length < 1100, 'consulta corta: ' + c.length);
        // el chat: la charla corta no es tarea, el trabajo sí
        await hk7({ hook_event_name: 'UserPromptSubmit', prompt: 'ok dale con eso entonces' });
        await hk7({ hook_event_name: 'UserPromptSubmit', prompt: 'revisa el login por favor' });
        const ts = (await K7('GET', '/api/state')).tasks.filter((t) => t.source === 'chat');
        assert.ok(!ts.some((t) => /ok dale/.test(t.title)) && ts.some((t) => /revisa el login/.test(t.title)), 'filtro de chat: ' + JSON.stringify(ts.map((t) => t.title)));
        // modelo barato solo para Reporter y Scrum Master
        const rd = (n) => fs.readFileSync(path.join(D7, '.claude', 'agents', n + '.md'), 'utf8');
        assert.ok(/model: haiku/.test(rd('reporter')) && /model: haiku/.test(rd('scrum-master')) && !/model:/.test(rd('developer-en-jefe')), 'haiku solo para writer/scrum');
        // contador de contexto
        assert.ok((await K7('GET', '/api/state')).settings.ctxTokensToday > 0, 'cuenta el contexto enviado');
        // apagado: todo como antes
        await K7('PUT', '/api/settings', { ecoMode: false });
        assert.strictEqual((await K7('GET', '/api/state')).settings.ecoMode, false);
        await K7('POST', '/api/tasks', { agent: 'qa-tester', title: 'Probar el pago', detail: 'z'.repeat(900) });
        c = (await hk7({ hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).context || '';
        assert.ok(c.includes('z'.repeat(900)) && /Protocolo de Agent Office para estos puestos/.test(c), 'apagado = comportamiento anterior');
      } finally { await stopSrv(srv7); fs.rmSync(D7, { recursive: true, force: true }); }
    }

};
