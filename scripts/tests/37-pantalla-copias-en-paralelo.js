'use strict';
// Copias en paralelo (pantalla): interruptor en el Tablero, aviso con botón para activarlo (y motivo si no conviene), el «Clon»
// distinguible en lista, ficha, tarjeta y etiquetas 2D/3D, aviso de archivo editado por dos, tarjetas sin aviso de fin, HTML escapado,
// teclado y 360/725 px. Chrome sin cabeza (se SALTA con aviso si no hay). Puerto propio 4769. NO prueba: VS Code real, lector de
// pantalla, el dibujo 3D con GPU ni un Claude Code real. Con OFFICE_SHOTS=<carpeta> guarda capturas para mirarlas a mano.
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome (o Node sin WebSocket) en este equipo.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const XSS = '<img src=x onerror="window.__xss=1">';
  const q = JSON.stringify;
  let ok = false;
  try {
    for (const width of [360, 725]) {
      const W = width + ' px';
      const o = await boot(4769, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch', providerChosen: true, provider: 'claude', ecoMode: false, autoRoute: false } } });
      const repo = path.join(o.home, 'repo');
      fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
      fs.mkdirSync(path.join(o.home, '.claude', 'agents'), { recursive: true });
      fs.writeFileSync(path.join(o.home, '.claude', 'agents', 'pintor.md'), '---\nname: pintor\n---\n');
      const req = async (method, u, body) => (await fetch(o.url + 'api/' + u, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
      const state = () => req('GET', 'state');
      const hk = (sid, x) => req('POST', 'hook', { session_id: sid, cwd: repo, ...x });
      const task = async (title) => (await req('POST', 'tasks', { key: 'pintor', title })).task;
      const say = (sid) => hk(sid, { hook_event_name: 'UserPromptSubmit', prompt: 'Adelante con los pendientes' });
      const launch = async (sid, tu, id, title) => {
        await hk(sid, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: tu, tool_input: { description: tu, prompt: title, subagent_type: 'pintor' } });
        await hk(sid, { hook_event_name: 'SubagentStart', agent_id: id, agent_type: 'pintor' });
        await hk(sid, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: tu, tool_input: {}, tool_response: { status: 'async_launched', agentId: id } });
      };
      const edit = (sid, id, file) => hk(sid, { hook_event_name: 'PostToolUse', tool_name: 'Edit', agent_id: id, agent_type: 'pintor', tool_input: { file_path: path.join(repo, file) } });
      await req('POST', 'registry', { name: 'pintor', kind: 'sub', role: 'ux' });

      // dos tareas que tocan el mismo archivo: se muestra el motivo y NO hay botón
      const s1 = await task('Cambiar cabecera en style.css'), s2 = await task('Cambiar pie en style.css');
      await say('c37');
      const b = await browser(o.url, width);
      const fits = async (m) => assert.ok(await b.ev("(()=>{const W=document.documentElement.clientWidth;const s=[...document.querySelectorAll('aside section')].find(x=>!x.hidden);return document.documentElement.scrollWidth<=W&&s.scrollWidth<=s.clientWidth+1&&[...s.querySelectorAll('.par-note,.par-note button,.card,.card button,.badge,.sw,.agent,.clone-badge,.clone-info,.lost-box')].every(x=>{const r=x.getBoundingClientRect();return !r.width||(r.left>=-1&&r.right<=W+1)})})()"), `${W} ${m}: sin cortes ni scroll horizontal`);
      const clean = async (m) => assert.strictEqual(await b.ev("!window.__xss && !document.querySelector('aside section img, aside section script')"), true, `${W} ${m}: el HTML se muestra como texto`);
      const text = (sel) => b.ev(`(document.querySelector(${q(sel)})||{}).textContent||''`);
      const shot = async (name) => { if (process.env.OFFICE_SHOTS) fs.writeFileSync(path.join(process.env.OFFICE_SHOTS, `${name}-${width}.png`), Buffer.from(await b.shot(), 'base64')); };
      const tab = (t) => b.ev(`document.querySelector('[data-tab=${t}]').click()`);

      assert.ok(await b.until("/Mejor una después de otra/.test(document.querySelector('#parBox').textContent)"), `${W}: aviso de «una después de otra» en Agentes`);
      assert.ok(/style\.css/.test(await text('#parBox')), `${W}: muestra el motivo`);
      assert.strictEqual(await b.ev("!!document.querySelector('[data-par-on]')"), false, 'si no conviene, no se ofrece activar');

      // tareas independientes: aviso con botón (y título con HTML, escapado)
      for (const t of [s1, s2]) await req('DELETE', 'tasks/' + t.id);
      const a = await task('Rediseñar la portada'), c = await task('Menu ' + XSS + ' unapalabramuylargasinespaciosparacortar');
      await say('c37');
      assert.ok(await b.until("!!document.querySelector('#parBox [data-par-on]')"), `${W}: botón para activar en Agentes`);
      assert.ok(/gasta más tokens/.test(await text('#parBox')), 'avisa del gasto');
      await fits('aviso en Agentes'); await clean('sugerencia'); await shot('1-sugerencia');
      await tab('board');
      assert.ok(await b.until("!!document.querySelector('#pcToggle') && !!document.querySelector('#taskBoard [data-par-on]')"), `${W}: interruptor y aviso en el Tablero`);
      assert.strictEqual(await b.ev("document.querySelector('#pcToggle').checked"), false, 'apagado por defecto');
      assert.strictEqual(await b.ev("document.querySelector('#pcToggle').labels.length"), 1, 'el interruptor tiene etiqueta');
      const sw = await text('#pcToggle ~ small');
      assert.ok(/más tokens/.test(sw) && /Solo se le sugiere a Claude/.test(sw) && /apagado/.test(sw), sw);
      await fits('tablero apagado'); await shot('2-tablero-apagado');
      await b.ev("(()=>{const x=document.querySelector('#taskBoard [data-par-on]');x.focus();x.click()})()");
      assert.ok(await b.until("document.querySelector('#pcToggle').checked && !document.querySelector('[data-par-on]')"), `${W}: el botón activa la opción`);
      assert.ok(await b.until("document.activeElement.id==='pcToggle'"), `${W}: el foco pasa al interruptor`);
      assert.strictEqual((await state()).settings.parallelCopies, true);
      // el interruptor también apaga y enciende sin perder el foco
      await b.ev("document.querySelector('#pcToggle').click()");
      assert.ok(await b.until("!document.querySelector('#pcToggle').checked && /apagado/.test(document.querySelector('#pcToggle ~ small').textContent) && document.activeElement.id==='pcToggle'"), `${W}: apaga`);
      await b.ev("document.querySelector('#pcToggle').click()");
      assert.ok(await b.until("document.querySelector('#pcToggle').checked && /activado/.test(document.querySelector('#pcToggle ~ small').textContent)"), `${W}: enciende`);

      // dos instancias trabajando: Clon en tarjeta, lista, ficha y etiquetas; aviso de mismo archivo (con HTML en el nombre)
      await launch('c37', 'u1', 'AG1', `[tarea:${a.id}]`); await launch('c37', 'u2', 'AG2', `[tarea:${c.id}]`);
      await edit('c37', 'AG1', 'comun.css'); await edit('c37', 'AG2', 'comun.css');
      await edit('c37', 'AG1', XSS + '.css'); await edit('c37', 'AG2', XSS + '.css');
      assert.ok(await b.until(`(()=>{const x=document.querySelector('.card.task.clone[data-id="${c.id}"]');return !!x && /La hace pintor Clon/.test(x.textContent)})()`), `${W}: la tarjeta dice que la hace el Clon`);
      assert.strictEqual(await b.ev(`document.querySelector('.card.task[data-id="${a.id}"]').classList.contains('clone')`), false, 'la del original no se marca');
      assert.ok(!/Clon/.test(await text(`.card.task[data-id="${c.id}"] .who`)), 'el dueño es el agente, no la copia');
      assert.ok(!/Clon/.test(await text('#bFilter')), 'el filtro lista al agente sin «Clon»');
      assert.ok(await b.until("document.querySelectorAll('#taskBoard .par-note.clash').length>=2"), `${W}: avisos de archivo`);
      assert.ok(/comun\.css/.test(await text('#taskBoard')));
      await fits('tablero con clon'); await clean('tablero'); await shot('3-tablero-clon');
      await tab('agents');
      assert.ok(await b.until("!!document.querySelector('#agentList .agent.clone .clone-badge')"), `${W}: la lista marca la copia`);
      assert.ok(/pintor Clon/.test(await text('#agentList .agent.clone b')), 'con texto, no solo color');
      assert.strictEqual(await b.ev("document.querySelectorAll('#agentList .agent.clone').length"), 1);
      assert.ok(/comun\.css/.test(await text('#parBox')), 'el aviso de archivo también en Agentes');
      await b.ev("document.querySelector('#agentList .agent.clone').click()");
      assert.ok(await b.until("!!document.querySelector('.detail .clone-info') && /la hace este/.test(document.querySelector('.detail').textContent)"), `${W}: la ficha distingue al Clon`);
      assert.deepStrictEqual(await b.ev("[AO.shortName({name:'un-nombre-larguisimo-de-agente Clon 3',clone:true}), AO.shortName({name:'pintor Clon',clone:true}), AO.shortName({name:'pintor'})]"), ['⧉ un-nombre-l Clon 3', '⧉ pintor Clon', 'pintor'], 'la etiqueta 2D/3D no recorta «Clon»');
      await fits('ficha del clon'); await shot('4-ficha-clon');
      await b.ev("document.querySelector('#agentList .agent.clone').scrollIntoView()");
      await shot('5-lista-clon');

      // sin aviso de fin: la tarjeta lo dice y se puede resolver con teclado (botones)
      await hk('c37', { hook_event_name: 'SessionEnd' });
      await tab('board');
      const card = (t) => `.card.task[data-id="${t.id}"]`;
      assert.ok(await b.until(`!!document.querySelector(${q(card(a) + '.lost')}) && !!document.querySelector(${q(card(c) + '.lost')})`), `${W}: tarjetas sin aviso de fin`);
      assert.ok(/Sin aviso de fin/.test(await text(card(a))) && /no se marcó como hecha/.test(await text(card(a))), 'explica qué pasó');
      await b.ev(`document.querySelector(${q(card(a))}).scrollIntoView()`);
      await fits('sin aviso'); await clean('sin aviso'); await shot('6-sin-aviso');
      await b.ev(`document.querySelector(${q(card(a) + ' [data-lost=done]')}).click()`);
      assert.ok(await b.until(`!!document.querySelector(${q('[data-col=done] ' + card(a))})`), `${W}: «Ya está hecha»`);
      assert.ok(!/no se marcó como hecha/.test(await text(card(a))), 'en «Hecho» ya no dice que no se marcó');
      await b.ev(`document.querySelector(${q(card(c) + ' [data-lost=todo]')}).click()`);
      assert.ok(await b.until(`!!document.querySelector(${q('[data-col=todo] ' + card(c))}) && !document.querySelector('.card.task.lost')`), `${W}: vuelve a «Por hacer»`);

      assert.deepStrictEqual(b.errors(), [], W + ': sin errores de JavaScript');
      await b.close();
      await stop(o);
    }
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza de la prueba de pantalla: ' + problems.join('; '));
    else if (problems.length) console.error('  (limpieza tras fallo) ' + problems.join('; '));
  }
};
