'use strict';
// Resumen a 10 palabras en reuniones, manual de la ayuda (mdToHtml) y el agente Ciberseguridad dentro del flujo.
// NO prueba: El token ni los permisos de archivos.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- 0.10.4: reuniones, «hecho» resumido a 10 palabras (short10)
    {
      const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'ui-meetings.js'), 'utf8');
      const { short10, shortDone } = new Function(src.slice(src.indexOf('function short10'), src.indexOf('// reunión en curso')) + ';return { short10, shortDone };')();
      const w30 = Array.from({ length: 30 }, (_, i) => 'palabra' + i).join(' ');
      assert.strictEqual(short10(w30), Array.from({ length: 10 }, (_, i) => 'palabra' + i).join(' ') + '…', '30 palabras -> 10 + …');
      assert.strictEqual(short10('uno dos tres'), 'uno dos tres', '<=10 queda igual');
      assert.strictEqual(short10(Array.from({ length: 10 }, (_, i) => 'p' + i).join(' ')).endsWith('…'), false, 'exactamente 10 no recorta');
      assert.ok(short10('abcdefghij '.repeat(12)).split(' ').every((x) => x === 'abcdefghij' || x === 'abcdefghij…'), 'no corta a media palabra');
      const d = shortDone(['a', 'b', 'c', 'd', 'e']);
      assert.strictEqual(d.text, 'a'); assert.strictEqual(d.more, 4); assert.strictEqual(d.full, 'a\nb\nc\nd\ne');
      assert.strictEqual(shortDone([]).more, 0);
      assert.ok(!fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8').includes('demoNote'), 'sin nota de demo');
    }
    // ---- 0.10.2: manual de la ayuda (mdToHtml): negritas partidas y diagrama mermaid
    {
      const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'ui-reports.js'), 'utf8');
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const mdToHtml = new Function('esc', src.slice(src.indexOf('function mdToHtml'), src.indexOf('const F_STATUS')) + ';return mdToHtml;')(esc);
      assert.strictEqual(mdToHtml('- uno **negrita\n  partida** fin\n- dos'), '<ul><li>uno <b>negrita partida</b> fin</li><li>dos</li></ul>', 'negrita en dos líneas');
      const mm = mdToHtml('```mermaid\nflowchart TD\n  A-->B\n```\nDespués');
      assert.ok(/Diagrama: ábrelo en el README/.test(mm) && !/flowchart|<pre>/.test(mm) && /Después/.test(mm), 'mermaid con nota amable');
      const full = mdToHtml(fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8'));
      assert.ok(!/\*\*/.test(full.replace(/<[^>]+>/g, '')), 'sin ** sueltos en el README');
      for (const t of ['ul', 'li', 'pre', 'table', 'b']) assert.strictEqual((full.match(new RegExp('<' + t + '[ >]', 'g')) || []).length, (full.match(new RegExp('</' + t + '>', 'g')) || []).length, 'balanceado ' + t);
    }

    // ---- 0.10.2: agente Ciberseguridad dentro del flujo
    {
      const DS = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-sec-'));
      const bs = 'http://127.0.0.1:4788';
      const launch = () => spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4788', OFFICE_DATA: DS, HOME: DS, USERPROFILE: DS, OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1', OFFICE_CLAUDE_DIR: path.join(DS, '.claude') }, stdio: 'ignore' });
      const KS = async (m, u, b) => (await fetch(bs + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json();
      const ready = async () => { for (let i = 0; i < 40; i++) { try { await fetch(bs + '/api/state'); return; } catch { await wait(100); } } };
      let srvS = launch();
      try {
        await ready();
        await KS('POST', '/api/setup', { mode: 'dev' });
        let st = await KS('GET', '/api/state');
        const secReg = st.registry.filter((r) => r.slug === 'ciberseguridad');
        assert.ok(secReg.length === 1 && (st.config.assignments.ciberseguridad === 'sec') && st.registry.filter((r) => r.kind === 'sub').length === 8, 'el equipo base trae a Ciberseguridad (8 agentes): ' + JSON.stringify([secReg.length, st.config.assignments, st.registry.length]));
        assert.ok(st.config.roles.some((r) => r.id === 'sec' && r.name === 'Ciberseguridad'), 'existe el puesto Ciberseguridad');
        // el Developer en Jefe termina → QA y Ciberseguridad reciben subtareas a la vez
        const feat = (await KS('POST', '/api/tasks', { agent: 'developer-en-jefe', title: 'Nuevo login' })).task;
        await KS('PATCH', '/api/tasks/' + feat.id, { status: 'done' });
        let all = (await KS('GET', '/api/state')).tasks;
        const ver = all.find((t) => t.kind === 'verify'), seg = all.find((t) => t.kind === 'security');
        assert.ok(ver && ver.key === 'qa-tester' && /^Probar:/.test(ver.title) && ver.parentId === feat.id, 'subtarea para QA');
        assert.ok(seg && seg.key === 'ciberseguridad' && /^Revisar seguridad:/.test(seg.title) && seg.parentId === feat.id && seg.rootId === feat.id && /OWASP/.test(seg.detail) && /no es una auditoría certificada/i.test(seg.detail), 'subtarea de seguridad en paralelo');
        // Ciberseguridad reporta con «categoria: seguridad»
        await KS('PATCH', '/api/tasks/' + seg.id, { status: 'doing' });
        const hs = (b) => KS('POST', '/api/hook', { session_id: 'sec1', cwd: '/proyectos/ciberseguridad', ...b });
        await hs({ hook_event_name: 'SessionStart' });
        await hs({ hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 3.0\ncategoria: seguridad\n- [alta] Librería con fallo conocido :: actualizar express\n- [baja] Log con correo :: quitar el dato\n```' });
        st = await KS('GET', '/api/state');
        assert.ok(st.workflow.findings.length === 2 && st.workflow.findings.every((f) => f.category === 'seguridad'), 'hallazgos de seguridad');
        assert.ok(st.tasks.some((t) => t.kind === 'coverage' && t.key === 'scrum-master') && st.tasks.some((t) => t.kind === 'contingency' && t.key === 'product-owner'), 'tareas para Scrum Master y PO');
        await KS('POST', '/api/reports/sync');
        const secFiles = fs.readdirSync(path.join(DS, 'ia-reports', 'seguridad'));
        assert.ok(secFiles.length === 1, 'reporte seguridad/*.md: ' + secFiles);
        const mdSec = fs.readFileSync(path.join(DS, 'ia-reports', 'seguridad', secFiles[0]), 'utf8');
        assert.ok(/Librería con fallo conocido/.test(mdSec) && /no es una auditoría de seguridad certificada/i.test(mdSec));
        assert.ok(!fs.existsSync(path.join(DS, 'ia-reports', 'qa', secFiles[0])), 'los de seguridad no van al reporte de QA');
        assert.ok(/seguridad\/3-0\.md|seguridad\//.test(fs.readFileSync(path.join(DS, 'ia-reports', 'README.md'), 'utf8')), 'el índice lista seguridad');
        // el PO no entrega plan → autoPlan; al corregir se pide re-prueba a Ciberseguridad Y a QA, y solo se cierra cuando ambas terminan
        const con = st.tasks.find((t) => t.kind === 'contingency');
        await KS('PATCH', '/api/tasks/' + con.id, { status: 'done' });
        for (const f of (await KS('GET', '/api/state')).tasks.filter((t) => t.fix && t.status !== 'done')) await KS('PATCH', '/api/tasks/' + f.id, { status: 'done' });
        const re = (await KS('GET', '/api/state')).tasks.filter((t) => t.retest);
        assert.deepStrictEqual(re.map((t) => t.key).sort(), ['ciberseguridad', 'qa-tester'], 're-prueba para Ciberseguridad y QA: ' + re.map((t) => t.key));
        await KS('PATCH', '/api/tasks/' + re[0].id, { status: 'done' });
        assert.notStrictEqual((await KS('GET', '/api/state')).workflow.conts[0].status, 'closed', 'no se cierra con una sola re-prueba');
        await KS('PATCH', '/api/tasks/' + re[1].id, { status: 'done' });
        assert.strictEqual((await KS('GET', '/api/state')).workflow.conts[0].status, 'closed', 'se cierra con ambas');
        // migración: un equipo base antiguo (sin Ciberseguridad) lo recibe una sola vez
        await wait(700); srvS.kill(); await wait(600);
        const rj = path.join(DS, 'registry.json'), sj = path.join(DS, 'settings.json'), cj = path.join(DS, 'config.json');
        const reg0 = JSON.parse(fs.readFileSync(rj, 'utf8')); fs.writeFileSync(rj, JSON.stringify(reg0.filter((r) => r.slug !== 'ciberseguridad')));
        const set0 = JSON.parse(fs.readFileSync(sj, 'utf8')); delete set0.secAdded; fs.writeFileSync(sj, JSON.stringify(set0));
        const cfg0 = JSON.parse(fs.readFileSync(cj, 'utf8')); cfg0.roles = cfg0.roles.filter((r) => r.id !== 'sec'); delete cfg0.assignments.ciberseguridad; fs.writeFileSync(cj, JSON.stringify(cfg0));
        fs.rmSync(path.join(DS, '.claude', 'agents', 'ciberseguridad.md'), { force: true });
        srvS = launch(); await ready();
        st = await KS('GET', '/api/state');
        assert.strictEqual(st.registry.filter((r) => r.slug === 'ciberseguridad').length, 1, 'la migración añade a Ciberseguridad');
        assert.ok(st.config.roles.some((r) => r.id === 'sec') && st.registry.filter((r) => r.kind === 'sub').length === 8);
        await wait(700); srvS.kill(); await wait(600); srvS = launch(); await ready();
        assert.strictEqual((await KS('GET', '/api/state')).registry.filter((r) => r.slug === 'ciberseguridad').length, 1, 'sin duplicar al reiniciar');
      } finally { srvS.kill(); fs.rmSync(DS, { recursive: true, force: true }); }
    }

};
