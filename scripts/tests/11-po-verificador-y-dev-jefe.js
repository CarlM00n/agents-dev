'use strict';
// PO verificador de puestos, autoPlan sin plan, escenarios del squad, «sin puesto» manual y Developer en Jefe.
// NO prueba: Ciberseguridad ni UX (ver 14 y 18).
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- el PO como verificador: tareas sin dueño o con dueño inexistente van al puesto que corresponde
    {
      const qaE = (await J('POST', '/api/registry', { name: 'QA Ruta', kind: 'sub', role: 'qa' })).body.entry;
      const leadE = (await J('POST', '/api/registry', { name: 'Lead Ruta', kind: 'sub', role: 'lead' })).body.entry;
      const rt = async (o) => (await J('POST', '/api/tasks', o)).body.task;
      const a1 = await rt({ title: 'Probar el flujo de recuperar contraseña' });
      assert.ok(a1.routeNote && /QA/.test(a1.routeNote), 'sin dueño y de pruebas → QA: ' + JSON.stringify(a1));
      assert.strictEqual(roleOf((await state()), a1.key), 'qa');
      const a2 = await rt({ title: 'Cubrir casos borde del formulario', key: 'qa-que-no-existe' });
      assert.ok(a2.routeNote && /no existe/.test(a2.routeNote) && a2.from === 'qa-que-no-existe', 'dueño inexistente → se reasigna');
      const a3 = await rt({ title: 'Agregar login con Google' });
      assert.ok(/Developer en Jefe/.test(a3.routeNote), 'funcionalidad → Developer en Jefe');
      const a4 = await rt({ title: 'Algo ambiguo sin pistas' });
      assert.ok(!a4.routeNote && !a4.key, 'sin pistas se deja sin asignar');
      await J('PUT', '/api/settings', { autoRoute: false });
      const a5 = await rt({ title: 'Probar otra cosa más' });
      assert.ok(!a5.routeNote && !a5.key, 'con el interruptor apagado no se asigna');
      await J('PUT', '/api/settings', { autoRoute: true });
      void qaE; void leadE;
    }
    // ---- el PO termina sin entregar el plan (corrigió él): se arman las correcciones para el dev-fixer y el flujo sigue
    {
      const dev = (await J('POST', '/api/registry', { name: 'Fixer Auto', kind: 'sub', role: 'dev' })).body.entry;
      await hook({ session_id: 's13', cwd: '/proyectos/qa-auto13', hook_event_name: 'SessionStart' });
      await hook({ session_id: 's13', cwd: '/proyectos/qa-auto13', hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 7.7\n- [baja] Botón sin foco :: no se ve el foco\n- [media] Mensaje confuso :: error poco claro\n```' });
      let st = await state();
      const ct = st.tasks.find((x) => x.kind === 'contingency' && x.version === '7.7');
      assert.ok(ct && /NO corrijas nada tú/.test(ct.detail), 'el PO recibe la orden de solo planificar');
      await J('PATCH', '/api/tasks/' + ct.id, { status: 'done' }); // el PO terminó sin plan
      st = await state();
      const fx = st.tasks.filter((x) => x.fix && x.version === '7.7');
      assert.strictEqual(fx.length, 2, 'una corrección por hallazgo');
      assert.ok(fx.every((x) => x.autoPlanned && x.key && roleOf(st, x.key) === 'dev'), 'asignadas al puesto de desarrollo: ' + JSON.stringify(fx.map((x) => x.key)));
      for (const x of fx) await J('PATCH', '/api/tasks/' + x.id, { status: 'done' });
      st = await state();
      assert.ok(st.tasks.some((x) => x.kind === 'retest' && x.version === '7.7'), 'al terminar las correcciones, QA vuelve a probar');
      void dev;
    }
    // ---- el PO consulta al squad y deja los escenarios considerados en su plan
    {
      await hook({ session_id: 's14', cwd: '/proyectos/qa-cons14', hook_event_name: 'SessionStart' });
      await hook({ session_id: 's14', cwd: '/proyectos/qa-cons14', hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 8.8\n- [alta] Falla el logout :: no cierra sesión\n```' });
      let st = await state();
      const cont = st.workflow.conts.find((c) => c.version === '8.8');
      const up = await hook({ session_id: 's21', cwd: '/proyectos/proyecto-x', hook_event_name: 'UserPromptSubmit', prompt: 'sigue' });
      const ctx = up.body.context || '';
      assert.ok(/ANTES de planificar, consulta al squad/.test(ctx) && /qué más podría fallar/.test(ctx) && /escenarios/.test(ctx) && /SOLO PLANIFICAR/.test(ctx), 'el PO recibe el detalle y la orden de consultar al squad: ' + ctx.slice(0, 400));
      await hook({ session_id: 's14', cwd: '/proyectos/qa-cons14', hook_event_name: 'Stop', last_assistant_message: '```agent-office-plan\ncontingencia: ' + cont.id + '\nescenarios: el logout puede dejar el token activo; probar con dos pestañas\n- [Fixer Auto] Corregir el cierre de sesión\n```' });
      st = await state();
      const c2 = st.workflow.conts.find((c) => c.id === cont.id);
      assert.ok(/dos pestañas/.test(c2.scenarios) && /Corregir el cierre/.test(c2.plan), 'se guardan los escenarios y el plan');
    }
    // ---- «sin puesto» elegido a mano se respeta aunque el nombre parezca un puesto
    {
      await hook({ session_id: 's11', cwd: '/proyectos/po-tienda', hook_event_name: 'SessionStart' });
      let a = (await state()).agents.find((x) => x.cwd === '/proyectos/po-tienda');
      assert.strictEqual(a.role, 'po', 'por el nombre parece PO');
      await J('PATCH', '/api/agents/' + a.id, { role: '' });
      a = (await state()).agents.find((x) => x.cwd === '/proyectos/po-tienda');
      assert.strictEqual(a.role, '', 'sin puesto se respeta');
    }
    // ---- Developer en Jefe: termina una funcionalidad y pasa a QA; nombres de pila
    {
      const lead = (await J('POST', '/api/registry', { name: 'Jefe Dev', kind: 'sub', role: 'lead' })).body.entry;
      const qa = (await J('POST', '/api/registry', { name: 'Tester Jefe', kind: 'sub', role: 'qa' })).body.entry;
      const t0 = (await J('POST', '/api/tasks', { agent: 'reg:' + lead.id, title: 'Agregar login con Google' })).body.task;
      await J('PATCH', '/api/tasks/' + t0.id, { status: 'doing' });
      await J('PATCH', '/api/tasks/' + t0.id, { status: 'done' });
      const st = await state();
      const q = st.tasks.find((x) => x.kind === 'verify' && x.featureOf === t0.id);
      assert.ok(q && q.key && /Agregar login con Google/.test(q.title), 'la funcionalidad del dev en jefe pasa a QA');
      assert.ok(st.tasks.some((x) => x.kind === 'docs'), 'el reporter documenta lo probado');
      const ag = st.agents.find((x) => x.regId === lead.id);
      assert.strictEqual((await J('PATCH', '/api/agents/' + ag.id, { alias: '  Bob  ' })).status, 200);
      assert.strictEqual((await state()).agents.find((x) => x.regId === lead.id).alias, 'Bob');
      await J('PUT', '/api/config', (await state()).config);
      assert.strictEqual((await state()).agents.find((x) => x.regId === lead.id).alias, 'Bob', 'el nombre sobrevive a guardar config');
      await J('PATCH', '/api/agents/' + ag.id, { alias: '' });
      assert.strictEqual((await state()).agents.find((x) => x.regId === lead.id).alias, '');
    }

};
