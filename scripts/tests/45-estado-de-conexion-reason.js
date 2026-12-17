'use strict';
// Campo aditivo `reason` (ok | stale | missing | not-found | unreadable) en el estado de las 4 IAs
// (GET /api/provider/status, /api/gemini/status, /api/copilot/status) y `missingEvents` en Gemini y Copilot.
// Servidor propio en el puerto 4802 con HOME temporal y PATH vacío (no ve ninguna IA real). NO prueba IAs reales.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait } = T;
  const lib = (n) => require(path.join(T.scriptsDir, '..', 'lib', n));
  const hooksLib = lib('hooks.js'), codex = lib('codex.js'), ag = lib('antigravity.js'), cop = lib('copilot.js');
  const PORT = 4802;
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-reason-')), EMPTY = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-path-'));
  const env = { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: path.join(H, 'data'), HOME: H, USERPROFILE: H, PATH: EMPTY };
  for (const k of ['OFFICE_CLAUDE_DIR', 'CODEX_HOME', 'OFFICE_NO_SEED']) delete env[k];
  for (const k of Object.keys(env)) if (/^COPILOT_/.test(k)) delete env[k];
  const get = async (p) => (await fetch(`http://127.0.0.1:${PORT}${p}`)).json();
  const script = path.join(H, 'agent-office-report.js'); fs.writeFileSync(script, '// hook de prueba\n');
  const wipe = () => { for (const d of ['.claude', '.codex', '.gemini', '.copilot', '.agent-office']) fs.rmSync(path.join(H, d), { recursive: true, force: true }); };
  const o = { home: H };
  const srv = spawn(process.execPath, [path.join(T.scriptsDir, '..', 'server', 'server.js')], { env, stdio: 'ignore' });
  try {
    let up = false;
    for (let i = 0; i < 50 && !up; i++) { try { await get('/api/state'); up = true; } catch { await wait(100); } }
    assert.ok(up, 'el servidor de la prueba no arrancó');
    const all = async () => ({ p: await get('/api/provider/status'), g: await get('/api/gemini/status'), c: await get('/api/copilot/status') });
    const reasons = async () => { const a = await all(); return [a.p.ias.claude.reason, a.p.ias.codex.reason, a.g.reason, a.c.reason]; };
    const claudeFile = path.join(H, '.claude', 'settings.json');
    const write = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
    const edit = (f, fn) => { const j = JSON.parse(fs.readFileSync(f, 'utf8')); fn(j); fs.writeFileSync(f, JSON.stringify(j)); };

    // ---- not-found: no hay nada
    wipe();
    assert.deepStrictEqual(await reasons(), ['not-found', 'not-found', 'not-found', 'not-found']);
    // los campos de siempre siguen igual
    let a = await all();
    assert.deepStrictEqual([a.p.ias.claude.state, a.p.ias.claude.label, a.g.state, a.g.label, a.c.state, a.c.label], ['not-found', 'No encontrada', 'not-found', 'No encontrada', 'not-found', 'No encontrada']);
    assert.deepStrictEqual(a.g.missingEvents, []); assert.deepStrictEqual(a.c.missingEvents, []);

    // ---- missing: la IA existe pero no está conectada
    for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H, d), { recursive: true });
    assert.deepStrictEqual(await reasons(), ['missing', 'missing', 'missing', 'missing']);
    a = await all();
    assert.deepStrictEqual([a.p.ias.claude.state, a.p.ias.claude.label, a.g.state, a.g.label, a.c.state, a.c.label], ['needs-install', 'Falta instalar', 'needs-install', 'Falta instalar', 'needs-install', 'Falta instalar']);

    // ---- ok: conectadas y completas
    hooksLib.install({ target: claudeFile, scriptPath: script, port: PORT });
    codex.installHooks({ ...o, scriptPath: script, port: PORT });
    ag.connect({ ...o, port: PORT }); cop.connect({ ...o, port: PORT });
    assert.deepStrictEqual(await reasons(), ['ok', 'ok', 'ok', 'ok']);
    a = await all();
    assert.deepStrictEqual([a.p.ias.claude.state, a.p.ias.claude.label, a.g.state, a.g.label, a.c.state, a.c.label], ['connected', 'Conectada', 'connected', 'Conectada', 'connected', 'Conectada']);
    assert.ok(a.g.hooksInstalled && a.g.connected && a.g.readable && a.c.hooksInstalled && a.c.readable);
    assert.ok(!JSON.stringify(a).includes(H), 'no se muestran rutas completas');

    // ---- stale: faltan eventos
    edit(claudeFile, (j) => { delete j.hooks.Stop; });
    edit(codex.hooksFile(o), (j) => { delete j.hooks.Stop; });
    edit(ag.hooksFile(o), (j) => { delete j['agent-office'].Stop; });
    edit(cop.hooksFile(o), (j) => { delete j.hooks.Stop; });
    assert.deepStrictEqual(await reasons(), ['stale', 'stale', 'stale', 'stale']);
    a = await all();
    assert.ok(a.p.ias.claude.missingEvents.includes('Stop') && a.p.ias.codex.missingEvents.includes('Stop'));
    assert.deepStrictEqual(a.g.missingEvents, ['Stop']); assert.deepStrictEqual(a.c.missingEvents, ['Stop']);
    // `state` no cambia: en Gemini y Copilot los eventos que faltan solo se ven en reason/missingEvents
    assert.ok(a.p.ias.claude.state === 'needs-install' && a.g.state === 'connected' && a.c.state === 'connected');

    // ---- stale: puerto distinto (Gemini y Copilot)
    ag.connect({ ...o, port: 4747 }); cop.connect({ ...o, port: 4747 });
    a = await all();
    assert.strictEqual(a.g.reason, 'stale'); assert.strictEqual(a.c.reason, 'stale'); assert.deepStrictEqual(a.g.missingEvents, []);
    // ---- stale: falta el Node o el script (rutas que ya no existen)
    ag.connect({ ...o, port: PORT }); cop.connect({ ...o, port: PORT });
    assert.deepStrictEqual((await reasons()).slice(2), ['ok', 'ok']);
    fs.rmSync(ag.scriptFile(o)); fs.rmSync(cop.scriptFile(o));
    assert.deepStrictEqual((await reasons()).slice(2), ['stale', 'stale']);

    // ---- unreadable: archivo roto, y no se sobrescribe
    wipe(); for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H, d), { recursive: true });
    ag.connect({ ...o, port: PORT }); cop.connect({ ...o, port: PORT });
    const bad = '{ esto no es json';
    const files = [claudeFile, codex.hooksFile(o), ag.hooksFile(o), cop.hooksFile(o)];
    for (const f of files) write(f, bad);
    assert.deepStrictEqual(await reasons(), ['unreadable', 'unreadable', 'unreadable', 'unreadable']);
    for (const f of files) assert.strictEqual(fs.readFileSync(f, 'utf8'), bad, 'no se sobrescribe ' + path.basename(f));
    // ---- enlaces: MISMA regla que «Conectar» (hooksLib.resolveLink). Un enlace que queda dentro de la carpeta personal se sigue
    // (dotfiles) y se muestra normal; uno que sale de ella, roto o a algo que no es un archivo = ilegible y no se toca.
    const post = async (p2, body) => { const r = await fetch(`http://127.0.0.1:${PORT}${p2}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); let j = null; try { j = await r.json(); } catch { /* sin cuerpo */ } return { status: r.status, body: j }; };
    const dot = path.join(H, 'dotfiles'); fs.mkdirSync(dot, { recursive: true });
    const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-fuera-'));
    const names = ['claude', 'codex', 'gemini', 'copilot'];
    const setLinks = (dirOf) => { for (const [i, f] of files.entries()) { fs.rmSync(f, { force: true }); fs.symlinkSync(path.join(dirOf, names[i] + '.json'), f); } };
    const detail = async () => { const x = await all(); return [x.p.ias.claude.detail, x.p.ias.codex.detail, x.g.detail, x.c.detail]; };
    // 1) enlace dentro de la carpeta personal hacia un archivo con contenido válido: se lee y se muestra normal (ok)
    wipe(); for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H, d), { recursive: true });
    hooksLib.install({ target: claudeFile, scriptPath: script, port: PORT }); codex.installHooks({ ...o, scriptPath: script, port: PORT });
    ag.connect({ ...o, port: PORT }); cop.connect({ ...o, port: PORT });
    for (const [i, f] of files.entries()) { const dest = path.join(dot, names[i] + '.json'); fs.copyFileSync(f, dest); fs.rmSync(f); fs.symlinkSync(dest, f); }
    assert.deepStrictEqual(await reasons(), ['ok', 'ok', 'ok', 'ok'], 'enlace dentro del HOME a un archivo válido = normal');
    assert.deepStrictEqual(await detail(), ['', '', '', '']);
    // y con el archivo destino vacío de nuestros hooks (solo {}) = «missing», conectable
    for (const [i] of files.entries()) fs.writeFileSync(path.join(dot, names[i] + '.json'), '{}');
    assert.deepStrictEqual(await reasons(), ['missing', 'missing', 'missing', 'missing']);
    // /connect escribe a través del enlace (el enlace sigue siendo enlace) y la pantalla pasa a ok
    for (const r of [await post('/api/provider/connect', { provider: 'both' }), await post('/api/gemini/connect'), await post('/api/copilot/connect')]) assert.ok(r.body && r.body.ok, JSON.stringify(r.body));
    assert.deepStrictEqual(await reasons(), ['ok', 'ok', 'ok', 'ok']);
    for (const f of files) assert.ok(fs.lstatSync(f).isSymbolicLink(), 'el enlace se conserva: ' + path.basename(f));
    // 2) enlace que sale de la carpeta personal: ilegible, con la razón en `detail`, y /connect directo lo rechaza sin tocar nada
    for (const f of files) fs.rmSync(f, { force: true });
    for (const [i, f] of files.entries()) { fs.writeFileSync(path.join(OUT, names[i] + '.json'), '{}'); fs.symlinkSync(path.join(OUT, names[i] + '.json'), f); }
    assert.deepStrictEqual(await reasons(), ['unreadable', 'unreadable', 'unreadable', 'unreadable']);
    assert.deepStrictEqual(await detail(), ['link-out', 'link-out', 'link-out', 'link-out']);
    const pc = await post('/api/provider/connect', { provider: 'both' }), pg = await post('/api/gemini/connect'), pk = await post('/api/copilot/connect');
    assert.ok(pc.body && pc.body.ok === false && pc.body.results.claude.code === 'LINK' && pc.body.results.codex.code === 'LINK', JSON.stringify(pc.body));
    assert.ok(/sale de tu carpeta personal/.test(pc.body.results.claude.error), pc.body.results.claude.error);
    for (const r of [pg, pk]) assert.ok(r.status === 400 && r.body.code === 'LINK', JSON.stringify(r.body));
    for (const n of names) assert.strictEqual(fs.readFileSync(path.join(OUT, n + '.json'), 'utf8'), '{}', 'el archivo de fuera no se tocó: ' + n);
    // enlace roto y enlace a una carpeta
    for (const f of files) fs.rmSync(f, { force: true });
    for (const [i, f] of files.entries()) fs.symlinkSync(path.join(H, 'no-existe-' + names[i]), f);
    assert.deepStrictEqual(await detail(), ['link-broken', 'link-broken', 'link-broken', 'link-broken']);
    for (const f of files) fs.rmSync(f, { force: true });
    for (const f of files) fs.symlinkSync(dot, f);
    assert.deepStrictEqual(await reasons(), ['unreadable', 'unreadable', 'unreadable', 'unreadable']);
    assert.deepStrictEqual(await detail(), ['link-nofile', 'link-nofile', 'link-nofile', 'link-nofile']);
    assert.ok(!JSON.stringify(await all()).includes(H), 'no se muestran rutas completas');
    fs.rmSync(OUT, { recursive: true, force: true });

    // ---- /connect directo contra JSON roto: no cambia nada
    wipe(); for (const d of ['.claude', '.codex', '.gemini', '.copilot']) fs.mkdirSync(path.join(H, d), { recursive: true });
    for (const f of files) write(f, bad);
    const bc = await post('/api/provider/connect', { provider: 'both' }), bg = await post('/api/gemini/connect'), bk = await post('/api/copilot/connect');
    assert.ok(bc.body.results.claude.code === 'BADJSON' && bc.body.results.codex.code === 'BADJSON' && bg.body.code === 'BADJSON' && bk.body.code === 'BADJSON', JSON.stringify([bc.body, bg.body, bk.body]));
    for (const f of files) assert.strictEqual(fs.readFileSync(f, 'utf8'), bad, 'JSON roto intacto ' + path.basename(f));
    assert.deepStrictEqual(await detail(), ['bad', 'bad', 'bad', 'bad']);

    // ---- formato inesperado ([]): ilegible, NO se sobrescribe, y el texto dice qué hacer
    for (const f of files) write(f, '[]');
    assert.deepStrictEqual(await reasons(), ['unreadable', 'unreadable', 'unreadable', 'unreadable']);
    assert.deepStrictEqual(await detail(), ['format', 'format', 'format', 'format']);
    const fc = await post('/api/provider/connect', { provider: 'both' }), fg = await post('/api/gemini/connect'), fk = await post('/api/copilot/connect');
    assert.ok(fc.body.results.claude.code === 'BADJSON' && fc.body.results.codex.code === 'BADJSON' && fg.body.code === 'BADJSON' && fk.body.code === 'BADJSON', JSON.stringify([fc.body, fg.body, fk.body]));
    for (const f of files) assert.strictEqual(fs.readFileSync(f, 'utf8'), '[]', '[] intacto ' + path.basename(f));
    // «hooks» que no es un objeto en Claude, Codex y Copilot: también ilegible (es lo que /connect rechazaría)
    write(claudeFile, '{"hooks":[]}'); write(codex.hooksFile(o), '{"hooks":[]}'); write(cop.hooksFile(o), '{"hooks":[]}');
    assert.deepStrictEqual(await reasons(), ['unreadable', 'unreadable', 'unreadable', 'unreadable']);

    // ---- archivo vacío (0 bytes o solo espacios): no hay nada que perder, se puede conectar y queda ok
    for (const f of files) write(f, '');
    assert.deepStrictEqual(await reasons(), ['missing', 'missing', 'missing', 'missing']);
    assert.deepStrictEqual(await detail(), ['empty', 'empty', 'empty', 'empty']);
    write(claudeFile, '  \n'); assert.strictEqual((await all()).p.ias.claude.reason, 'missing');
    for (const f of files) write(f, '');
    for (const r of [await post('/api/provider/connect', { provider: 'both' }), await post('/api/gemini/connect'), await post('/api/copilot/connect')]) assert.ok(r.body && r.body.ok, JSON.stringify(r.body));
    assert.deepStrictEqual(await reasons(), ['ok', 'ok', 'ok', 'ok']);

    // ---- archivo borrado a mano con la marca de «conectado»: «Falta instalar» (igual que Claude y Codex), no «incompleta o vieja»
    for (const f of [ag.hooksFile(o), cop.hooksFile(o)]) fs.rmSync(f);
    a = await all();
    assert.deepStrictEqual([a.g.reason, a.c.reason, a.g.label, a.c.label], ['missing', 'missing', 'Falta instalar', 'Falta instalar']);
    fs.rmSync(claudeFile); fs.rmSync(codex.hooksFile(o));
    a = await all();
    assert.deepStrictEqual([a.p.ias.claude.reason, a.p.ias.codex.reason, a.p.ias.claude.label, a.p.ias.codex.label], ['missing', 'missing', 'Falta instalar', 'Falta instalar']);
    // ---- mensajes de error de escritura: «No se pudo X. Qué hacer: …» con el consejo real (permisos) en las 4 IAs
    const U = require(path.join(T.scriptsDir, '..', 'server', 'utils.js'));
    const perm = U.writeFailText({ code: 'EACCES' }, 'conectar', 'Codex', '~/.codex'), gen = U.writeFailText({ code: 'ENOSPC' }, 'conectar', 'Claude Code', '~/.claude');
    assert.ok(/^No se pudo conectar Codex\. Qué hacer: .*permiso de escritura/.test(perm), perm);
    assert.ok(/^No se pudo conectar Claude Code\. Qué hacer: revisa que ~\/\.claude se pueda escribir/.test(gen), gen);
  } finally { srv.kill(); fs.rmSync(H, { recursive: true, force: true }); fs.rmSync(EMPTY, { recursive: true, force: true }); }
};
