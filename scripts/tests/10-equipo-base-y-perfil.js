'use strict';
// Primer uso («crear desde cero»), equipo base, borrado de subagentes con su archivo, perfil del agente y agentes sin archivo.
// NO prueba: Flujos entre agentes.
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- primer uso: «crear desde cero» no crea ningún agente
    {
      const D5 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-scratch-'));
      const srv5 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4792', OFFICE_DATA: D5, HOME: D5, USERPROFILE: D5 }, stdio: 'ignore' });
      try {
        const b5 = 'http://127.0.0.1:4792';
        for (let i = 0; i < 30; i++) { try { await fetch(b5 + '/api/state'); break; } catch { await wait(100); } }
        assert.strictEqual((await (await fetch(b5 + '/api/state')).json()).settings.needsSetup, true);
        const sc = await (await fetch(b5 + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'scratch' }) })).json();
        assert.ok(sc.ok && sc.agents === 0, 'desde cero: sin agentes');
        const st5 = await (await fetch(b5 + '/api/state')).json();
        assert.strictEqual(st5.settings.needsSetup, false); assert.strictEqual(st5.registry.length, 0);
        assert.ok(!fs.existsSync(path.join(D5, '.claude', 'agents')) || !fs.readdirSync(path.join(D5, '.claude', 'agents')).length, 'no se crean archivos');
        // más tarde se puede agregar el equipo base
        const later = await (await fetch(b5 + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'dev' }) })).json();
        assert.strictEqual(later.agents, 8, 'después se puede agregar el equipo base');
      } finally { await stopSrv(srv5); fs.rmSync(D5, { recursive: true, force: true }); }
    }
    // ---- equipo base: se crea solo la primera vez
    {
      const D2 = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-seed-'));
      const srv2 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4797', OFFICE_DATA: D2, HOME: D2, USERPROFILE: D2 }, stdio: 'ignore' });
      try {
        let reg = null;
        for (let i = 0; i < 30 && !reg; i++) { try { reg = (await (await fetch('http://127.0.0.1:4797/api/registry')).json()).registry; } catch { await wait(100); } }
        // primer uso: no se crea nada solo; la persona elige
        assert.strictEqual(reg.length, 0, 'sin elegir no se crea ningún agente');
        assert.strictEqual((await (await fetch('http://127.0.0.1:4797/api/state')).json()).settings.needsSetup, true, 'se pregunta cómo empezar');
        assert.strictEqual((await fetch('http://127.0.0.1:4797/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'otra' }) })).status, 400);
        const sd = await (await fetch('http://127.0.0.1:4797/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'dev' }) })).json();
        assert.ok(sd.ok && sd.agents === 8, 'para programar: equipo base completo');
        assert.strictEqual((await (await fetch('http://127.0.0.1:4797/api/state')).json()).settings.needsSetup, false);
        reg = (await (await fetch('http://127.0.0.1:4797/api/registry')).json()).registry;
        const slugs = reg.map((r) => r.slug).sort();
        assert.deepStrictEqual(slugs, ['ciberseguridad', 'dev-fixer', 'developer-en-jefe', 'disenador-ux-ui', 'product-owner', 'qa-tester', 'reporter', 'scrum-master'], 'equipo base: ' + slugs);
        const tm = Object.fromEntries(reg.map((r) => [r.slug, r.team]));
        assert.deepStrictEqual(tm, { 'product-owner': 'general', 'scrum-master': 'rep', reporter: 'rep', 'dev-fixer': 'auto', 'developer-en-jefe': 'auto', 'disenador-ux-ui': 'auto', 'qa-tester': 'qa', ciberseguridad: 'qa' }, 'cada agente base va a su equipo: ' + JSON.stringify(tm));
        const sn = await (await fetch('http://127.0.0.1:4797/api/state')).json();
        assert.strictEqual(sn.agents.find((a) => a.name === 'QA Tester').team, 'qa'); assert.strictEqual(sn.agents.find((a) => a.name === 'Scrum Master').team, 'rep');
        const auto = fs.readdirSync(path.join(D2, '.claude', 'agents')).sort();
        assert.strictEqual(auto.length, 8, 'el equipo base se crea solo en Claude Code: ' + auto);
        const ex = await (await fetch('http://127.0.0.1:4797/api/registry/export-all', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
        assert.strictEqual(ex.created.length, 8, 'se crean los 8 archivos en Claude Code');
        assert.ok(String(ex.dir).startsWith('~') && !ex.dir.includes(D2), 'export-all (Claude) devuelve la carpeta con ~: ' + ex.dir);
        const qaFile = fs.readFileSync(path.join(D2, '.claude', 'agents', 'qa-tester.md'), 'utf8');
        assert.ok(/agent-office-findings/.test(qaFile), 'el subagente QA lleva el formato de hallazgos');
      } finally { await stopSrv(srv2); fs.rmSync(D2, { recursive: true, force: true }); }
    }


    // ---- borrar un subagente puede borrar también su archivo (solo si lo creó Agent Office)
    {
      const e1 = (await J('POST', '/api/registry', { name: 'Borrable Uno', kind: 'sub', role: 'dev' })).body.entry;
      await J('POST', '/api/registry/' + e1.id + '/export', {});
      const f1 = path.join(DATA, '.claude', 'agents', 'borrable-uno.md'); assert.ok(fs.existsSync(f1));
      const d1 = await J('DELETE', '/api/registry/' + e1.id + '?file=1'); assert.strictEqual(d1.body.file, 'borrado'); assert.ok(!fs.existsSync(f1), 'el archivo se borró');
      const e2 = (await J('POST', '/api/registry', { name: 'Ajeno Dos', kind: 'sub', role: 'dev' })).body.entry;
      const f2 = path.join(DATA, '.claude', 'agents', 'ajeno-dos.md'); fs.mkdirSync(path.dirname(f2), { recursive: true }); fs.writeFileSync(f2, '---\nname: ajeno-dos\n---\nmío');
      const d2 = await J('DELETE', '/api/registry/' + e2.id + '?file=1'); assert.strictEqual(d2.body.file, 'ajeno'); assert.ok(fs.existsSync(f2), 'un archivo ajeno no se toca');
      const e3 = (await J('POST', '/api/registry', { name: 'Sin Archivo', kind: 'sub', role: 'dev' })).body.entry;
      assert.strictEqual((await J('DELETE', '/api/registry/' + e3.id)).body.file, 'no-pedido');
    }


    // ---- perfil del agente: actividades y frases editables, y van al archivo de Claude Code
    {
      const e = (await J('POST', '/api/registry', { name: 'Perfil Uno', kind: 'sub', role: 'qa' })).body.entry;
      const up = await J('PATCH', '/api/registry/' + e.id, { instructions: 'Pruebas el login.', duties: ['Probar con usuario sin permisos', '  ', 'Reportar todo hallazgo'], commands: ['Usa el subagente perfil-uno para probar'] });
      assert.deepStrictEqual(up.body.entry.duties, ['Probar con usuario sin permisos', 'Reportar todo hallazgo'], 'se limpian los vacíos');
      await J('POST', '/api/registry/' + e.id + '/export', {});
      const txt = fs.readFileSync(path.join(DATA, '.claude', 'agents', 'perfil-uno.md'), 'utf8');
      assert.ok(/Tus actividades:/.test(txt) && /Reportar todo hallazgo/.test(txt) && /Usa el subagente perfil-uno/.test(txt), 'el archivo lleva actividades y frases');
      await J('PATCH', '/api/registry/' + e.id, { duties: ['Solo una'] });
      assert.deepStrictEqual((await J('GET', '/api/registry')).body.registry.find((x) => x.id === e.id).duties, ['Solo una'], 'se puede borrar y editar');
    }


    // ---- subagente registrado sin archivo en Claude Code: no se usa un agente genérico, asume el puesto con su perfil
    {
      const e = (await J('POST', '/api/registry', { name: 'Tester Nuevo', kind: 'sub', role: 'scrum', instructions: 'Cubres los casos borde del registro.', duties: ['Probar el formulario sin datos'] })).body.entry;
      assert.strictEqual((await state()).registry.find((x) => x.id === e.id).inClaude, false, 'se avisa que falta su archivo');
      await hook({ session_id: 's12', cwd: '/proyectos/sinarchivo', hook_event_name: 'SessionStart' });
      const ag = (await state()).agents.find((x) => x.cwd === '/proyectos/sinarchivo');
      await J('POST', '/api/tasks', { agent: 'reg:' + e.id, title: 'Probar el registro' });
      const up = await hook({ session_id: 's12', cwd: '/proyectos/sinarchivo', hook_event_name: 'UserPromptSubmit', prompt: 'sigue' });
      const c = up.body.context || '';
      assert.ok(/NO existe en Claude Code/.test(c) && /Asume tú el puesto de Scrum Master/.test(c) && /casos borde/.test(c) && /sin puesto/.test(c), 'instruye a asumir el puesto: ' + c);
      await J('POST', '/api/registry/' + e.id + '/export', {});
      assert.strictEqual((await state()).registry.find((x) => x.id === e.id).inClaude, true, 'tras crearlo ya existe');
      void ag;
      // mismo puesto (QA): si otro subagente de QA sí existe, se sugiere delegar a ese
      const e2 = (await J('POST', '/api/registry', { name: 'Tester Faltante', kind: 'sub', role: 'qa' })).body.entry;
      await J('POST', '/api/tasks', { agent: 'reg:' + e2.id, title: 'Probar el login faltante' });
      const up2 = await hook({ session_id: 's12', cwd: '/proyectos/sinarchivo', hook_event_name: 'UserPromptSubmit', prompt: 'sigue' });
      assert.ok(/mismo puesto y sí existe: delega la tarea a subagent_type "/.test(up2.body.context || ''), 'reasigna al mismo puesto que sí existe: ' + up2.body.context);
    }
};
