'use strict';
// PANTALLA (QA de «estado de conexión», ronda 2): enlaces simbólicos con la MISMA regla que «Conectar» (dentro de la carpeta personal = normal;
// que sale = ilegible con su razón), archivo vacío (se puede conectar) y `[]` (no se toca, con «qué hacer»), «Reintentar» con nombre distinto por IA,
// «Falta instalar» (no «incompleta o vieja») con el archivo borrado a mano, aviso de varias líneas sin borde que cruza el texto (360 px)
// y paso 2 de la bienvenida que explica dónde se conectan Claude Code y Codex. Chrome sin cabeza (se SALTA si no hay). Puertos 4821-4822.
// NO prueba IAs reales ni lector de pantalla.
module.exports = async (T) => {
  const { assert, fs, os, path } = T;
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const lib = (n) => require(path.join(T.scriptsDir, '..', 'lib', n));
  const hooksLib = lib('hooks.js'), codex = lib('codex.js'), ag = lib('antigravity.js'), cop = lib('copilot.js');
  const text = (sel) => `((document.querySelector(${JSON.stringify(sel)})||{}).innerText||'')`;
  const vis = (sel) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});return !!e&&!e.hidden&&!!e.offsetParent})()`;
  const IA = { claude: '#pvStC', codex: '#pvStX', gemini: '#gmStatusP', copilot: '#cplStatusP' };
  const RETRY = { claude: '#pvRetryC', codex: '#pvRetryX', gemini: '#gmRetry', copilot: '#cplRetry' };
  const NAME = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', copilot: 'Copilot' };
  let ok = false;
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-47-fuera-'));
  try {
    // ============================ Ajustes
    const o = await boot(4821, { seed: false }), b = await browser(o.url, 360), H = o.home, home = { home: H };
    const J = async (m, p, body) => (await fetch(o.url + p.replace(/^\//, ''), { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
    const script = path.join(H, 'agent-office-report.js'); fs.writeFileSync(script, '// hook de prueba\n');
    const files = { claude: path.join(H, '.claude', 'settings.json'), codex: codex.hooksFile(home), gemini: ag.hooksFile(home), copilot: cop.hooksFile(home) };
    const reset = () => { for (const d of ['.claude', '.codex', '.gemini', '.copilot', '.agent-office']) fs.rmSync(path.join(H, d), { recursive: true, force: true }); for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H, d), { recursive: true }); };
    const all = (f) => { for (const [id, x] of Object.entries(files)) { fs.mkdirSync(path.dirname(x), { recursive: true }); f(x, id); } };
    const show = async () => { await b.ev("document.querySelector('[data-tab=config]').click()"); await new Promise((r) => setTimeout(r, 900)); await b.ev("window.dispatchEvent(new Event('focus'))"); };
    await J('POST', '/api/provider', { provider: 'both' }); await J('POST', '/api/gemini', { enabled: true }); await J('POST', '/api/copilot', { enabled: true });
    await b.reload();

    // enlace dentro de la carpeta personal hacia un archivo válido: se ve normal («Conectada»), igual que lo que hará «Conectar»
    reset(); hooksLib.install({ target: files.claude, scriptPath: script, port: o.port }); codex.installHooks({ ...home, scriptPath: script, port: o.port }); ag.connect({ ...home, port: o.port }); cop.connect({ ...home, port: o.port });
    const dot = path.join(H, 'dotfiles'); fs.mkdirSync(dot, { recursive: true });
    for (const [id, f] of Object.entries(files)) { const d = path.join(dot, id + '.json'); fs.copyFileSync(f, d); fs.rmSync(f); fs.symlinkSync(d, f); }
    await show();
    for (const [id, st] of Object.entries(IA)) assert.ok(await b.until(`${text(st)}.includes('Conectada')`), `${id}: enlace dentro del HOME = Conectada`);

    // enlace que sale de la carpeta personal: texto con la razón real (no «dañado o sin permisos») y solo «Reintentar NOMBRE»
    all((f, id) => { fs.rmSync(f, { force: true }); const d = path.join(OUT, id + '.json'); fs.writeFileSync(d, '{}'); fs.symlinkSync(d, f); });
    await show();
    for (const [id, st] of Object.entries(IA)) {
      assert.ok(await b.until(`${text(st)}.includes('es un enlace que sale de tu carpeta personal')`), `${id}: razón del enlace`);
      assert.ok(await b.ev(`!${text(st)}.includes('dañado ni sin permisos')`), `${id}: no dice «dañado»`);
      assert.strictEqual(await b.ev(text(RETRY[id])), 'Reintentar ' + NAME[id], `${id}: nombre del botón distinto`);
    }
    // el aviso de varias líneas es un recuadro (no una línea en línea que cruza el texto) a 360 px
    assert.ok(await b.ev("(()=>{const e=document.querySelector('#pvStC b.warn');const c=getComputedStyle(e);return c.display==='inline-block'})()"), 'b.warn dibuja un solo recuadro');

    // [] = formato inesperado: no se toca y dice qué hacer (renombrar o borrar)
    all((f) => { fs.rmSync(f, { force: true }); fs.writeFileSync(f, '[]'); });
    await show();
    for (const [id, st] of Object.entries(IA)) assert.ok(await b.until(`${text(st)}.includes('formato que no esperaba') && ${text(st)}.includes('renómbralo o bórralo')`), `${id}: [] con «qué hacer»`);
    for (const f of Object.values(files)) assert.strictEqual(fs.readFileSync(f, 'utf8'), '[]', 'no se sobrescribe');

    // archivo vacío: se puede conectar (no hay nada que perder) y lo dice
    all((f) => fs.writeFileSync(f, ''));
    await show();
    for (const [id, st] of Object.entries(IA)) assert.ok(await b.until(`${text(st)}.includes('está vacío') && !${vis(RETRY[id])}`), `${id}: vacío = conectable`);
    assert.ok(await b.click('#gmConn', `${text('#gmStatusP')}.includes('Conectada')`), 'Gemini se conecta sobre un archivo vacío');

    // archivo borrado a mano con la marca de «conectado»: «Falta instalar» (no «incompleta o vieja»)
    fs.rmSync(files.gemini);
    await show();
    assert.ok(await b.until(`${text('#gmStatusP')}.includes('Falta instalar') && !${text('#gmStatusP')}.includes('incompleta')`), 'Gemini borrado: Falta instalar');
    assert.deepStrictEqual(b.errors(), [], 'sin errores de JavaScript');
    await b.close(); await stop(o);

    // ============================ Bienvenida
    const o2 = await boot(4822, { seed: true }), b2 = await browser(o2.url, 360), H2 = o2.home;
    assert.ok(await b2.until(`${text('#mbody')}.includes('Paso 1 de 2') && !!document.querySelector('#wlBox')`), 'paso 1');
    for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H2, d), { recursive: true });
    fs.writeFileSync(path.join(H2, '.claude', 'settings.json'), '[]'); fs.writeFileSync(codex.hooksFile({ home: H2 }), '[]');
    assert.ok(await b2.click('#wlBox input[value=both]', "!!document.querySelector('#wlBox input[value=both]:checked')"), 'elige las dos');
    await new Promise((r) => setTimeout(r, 900)); await b2.ev("window.dispatchEvent(new Event('focus'))");
    assert.ok(await b2.until(`${text('#wlRetry')}==='Reintentar Claude Code y Codex'`), 'bienvenida: «Reintentar Claude Code y Codex»');
    // Gemini marcado y ninguna de Claude Code / Codex: el paso 2 explica dónde se conectan
    assert.ok(await b2.click('#wlBox input[value=none]', "!!document.querySelector('#wlBox input[value=none]:checked')"), 'elige ninguna');
    await b2.ev("document.querySelector('#wlGem').click()");
    assert.ok(await b2.until(`${vis('#wlGemSt')}`), 'Gemini marcado');
    assert.ok(await b2.click('#wlGo', `${text('#mbody')}.includes('Paso 2 de 2')`), 'paso 2');
    assert.ok(await b2.ev(`${text('#mbody')}.includes('Claude Code y Codex los conectas en Ajustes')`), 'paso 2 explica dónde conectar Claude Code y Codex');
    assert.deepStrictEqual(b2.errors(), [], 'sin errores de JavaScript (bienvenida)');
    await b2.close(); await stop(o2);
    ok = true;
  } finally {
    const problems = await cleanup();
    fs.rmSync(OUT, { recursive: true, force: true });
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza: ' + problems.join('; '));
    else if (problems.length) console.log('  ⚠ limpieza: ' + problems.join('; '));
  }
};
