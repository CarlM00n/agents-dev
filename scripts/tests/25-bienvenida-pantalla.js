'use strict';
// Bienvenida de dos pasos (cliente) y arreglos de la auditoría: textos y estructura en los archivos de public/,
// MÁS una prueba de PANTALLA real con Chrome sin cabeza (CDP): primer uso (paso 1 → conectar Codex → paso 2 → equipo), usuario antiguo
// (no ve bienvenida), 360 px sin desborde, estado vacío con «Ver demo» y la lista de agentes que se pinta y crece.
// Si no hay Chrome en el equipo, la parte de pantalla se SALTA con un aviso. Puertos propios 4761-4763 y 4768 (uno por servidor). NO prueba: clic de una persona
// en un navegador real con GPU, lector de pantalla ni VS Code.
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const PUB = path.join(T.scriptsDir, '..', 'public'), SERVER = path.join(T.scriptsDir, '..', 'server', 'server.js');
  const rd = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
  const html = rd('index.html'), wl = rd('ui-welcome.js'), mod = rd('ui-modals.js'), app = rd('app.js'), css = rd('style.css'), extra = rd('ui-extra.js');

  // ---- 1) textos y estructura (sin navegador)
  for (const t of ['Paso 1 de 2', 'Paso 2 de 2', '¿Qué IA usas?', 'Experimental · sin probar con un Codex real', 'Aún no tengo ninguna', 'No sé cuál uso', 'Crear mi equipo',
    '8 ayudantes de IA que se reparten el trabajo (planear, programar, probar)', 'Puedes seguir y conectar tu IA después en Ajustes → Tu IA', '/api/provider/connect', "'/api/provider'", 'needsProvider', 'wlMaybe']) assert.ok(wl.includes(t), 'ui-welcome.js debe incluir: ' + t);
  assert.ok(!/'Reinicia ' \+ ia \+ '\. Reinicia/.test(wl) && /'Reinicia ' \+ ia \+ ' para que lo vea'/.test(wl) && wl.includes('escribe /hooks'), 'wlConnect: la frase de reinicio aparece una sola vez, con la nota de /hooks para Codex');
  assert.ok(!/maybeSetup/.test(mod + extra), 'el paso 2 ya no vive en ui-modals/ui-extra');
  assert.ok(/wlMaybe\(\)/.test(extra), 'ui-extra llama a wlMaybe en cada estado');
  const order = ['ui-provider.js', 'ui-welcome.js', 'ui-extra.js'].map((f) => html.indexOf(`<script src="${f}">`));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'ui-welcome.js va entre ui-provider.js y ui-extra.js');
  assert.ok(/^\/\/ .*Qué hace:.*\n\/\/ Qué NO hace:/m.test(wl), 'cabecera «qué hace / qué no»');
  assert.ok(/ExtraUI = \{ short10, shortDone, chooseSetup, onState: onExtraState, openMeetings, renderTasks, renderReports, openActivity, regAction, openModal, closeModal \}/.test(extra), 'ExtraUI conserva sus claves');
  // accesibilidad
  assert.ok(/id="mClose"[^>]*aria-label="Cerrar"/.test(html) && /role="dialog"[^>]*aria-modal="true"/.test(html), 'modal con rol y × con aria-label');
  assert.ok(mod.includes('aria-labelledby') && mod.includes('modalOpener'), 'la ventana se nombra con su título y devuelve el foco al cerrar');
  assert.strictEqual((html.match(/role="tab"/g) || []).length, 5, 'las 5 pestañas tienen role=tab');
  assert.ok(html.includes('role="tablist"') && app.includes("setAttribute('aria-selected'"), 'tablist y aria-selected dinámico');
  assert.ok(rd('ui-help.js').includes('role="tab"'), 'pestañas de la ayuda con role=tab');
  for (const f of ['app.js', 'ui-board.js', 'ui-agents.js', 'ui-meetings.js']) assert.ok(!/>×<\/button>/.test(rd(f).replace(/title="[^"]*" aria-label="[^"]*">×<\/button>/g, '')), f + ': todos los × con aria-label');
  // errores sin jerga
  for (const f of ['app.js', 'ui-board.js', 'ui-agents.js', 'ui-reports.js']) assert.ok(!/❌ ' \+ \(r\.error \|\| /.test(rd(f)), f + ': sin «❌ error» crudo');
  assert.ok(/No se pudo ' \+ what/.test(app) && /Qué hacer: /.test(app), 'failText «No se pudo X. Qué hacer: …»');
  assert.ok(app.includes('emptyDemo') && app.includes('▶ Ver demo') && /Elige tu equipo/.test(app) && /Escribe algo/.test(app), 'estado vacío con pasos y demo');
  assert.ok(/\.mbox[^}]*overflow-wrap: anywhere/.test(css) && /@media \(max-width: 520px\)[^}]*\.two/.test(css), 'bienvenida responsive a 360 px');
  // sin nombres repetidos entre archivos (ámbito global compartido; solo lo declarado al nivel de archivo: 0 o 2 espacios de sangría)
  const seen = new Map();
  for (const f of fs.readdirSync(PUB).filter((x) => /^(app|ui-.*)\.js$/.test(x))) {
    for (const m of rd(f).matchAll(/^(?: {0,2})(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=)/gm)) {
      const n = m[1] || m[2]; if (seen.has(n) && seen.get(n) !== f) assert.fail(`nombre global repetido «${n}» en ${seen.get(n)} y ${f}`);
      seen.set(n, f);
    }
  }

  // ---- 2) pantalla real con Chrome sin cabeza
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome (o Node sin WebSocket) en este equipo. Solo se comprobó texto y estructura.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  let port = 4760; // puertos propios 4761-4763 (el rango 4781-4799 ya lo usan las demás pruebas); uno distinto por servidor
  const modalText = "(document.querySelector('#modal').hidden ? '' : document.querySelector('#mbody').innerText)";
  const noOverflow = "(()=>{const m=document.querySelector('.mbox');return m.scrollWidth<=m.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth})()";
  let ok = false;
  try {
    // A) primer uso a 360 px: paso 1 → Codex → Conectar → Continuar → paso 2 → Crear mi equipo → 8 agentes en la lista
    {
      const o = await boot(++port, { seed: true }), b = await browser(o.url, 360);
      assert.ok(await b.until(`${modalText}.includes('Paso 1 de 2')`), 'primer uso: aparece el PASO 1');
      assert.ok(await b.ev(`${modalText}.includes('Aún no tengo ninguna') && ${modalText}.includes('Experimental')`), 'paso 1 con las opciones y la etiqueta experimental');
      assert.ok(await b.ev(`document.querySelector('.mbox').getAttribute('aria-labelledby')==='mTitle' && !!document.getElementById('mTitle')`), 'la ventana está nombrada por su título');
      assert.ok(await b.ev(noOverflow), 'paso 1 no se corta a 360 px');
      assert.strictEqual(await b.ev("document.querySelector('#modal').hidden"), false);
      assert.ok(await b.click('#wlBox input[value=none]', "!!document.querySelector('#wlNone') && !document.querySelector('#wlNone').hidden"), '«ninguna» se elige');
      assert.ok(await b.until("!document.querySelector('#wlNone').hidden"), '«ninguna»: aviso amable de seguir y conectar después');
      assert.ok(await b.ev(`document.querySelector('#wlNone').innerText.includes('Ajustes → Tu IA')`));
      assert.ok(await b.click('#wlBox input[value=codex]', "!!document.querySelector('#wlConnect')"), 'se elige Codex');
      assert.ok(await b.until("!!document.querySelector('#wlConnect')"), 'Codex sin conectar muestra el botón Conectar');
      assert.ok(await b.ev(`${modalText}.includes('No encontrada')`), 'muestra el estado de Codex');
      assert.ok(await b.click('#wlConnect', `/Conectando|Conectada/.test(${modalText})`), 'Conectar responde');
      assert.ok(await b.until(`${modalText}.includes('Conectada')`), 'tras Conectar el estado pasa a Conectada');
      assert.ok(await b.ev(noOverflow), 'paso 1 conectado no se corta a 360 px');
      assert.ok(await b.click('#wlGo', `${modalText}.includes('Paso 2 de 2')`), 'Continuar guarda y pasa al PASO 2');
      assert.ok(await b.until(`${modalText}.includes('Paso 2 de 2')`), 'Continuar guarda y pasa al PASO 2');
      assert.ok(await b.ev(`${modalText}.includes('8 ayudantes de IA') && ${modalText}.includes('Crear mi equipo')`), 'paso 2 sin jerga');
      assert.ok(await b.ev(noOverflow), 'paso 2 no se corta a 360 px');
      const st = (await (await fetch(o.url + 'api/state')).json()).settings;
      assert.deepStrictEqual([st.provider, st.providerChosen, st.needsProvider, st.needsSetup], ['codex', true, false, true], 'el servidor guardó la IA y falta el equipo');
      await b.ev("document.querySelector('#setupDev').click()");
      assert.ok(await b.until(`${modalText}.includes('Tu equipo está listo')`, 15000), 'se crea el equipo y se cuenta en palabras simples');
      assert.ok(await b.ev(`!${modalText}.includes('~/.claude')`), 'con Codex no se habla de ~/.claude');
      await b.ev("document.querySelector('#okClose').click()");
      assert.ok(await b.until("document.querySelectorAll('#agentList li.agent').length===8"), 'la lista muestra los 8 agentes del equipo');
      assert.strictEqual(await b.ev("document.querySelector('#modal').hidden"), true, 'la ventana se cierra');
      assert.deepStrictEqual(b.errors(), [], 'sin errores de JavaScript en la página');
      await b.close();
      // cerrar el paso 1 sin continuar no guarda nada: segundo navegador sobre el servidor de un primer uso nuevo
      await stop(o);
    }
    // B) cerrar sin elegir no guarda; al recargar se retoma
    {
      const o = await boot(++port, { seed: true }), b = await browser(o.url, 1280);
      assert.ok(await b.until(`${modalText}.includes('Paso 1 de 2')`));
      await b.ev("document.querySelector('#mClose').click()");
      assert.strictEqual(await b.ev("document.querySelector('#modal').hidden"), true);
      for (let i = 0; i < 5; i++) { // comprobación en negativo: se mira varias veces seguidas que no se guarda nada
        const st = (await (await fetch(o.url + 'api/state')).json()).settings;
        assert.deepStrictEqual([st.providerChosen, st.needsProvider], [false, true], 'cerrar sin continuar no guarda nada');
        await T.wait(100);
      }
      await b.reload();
      assert.ok(await b.until(`${modalText}.includes('Paso 1 de 2')`), 'al volver se retoma el paso 1');
      await b.close(); await stop(o);
    }
    // B2) pantallas que tardan en cargar: el primer estado del servidor no se puede perder (era la intermitencia de B)
    {
      const o = await boot(4768, { seed: true }), b = await browser(o.url, 1280, { slow: 'ui-extra.js' });
      assert.ok(await b.until(`${modalText}.includes('Paso 1 de 2')`), 'con ui-extra.js lento también aparece el paso 1');
      assert.deepStrictEqual(b.errors(), [], 'sin errores de JavaScript con carga lenta');
      await b.close(); await stop(o);
    }
    // C) usuario antiguo: no ve la bienvenida; la lista se pinta y crece (demo + agente nuevo); estado vacío con pasos
    {
      const o = await boot(++port, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch' } } }), b = await browser(o.url, 1280);
      assert.ok(await b.until("document.querySelectorAll('#agentList li.empty').length===1"), 'sin agentes: estado vacío con pasos');
      assert.ok(await b.ev(`(()=>{const t=document.querySelector('#agentList').innerText;return t.includes('Elige tu equipo')&&t.includes('Escribe algo')&&t.includes('Ver demo')})()`), 'pasos concretos y botón Ver demo');
      assert.strictEqual(await b.ev("document.querySelector('#modal').hidden"), true, 'el usuario antiguo no ve bienvenida');
      await b.ev("document.querySelector('#emptyDemo').click()");
      assert.ok(await b.until("document.querySelectorAll('#agentList li.agent').length>0", 10000), 'con demo la lista de agentes se pinta');
      const n0 = await b.ev("document.querySelectorAll('#agentList li.agent').length");
      await b.ev("fetch('/api/hook',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({hook_event_name:'SessionStart',session_id:'c25-nuevo',cwd:'/tmp/c25-nuevo',source:'startup'})}).then(r=>r.status)");
      assert.ok(await b.until(`document.querySelectorAll('#agentList li.agent').length>${n0}`, 10000), 'la lista crece al llegar otro agente');
      assert.strictEqual(await b.ev("document.querySelector('#modal').hidden"), true);
      assert.deepStrictEqual(b.errors(), [], 'sin errores de JavaScript');
      await b.close(); await stop(o);
    }
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza de la prueba de pantalla: ' + problems.join('; '));
    else if (problems.length) console.error('  (limpieza tras fallo) ' + problems.join('; '));
  }
};
