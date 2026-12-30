'use strict';
// Contexto del proyecto en el CLAUDE.md (marcas, respaldo, enlaces, límites).
// NO prueba: Compactar ni «Hecho recientemente» (ver 19).
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- 0.10.2: contexto del proyecto en CLAUDE.md
    {
      const D9 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-ctx-'));
      const PROJ = path.join(D9, 'proyecto'); fs.mkdirSync(PROJ);
      const OUT = path.join(D9, 'fuera'); fs.mkdirSync(OUT);
      const b9 = 'http://127.0.0.1:4795';
      // puede existir un respaldo previo en el repo (lo crea la app al usarla): solo importa que no se cree ni cambie
      const BAK_REPO = path.join(__dirname, '..', 'CLAUDE.md.bak-agent-office');
      const fecha = () => (fs.existsSync(BAK_REPO) ? fs.statSync(BAK_REPO).mtimeMs : null);
      const fechaAntes = fecha();
      const srv9 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4795', OFFICE_DATA: path.join(D9, 'data'), HOME: D9, USERPROFILE: D9, OFFICE_NO_SEED: '1', OFFICE_CTX_DELAY_MS: '300', OFFICE_REPORT_DELAY_MS: '100', OFFICE_NO_CHAT_TASKS: '1' }, stdio: 'ignore' });
      const K9 = async (m, u, b) => { const r = await fetch(b9 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, ...(await r.json()) }; };
      const web9 = (b) => fetch(b9 + '/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: b9 }, body: JSON.stringify(b) }); // como desde la página: source 'user'
      const rd = (f) => fs.readFileSync(f, 'utf8');
      const CMD = path.join(PROJ, 'CLAUDE.md'), BAK = path.join(PROJ, 'CLAUDE.md.bak-agent-office');
      const S0 = '<!-- agent-office:inicio -->', E0 = '<!-- agent-office:fin -->';
      const hk9 = (b) => fetch(b9 + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'c1', cwd: PROJ, ...b }) });
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b9 + '/api/state'); break; } catch { await wait(100); } }
        // sin proyecto conocido: aviso, no se cae
        let r = await K9('PUT', '/api/context', { what: 'Una tienda' });
        assert.ok(r.status === 500 && /proyecto/.test(r.error), 'sin carpeta de proyecto avisa: ' + r.error);
        assert.strictEqual((await K9('PUT', '/api/context', {})).status, 400, 'sin respuestas no guarda');
        assert.strictEqual((await K9('GET', '/api/state')).settings.ctxSaved, false, 'sin saber de qué carpeta es, no se guarda');
        await hk9({ hook_event_name: 'UserPromptSubmit', prompt: 'hola' }); // fija la carpeta del proyecto (cwd temporal)
        // (a) el archivo no existe → se crea
        r = await K9('PUT', '/api/context', { what: 'Una tienda de zapatos', who: 'Gente con celular', tech: 'Node', rules: 'No tocar pagos' });
        assert.ok(r.ok && r.wrote, 'crea el archivo: ' + JSON.stringify(r));
        let t = rd(CMD);
        assert.ok(t.startsWith(S0) && t.includes(E0) && /Una tienda de zapatos/.test(t) && /No tocar pagos/.test(t));
        assert.ok(!fs.existsSync(BAK), 'si no existía no hay respaldo');
        // idempotente: mismo contenido, no reescribe
        const m1 = fs.statSync(CMD).mtimeMs; await wait(30);
        r = await K9('PUT', '/api/context', { what: 'Una tienda de zapatos', who: 'Gente con celular', tech: 'Node', rules: 'No tocar pagos' });
        assert.ok(r.ok && !r.wrote && fs.statSync(CMD).mtimeMs === m1 && rd(CMD) === t, 'idempotente');
        // (b) archivo con texto manual y sin marcadores → se añade al final, respaldo único
        const manual = '# Mi proyecto\n\nReglas mías: usar tabs.\n';
        fs.writeFileSync(CMD, manual);
        r = await K9('PUT', '/api/context', { what: 'Versión 2' });
        t = rd(CMD);
        assert.ok(r.ok && t.startsWith(manual) && t.includes(S0) && /Versión 2/.test(t), 'anexa al final conservando el texto manual');
        assert.ok(!fs.existsSync(BAK), 'el archivo ya se había creado por Agent Office: backup ya consumido o no aplicable');
      } finally { /* continúa */ }
      try {
        // proyecto nuevo con archivo previo del usuario para probar el respaldo único
        fs.rmSync(CMD); fs.writeFileSync(CMD, '# Antes\nTexto del usuario\n');
        const PROJ2 = path.join(D9, 'proyecto2'); fs.mkdirSync(PROJ2);
        const hk2 = (b) => fetch(b9 + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'c2', cwd: PROJ2, ...b }) });
        fs.writeFileSync(path.join(PROJ2, 'CLAUDE.md'), '# Antes\nTexto del usuario\n');
        await hk2({ hook_event_name: 'UserPromptSubmit', prompt: 'otro proyecto' });
        const C2 = path.join(PROJ2, 'CLAUDE.md'), B2 = path.join(PROJ2, 'CLAUDE.md.bak-agent-office');
        let r = await K9('PUT', '/api/context', { what: 'Primera' });
        assert.ok(r.ok && fs.existsSync(B2) && rd(B2) === '# Antes\nTexto del usuario\n', 'respaldo con el original');
        const mark = rd(C2);
        fs.writeFileSync(C2, rd(C2).replace('# Antes', '# Editado a mano'));
        r = await K9('PUT', '/api/context', { what: 'Segunda' });
        assert.ok(r.ok && rd(B2) === '# Antes\nTexto del usuario\n', 'el respaldo no se vuelve a escribir');
        let t = rd(C2);
        assert.ok(t.startsWith('# Editado a mano\nTexto del usuario\n') && /Segunda/.test(t) && !/Primera/.test(t), 'reemplaza solo el bloque y conserva lo manual');
        assert.strictEqual(t.split(S0).length, 2, 'un solo bloque');
        // texto escrito DESPUÉS del bloque también se conserva
        fs.writeFileSync(C2, rd(C2) + '\n## Notas al final\nNo borrar.\n');
        await K9('PUT', '/api/context', { what: 'Tercera' });
        t = rd(C2); assert.ok(/## Notas al final\nNo borrar\./.test(t) && /Tercera/.test(t) && t.split(S0).length === 2);
        // marcador borrado a mano: se anexa un bloque completo sin duplicar y sin comerse el texto manual
        fs.writeFileSync(C2, rd(C2).replace(E0, ''));
        await K9('PUT', '/api/context', { what: 'Cuarta' });
        t = rd(C2); assert.ok(t.includes('Texto del usuario') && t.includes('Notas al final') && /Cuarta/.test(t) && t.trimEnd().endsWith(E0), 'anexa al final');
        await K9('PUT', '/api/context', { what: 'Quinta' });
        const t5 = rd(C2); assert.ok(t5.includes('Notas al final') && t5.includes('Texto del usuario') && /Quinta/.test(t5) && !/Cuarta/.test(t5.slice(t5.lastIndexOf(S0))), 'la siguiente vez reemplaza el bloque nuevo, sin acumular');
        assert.ok(t5.split(E0).length === 2, 'un solo marcador de fin');
        // sin archivos temporales sueltos
        assert.ok(!fs.readdirSync(PROJ2).some((n) => /\.tmp$/.test(n)), 'sin temporales');
        // (e) decisiones y tareas abiertas, con tope de tamaño
        await web9({ agent: 'proyecto2', title: 'Probar el carrito de compras' });
        for (let i = 0; i < 60; i++) await web9({ agent: 'proyecto2', title: 'Tarea larga número ' + i + ' ' + 'x'.repeat(80) });
        await hk2({ hook_event_name: 'UserPromptSubmit', prompt: 'ok' }); // al entregarse quedan en este proyecto
        await K9('PUT', '/api/context', { what: 'A'.repeat(400), who: 'B'.repeat(400), tech: 'C'.repeat(400), rules: 'D'.repeat(400) });
        await wait(900); // el temporizador único actualiza solo
        t = rd(C2);
        const blk = t.slice(t.lastIndexOf(S0), t.lastIndexOf(E0) + E0.length);
        assert.ok(/### Tareas abiertas/.test(blk) && Buffer.byteLength(blk) <= 3072, 'tareas abiertas con tope de 3 KB: ' + Buffer.byteLength(blk));
        // (d) interruptor: apagado, no se actualiza solo
        assert.strictEqual((await K9('GET', '/api/state')).settings.ctxAuto, true);
        await K9('PUT', '/api/context/auto', { auto: false });
        const before = rd(C2);
        await K9('POST', '/api/tasks', { agent: 'qa-x', title: 'Tarea nueva con auto apagado' }); await wait(900);
        assert.strictEqual(rd(C2), before, 'apagado no escribe solo');
        await K9('PUT', '/api/context/auto', { auto: true }); await wait(900);
        assert.ok(/Tarea nueva con auto apagado/.test(rd(C2)) || /Tarea larga/.test(rd(C2)), 'encendido vuelve a actualizar');
      } finally { /* continúa */ }
      try {
        // enlace simbólico que sale de la carpeta: bloqueado, el archivo de fuera queda intacto
        const PROJ3 = path.join(D9, 'proyecto3'); fs.mkdirSync(PROJ3);
        fs.writeFileSync(path.join(OUT, 'secreto.md'), 'NO TOCAR');
        fs.symlinkSync(path.join(OUT, 'secreto.md'), path.join(PROJ3, 'CLAUDE.md'));
        await fetch(b9 + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'c3', cwd: PROJ3, hook_event_name: 'UserPromptSubmit', prompt: 'enlace' }) });
        const r = await K9('PUT', '/api/context', { what: 'Intento' });
        assert.ok(r.status === 500 && /enlace/.test(r.error), 'enlace bloqueado: ' + r.error);
        assert.strictEqual(rd(path.join(OUT, 'secreto.md')), 'NO TOCAR', 'el archivo de fuera no cambia');
        assert.ok(!fs.existsSync(path.join(PROJ3, 'CLAUDE.md.bak-agent-office')), 'sin respaldo si se bloquea');
        // carpeta que ya no existe: aviso, servidor vivo
        const PROJ4 = path.join(D9, 'proyecto4'); fs.mkdirSync(PROJ4);
        await fetch(b9 + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'c4', cwd: PROJ4, hook_event_name: 'UserPromptSubmit', prompt: 'borrada' }) });
        fs.rmSync(PROJ4, { recursive: true });
        const r4 = await K9('PUT', '/api/context', { what: 'Intento' });
        assert.ok(r4.status === 500 && /ya no existe/.test(r4.error), 'carpeta inexistente: ' + r4.error);
        // marcas dentro de un título de tarea: el bloque sigue con 1 solo par y el texto manual intacto
        const PROJ5 = path.join(D9, 'proyecto5'); fs.mkdirSync(PROJ5);
        fs.writeFileSync(path.join(PROJ5, 'CLAUDE.md'), '# Mis notas\nNo tocar.\n');
        await fetch(b9 + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'c5', cwd: PROJ5, hook_event_name: 'UserPromptSubmit', prompt: 'marcas' }) });
        await web9({ agent: 'proyecto5', title: 'Hacer ' + S0 + ' raro ' + E0 + ' y <!-- agent-office:<!-- agent-office:x-->inicio --> listo' });
        await fetch(b9 + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'c5', cwd: PROJ5, hook_event_name: 'UserPromptSubmit', prompt: 'ok' }) });
        await K9('PUT', '/api/context', { what: 'Con marcas ' + S0 + E0 });
        const r5 = await K9('PUT', '/api/context', { what: 'Con marcas ' + S0 + E0 });
        const t6 = rd(path.join(PROJ5, 'CLAUDE.md'));
        assert.ok(r5.ok && t6.split(S0).length === 2 && t6.split(E0).length === 2 && t6.startsWith('# Mis notas\nNo tocar.\n') && /Hacer/.test(t6), 'un solo par de marcas y texto manual intacto');
        // CLAUDE.md es una carpeta: aviso claro en español, sin códigos, y la ruta es la del destino actual
        const PROJ6 = path.join(D9, 'proyecto6'); fs.mkdirSync(path.join(PROJ6, 'CLAUDE.md'), { recursive: true });
        await fetch(b9 + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'c6', cwd: PROJ6, hook_event_name: 'UserPromptSubmit', prompt: 'carpeta' }) });
        const r6 = await K9('PUT', '/api/context', { what: 'Intento' });
        assert.ok(r6.status === 500 && /Hay una carpeta llamada CLAUDE\.md/.test(r6.error) && !/EISDIR|illegal/.test(r6.error), 'carpeta: ' + r6.error);
        const g6 = await (await fetch(b9 + '/api/context')).json();
        assert.ok(g6.info.error && g6.info.path === path.join(PROJ6, 'CLAUDE.md') && g6.file === g6.info.path, 'la ruta del error es la actual: ' + g6.info.path);
        assert.strictEqual((await fetch(b9 + '/api/state')).status, 200);
        assert.strictEqual(fecha(), fechaAntes, 'nunca se escribe en el repo real');
      } finally { await stopSrv(srv9); fs.rmSync(D9, { recursive: true, force: true }); }
    }

};
