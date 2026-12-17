'use strict';
// «Gemini» en PANTALLA: bienvenida paso 1, «Ajustes → Tu IA» (conectar, quitar, avisos recibidos, error con «qué hacer») y textos con SOLO Gemini,
// a 360 y 725 px. Chrome sin cabeza (se SALTA si no hay). Puertos propios 4752-4753, HOME temporal. NO prueba un Gemini real ni lector de pantalla.
// OFFICE_SHOTS=carpeta guarda capturas para revisarlas a mano.
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const rd = (f) => fs.readFileSync(path.join(T.scriptsDir, '..', 'public', f), 'utf8');
  const html = rd('index.html'), gm = rd('ui-gemini.js');
  assert.ok(html.indexOf('ui-gemini.js') > 0 && html.indexOf('ui-gemini.js') < html.indexOf('ui-provider.js') && html.includes('id="geminiBox"'), 'ui-gemini.js antes de ui-provider.js');
  assert.ok(gm.includes('Experimental · solo observa') && gm.includes('/api/gemini/connect') && gm.includes('/api/gemini/disconnect'), 'etiqueta y rutas');
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const ag = require(path.join(T.scriptsDir, '..', 'lib', 'antigravity.js'));
  const fits = "(()=>{const bad=[...document.querySelectorAll('.mbox:not([hidden]), #geminiBox *, #providerBox *, #wlGemSt *')].filter(x=>x.offsetParent&&x.getBoundingClientRect().right>document.documentElement.clientWidth+1);const m=document.querySelector('#modal').hidden?null:document.querySelector('.mbox');return !bad.length&&(!m||m.scrollWidth<=m.clientWidth+1)&&document.documentElement.scrollWidth<=innerWidth+1})()";
  const clean = "!document.body.innerText.includes('${')";
  const shot = async (b, name) => { if (process.env.OFFICE_SHOTS) fs.writeFileSync(path.join(process.env.OFFICE_SHOTS, name + '.png'), Buffer.from(await b.shot(), 'base64')); };
  const text = (sel) => `((document.querySelector(${JSON.stringify(sel)})||{}).innerText||'')`;
  let port = 4751, ok = false;
  try {
    for (const w of [360, 725]) {
      const o = await boot(++port, { seed: true }), b = await browser(o.url, w), home = { home: o.home };
      const st = async () => (await (await fetch(o.url + 'api/state')).json()).settings;
      // ---- bienvenida: marcar Gemini = «solo Gemini»
      assert.ok(await b.until(`${text('#mbody')}.includes('Paso 1 de 2') && !!document.querySelector('#wlGem')`), w + ': paso 1 con Gemini');
      assert.ok(await b.ev(`${text('#mbody')}.includes('Experimental · solo observa')`));
      // marcar y desmarcar no deja «ninguna» elegida
      await b.ev("document.querySelector('#wlGem').click()"); await b.ev("document.querySelector('#wlGem').click()");
      assert.ok(await b.ev("!document.querySelector('#wlBox input:checked')"), 'sin elección al desmarcar');
      assert.ok(await b.click('#wlGem', "document.querySelector('#wlGem').checked && document.querySelector('#wlBox input[value=none]').checked && !!document.querySelector('#wlGemConn')"), 'marcar Gemini elige «ni Claude ni Codex»');
      assert.ok(await b.ev(`${text('#mbody')}.includes('Ni Claude Code ni Codex') && document.querySelector('#wlNone').hidden && ${text('#wlGemSt')}.includes('herramienta')`));
      assert.ok(await b.ev(fits), w + ': paso 1 sin cortes');
      await shot(b, `bienvenida-${w}`);
      await b.ev("document.querySelector('#wlGemConn').focus()");
      assert.ok(await b.click('#wlGemConn', `${text('#wlGemSt')}.includes('Conectada')`), 'conectar desde la bienvenida');
      assert.ok(await b.until("document.activeElement.id==='wlGem'"), 'el foco se queda junto a Gemini');
      assert.ok(await b.click('#wlGo', `${text('#mbody')}.includes('Paso 2 de 2')`), 'paso 2');
      let s = await st();
      assert.ok(s.provider === 'none' && s.gemini && ag.isConnected(home), 'solo Gemini: none + conectado ' + JSON.stringify(s));
      assert.ok(await b.ev(`${text('#mbody')}.includes('Gemini solo se observa') && !${text('#mbody')}.includes('Aún no conectaste')`), 'paso 2 honesto');
      assert.ok(await b.click('#setupDev', `${text('#mbody')}.includes('quedó anotado')`), 'equipo anotado');
      assert.ok(await b.ev(`${text('#mbody')}.includes('Con Gemini Agent Office solo observa') && !${text('#mbody')}.includes('no conectaste') && !document.querySelector('#ctxFromSetup') && ${clean}`), 'texto del equipo');
      assert.ok(await b.ev(fits), w + ': equipo sin cortes');
      await b.ev("document.querySelector('#okClose').click()");

      // ---- Ajustes
      await b.ev("document.querySelector('[data-tab=config]').click()");
      assert.ok(await b.until(`!!document.querySelector('#gmChk') && document.querySelector('#gmChk').checked && ${text('#gmStatus')}.includes('Conectada')`), 'panel conectado');
      assert.ok(await b.ev(`${text('#geminiBox')}.includes('Todavía no se ha recibido') && !${text('#providerBox')}.includes('Sin una IA conectada') && ${text('#providerBox')}.includes('Ni Claude Code ni Codex')`));
      assert.ok(await b.ev(fits), w + ': Ajustes sin cortes');
      await b.ev("document.querySelector('#geminiBox').scrollIntoView()");
      await shot(b, `ajustes-${w}`);
      // quitar y volver a conectar, con el foco en su sitio
      await b.ev("document.querySelector('#gmRemove').focus()");
      assert.ok(await b.click('#gmRemove', `${text('#gmMsg')}.includes('ya no está conectado') && document.querySelector('#gmRemove').hidden`), 'quitar: ya no se ofrece Quitar');
      assert.ok(!ag.isConnected(home) && (await st()).gemini, 'quitar deja la casilla marcada');
      assert.ok(await b.ev("document.activeElement.id==='gmStatusP'"), 'el foco pasa al estado (no se pierde)');
      // error con «qué hacer»
      fs.writeFileSync(ag.hooksFile(home), '{ roto');
      assert.ok(await b.click('#gmConn', `${text('#gmMsg')}.includes('Qué hacer')`), 'error con qué hacer');
      assert.ok(await b.ev(fits), w + ': error sin cortes');
      assert.ok(await b.until("document.querySelector('#gmConn').hidden && !document.querySelector('#gmRetry').hidden"), 'archivo roto: solo Reintentar, sin Conectar');
      fs.rmSync(ag.hooksFile(home));
      assert.ok(await b.click('#gmRetry', "!document.querySelector('#gmConn').hidden"), 'Reintentar vuelve a leer y ofrece Conectar');
      assert.ok(await b.click('#gmConn', `${text('#gmStatus')}.includes('Conectada')`), 'volver a conectar');
      // avisos recibidos: se dice, sin mostrar el texto técnico
      fs.writeFileSync(ag.logFile(home), 'LINEA-TECNICA-XYZ\n');
      await b.ev("document.querySelector('[data-tab=config]').click()");
      assert.ok(await b.until(`${text('#gmStatus')}.includes('Ya se recibieron avisos')`), 'avisos recibidos');
      assert.ok(await b.ev("!document.body.innerText.includes('LINEA-TECNICA')"));

      // ---- textos con solo Gemini
      await b.ev("document.querySelector('[data-tab=board]').click()");
      assert.ok(await b.until(`${text('#taskBoard')}.includes('solo observa') && ${text('#taskBoard')}.includes('No funciona con Gemini')`), 'tablero');
      await b.ev("fetch('/api/tasks',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Tarea de prueba',agent:'qa-tester',key:''})})");
      assert.ok(await b.until(`${text('#taskBoard')}.includes('anotada') && !${text('#taskBoard')}.includes('por entregar') && ${clean}`), 'tarea anotada, no «por entregar»');
      await b.ev("document.querySelector('#btnHelp').click()");
      assert.ok(await b.until(`${text('#mbody')}.includes('Conecta Gemini')`), 'ayuda');
      assert.ok(await b.ev(`!${text('#mbody')}.includes('Conecta Claude Code') && ${clean}`));
      await b.ev("document.querySelector('#mClose').click()");
      await b.ev("document.querySelector('[data-tab=meetings]').click()");
      assert.ok(await b.until(`${text('#tab-meetings')}.length > 20`) && await b.ev(clean), 'reuniones');
      await b.ev("document.querySelector('[data-tab=agents]').click()");
      assert.ok(await b.until("document.querySelectorAll('#agentList li.agent').length>0"), 'lista con el equipo anotado');
      await b.ev("document.querySelector('#agentList li.agent').click()");
      assert.ok(await b.until("!!document.querySelector('#copyPrompt')"));
      assert.ok(await b.ev(`${text('#agentList')}.includes('solo observa') && ${clean}`), 'ficha del agente');

      // ---- desmarcar quita la conexión
      await b.ev("document.querySelector('[data-tab=config]').click()");
      assert.ok(await b.click('#gmChk', `!document.querySelector('#gmChk').checked && document.querySelector('#gmPanel').hidden && ${text('#gmOut')}.includes('ya no está conectado')`), 'desmarcar');
      s = await st();
      assert.ok(!s.gemini && !ag.isConnected(home), 'sin Gemini');
      assert.ok(await b.until(`${text('#providerBox')}.includes('Aún no tengo ninguna')`), 'vuelve el texto normal');
      assert.deepStrictEqual(b.errors(), [], w + ': sin errores de JavaScript');
      await b.close(); await stop(o);
    }
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza: ' + problems.join('; '));
    else if (problems.length) console.error('  (limpieza tras fallo) ' + problems.join('; '));
  }
};
