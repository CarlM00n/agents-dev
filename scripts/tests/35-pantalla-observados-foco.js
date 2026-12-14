'use strict';
// Pantalla: «Asignar a…» no ofrece agentes de Antigravity (solo se observan) y su ficha lo dice; tras Esc con el tablero repintado el foco
// vuelve al mismo botón de la tarjeta; la ventana avisa cuando quien preguntó es una sesión. Chrome sin cabeza (se SALTA si no hay). Puerto 4765.
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome (o Node sin WebSocket) en este equipo.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const ag = require(path.join(T.scriptsDir, '..', 'lib', 'antigravity.js'));
  let ok = false;
  try {
    const o = await boot(4765, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch', providerChosen: true, provider: 'claude' } } });
    const req = async (method, u, body) => (await fetch(o.url + 'api/' + u, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
    // marca de «conectado» en el HOME temporal de este servidor
    const state = await req('GET', 'state'); assert.ok(state.agents);
    ag.connect({ home: o.home, port: 4765 });
    await req('POST', 'antigravity/hook', { event: 'SessionStart', conversationId: 'g1', folder: 'soloag' });
    await req('POST', 'hook', { session_id: 'p35', cwd: '/tmp/p35-proyecto', hook_event_name: 'Stop', last_assistant_message: '```agent-office-decision\n- [Elegir color] rojo o azul\n```' });
    await req('POST', 'tasks', { title: 'Tarea suelta', key: '' });

    const b = await browser(o.url, 725);
    await b.ev("document.querySelector('[data-tab=board]').click()");
    assert.ok(await b.until("!!document.querySelector('#taskBoard select[data-asg]')"));
    const opts = await b.ev("[...document.querySelectorAll('#taskBoard select[data-asg] option')].map(x=>x.textContent).join('|')");
    assert.ok(opts.includes('p35-proyecto') && !opts.includes('soloag'), opts);

    const SEL = '[data-dec=accept]';
    assert.ok(await b.click(SEL, "!document.querySelector('#modal').hidden"));
    assert.ok(/solo le llega a una sesión abierta en esa misma carpeta/.test(await b.ev("document.querySelector('#rvWhen').textContent")));
    await b.ev("document.querySelector('#modal').hidden||document.querySelector('#okClose').click()");
    await b.ev(`(()=>{const x=document.querySelector('${SEL}');x.focus();x.click();window.__antes=x})()`);
    await req('POST', 'tasks', { title: 'Repinta el tablero', key: '' });
    assert.ok(await b.until('!document.contains(window.__antes)'), 'el tablero se repintó');
    await b.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    assert.strictEqual(await b.ev("document.activeElement.dataset.dec||document.activeElement.id"), 'accept', 'foco en el botón equivalente');

    await b.ev("document.querySelector('[data-tab=agents]').click()");
    assert.ok(await b.click('#agentList li.agent[data-id="ag:g1"]', "!!document.querySelector('#agentList li.detail .dnow')"));
    assert.ok(await b.ev("!document.querySelector('#newTask') && /solo observa/.test(document.querySelector('#agentList li.detail').textContent)"), 'ficha de Antigravity sin formulario');
    assert.deepStrictEqual(b.errors(), [], 'sin errores de JavaScript');
    await b.close();
    await stop(o);
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza de la prueba de pantalla: ' + problems.join('; '));
    else if (problems.length) console.error('  (limpieza tras fallo) ' + problems.join('; '));
  }
};
