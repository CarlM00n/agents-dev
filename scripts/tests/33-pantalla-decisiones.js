'use strict';
// Ventana de decisiones (pantalla): Aceptar, Devolver y Rechazar abren la misma ventana (pregunta del agente, texto opcional con contador,
// cuándo llegará), con y sin texto; errores 400/404/409 con «qué hacer», botón desactivado al enviar, HTML escapado, teclado y 360/725 px.
// Pantalla real con Chrome sin cabeza (CDP); se SALTA con aviso si no hay Chrome. Puerto propio 4767. NO prueba: VS Code real, lector de
// pantalla ni que Claude Code reciba la respuesta (la entrega del servidor la cubre la 32).
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const src = fs.readFileSync(path.join(T.scriptsDir, '..', 'public', 'ui-board.js'), 'utf8');
  assert.ok(src.includes('maxlength="600"') && src.includes('for="rvNote"') && src.includes('aria-describedby="rvCount rvWhen"'), 'texto opcional: límite 600, etiqueta y contador asociados');
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome (o Node sin WebSocket) en este equipo. Solo se comprobó el texto del código.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const XSS = '<script>window.__xss=1</script><img src=x onerror="window.__xss=1">';
  const q = JSON.stringify;
  let ok = false;
  try {
    const o = await boot(4767, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch', providerChosen: true, provider: 'claude' } } });
    const req = async (method, u, body) => (await fetch(o.url + 'api/' + u, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
    const hook = (x) => req('POST', 'hook', { session_id: 'd33', cwd: '/tmp/d33-proyecto', ...x });
    const tasks = async () => (await req('GET', 'state')).tasks;
    const byTitle = async (t) => (await tasks()).find((x) => x.title === t);
    const ask = async (title, question) => { await hook({ hook_event_name: 'Stop', last_assistant_message: '```agent-office-decision\n- [' + title + '] ' + question + '\n```' }); return byTitle(title); };
    await hook({ hook_event_name: 'SessionStart' });

    for (const width of [360, 725]) {
      const b = await browser(o.url, width), W = width + ' px';
      await b.ev("document.querySelector('[data-tab=board]').click()");
      const btn = (t, act) => `[data-dec="${act}"][data-id="${t.id}"]`;
      const open = async (t, act) => {
        assert.ok(await b.until(`!!document.querySelector(${q(btn(t, act))})`), `${W}: botón ${act} visible`);
        assert.ok(await b.click(btn(t, act), "!document.querySelector('#modal').hidden && !!document.querySelector('#rvGo')"), `${W}: ${act} abre la ventana`);
        // la ventana enfoca el texto un instante después de abrirse: se espera esa condición (con margen para equipos lentos) y, si no llega, se dice dónde quedó el foco
        const focused = await b.until("!!document.activeElement && document.activeElement.id==='rvNote'", 60000);
        assert.ok(focused, `${W}: el foco entra en el texto` + (focused ? '' : ' (quedó en: ' + await b.ev("(()=>{const a=document.activeElement;return a?a.tagName+'#'+a.id+' '+a.className:'nada'})()") + ')'));
      };
      const closed = (m) => b.until("document.querySelector('#modal').hidden").then((v) => assert.ok(v, m));
      const fits = async (m) => assert.ok(await b.ev("(()=>{const m=document.querySelector('.mbox'),W=document.documentElement.clientWidth;return m.scrollWidth<=m.clientWidth+1&&document.documentElement.scrollWidth<=W&&[...m.querySelectorAll('textarea,select,button,label,p')].every(x=>{const r=x.getBoundingClientRect();return !r.width||(r.left>=-1&&r.right<=W+1)})})()"), m + ': sin cortes ni scroll horizontal');
      const type = (text) => b.ev(`(()=>{const n=document.querySelector('#rvNote');n.value=${q(text)};n.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      const go = () => b.ev("document.querySelector('#rvGo').click()");
      const text = (sel) => b.ev(`(document.querySelector(${q(sel)})||{}).textContent||''`);
      const clean = async (m) => assert.strictEqual(await b.ev("!window.__xss && !document.querySelector('#modal script, #modal img, #taskBoard script, #taskBoard img')"), true, m + ': el HTML se muestra como texto');

      // la misma ventana para los tres; Esc cierra sin decidir
      const t0 = await ask(`Elegir base ${width}`, '¿SQLite o un JSON? ' + 'unapalabramuylargasinespacios'.repeat(4));
      for (const act of ['accept', 'return', 'reject']) {
        await open(t0, act);
        assert.ok((await text('.decq')).includes('¿SQLite o un JSON?'), `${W} ${act}: pregunta del agente`);
        assert.strictEqual(await b.ev("document.querySelector('#rvNote').maxLength"), 600);
        assert.strictEqual(await b.ev("document.querySelector('#rvNote').labels.length"), 1, 'el texto tiene etiqueta');
        assert.strictEqual(await text('#rvCount'), '0 de 600 caracteres');
        await type('hola');
        assert.strictEqual(await text('#rvCount'), '4 de 600 caracteres');
        assert.ok(/siguiente mensaje en el chat/.test(await text('#rvWhen')), `${W} ${act}: autopiloto apagado`);
        assert.strictEqual(await b.ev("!!document.querySelector('#rvMode')&&!!document.querySelector('#rvAsk')"), act === 'return');
        assert.strictEqual(await b.ev("!!document.querySelector('#rvRb')"), act === 'reject');
        await fits(`${W} ${act}`);
        // foco atrapado: Tab en el último control vuelve al primero (la ×)
        await b.ev("(()=>{const g=document.querySelector('#okClose');g.focus();g.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}))})()");
        assert.strictEqual(await b.ev('document.activeElement.id'), 'mClose', `${W} ${act}: el foco no sale de la ventana`);
        await b.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
        await closed(`${W} ${act}: Esc cierra`);
      }
      assert.strictEqual((await byTitle(t0.title)).status, 'review', 'abrir y cerrar no decide nada');

      // autopiloto activado: cambia cuándo llega, sin prometer nada si Claude está quieto
      await req('PUT', 'settings', { autopilot: true });
      assert.ok(await b.until("document.querySelector('#apToggle') && document.querySelector('#apToggle').checked"));
      await open(t0, 'accept');
      const when = await text('#rvWhen');
      assert.ok(/al terminar Claude su respuesta/.test(when) && /Si Claude está quieto, no le llega/.test(when), when);
      await req('PUT', 'settings', { autopilot: false });
      await b.ev("document.querySelector('#okClose').click()");
      await closed(`${W}: Cancelar cierra`);
      assert.ok(await b.until("!document.querySelector('#apToggle').checked"));

      // aceptar sin texto: como antes (sin continuación); el botón se desactiva al enviar
      await open(t0, 'accept');
      assert.strictEqual(await b.ev("(()=>{const g=document.querySelector('#rvGo');g.click();return g.disabled})()"), true, 'desactivado mientras envía');
      await closed(`${W}: aceptar sin texto`);
      let all = await tasks();
      assert.strictEqual(all.find((x) => x.id === t0.id).outcome, 'accepted');
      assert.ok(!all.some((x) => x.parentId === t0.id), 'sin texto no hay continuación');

      // aceptar con texto (con HTML): continuación y respuesta pintada escapada
      const t1 = await ask(`Nombre del boton ${width}`, 'Guardar o Enviar');
      await open(t1, 'accept'); await type(XSS + ' usa Guardar'); await fits(`${W} texto largo`); await go();
      await closed(`${W}: aceptar con texto`);
      assert.ok(await b.until(`[...document.querySelectorAll('#taskBoard .reply')].some(x=>x.textContent.includes('<script>window.__xss=1'))`), 'la respuesta se ve como texto');
      assert.ok(await b.until("document.querySelector('#taskBoard').innerText.includes('▶ Continúa')"), 'tarjeta de continuación');
      await clean(W);

      // devolver sin texto y con texto
      const t2 = await ask(`Pagos ${width}`, 'qué proveedor');
      await open(t2, 'return'); await go(); await closed(`${W}: devolver sin texto`);
      let cur = await byTitle(t2.title);
      assert.deepStrictEqual([cur.status, cur.returnMode, cur.reply], ['todo', 'fix', undefined]);
      const t3 = await ask(`Envios ${width}`, XSS);
      await open(t3, 'return');
      await clean(W + ' pregunta');
      await type('El de siempre');
      await b.ev("document.querySelector('#rvMode').value='redo';document.querySelector('#rvAsk').value='both'");
      await go(); await closed(`${W}: devolver con texto`);
      cur = await byTitle(t3.title);
      assert.deepStrictEqual([cur.status, cur.returnMode, cur.askWho, cur.reply.text], ['todo', 'redo', 'both', 'El de siempre']);
      assert.ok(await b.until("document.querySelector('#taskBoard').innerText.includes('Devolviste con: «El de siempre»')"), 'tarjeta devuelta con la respuesta');

      // rechazar sin texto y con texto
      const t4 = await ask(`Borrar datos ${width}`, 'borro todo');
      await open(t4, 'reject'); await go(); await closed(`${W}: rechazar sin texto`);
      assert.strictEqual((await tasks()).find((x) => x.id === t4.id).outcome, 'rejected');
      const t5 = await ask(`Borrar copias ${width}`, 'borro las copias');
      await open(t5, 'reject'); await type('Las copias se quedan'); await go(); await closed(`${W}: rechazar con texto`);
      assert.ok(await b.until("document.querySelector('#taskBoard').innerText.includes('Rechazaste y respondiste: «Las copias se quedan»')"), 'aviso de rechazo en el tablero');

      // errores: 400 (texto pasado del límite a la fuerza), 409 (ya decidida) y 404 (borrada); siempre con «qué hacer»
      const t6 = await ask(`Errores ${width}`, 'seguimos');
      await open(t6, 'accept');
      await b.ev("document.querySelector('#rvNote').value='x'.repeat(601)"); await go();
      assert.ok(await b.until("/demasiado largo.*Qué hacer: acorta/.test(document.querySelector('#rvMsg').textContent)"), '400 con qué hacer');
      assert.strictEqual(await b.ev("document.querySelector('#rvGo').disabled"), false, 'tras un 400 se puede reintentar');
      await type('vale');
      await req('POST', `tasks/${t6.id}/decision`, { action: 'accept' });
      await go();
      assert.ok(await b.until("/ya fue decidida.*Qué hacer: cierra esta ventana/.test(document.querySelector('#rvMsg').textContent)"), '409 con qué hacer');
      assert.strictEqual(await b.ev("document.querySelector('#rvGo').disabled && document.querySelector('#rvNote').value==='vale'"), true, 'no se reintenta y el texto sigue');
      await fits(`${W} error`);
      await b.ev("document.querySelector('#okClose').click()");
      const t7 = await ask(`Fantasma ${width}`, 'sigo');
      await open(t7, 'reject');
      await req('DELETE', `tasks/${t7.id}`);
      await go();
      assert.ok(await b.until("/no encontrado.*Qué hacer: cierra esta ventana y revisa/.test(document.querySelector('#rvMsg').textContent)"), '404 con qué hacer');
      await b.ev("document.querySelector('#mClose').click()");

      assert.ok(await b.ev('document.documentElement.scrollWidth<=document.documentElement.clientWidth'), `${W}: tablero sin scroll horizontal`);
      await clean(W);
      assert.deepStrictEqual(b.errors(), [], W + ': sin errores de JavaScript');
      await b.close();
    }
    await stop(o);
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza de la prueba de pantalla: ' + problems.join('; '));
    else if (problems.length) console.error('  (limpieza tras fallo) ' + problems.join('; '));
  }
};
