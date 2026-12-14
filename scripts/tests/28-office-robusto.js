'use strict';
// `npm run office` en una máquina nueva: Node viejo (mensaje claro) y carpeta de datos que no se puede escribir (mensaje claro, código 1,
// sin crear ~/.claude ni ~/.agent-office). Y que con datos normales todo siga igual. Puertos 4786–4787. HOME y OFFICE_DATA temporales; nunca abre navegador.
// NO prueba: Windows real ni Node 16 real (se simula la versión). Si corre como root, la prueba de solo lectura se salta (root ignora los permisos).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait } = T;
  const OFFICE = path.join(T.scriptsDir, 'office.js');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-rob-'));
  const run = (args, port, home, data, extraArgs = []) => {
    const p = spawn(process.execPath, [...extraArgs, OFFICE, ...args], { env: { ...process.env, HOME: home, USERPROFILE: home, OFFICE_PORT: String(port), OFFICE_DATA: data, OFFICE_NO_SEED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { out += c; });
    return { p, get out() { return out; }, done: new Promise((res) => p.once('exit', (code) => res(code))) };
  };
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const get = async (port) => { try { const r = await fetch(`http://127.0.0.1:${port}/`); return r.status; } catch { return 0; } };
  try {
    const m = require(OFFICE);
    // Node viejo: función pura
    assert.strictEqual(m.nodeTooOld('16.20.0'), true); assert.strictEqual(m.nodeTooOld('14.0.0'), true);
    assert.strictEqual(m.nodeTooOld('18.0.0'), false); assert.strictEqual(m.nodeTooOld('22.1.0'), false);
    const msg = m.nodeMessage('16.20.0');
    assert.ok(msg.includes('16.20.0') && msg.includes('18') && msg.includes('https://nodejs.org'), msg);
    // Node viejo simulado en un proceso real (precarga que cambia la versión)
    const pre = path.join(D, 'pre.js');
    fs.writeFileSync(pre, "Object.defineProperty(process.versions,'node',{value:'16.20.0',configurable:true});");
    const H0 = path.join(D, 'h0'); fs.mkdirSync(H0);
    const old = run(['--no-abrir'], 4786, H0, path.join(H0, 'data'), ['-r', pre]);
    assert.strictEqual(await Promise.race([old.done, wait(8000).then(() => 'colgado')]), 1, old.out);
    assert.ok(old.out.includes('16.20.0') && old.out.includes('https://nodejs.org'), old.out);
    assert.ok(!fs.existsSync(path.join(H0, '.claude')) && !fs.existsSync(path.join(H0, '.agent-office')) && !fs.existsSync(path.join(H0, 'data')));

    // datos de solo lectura
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    if (isRoot || process.platform === 'win32') console.log('   (aviso) prueba de datos de solo lectura saltada: root o Windows ignoran chmod');
    else {
      const H1 = path.join(D, 'h1'); fs.mkdirSync(H1);
      const ro = path.join(H1, 'solo-lectura'); fs.mkdirSync(ro); fs.chmodSync(ro, 0o555);
      const a = run(['--no-abrir'], 4786, H1, ro);
      const code = await Promise.race([a.done, wait(8000).then(() => 'colgado')]);
      fs.chmodSync(ro, 0o755);
      assert.strictEqual(code, 1, a.out);
      assert.ok(a.out.includes('No puedo guardar en') && a.out.includes('Elige otra carpeta en OFFICE_DATA'), a.out);
      assert.ok(a.out.includes('~/solo-lectura') || a.out.includes(ro), a.out);
      assert.ok(!fs.existsSync(path.join(H1, '.claude')) && !fs.existsSync(path.join(H1, '.agent-office')), 'no debe crear ~/.claude ni ~/.agent-office');
      assert.strictEqual(await get(4786), 0);
      assert.ok(!fs.readdirSync(ro).some((f) => f.startsWith('.escritura-')));
    }
    // comprobación pura: carpeta normal -> null; archivo en vez de carpeta -> error
    assert.strictEqual(m.checkDataWritable(path.join(D, 'nueva', 'datos')), null);
    fs.writeFileSync(path.join(D, 'archivo'), 'x');
    assert.ok(m.checkDataWritable(path.join(D, 'archivo', 'datos')));
    assert.ok(m.dataMessage(path.join(os.homedir(), 'x')).includes('~' + path.sep + 'x'));

    // datos normales: todo como siempre
    const H2 = path.join(D, 'h2'); fs.mkdirSync(H2);
    const b = run(['--no-abrir'], 4787, H2, path.join(H2, 'data'));
    assert.ok(await until(async () => (await get(4787)) === 200), 'no levantó: ' + b.out);
    assert.ok(fs.existsSync(path.join(H2, '.claude', 'settings.json')) && !/No puedo guardar/.test(b.out), b.out);
    b.p.kill('SIGINT');
    assert.strictEqual(await Promise.race([b.done, wait(8000).then(() => 'colgado')]), 0, b.out);
  } finally { fs.rmSync(D, { recursive: true, force: true }); }
};
