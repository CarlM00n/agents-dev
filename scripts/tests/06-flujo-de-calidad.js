'use strict';
// Flujo de calidad QA -> Scrum Master + PO -> dev-fixer -> Reporter y decisiones humanas (aceptar/devolver/rechazar).
// NO prueba: Ciberseguridad ni Developer en Jefe (ver 11 y 14).
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- flujo de calidad: QA → Scrum Master + PO → dev-fixer → QA → Reporter
    {
      for (const [name, role] of [['Scrum Master', 'scrum'], ['Product Owner', 'po'], ['dev-fixer', 'dev'], ['Reporter', 'writer']]) await J('POST', '/api/registry', { name, kind: 'sub', role });
      await hook({ session_id: 's9', cwd: '/proyectos/qa-flow', hook_event_name: 'SessionStart' });
      const qa = (await state()).agents.find((x) => x.cwd === '/proyectos/qa-flow');
      await J('POST', '/api/tasks', { agent: qa.id, title: 'Probar el registro' });
      const d1 = await hook({ session_id: 's9', cwd: '/proyectos/qa-flow', hook_event_name: 'UserPromptSubmit', prompt: 'ok' });
      assert.ok(/agent-office-findings/.test(JSON.stringify(d1.body) + d1.text), 'QA recibe su protocolo de hallazgos');
      await hook({ session_id: 's9', cwd: '/proyectos/qa-flow', hook_event_name: 'Stop', last_assistant_message: 'Probé el registro.\n```agent-office-findings\nversion: 1.2\n- [baja] Texto cortado en móvil :: el botón no se ve completo\n- [media] Falta validar el correo :: acepta correos sin arroba\n```' });
      let st = await state();
      const qaTask = st.tasks.find((x) => x.title === 'Probar el registro');
      assert.strictEqual(qaTask.status, 'done', 'la tarea de QA queda en Hecho, no en revisión');
      const sm = st.tasks.find((x) => x.kind === 'coverage'), po = st.tasks.find((x) => x.kind === 'contingency');
      assert.ok(sm && sm.key === 'scrum-master' && po && po.key === 'po-principal', 'se avisa al Scrum Master y al PO por defecto: ' + JSON.stringify([sm && sm.key, po && po.key, st.registry.map((r) => [r.slug || r.name, r.role])]));
      assert.strictEqual(st.workflow.findings.length, 2);
      // el PO arma el plan de contingencia y asigna al dev-fixer
      const contId = st.workflow.conts[0].id;
      await J('PATCH', '/api/tasks/' + po.id, { status: 'doing' });
      await hook({ session_id: 's9', cwd: '/proyectos/qa-flow', hook_event_name: 'SubagentStop', agent_id: 'poA', agent_type: 'product-owner', last_assistant_message: 'Plan listo.\n```agent-office-plan\ncontingencia: ' + contId + '\n- [dev-fixer] Corregir el texto cortado en móvil\n- [dev-fixer] Validar el correo en el registro\n```' });
      st = await state();
      const fixes = st.tasks.filter((x) => x.fix);
      assert.strictEqual(fixes.length, 2, 'se crean las tareas del dev-fixer'); assert.ok(fixes.every((x) => x.key === 'dev-fixer'));
      for (const f of fixes) await J('PATCH', '/api/tasks/' + f.id, { status: 'done' });
      st = await state();
      const retest = st.tasks.find((x) => x.retest);
      assert.ok(retest && retest.key.toLowerCase() === qa.name.toLowerCase(), 'QA vuelve a probar');
      await J('PATCH', '/api/tasks/' + retest.id, { status: 'done' });
      st = await state();
      assert.ok(st.workflow.findings.every((f) => f.status === 'closed'), 'hallazgos cerrados tras la re-prueba');
      assert.ok(st.tasks.some((x) => x.kind === 'docs' && x.key === 'reporter'), 'el Reporter actualiza ROADMAP y README');
      // reporte de cobertura del Scrum Master
      await hook({ session_id: 's9', cwd: '/proyectos/qa-flow', hook_event_name: 'SubagentStop', agent_id: 'smA', agent_type: 'scrum-master', last_assistant_message: 'Listo.\n```agent-office-coverage\nversion: 1.2\navances: Registro probado\nbugs: 2 corregidos\nhallazgos: 2 (baja, media)\nsiguiente: probar pagos\n```' });
      st = await state();
      assert.strictEqual(st.workflow.reports[0].version, '1.2'); assert.strictEqual(st.workflow.reports[0].bugs, '2 corregidos');
      // reportes como archivos .md por área (ia-reports/<área>/)
      const rs = (await J('POST', '/api/reports/sync', {})).body;
      assert.ok(rs.ok && /ia-reports$/.test(rs.dir), 'carpeta ia-reports: ' + JSON.stringify(rs));
      const qaMd = fs.readFileSync(path.join(rs.dir, 'qa', '1-2.md'), 'utf8');
      assert.ok(/# Hallazgos de QA · 1\.2/.test(qaMd) && /Texto cortado en móvil/.test(qaMd) && /Falta validar el correo/.test(qaMd), 'reporte QA en markdown: ' + qaMd);
      const covMd = fs.readFileSync(path.join(rs.dir, 'cobertura', '1-2.md'), 'utf8');
      assert.ok(/## Bugs\n2 corregidos/.test(covMd) && /probar pagos/.test(covMd), 'reporte de cobertura en markdown');
      const idxMd = fs.readFileSync(path.join(rs.dir, 'README.md'), 'utf8');
      assert.ok(/\(qa\/1-2\.md\)/.test(idxMd) && /\(cobertura\/1-2\.md\)/.test(idxMd), 'índice con enlaces');
      // la pestaña Reportes lista y lee los archivos; no deja salir de la carpeta
      const lf = (await J('GET', '/api/reports/files')).body;
      assert.ok(lf.files.some((f) => f.rel === 'qa/1-2.md' && /Hallazgos de QA/.test(f.title)) && lf.files.some((f) => f.area === 'cobertura'), 'lista de archivos: ' + JSON.stringify(lf.files));
      const rf = await fetch('http://127.0.0.1:' + PORT + '/api/reports/file?path=' + encodeURIComponent('qa/1-2.md'));
      assert.ok(rf.status === 200 && /Falta validar el correo/.test(await rf.text()), 'se puede leer un reporte');
      for (const bad of ['../selftest.js', '../../etc/passwd', 'qa/../../x.md', 'qa/1-2.txt']) assert.strictEqual((await fetch('http://127.0.0.1:' + PORT + '/api/reports/file?path=' + encodeURIComponent(bad))).status, 400, 'ruta bloqueada: ' + bad);
      // si el proyecto es un repositorio git, ia-reports/ entra solo al .gitignore (una vez)
      const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-git-')); fs.mkdirSync(path.join(proj, '.git')); fs.writeFileSync(path.join(proj, '.gitignore'), 'node_modules/');
      await hook({ session_id: 's9g', cwd: proj, hook_event_name: 'UserPromptSubmit', prompt: 'hola' });
      await hook({ session_id: 's9g', cwd: proj, hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 1.3\n- [baja] Falta el icono del proyecto nuevo\n```' });
      await J('POST', '/api/reports/sync', {}); await J('POST', '/api/reports/sync', {});
      const gi = fs.readFileSync(path.join(proj, '.gitignore'), 'utf8');
      assert.ok(/node_modules\/\n/.test(gi) && gi.split('ia-reports/').length === 2, '.gitignore con ia-reports una sola vez: ' + gi);
      assert.ok(/icono del proyecto nuevo/.test(fs.readFileSync(path.join(proj, 'ia-reports', 'qa', '1-3.md'), 'utf8')), 'reportes dentro del proyecto');
      assert.ok(!fs.existsSync(path.join(proj, 'ia-reports', 'qa', '1-2.md')), 'los hallazgos de otra carpeta no se escriben en este proyecto');
      await hook({ session_id: 's9g', cwd: '/proyectos/qa-flow', hook_event_name: 'UserPromptSubmit', prompt: 'vuelvo' });
      fs.rmSync(proj, { recursive: true, force: true });
    }
    // ---- decisiones humanas (aceptar / devolver / rechazar)
    {
      await hook({ session_id: 's10', cwd: '/proyectos/dec10', hook_event_name: 'SessionStart' });
      await hook({ session_id: 's10', cwd: '/proyectos/dec10', hook_event_name: 'Stop', last_assistant_message: '```agent-office-decision\n- [Borrar la base de pruebas] hay datos que podrían servir\n- [Publicar la versión 1.2] requiere tu visto bueno\n```' });
      let st = await state();
      const decs = st.tasks.filter((x) => x.kind === 'decision');
      assert.strictEqual(decs.length, 2); assert.ok(decs.every((x) => x.status === 'review' && x.decision.status === 'pending'));
      assert.strictEqual((await J('POST', '/api/tasks/' + decs[0].id + '/decision', { action: 'accept' })).status, 200);
      assert.strictEqual((await J('POST', '/api/tasks/' + decs[1].id + '/decision', { action: 'return', note: 'espera al viernes' })).status, 200);
      st = await state();
      assert.strictEqual(st.tasks.find((x) => x.id === decs[0].id).outcome, 'accepted');
      const back = st.tasks.find((x) => x.id === decs[1].id); assert.strictEqual(back.status, 'todo'); assert.strictEqual(back.note, 'espera al viernes');
      // devolver: "rehacer desde cero" pidiendo contexto al PO; el agente recibe la instrucción completa
      assert.strictEqual(back.returnMode, 'fix', 'por defecto revisa y corrige');
      await J('POST', '/api/tasks/' + back.id + '/decision', { action: 'return', note: 'falta el caso sin permisos', mode: 'redo', askWho: 'po' });
      const rd = (await state()).tasks.find((x) => x.id === back.id);
      assert.strictEqual(rd.returnMode, 'redo'); assert.strictEqual(rd.askWho, 'po'); assert.strictEqual(rd.returns, 2);
      const up = await hook({ session_id: 's10', cwd: '/proyectos/dec10', hook_event_name: 'UserPromptSubmit', prompt: 'sigue' });
      const ctxt = up.body.context || '';
      assert.ok(/EMPIEZA DE CERO/.test(ctxt) && /Product Owner/.test(ctxt) && /falta el caso sin permisos/.test(ctxt), 'el agente recibe cómo retomar: ' + ctxt);
      // tarea marcada por la persona como "requiere mi decisión": al terminar el agente queda esperando
      await J('POST', '/api/tasks', { agent: (st.agents.find((x) => x.cwd === '/proyectos/dec10')).id, title: 'Cambiar el proveedor de pagos', needsDecision: true });
      await hook({ session_id: 's10', cwd: '/proyectos/dec10', hook_event_name: 'UserPromptSubmit', prompt: 'ok' });
      await hook({ session_id: 's10', cwd: '/proyectos/dec10', hook_event_name: 'Stop', last_assistant_message: 'Analicé las opciones.' });
      st = await state();
      const need = st.tasks.find((x) => x.title === 'Cambiar el proveedor de pagos');
      assert.strictEqual(need.status, 'review', 'espera tu decisión'); assert.strictEqual(need.decision.status, 'pending');
      await J('POST', '/api/tasks/' + need.id + '/decision', { action: 'reject' });
      st = await state();
      assert.strictEqual(st.tasks.find((x) => x.id === need.id).outcome, 'rejected');
      const rb = st.tasks.find((x) => x.kind === 'rollback' && x.rollbackOf === need.id);
      assert.ok(rb && rb.status === 'todo' && /RECHAZÓ/.test(rb.detail), 'el rechazo crea una tarea de marcha atrás');
      assert.ok(!st.tasks.some((x) => x.kind === 'retest' && x.rollbackOf === need.id), 'QA aún no verifica hasta que se deshaga');
      await J('PATCH', '/api/tasks/' + rb.id, { status: 'done' });
      st = await state();
      const vq = st.tasks.find((x) => x.kind === 'retest' && x.rollbackOf === need.id);
      assert.ok(vq && vq.status === 'todo' && /funcione/.test(vq.title), 'al deshacer, QA verifica que todo funcione');
      // rechazar SIN deshacer (casilla apagada) o sin trabajo previo no crea marcha atrás
      await J('POST', '/api/tasks', { agent: (st.agents.find((x) => x.cwd === '/proyectos/dec10')).id, title: 'Otra decisión', needsDecision: true });
      const o2 = (await state()).tasks.find((x) => x.title === 'Otra decisión');
      await J('POST', '/api/tasks/' + o2.id + '/decision', { action: 'reject' });
      assert.ok(!(await state()).tasks.some((x) => x.rollbackOf === o2.id), 'sin cambios previos no hay marcha atrás');
    }
};
