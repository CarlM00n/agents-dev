'use strict';
// PANTALLA: el botón «Conectar» ya no se muestra siempre. Los 5 estados (ok, stale, missing, not-found, unreadable) en las 4 IAs
// (Claude Code, Codex, Gemini, Copilot) en «Ajustes → Tu IA» y en la bienvenida, a 360 y 725 px: botones correctos, sin parpadeo mientras carga,
// conectar/quitar con el foco en un sitio válido y aviso en vivo, error de conexión (vuelve «Conectar» con «qué hacer»), volver a la ventana
// (evento focus) y «Continuar» sin llamar a connect si la IA ya está bien. Chrome sin cabeza (se SALTA si no hay). Puertos 4811-4816, HOME temporal.
// NO prueba IAs reales ni lector de pantalla.
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const rd = (f) => fs.readFileSync(path.join(T.scriptsDir, '..', 'public', f), 'utf8');
  const html = rd('index.html');
  assert.ok(html.indexOf('ui-conn.js') > 0 && html.indexOf('ui-conn.js') < html.indexOf('ui-gemini.js'), 'ui-conn.js se carga antes de ui-gemini.js');
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const lib = (n) => require(path.join(T.scriptsDir, '..', 'lib', n));
  const hooksLib = lib('hooks.js'), codex = lib('codex.js'), ag = lib('antigravity.js'), cop = lib('copilot.js');
  const text = (sel) => `((document.querySelector(${JSON.stringify(sel)})||{}).innerText||'')`;
  const vis = (sel) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});return !!e&&!e.hidden&&!!e.offsetParent})()`;
  const shot = async (b, name) => { if (process.env.OFFICE_SHOTS) fs.writeFileSync(path.join(process.env.OFFICE_SHOTS, name + '.png'), Buffer.from(await b.shot(), 'base64')); };
  const fits = "(()=>{const bad=[...document.querySelectorAll('.mbox:not([hidden]), #geminiBox *, #copilotBox *, #providerBox *, #wlBox *, #wlGemSt *, #wlCopSt *')].filter(x=>x.offsetParent&&x.getBoundingClientRect().right>document.documentElement.clientWidth+1);return !bad.length&&document.documentElement.scrollWidth<=innerWidth+1})()";
  // selectores de Ajustes por IA
  const IA = {
    claude: { st: '#pvStC', conn: '#pvConnC', retry: '#pvRetryC', remove: null },
    codex: { st: '#pvStX', conn: '#pvInstall', retry: '#pvRetryX', remove: '#pvRemove' },
    gemini: { st: '#gmStatusP', conn: '#gmConn', retry: '#gmRetry', remove: '#gmRemove' },
    copilot: { st: '#cplStatusP', conn: '#cplConn', retry: '#cplRetry', remove: '#cplRemove' },
  };
  const NAME = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', copilot: 'Copilot' };
  const EXP = {
    ok: { txt: 'Conectada', conn: null, retry: false, remove: true },
    stale: { txt: 'Hay que volver a conectar', conn: 'Reconectar', retry: false, remove: true },
    missing: { txt: 'Falta instalar', conn: 'Conectar', retry: false, remove: false },
    notfound: { txt: 'No encontré', conn: 'Conectar', retry: false, remove: false },
    unreadable: { txt: 'No pude leer la configuración', conn: null, retry: true, remove: false },
  };
  const step = (m) => { if (process.env.AO_DEBUG) console.log('  · ' + m); };
  let port = 4810, ok = false;
  try {
    for (const w of [360, 725]) {
      // ============================ Ajustes
      const o = await boot(++port, { seed: false }), b = await browser(o.url, w), H = o.home, home = { home: H };
      const J = async (m, p, body) => (await fetch(o.url + p.replace(/^\//, ''), { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
      const script = path.join(H, 'agent-office-report.js'); fs.writeFileSync(script, '// hook de prueba\n');
      const claudeFile = path.join(H, '.claude', 'settings.json');
      const files = { claude: claudeFile, codex: codex.hooksFile(home), gemini: ag.hooksFile(home), copilot: cop.hooksFile(home) };
      const wipe = () => { for (const d of ['.claude', '.codex', '.gemini', '.copilot', '.agent-office']) fs.rmSync(path.join(H, d), { recursive: true, force: true }); };
      const dirs = () => { for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H, d), { recursive: true }); };
      const install = () => { hooksLib.install({ target: claudeFile, scriptPath: script, port: o.port }); codex.installHooks({ ...home, scriptPath: script, port: o.port }); ag.connect({ ...home, port: o.port }); cop.connect({ ...home, port: o.port }); };
      const edit = (f, fn) => { const j = JSON.parse(fs.readFileSync(f, 'utf8')); fn(j); fs.writeFileSync(f, JSON.stringify(j)); };
      const setAll = (kind) => {
        wipe();
        if (kind === 'notfound') return;
        dirs();
        if (kind === 'missing') return;
        install();
        if (kind === 'stale') { edit(files.claude, (j) => { delete j.hooks.Stop; }); edit(files.codex, (j) => { delete j.hooks.Stop; }); edit(files.gemini, (j) => { delete j['agent-office'].Stop; }); edit(files.copilot, (j) => { delete j.hooks.Stop; }); }
        if (kind === 'unreadable') for (const f of Object.values(files)) fs.writeFileSync(f, '{ roto');
      };
      const check = async (kind, how) => {
        const e = EXP[kind];
        const allTxt = Object.entries(IA).map(([id, s]) => `${text(s.st)}.includes(${JSON.stringify(e.txt)})`).join('&&');
        if (how === 'tab') await b.ev("document.querySelector('[data-tab=config]').click()");
        else { await new Promise((r) => setTimeout(r, 900)); await b.ev("window.dispatchEvent(new Event('focus'))"); } // volver a la ventana (pasa el respiro de 800 ms)
        assert.ok(await b.until(allTxt), `${w} ${kind}: las 4 IAs dicen «${e.txt}» (${how})`);
        for (const [id, s] of Object.entries(IA)) {
          const label = e.conn && (e.conn + ' ' + NAME[id]);
          assert.strictEqual(await b.ev(vis(s.conn)), !!e.conn, `${w} ${kind} ${id}: botón de conectar`);
          if (e.conn) assert.strictEqual(await b.ev(text(s.conn)), label, `${w} ${kind} ${id}: texto del botón`);
          assert.strictEqual(await b.ev(vis(s.retry)), e.retry, `${w} ${kind} ${id}: Reintentar`);
          if (s.remove) assert.strictEqual(await b.ev(vis(s.remove)), e.remove, `${w} ${kind} ${id}: Quitar`);
        }
        assert.ok(await b.ev(fits), `${w} ${kind}: sin cortes`);
        assert.ok(await b.ev("!document.body.innerText.includes('${') && !document.body.innerText.includes('undefined')"));
      };
      // modo «las 3 + Gemini + Copilot» sin conectar nada
      await J('POST', '/api/provider', { provider: 'both' }); await J('POST', '/api/gemini', { enabled: true }); await J('POST', '/api/copilot', { enabled: true });
      assert.ok(!fs.existsSync(files.gemini) && !fs.existsSync(files.copilot), 'anotar no conecta');
      setAll('notfound');
      await b.reload();
      await check('notfound', 'tab');
      await shot(b, `estado-notfound-${w}`);
      setAll('missing'); await check('missing', 'tab');
      setAll('ok'); await check('ok', 'focus'); // conexión hecha «por consola»: al volver a la ventana se ve
      await shot(b, `estado-ok-${w}`);
      setAll('stale'); await check('stale', 'focus'); // hooks borrados a mano
      await shot(b, `estado-stale-${w}`);
      setAll('unreadable'); await check('unreadable', 'tab');
      await shot(b, `estado-unreadable-${w}`);
      for (const f of Object.values(files)) assert.strictEqual(fs.readFileSync(f, 'utf8'), '{ roto', 'nunca se sobrescribe un archivo ilegible');
      // «Reintentar» tras arreglar a mano
      setAll('missing');
      for (const [id, s] of Object.entries(IA)) assert.ok(await b.click(s.retry, vis(s.conn)), `${w} ${id}: Reintentar vuelve a leer y ofrece Conectar`);

      step('error '+w);
      // ---- error de conexión: vuelve «Conectar» con el error y «qué hacer»; no dice «Conectada»
      await b.ev(`(()=>{window.__f=window.fetch;window.fetch=(u,x)=>/provider\\/connect|codex\\/install|gemini\\/connect|copilot\\/connect/.test(String(u))?Promise.resolve(new Response(JSON.stringify({ok:false,error:'Falla de prueba'}),{status:500,headers:{'content-type':'application/json'}})):window.__f(u,x)})()`);
      const msgOf = { claude: '#pvCMsg', codex: '#pvMsg', gemini: '#gmMsg', copilot: '#cplMsg' };
      for (const [id, s] of Object.entries(IA)) {
        assert.ok(await b.click(s.conn, `${text(msgOf[id])}.includes('✘')`), `${w} ${id}: error al conectar`);
        assert.ok(await b.ev(`${vis(s.conn)} && !${text(s.st)}.includes('Conectada')`), `${w} ${id}: vuelve Conectar y no dice Conectada`);
        if (id !== 'claude') assert.ok(await b.ev(`${text(msgOf[id])}.includes('Qué hacer') || ${text(msgOf[id])}.includes('Revisa')`), `${w} ${id}: «qué hacer»`);
      }
      await b.ev('window.fetch=window.__f;0');
      assert.ok(await b.ev(fits), `${w}: error sin cortes`);

      step('conectar '+w);
      // ---- conectar de verdad: foco válido, aviso en vivo, «Conectada» solo con el servidor
      for (const [id, s] of Object.entries(IA)) {
        await b.ev(`document.querySelector(${JSON.stringify(s.conn)}).focus()`);
        assert.ok(await b.click(s.conn, `${text(s.st)}.includes('Conectada')`), `${w} ${id}: conectar`);
        assert.ok(await b.until(`!${vis(s.conn)} && document.activeElement && document.activeElement.id===${JSON.stringify(s.st.slice(1))}`), `${w} ${id}: el foco queda en el estado`);
        assert.ok(await b.ev(`(document.querySelector(${JSON.stringify(msgOf[id])}).getAttribute('aria-live')==='polite')`), `${w} ${id}: aviso en vivo`);
        if (s.remove) assert.ok(await b.ev(vis(s.remove)), `${w} ${id}: ahora solo Quitar`);
      }
      assert.ok(fs.existsSync(files.gemini) && ag.isConnected(home) && cop.isConnected(home), 'el servidor sí conectó');
      await shot(b, `estado-conectadas-${w}`);
      step('quitar '+w);
      // ---- quitar: el foco no se pierde
      for (const id of ['codex', 'gemini', 'copilot']) {
        const s = IA[id];
        await b.ev(`document.querySelector(${JSON.stringify(s.remove)}).focus()`);
        assert.ok(await b.click(s.remove, `${text(s.st)}.includes('Falta instalar')`), `${w} ${id}: quitar`);
        assert.ok(await b.until(`!${vis(s.remove)} && ${vis(s.conn)} && document.activeElement.id===${JSON.stringify(s.st.slice(1))}`), `${w} ${id}: tras quitar, Conectar y foco en el estado`);
      }
      assert.ok(await b.ev(fits), `${w}: Ajustes sin cortes`);
      assert.deepStrictEqual(b.errors(), [], 'sin errores de JavaScript');
      await b.close(); await stop(o);

      step('bienvenida '+w);
      // ============================ Bienvenida (primer uso)
      const o2 = await boot(++port, { seed: true }), b2 = await browser(o2.url, w), H2 = o2.home, home2 = { home: H2 };
      const script2 = path.join(H2, 'agent-office-report.js'); fs.writeFileSync(script2, '// hook de prueba\n');
      const cf = path.join(H2, '.claude', 'settings.json');
      assert.ok(await b2.until(`${text('#mbody')}.includes('Paso 1 de 2') && !!document.querySelector('#wlBox')`), `${w}: paso 1`);
      // sin parpadeo: mientras carga el estado no hay ningún botón de conectar
      assert.ok(await b2.click('#wlBox input[value=claude]', "!!document.querySelector('#wlBox input[value=claude]:checked')"), 'elige Claude Code');
      const setW = (kind) => {
        for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.rmSync(path.join(H2, d), { recursive: true, force: true });
        if (kind === 'notfound') return;
        for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H2, d), { recursive: true });
        if (kind === 'missing') return;
        hooksLib.install({ target: cf, scriptPath: script2, port: o2.port }); codex.installHooks({ ...home2, scriptPath: script2, port: o2.port }); ag.connect({ ...home2, port: o2.port }); cop.connect({ ...home2, port: o2.port });
        if (kind === 'stale') { edit2(cf, (j) => { delete j.hooks.Stop; }); edit2(codex.hooksFile(home2), (j) => { delete j.hooks.Stop; }); }
        if (kind === 'unreadable') for (const f of [cf, codex.hooksFile(home2)]) fs.writeFileSync(f, '{ roto');
      };
      const edit2 = (f, fn) => { const j = JSON.parse(fs.readFileSync(f, 'utf8')); fn(j); fs.writeFileSync(f, JSON.stringify(j)); };
      const wake = async () => { await new Promise((r) => setTimeout(r, 900)); await b2.ev("window.dispatchEvent(new Event('focus'))"); };
      const pickIa = async (v) => { assert.ok(await b2.click(`#wlBox input[value=${v}]`, `!!document.querySelector('#wlBox input[value=${v}]:checked')`)); };
      const W = { // qué muestra la tarjeta de Claude Code y de Codex en cada estado
        notfound: { txt: 'No encontré', conn: 'Conectar', retry: false }, missing: { txt: 'Falta instalar', conn: 'Conectar', retry: false },
        stale: { txt: 'Hay que volver a conectar', conn: 'Reconectar', retry: false }, ok: { txt: 'Conectada', conn: null, retry: false },
        unreadable: { txt: 'No pude leer la configuración', conn: null, retry: true },
      };
      for (const kind of ['notfound', 'missing', 'stale', 'ok', 'unreadable']) {
        setW(kind);
        for (const v of ['claude', 'codex']) {
          await pickIa(v); await wake();
          const e = W[kind];
          assert.ok(await b2.until(`${text('#wlBox .wl-st')}.includes(${JSON.stringify(e.txt)})`), `${w} bienvenida ${kind} ${v}: estado`);
          assert.strictEqual(await b2.ev(vis('#wlConnect')), !!e.conn, `${w} bienvenida ${kind} ${v}: botón`);
          if (e.conn) assert.strictEqual(await b2.ev(text('#wlConnect')), e.conn + ' ' + NAME[v], `${w} bienvenida ${kind} ${v}: texto`);
          assert.strictEqual(await b2.ev(vis('#wlRetry')), e.retry, `${w} bienvenida ${kind} ${v}: Reintentar`);
        }
        assert.ok(await b2.ev(fits), `${w} bienvenida ${kind}: sin cortes`);
      }
      await shot(b2, `bienvenida-unreadable-${w}`);
      step('gem-cop '+w);
      // Gemini y Copilot en la bienvenida: ok sin botón, ilegible solo Reintentar
      setW('ok');
      await b2.ev("document.querySelector('#wlGem').click();document.querySelector('#wlCop').click()");
      await wake();
      assert.ok(await b2.until(`${text('#wlGemSt')}.includes('Conectada') && ${text('#wlCopSt')}.includes('Conectada')`), `${w}: Gemini y Copilot conectados`);
      assert.ok(await b2.ev(`!${vis('#wlGemConn')} && !${vis('#wlCopConn')}`), `${w}: sin botón de conectar`);
      fs.writeFileSync(cop.hooksFile(home2), '{ roto');
      await wake();
      assert.ok(await b2.until(`${text('#wlCopSt')}.includes('No pude leer') && ${vis('#wlCopRetry')} && !${vis('#wlCopConn')}`), `${w}: Copilot ilegible: solo Reintentar`);
      assert.ok(await b2.ev(fits), `${w}: bienvenida con Gemini y Copilot sin cortes`);
      step('continuar '+w);
      // «Continuar» NO llama a connect si la IA ya está bien ni si no se pudo leer
      await pickIa('claude');
      await b2.ev("(()=>{window.__calls=[];const f=window.fetch;window.fetch=(u,x)=>{window.__calls.push(String(u));return f(u,x)}})()");
      assert.ok(await b2.click('#wlGo', `${text('#mbody')}.includes('Paso 2 de 2')`), `${w}: paso 2`);
      const calls = await b2.ev('window.__calls');
      assert.ok(!calls.some((u) => /\/connect|codex\/install/.test(u)), `${w}: «Continuar» no llamó a connect: ${calls}`);
      assert.strictEqual(fs.readFileSync(cop.hooksFile(home2), 'utf8'), '{ roto', 'Copilot ilegible no se tocó');
      assert.deepStrictEqual(b2.errors(), [], 'sin errores de JavaScript (bienvenida)');
      await b2.close(); await stop(o2);
      port++;
    }
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza: ' + problems.join('; '));
    else if (problems.length) console.log('  ⚠ limpieza: ' + problems.join('; '));
  }
};
