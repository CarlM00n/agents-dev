'use strict';
// Correcciones de la ronda 5 de Copilot (experimental): el hook de Claude ejecutado por Copilot no manda contenido, tope y retiro de agentes gh:,
// «conectar» sin dejar basura ante un archivo raro, «estado» con enlace, y (con Chrome) pendientes/«anotada»/búsqueda/etiquetas 2D.
// Puertos propios 4757-4759 y 4776-4777, HOME temporal siempre. NO prueba un Copilot real.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, http, wait, stopSrv } = T;
  const ROOT = path.join(T.scriptsDir, '..');
  const cop = require(path.join(ROOT, 'lib', 'copilot.js'));
  const HOOK = path.join(ROOT, 'hooks', 'agent-office-report.js'), CLI = path.join(T.scriptsDir, 'copilot.js');
  const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));
  const run = (script, args, home, input, env) => new Promise((res) => {
    const base = { ...process.env, HOME: home, USERPROFILE: home };
    for (const k of Object.keys(base)) if (/^COPILOT_/.test(k)) delete base[k];
    const c = spawn(process.execPath, [script, ...args], { env: { ...base, ...(env || {}) } });
    let o = '', e = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (e += d));
    c.on('exit', (status) => res({ status, stdout: o, stderr: e })); c.stdin.end(input || '');
  });

  // ---- 1) el hook de Claude ejecutado por Copilot (COPILOT_HOOK_DIR) solo manda la marca mínima
  {
    const H = tmp('ao-q5-h-'), got = [];
    const stub = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => { got.push({ url: rq.url, body: b }); rs.end('{}'); }); });
    await new Promise((r) => stub.listen(4757, '127.0.0.1', r));
    try {
      const evt = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'S9', cwd: '/secreto/ruta', prompt: 'CLAVE-SECRETA-123', tool_result: 'CLAVE-SECRETA-123', transcript_path: '/secreto/t.jsonl', tool_input: { a: 'CLAVE-SECRETA-123' } });
      const r = await run(HOOK, ['4757'], H, evt, { COPILOT_HOOK_DIR: '/x' });
      assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '');
      assert.strictEqual(got.length, 1);
      assert.ok(!/CLAVE|secreto/.test(got[0].body), 'el prompt secreto no sale del proceso: ' + got[0].body);
      assert.deepStrictEqual(JSON.parse(got[0].body), { hook_event_name: 'UserPromptSubmit', session_id: 'S9', agent_office_source: 'copilot' });
      // sin COPILOT_HOOK_DIR (Claude de verdad) sigue mandando todo
      await run(HOOK, ['4757'], H, evt, {}); assert.ok(/CLAVE-SECRETA-123/.test(got[1].body), 'Claude normal no cambia');
    } finally { stub.close(); fs.rmSync(H, { recursive: true, force: true }); }
  }

  // ---- 2) conectar con archivo raro no deja la copia del script; estado con enlace lo dice
  {
    const H = tmp('ao-q5-c-'), file = cop.hooksFile({ home: H });
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{ roto');
      let r = await run(CLI, ['conectar'], H);
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(!fs.existsSync(cop.scriptFile({ home: H })), 'sin copia del script tras un error');
      assert.ok(!cop.isConnected({ home: H }));
      assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ roto', 'el archivo ajeno no se toca');
      fs.rmSync(file); fs.writeFileSync(file, JSON.stringify({ version: 1, hooks: [1] }));
      assert.strictEqual((await run(CLI, ['conectar'], H)).status, 1); assert.ok(!fs.existsSync(cop.scriptFile({ home: H })), 'formato raro: sin copia');
      // enlace
      const OUT = tmp('ao-q5-o-'); fs.writeFileSync(path.join(OUT, 'x.json'), '{}'); fs.rmSync(file); fs.symlinkSync(path.join(OUT, 'x.json'), file);
      assert.strictEqual((await run(CLI, ['conectar'], H)).status, 1); assert.ok(!fs.existsSync(cop.scriptFile({ home: H })), 'enlace: sin copia');
      r = await run(CLI, ['estado', '--puerto', '4759'], H);
      assert.ok(/es un enlace/.test(r.stdout), 'estado dice que hay un enlace: ' + r.stdout);
      assert.strictEqual(fs.readFileSync(path.join(OUT, 'x.json'), 'utf8'), '{}');
      fs.rmSync(OUT, { recursive: true, force: true });
      // si la copia ya existía de antes, se conserva
      fs.rmSync(file); cop.connect({ home: H }); fs.writeFileSync(file, '{ roto');
      assert.throws(() => cop.connect({ home: H }), (e) => e.code === 'BADJSON'); assert.ok(fs.existsSync(cop.scriptFile({ home: H })), 'copia previa se conserva');
    } finally { fs.rmSync(H, { recursive: true, force: true }); }
  }

  // ---- 3) servidor: tope de agentes gh: (12 por proyecto, 40 en total, carpeta ≤ 40) y retiro por falta de señal
  {
    const D = tmp('ao-q5-s-'), port = 4758, base = `http://127.0.0.1:${port}`;
    cop.connect({ home: D, port });
    const srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: String(port), OFFICE_DATA: path.join(D, 'data'), HOME: D, USERPROFILE: D, OFFICE_NO_SEED: '1', OFFICE_NO_AUTH: '1', OFFICE_COPILOT_STALE_MS: '2000' }, stdio: 'ignore' });
    try {
      for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/state')).ok) break; } catch { /* aún no */ } await wait(100); }
      const send = (b) => fetch(base + '/api/copilot/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      const gh = async () => ((await (await fetch(base + '/api/state')).json()).agents || []).filter((a) => a.source === 'copilot');
      for (let i = 0; i < 20; i++) await send({ event: 'SessionStart', sessionId: 'mismo' + i, project: 'unico', folder: 'proy' });
      let l = await gh();
      assert.strictEqual(l.length, 12, 'máximo 12 por proyecto: ' + l.length);
      assert.ok(l.some((a) => a.id === 'gh:mismo19') && !l.some((a) => a.id === 'gh:mismo0'), 'se retiran los más viejos');
      for (let i = 0; i < 60; i++) await send({ event: 'SessionStart', sessionId: 'v' + i, project: 'p' + i, folder: 'x'.repeat(500) });
      l = await gh();
      assert.ok(l.length <= 40 && l.some((a) => a.id === 'gh:v59'), 'máximo 40 en total: ' + l.length);
      assert.ok(l.every((a) => a.name.length <= 40), 'carpeta recortada');
      // sin señal: pasan a offline y luego se retiran (aquí 2 s en vez de 30 min)
      const t0 = Date.now(); let seenOff = false;
      while (Date.now() - t0 < 40000 && (await gh()).length) { if ((await gh()).some((a) => a.status === 'offline')) seenOff = true; await wait(500); }
      assert.ok(seenOff, 'primero pasan a offline');
      assert.strictEqual((await gh()).length, 0, 'luego se retiran: nunca quedan decenas acumuladas');
      // y uno que vuelve a hablar revive
      await send({ event: 'SessionStart', sessionId: 'vuelve', project: 'q', folder: 'otra' });
      assert.strictEqual((await gh())[0].status, 'idle');
    } finally { await stopSrv(srv, port); cop.disconnect({ home: D }); fs.rmSync(D, { recursive: true, force: true }); }
  }

  // ---- 4) pantalla (Chrome): pendientes, «anotada», búsqueda y etiquetas 2D sin solaparse
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  const rd = (f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
  assert.ok(rd('app.js').includes('Conéctalo') === false && rd('app.js').includes("'alas' : 'alo'") && !/Conecta\$\{/.test(rd('app.js')), 'Conéctalo / Conéctalas con tilde');
  assert.ok(rd('app.js').includes('obsOpenNote') && !rd('app.js').includes('ciérralo del todo y vuelve a abrirlo si acabas'), 'la nota de cerrar VS Code va en una línea aparte');
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Parte de PANTALLA de la prueba 44 omitida: no hay Chrome.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  let ok = false;
  try {
    for (const [w, port] of [[360, 4776], [725, 4777]]) {
      const o = await boot(port, { seed: false }), b = await browser(o.url, w);
      const J = async (m, p, body) => (await fetch(o.url + p.replace(/^\//, ''), { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
      const text = (sel) => `((document.querySelector(${JSON.stringify(sel)})||{}).innerText||'')`;
      const work = path.join(o.home, 'work'), mkd = (n) => { const d = path.join(work, n); fs.mkdirSync(d, { recursive: true }); return d; };
      // lista vacía solo con Copilot: «Conéctalo» y la nota aparte
      await J('POST', '/api/provider', { provider: 'none' }); await J('POST', '/api/copilot/connect', {});
      await b.ev("document.querySelector('[data-tab=agents]').click()");
      assert.ok(await b.until(`${text('#agentList')}.includes('Conéctalo') && ${text('#agentList')}.includes('Si acabas de conectar Copilot')`), w + ': texto vacío con tilde y nota aparte');
      assert.ok(await b.ev("!!document.querySelector('#agentList li.empty small.mut')"), 'la nota va en su propia línea');
      // Claude y Copilot con la misma clave
      await J('POST', '/api/provider', { provider: 'both' });
      const cid = 'cc:c1';
      await J('POST', '/api/hook', { hook_event_name: 'SessionStart', session_id: 'c1', cwd: mkd('agent-office') });
      await J('POST', '/api/copilot/hook', { sessionId: 'g1', folder: 'agent-office', project: 'pp', event: 'SessionStart' });
      await J('POST', '/api/copilot/hook', { sessionId: 'g2', folder: 'solo-copilot', project: 'p2', event: 'SessionStart' });
      await J('POST', '/api/tasks', { title: 'Pendiente de Claude', agent: cid });
      await J('POST', '/api/tasks', { title: 'Pendiente solo observado', agent: 'gh:g2' });
      assert.ok(await b.until("S.agents.length>=3 && S.tasks.length>=2"), 'datos cargados');
      // ficha del agente de Copilot con la misma clave que uno de Claude: sin los pendientes de Claude
      await b.ev("[...document.querySelectorAll('#agentList li.agent')].find(x=>x.innerText.includes('agent-office')&&x.innerText.includes('Copilot')).click()");
      assert.ok(await b.until("!!document.querySelector('#agentList li.detail:not([hidden])')"));
      assert.ok(await b.ev(`!${text('#agentList li.detail')}.includes('Pendiente de Claude') && ${text('#agentList li.detail')}.includes('solo se observa')`), w + ': la ficha de Copilot no muestra pendientes que no puede recibir');
      await b.ev("[...document.querySelectorAll('#agentList li.agent')].find(x=>x.innerText.includes('agent-office')&&x.innerText.includes('(claude)')&&!x.classList.contains('detail')).click()");
      assert.ok(await b.until(`${text('#agentList li.detail')}.includes('Pendiente de Claude')`), 'la de Claude sí los muestra');
      // tablero: «anotada» para clave solo Copilot, «por entregar» para la de Claude, y búsqueda
      await b.ev("document.querySelector('[data-tab=board]').click()");
      assert.ok(await b.until(`${text('#taskBoard')}.includes('Pendiente solo observado') && ${text('#taskBoard')}.includes('Pendiente de Claude')`), 'tareas en el tablero');
      const card = (t) => `[...document.querySelectorAll('#taskBoard .card')].find(c=>c.innerText.includes(${JSON.stringify(t)})).innerText`;
      assert.ok(await b.ev(`/anotada/.test(${card('Pendiente solo observado')}) && !/por entregar/.test(${card('Pendiente solo observado')})`), 'clave solo-Copilot: «anotada», no «por entregar»');
      assert.ok(await b.ev(`/por entregar/.test(${card('Pendiente de Claude')})`), 'clave con Claude: «por entregar»');
      const find = (q) => b.ev(`(()=>{const i=document.querySelector('#bFind');i.value=${JSON.stringify(q)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      await find('copilot');
      assert.ok(await b.until(`${text('#taskBoard')}.includes('Pendiente solo observado') && !${text('#taskBoard')}.includes('Pendiente de Claude')`), '«copilot» no encuentra tareas cuyo dueño visible es claude');
      // 2D: con varias etiquetas en una sala, ninguna se solapa con otra
      const dirs = ['uno-largo-proyecto', 'dos-largo-proyecto', 'tres-largo-proyecto', 'cuatro-largo-proy'];
      for (const [i, d] of dirs.entries()) await J('POST', '/api/copilot/hook', { sessionId: 'm' + i, folder: d, project: 'm' + i, event: 'SessionStart' });
      await b.ev("document.querySelector('[data-tab=agents]').click()");
      assert.ok(await b.until("S.agents.length>=7"));
      // En Linux (GitHub) el navegador sin pantalla sí tiene WebGL y abre el 3D: las etiquetas que se miden son las del 2D
      await b.ev("if (view === '3d') document.querySelector('#btnView').click()");
      assert.ok(await b.until("view === '2d'"), 'vista 2D');
      await wait(1200);
      const rects = await b.ev("JSON.stringify(namePills)");
      const list = JSON.parse(rects || '[]');
      assert.ok(list.length >= 5, 'etiquetas dibujadas: ' + list.length);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const p = list[i], q = list[j];
        assert.ok(!(p.x0 < q.x1 && p.x1 > q.x0 && p.y0 < q.y1 && p.y1 > q.y0), `${w}: etiquetas 2D solapadas ${JSON.stringify(p)} ${JSON.stringify(q)}`);
      }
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
