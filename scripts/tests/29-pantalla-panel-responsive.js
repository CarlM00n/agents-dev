'use strict';
// Panel responsive (pantalla): debajo de la vista 3D el panel ocupa el 100% del ancho (antes #side.wide se quedaba en ~62vw), los interruptores
// del Tablero van en una línea con la explicación debajo (nombre sin partir) y nada se sale ni hace scroll horizontal de 320 a 1440 px.
// Pantalla real con Chrome sin cabeza (CDP); se SALTA con aviso si no hay Chrome. Puerto propio 4764 (uno; comprobado libre antes y después).
// NO prueba: VS Code real, GPU ni lector de pantalla.
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const PUB = path.join(T.scriptsDir, '..', 'public');
  const css = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8'), board = fs.readFileSync(path.join(PUB, 'ui-board.js'), 'utf8');
  assert.ok(/aside, aside\.wide, #side\.wide \{ width: 100%/.test(css), 'el panel bajo la vista 3D ocupa el 100% (incluye #side.wide)');
  assert.ok((board.match(/<span class="swn">/g) || []).length === 7, 'los 7 interruptores del Tablero llevan el nombre en .swn');
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome (o Node sin WebSocket) en este equipo. Solo se comprobó el texto del CSS.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const MEAS = `(()=>{const W=document.documentElement.clientWidth;const a=document.querySelector('aside').getBoundingClientRect();
    const bad=[...document.querySelectorAll('aside *')].filter(x=>{const r=x.getBoundingClientRect();if(!r.width||x.closest('[hidden]')||(x.closest('details:not([open])')&&!x.closest('summary'))||x.closest('.mtwrap')||x.closest('pre')||x.closest('table'))return false;return r.right>W+1||r.left<-1}).slice(0,3).map(x=>x.tagName+'.'+x.className);
    const sws=[...document.querySelectorAll('#taskBoard .sw')].filter(x=>x.offsetParent);
    const split=sws.filter(s=>s.querySelector('.swn').getClientRects().length>1).length;
    return {W,page:document.documentElement.scrollWidth,asideW:Math.round(a.width),asideX:Math.round(a.left),bad,nsw:sws.length,split}})()`;
  let ok = false;
  try {
    const o = await boot(4764, { seed: false, preset: { 'settings.json': { teamSeeded: true, setupMode: 'scratch', providerChosen: true, provider: 'both' } } });
    const post = (u, b) => fetch(o.url + 'api/' + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    await post('tasks', { title: 'Revisar seguridad: comprobar al empezar que Node es 18 o más nuevo y avisar con un mensaje claro', key: 'qa-tester' });
    await post('ideas', { title: 'podemos hacer un test de la version 0.13.0 ya instalada, verifica que todo este bien antes de entregar' });
    for (const w of [320, 360, 480, 600, 725, 900, 1100, 1440]) {
      const b = await browser(o.url, w);
      assert.ok(await b.until("document.querySelectorAll('#tabs button').length>=5"), w + ' px: carga');
      for (const tab of ['agents', 'board', 'reports', 'meetings', 'config']) {
        await b.ev(`document.querySelector('[data-tab=${tab}]').click()`);
        assert.ok(await b.stable(`!document.querySelector('#tab-${tab}').hidden && (${tab !== 'board'} || document.querySelectorAll('#taskBoard .sw').length===7)`, 5), `${w} px ${tab}: se pinta`);
        const m = await b.ev(MEAS);
        assert.ok(m.page <= m.W, `${w} px ${tab}: sin scroll horizontal (${m.page} > ${m.W})`);
        assert.deepStrictEqual(m.bad, [], `${w} px ${tab}: nada fuera de pantalla`);
        if (w <= 860) assert.ok(m.asideX === 0 && m.asideW === m.W, `${w} px ${tab}: el panel debajo ocupa el 100% (${m.asideW} de ${m.W})`);
        else assert.ok(m.asideX > 0 && m.asideW < m.W, `${w} px ${tab}: en modo ancho el panel va al lado`);
        if (tab === 'board') { assert.strictEqual(m.nsw, 7, w + ' px: 7 interruptores'); assert.strictEqual(m.split, 0, w + ' px: ningún nombre de interruptor se parte en 2 líneas'); }
      }
      assert.deepStrictEqual(b.errors(), [], w + ' px: sin errores de JavaScript');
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
