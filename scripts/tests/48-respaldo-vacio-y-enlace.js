'use strict';
// setKey / backupNumbered: (1) un archivo vacío no pisa el último respaldo con contenido, (2) un archivo vacío se vuelve a leer a los 150 ms
// por si otra herramienta lo está reescribiendo, (3) el enlace se revisa otra vez justo antes del reemplazo final (LINK si cambió).
// Todo con una carpeta temporal (HOME falso). NO prueba otras herramientas reales escribiendo a la vez.
module.exports = async (T) => {
  const { assert, fs, os, path } = T;
  const hooksLib = require(path.join(T.scriptsDir, '..', 'lib', 'hooks'));
  const R = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-bk-')));
  const OUT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-bkout-')));
  try {
    const set = (target) => hooksLib.setKey({ target, root: R, key: 'k', update: () => ({ set: 1 }) });
    // 1) respaldo: el vacío no pisa el bueno
    const t1 = path.join(R, 'a.json'), bak = t1 + '.bak-agent-office';
    fs.writeFileSync(t1, JSON.stringify({ theme: 'dark' })); set(t1);
    assert.strictEqual(JSON.parse(fs.readFileSync(bak, 'utf8')).theme, 'dark', 'respaldo normal hecho');
    fs.writeFileSync(t1, ''); set(t1);
    assert.strictEqual(JSON.parse(fs.readFileSync(bak, 'utf8')).theme, 'dark', 'el archivo vacío no pisó el respaldo');
    fs.writeFileSync(t1, '  \n '); set(t1);
    assert.strictEqual(JSON.parse(fs.readFileSync(bak, 'utf8')).theme, 'dark', 'solo espacios tampoco');
    assert.strictEqual(JSON.parse(fs.readFileSync(t1, 'utf8')).k, 1, 'el vacío sigue siendo conectable');
    // respaldo numerado
    const t2 = path.join(R, 'b.json'); fs.writeFileSync(t2, '');
    assert.strictEqual(hooksLib.backupNumbered(t2), null, 'vacío: sin respaldo numerado');
    assert.ok(!fs.existsSync(t2 + '.bak-agent-office'), 'no se creó respaldo de un vacío');
    fs.writeFileSync(t2, '{"x":1}'); assert.ok(hooksLib.backupNumbered(t2), 'con contenido sí se respalda');
    fs.writeFileSync(t2, ' '); hooksLib.backupNumbered(t2);
    assert.strictEqual(fs.readFileSync(t2 + '.bak-agent-office', 'utf8'), '{"x":1}', 'el numerado conserva el último con contenido');
    assert.ok(!fs.existsSync(t2 + '.bak-agent-office.1'), 'sin segundo respaldo vacío');
    // 2) vacío que se llena a los pocos ms (otro proceso): se lee de nuevo y NO se trata como {}
    const t3 = path.join(R, 'c.json'); fs.writeFileSync(t3, '');
    const kid = require('child_process').spawn(process.execPath, ['-e', `setTimeout(()=>require('fs').writeFileSync(${JSON.stringify(t3)},'{"otra":true}'),40)`], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 10));
    const t0 = Date.now(); set(t3); const dt = Date.now() - t0;
    await new Promise((r) => (kid.exitCode !== null ? r() : kid.once('exit', r)));
    const j3 = JSON.parse(fs.readFileSync(t3, 'utf8'));
    assert.ok(dt >= 140, 'esperó ~150 ms con el archivo vacío');
    assert.strictEqual(j3.otra, true, 'se conservó lo que la otra herramienta escribió'); assert.strictEqual(j3.k, 1);
    const t4 = path.join(R, 'd.json'); fs.writeFileSync(t4, ''); set(t4);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(t4, 'utf8')), { k: 1 }, 'sigue vacío: se procede como antes');
    // 3) enlace que cambia justo antes del reemplazo
    const inside = path.join(R, 'real.json'), outside = path.join(OUT, 'fuera.json'), ln = path.join(R, 'enlace.json');
    fs.writeFileSync(inside, '{"a":1}'); fs.writeFileSync(outside, '{"fuera":1}'); fs.symlinkSync(inside, ln);
    let err = null;
    try { hooksLib.setKey({ target: ln, root: R, key: 'k', update: () => { fs.rmSync(ln); fs.symlinkSync(outside, ln); return { set: 2 }; } }); } catch (e) { err = e; }
    assert.ok(err && err.code === 'LINK', 'el enlace cambió: LINK');
    assert.strictEqual(fs.readFileSync(outside, 'utf8'), '{"fuera":1}', 'el archivo de fuera no se tocó');
    assert.strictEqual(fs.readFileSync(inside, 'utf8'), '{"a":1}', 'el de dentro tampoco');
    assert.ok(!fs.readdirSync(R).some((f) => f.endsWith('.tmp')), 'sin temporales');
    // lo existente: enlace dentro del HOME se sigue, [] no se toca
    fs.rmSync(ln); const ln2 = path.join(R, 'enlace2.json'); fs.symlinkSync(inside, ln2); set(ln2);
    assert.strictEqual(JSON.parse(fs.readFileSync(inside, 'utf8')).k, 1, 'enlace dentro del HOME sigue funcionando');
    const t5 = path.join(R, 'e.json'); fs.writeFileSync(t5, '[]');
    assert.throws(() => set(t5), (e) => e.code === 'BADJSON'); assert.strictEqual(fs.readFileSync(t5, 'utf8'), '[]', '[] no se toca');
  } finally { fs.rmSync(R, { recursive: true, force: true }); fs.rmSync(OUT, { recursive: true, force: true }); }
};
