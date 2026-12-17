'use strict';
// Correcciones de PANTALLA tras la revisión de QA: «Tu IA» con none/claude/codex/both, cabecera plegable a 320-861 px, foco atrapado y devuelto en
// ventanas, «Continuar» desactivado al guardar, pestañas con aria-controls y flechas, textos por IA. Pantalla real con Chrome sin cabeza (CDP);
// se SALTA con aviso si no hay Chrome. Puertos propios 4771-4777 (uno por servidor, comprobados libres antes y después). NO prueba: VS Code real, lector de pantalla ni GPU.
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const PUB = path.join(T.scriptsDir, '..', 'public'), SERVER = path.join(T.scriptsDir, '..', 'server', 'server.js');
  const rd = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
  const pv = rd('ui-provider.js'), html = rd('index.html'), app = rd('app.js'), ag = rd('ui-agents.js'), wl = rd('ui-welcome.js'), mod = rd('ui-modals.js');
  assert.ok(pv.includes('Aún no tengo ninguna') && pv.includes('pvConnC') && rd('ui-conn.js').includes("'Conectar ' + n") && rd('ui-conn.js').includes("claude: 'Claude Code'") && pv.includes('exportNotice'), 'Tu IA: opción none, panel de Claude y aviso de exportación');
  assert.ok(wl.includes('r.summary') && wl.includes('wlBusy'), 'bienvenida: summary y Continuar desactivado');
  assert.ok(mod.includes("e.key !== 'Tab'") && mod.includes('#btnHelp'), 'foco atrapado y devuelto');
  assert.ok((html.match(/aria-controls="tab-/g) || []).length === 5 && (html.match(/role="tabpanel"/g) || []).length === 5, 'pestañas con aria-controls y tabpanel');
  assert.ok(app.includes('ArrowRight') && app.includes('Crear todos en mi IA') && ag.includes('r.deferred') && /iaWord\(\)/.test(app), 'flechas, textos por IA y deferred');
  assert.ok(!/Crear todos en Claude Code/.test(html + app), 'sin «Crear todos en Claude Code»');
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome (o Node sin WebSocket) en este equipo. Solo se comprobó texto y estructura.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  let port = 4770; // puertos propios 4771-4777 (el rango 4781-4799 ya lo usan las demás pruebas); uno distinto por servidor
  const modalText = "(document.querySelector('#modal').hidden ? '' : document.querySelector('#mbody').innerText)";
  const noOverflow = "(()=>{const m=document.querySelector('.mbox');return m.scrollWidth<=m.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth})()";
  let ok = false;
  try {
    // A) Ajustes con cada IA + cabecera + foco + pestañas
    for (const prov of ['none', 'claude', 'codex', 'both']) {
      const o = await boot(++port, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch', providerChosen: true, provider: prov } } }), b = await browser(o.url, 1280);
      assert.ok(await b.until("document.querySelectorAll('#agentList li.empty').length===1"), prov + ': carga');
      if (prov === 'none') assert.ok(await b.ev("document.querySelector('#agentList').innerText.includes('Abre tu IA')"), 'none: «Abre tu IA»');
      await b.ev("document.querySelector('[data-tab=config]').click()");
      assert.ok(await b.until("!!document.querySelector('#pvR-none')"), prov + ': Ajustes pinta Tu IA');
      const wantC = prov === 'claude' || prov === 'both', wantX = prov === 'codex' || prov === 'both';
      assert.ok(await b.stable(`!!document.querySelector('#pvPanelC')===${wantC} && !!document.querySelector('#pvPanel')===${wantX}`, 6), prov + ': los paneles se estabilizan');
      const has = await b.ev("({c:!!document.querySelector('#pvPanelC'),x:!!document.querySelector('#pvPanel'),n:document.querySelector('#pvR-none').checked})");
      assert.deepStrictEqual([has.c, has.x], [prov === 'claude' || prov === 'both', prov === 'codex' || prov === 'both'], prov + ': paneles correctos');
      assert.strictEqual(has.n, prov === 'none');
      if (prov === 'claude') {
        assert.ok(await b.click('#pvConnC', "!!document.querySelector('#pvCMsg') && document.querySelector('#pvCMsg').innerText.length>3 && !/Conectando/.test(document.querySelector('#pvCMsg').innerText)"), 'conectar Claude muestra resultado');
      }
      // flechas entre pestañas
      await b.ev("document.querySelector('[data-tab=agents]').focus();document.querySelector('[data-tab=agents]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
      assert.ok(await b.ev("document.activeElement.dataset.tab==='board' && document.querySelector('#tab-board').hidden===false"), 'flecha derecha pasa a Tablero');
      // foco atrapado y devuelto
      await b.ev("document.querySelector('[data-tab=agents]').click();document.querySelector('#btnAddAgent').focus();document.querySelector('#btnAddAgent').click()");
      assert.ok(await b.until("!document.querySelector('#modal').hidden && document.querySelectorAll('#modal button,#modal input,#modal select,#modal textarea').length>1"));
      assert.ok(await b.ev(`(()=>{const l=[...document.querySelectorAll('#modal button,#modal input,#modal select,#modal textarea')].filter(x=>!x.disabled&&x.offsetParent&&x.type!=='hidden');const last=l[l.length-1];last.focus();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));return document.querySelector('#modal').contains(document.activeElement)&&document.activeElement!==last})()`), 'Tab desde el último vuelve al primero dentro de la ventana');
      await b.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
      assert.ok(await b.ev("document.querySelector('#modal').hidden && document.activeElement.id==='btnAddAgent'"), 'Esc cierra y devuelve el foco a quien abrió');
      assert.deepStrictEqual(b.errors(), [], prov + ': sin errores de JavaScript');
      await b.close(); await stop(o);
    }
    // B) cabecera plegable a 320, 360, 520, 861 y 1280
    {
      const o = await boot(++port, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch', providerChosen: true } } });
      for (const w of [320, 360, 520, 861, 1280]) {
        const b = await browser(o.url, w);
        assert.ok(await b.until("document.querySelectorAll('header button').length>5"));
        assert.ok(await b.stable("document.querySelector('#btnHelp').getBoundingClientRect().width>0", 4), w + ' px: la cabecera se estabiliza');
        const r = await b.ev(`(()=>{const W=document.documentElement.clientWidth;const bad=[...document.querySelectorAll('header button:not([hidden])')].filter(x=>{const r=x.getBoundingClientRect();return r.left<-1||r.right>W+1}).map(x=>x.id);const h=document.querySelector('#btnHelp').getBoundingClientRect();return {bad,help:h.width>0&&h.left>=0&&h.right<=W,page:document.documentElement.scrollWidth<=W+1}})()`);
        assert.deepStrictEqual(r.bad, [], w + ' px: ningún botón fuera de pantalla');
        assert.ok(r.help && r.page, w + ' px: Ayuda visible y sin scroll horizontal');
        await b.close();
      }
      await stop(o);
    }
    // C) «Continuar» se desactiva mientras guarda
    {
      const o = await boot(++port, { seed: true }), b = await browser(o.url, 360);
      assert.ok(await b.until("document.querySelector('#mbody').innerText.includes('Paso 1 de 2')", 15000), 'C paso 1: ' + JSON.stringify(await b.ev("document.querySelector('#modal').hidden+'|'+document.body.innerText.slice(0,200)")) + b.errors().join(';') + JSON.stringify(await b.ev("JSON.stringify([typeof wlMaybe, typeof S, S&&S.settings&&S.settings.needsProvider, wlP, wlS, modalKind, document.querySelector('#mbody').innerHTML.length, typeof wlStep1])")) + JSON.stringify(await (await fetch(o.url + 'api/state')).json().then((j) => j.settings)).slice(0, 500));
      assert.ok(await b.click('#wlBox input[value=none]', "document.querySelector('#wlBox input[value=none]').checked"), 'elegir «ninguna»');
      await b.ev("(()=>{const f=window.fetch;window.fetch=(u,o)=>(o&&o.method==='POST'&&/\\/api\\/provider$/.test(String(u)))?new Promise((r)=>setTimeout(()=>r(f(u,o)),1200)):f(u,o)})()");
      assert.ok(await b.click('#wlGo', "!!document.querySelector('#wlGo') && document.querySelector('#wlGo').disabled"), 'Continuar desactivado mientras guarda');
      assert.ok(await b.until("document.querySelector('#mbody').innerText.includes('Paso 2 de 2')", 25000), 'luego pasa al paso 2');
      assert.deepStrictEqual(b.errors(), []);
      await b.close(); await stop(o);
    }
    // D) la lista sigue creciendo por SSE
    {
      const o = await boot(++port, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch', providerChosen: true } } }), b = await browser(o.url, 1280);
      assert.ok(await b.until("document.querySelectorAll('#agentList li.empty').length===1"));
      await b.ev("fetch('/api/hook',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({hook_event_name:'SessionStart',session_id:'c27',cwd:'/tmp/c27',source:'startup'})}).then(r=>r.status)");
      assert.ok(await b.until("document.querySelectorAll('#agentList li.agent').length>0", 10000), 'la lista se pinta por SSE');
      await b.close(); await stop(o);
    }
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza de la prueba de pantalla: ' + problems.join('; '));
    else if (problems.length) console.error('  (limpieza tras fallo) ' + problems.join('; '));
  }
};
