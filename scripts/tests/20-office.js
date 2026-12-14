'use strict';
// `npm run office` (scripts/office.js): reutiliza un Agent Office que ya corre, avisa si otro programa ocupa el puerto,
// respeta --sin-hooks y --no-abrir e instala los hooks en un HOME temporal (nunca el real). Puertos 4783–4785.
// NO prueba: Windows/Linux reales ni abrir un navegador real (siempre se usa --no-abrir).
// Se ejecuta en orden dentro de selftest.js (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, net, wait, stopSrv } = T;
  const OFFICE = path.join(T.scriptsDir, 'office.js');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-off-'));
  const run = (args, port, home, extra = {}) => new Promise((resolve) => {
    const p = spawn(process.execPath, [OFFICE, ...args], { env: { ...process.env, HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: path.join(home, 'data'), OFFICE_NO_SEED: '1', ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { out += c; });
    const r = { p, get out() { return out; }, done: new Promise((res) => p.once('exit', (code) => res(code))) };
    resolve(r);
  });
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const get = async (port) => { try { const r = await fetch(`http://127.0.0.1:${port}/`); return r.status; } catch { return 0; } };
  const settings = (home) => path.join(home, '.claude', 'settings.json');
  try {
    // pura: comando de abrir por sistema
    const { openCommand } = require(OFFICE);
    assert.strictEqual(openCommand('darwin', 'http://x').cmd, 'open');
    assert.strictEqual(openCommand('linux', 'http://x').cmd, 'xdg-open');
    assert.deepStrictEqual(openCommand('win32', 'http://x?a=1&b=2').args.slice(0, 3), ['/c', 'start', '""']);

    // 1) arranque normal con hooks en HOME temporal, sin navegador
    const H1 = path.join(D, 'h1'); fs.mkdirSync(H1);
    const a = await run(['--no-abrir'], 4783, H1);
    assert.ok(await until(async () => (await get(4783)) === 200), 'office.js no levantó la página: ' + a.out);
    assert.ok(/Voy a añadir los hooks/.test(a.out) && /--no-abrir/.test(a.out) && a.out.includes('http://localhost:4783'), a.out);
    const st = JSON.parse(fs.readFileSync(settings(H1), 'utf8'));
    assert.ok(st.hooks.Stop && JSON.stringify(st.hooks).includes('agent-office-report.js') && JSON.stringify(st.hooks).includes('4783'));
    assert.ok(fs.existsSync(path.join(H1, '.agent-office', 'agent-office-report.js')), 'falta la copia del hook');

    // 2) puerto ocupado por otro Agent Office: reutiliza, no arranca otro y sale solo
    const H2 = path.join(D, 'h2'); fs.mkdirSync(H2);
    const b = await run(['--no-abrir', '--sin-hooks'], 4783, H2);
    assert.strictEqual(await Promise.race([b.done, wait(8000).then(() => 'colgado')]), 0, b.out);
    assert.ok(/no arranco otro/.test(b.out), b.out);
    assert.ok(!fs.existsSync(settings(H2)), '--sin-hooks tocó settings.json');
    assert.ok(/--sin-hooks/.test(b.out));

    // Ctrl+C del primero: sale limpio
    a.p.kill('SIGINT');
    assert.strictEqual(await Promise.race([a.done, wait(8000).then(() => 'colgado')]), 0, 'no cerró con SIGINT: ' + a.out);
    assert.strictEqual(await get(4783), 0, 'el puerto sigue abierto');

    // 3) puerto ocupado por otra cosa: error claro, sale con 1
    const other = net.createServer((s) => s.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nhi')); // responde algo que NO es Agent Office
    await new Promise((r) => other.listen(4784, '127.0.0.1', r));
    const H3 = path.join(D, 'h3'); fs.mkdirSync(H3);
    const c = await run(['--no-abrir', '--sin-hooks'], 4784, H3);
    assert.strictEqual(await Promise.race([c.done, wait(8000).then(() => 'colgado')]), 1, c.out);
    assert.ok(/otro programa/.test(c.out) && /OFFICE_PORT/.test(c.out), c.out);
    other.close(); if (other.closeAllConnections) other.closeAllConnections();
  } finally { fs.rmSync(D, { recursive: true, force: true }); }
};
