'use strict';
// 0.17.1: (1) un reporte o índice de ia-reports vacío se reescribe sin copia ni aviso de «demasiadas copias»;
// (2) install-hooks no sigue enlaces que salen de la carpeta (HOME, o el proyecto con --project); (3) settings.json vacío = {}.
// (4) README sin «c» de más; opciones desconocidas, .claude como enlace roto, --print con formato inválido y settings.json con BOM.
// Servidor propio en 4757 y carpetas temporales. NO prueba con Claude Code real.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, wait, stopSrv } = T;
  const root = path.join(T.scriptsDir, '..');
  const D = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-0171-')));
  const mk = (...p) => { const d = path.join(D, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
  const rd = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  try {
    // ---- 1) reportes vacíos
    const A = mk('proyecto'), HOME = mk('casa1'), DATA = mk('data');
    mk('proyecto', '.git'); mk('proyecto', 'ia-reports', 'qa');
    const RA = path.join(A, 'ia-reports'), idx = path.join(RA, 'README.md'), rep = path.join(RA, 'qa', '1-0.md');
    fs.writeFileSync(idx, ''); fs.writeFileSync(rep, '  \n\n ');
    const PORT = 4757, base = 'http://127.0.0.1:' + PORT;
    const srv = spawn(process.execPath, [path.join(root, 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: DATA, HOME, USERPROFILE: HOME, OFFICE_NO_SEED: '1', OFFICE_REPORT_DELAY_MS: '100' }, stdio: 'ignore' });
    try {
      for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }
      const post = async (b) => (await fetch(base + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'a', cwd: A, ...b }) })).text();
      await post({ hook_event_name: 'UserPromptSubmit', prompt: 'ok' });
      await post({ hook_event_name: 'Stop', last_assistant_message: '```agent-office-findings\nversion: 1.0\n- [alta] NUEVO-V :: d\n```' });
      await wait(600);
      const check = async (what) => {
        const info = await (await fetch(base + '/api/reports/files', { headers: { Origin: base } })).json();
        assert.ok(!info.warn && !info.error, what + ': sin aviso: ' + JSON.stringify(info.warn || info.error));
        assert.ok(rd(idx).includes('_Generado automáticamente') && /NUEVO-V/.test(rd(rep)), what + ': se escribió');
        assert.ok(![...fs.readdirSync(RA), ...fs.readdirSync(path.join(RA, 'qa'))].some((n) => n.includes('.bak')), what + ': sin respaldo de un vacío');
      };
      await check('vacío');
      fs.writeFileSync(idx, ' \n\t\n'); fs.writeFileSync(rep, '');
      await check('solo espacios');
    } finally { await stopSrv(srv, PORT); }

    // ---- 2 y 3) scripts/install-hooks.js
    const run = (home, cwd, ...args) => spawnSync(process.execPath, [path.join(root, 'scripts', 'install-hooks.js'), ...args], { cwd, env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
    const H = mk('casa2'), f = path.join(mk('casa2', '.claude'), 'settings.json'), bak = f + '.bak-agent-office';
    for (const empty of ['', '  \n ']) {
      fs.writeFileSync(f, empty);
      for (const args of [['--print'], ['--uninstall'], []]) { const r = run(H, H, ...args); assert.strictEqual(r.status, 0, 'vacío ' + args + ': ' + r.stderr); }
      assert.ok(rd(f).includes('agent-office-report.js') && !fs.existsSync(bak), 'vacío: instala y no respalda un vacío');
      fs.rmSync(f);
    }
    // uso normal: conserva lo ajeno, respalda y quita
    fs.writeFileSync(f, '{"model":"x"}');
    assert.strictEqual(run(H, H).status, 0);
    assert.ok(JSON.parse(rd(f)).model === 'x' && JSON.parse(rd(f)).hooks.Stop && rd(bak) === '{"model":"x"}', 'instalar normal');
    assert.strictEqual(run(H, H, '--uninstall').status, 0);
    assert.deepStrictEqual(JSON.parse(rd(f)), { model: 'x' }, 'quitar normal');
    // proyecto fuera del HOME: uso normal
    const P = mk('fuera-del-home', 'p'), pf = path.join(P, '.claude', 'settings.json');
    let r = run(H, P, '--project'); assert.strictEqual(r.status, 0, r.stderr); assert.ok(rd(pf).includes('agent-office-report.js'));
    assert.strictEqual(run(H, P, '--project', '--uninstall').status, 0); assert.ok(!rd(pf).includes('agent-office-report.js'));
    // enlaces que salen de la carpeta (con --project, aunque el destino esté dentro del HOME)
    const PL = mk('casa2', 'repo'); mk('casa2', 'repo', '.claude');
    const victim = path.join(H, 'ajeno.json'), ours = '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"node /x/agent-office-report.js"}]}]}}';
    fs.writeFileSync(victim, ours); fs.symlinkSync(victim, path.join(PL, '.claude', 'settings.json'));
    for (const args of [['--project'], ['--project', '--uninstall'], ['--project', '--print']]) {
      r = run(H, PL, ...args);
      assert.ok(r.status === 1 && /No toqué nada/.test(r.stderr) && /proyecto/.test(r.stderr), args + ': ' + r.stdout + r.stderr);
      assert.strictEqual(rd(victim), ours, args + ': lo de fuera intacto');
    }
    const out = path.join(D, 'externo.json'); fs.writeFileSync(out, ours); fs.rmSync(f); fs.symlinkSync(out, f);
    for (const args of [[], ['--uninstall']]) { r = run(H, H, ...args); assert.strictEqual(r.status, 1, r.stdout); assert.strictEqual(rd(out), ours, 'HOME: lo de fuera intacto'); }

    // ---- README
    assert.ok(rd(path.join(root, 'README.md')).startsWith('# 🏢 Agent Office'), 'README: título');

    // ---- opciones desconocidas: fallan sin instalar nada
    const H3 = mk('casa3'), f3 = path.join(H3, '.claude', 'settings.json');
    for (const args of [['--remove'], ['--uninstal'], ['algo'], ['--port=4800'], ['--print', '--x']]) {
      r = run(H3, H3, ...args);
      assert.ok(r.status === 1 && /Opción desconocida/.test(r.stderr), args + ': ' + r.stdout + r.stderr);
      assert.strictEqual(/--uninstall\./.test(r.stderr), args[0] === '--remove', args + ': sugerencia');
      assert.ok(!fs.existsSync(path.join(H3, '.claude')), args + ': no instala');
    }
    r = run(H3, H3, '--port', '4800'); assert.strictEqual(r.status, 0, r.stderr); assert.ok(rd(f3).includes(' 4800'), '--port sigue igual');

    // ---- .claude como enlace roto
    const H4 = mk('casa4'), gone = path.join(H4, 'no-existe');
    fs.symlinkSync(gone, path.join(H4, '.claude'));
    for (const args of [[], ['--uninstall'], ['--print'], ['--project'], ['--project', '--uninstall']]) {
      r = run(H4, H4, ...args);
      assert.ok(r.status === 1 && /enlace roto/.test(r.stderr), 'roto ' + args + ': ' + r.stdout + r.stderr);
      assert.ok(!fs.existsSync(gone) && fs.lstatSync(path.join(H4, '.claude')).isSymbolicLink(), 'roto ' + args + ': no toca nada');
    }
    // enlace interno válido a una carpeta: se sigue
    const H5 = mk('casa5'); mk('casa5', 'dot'); fs.symlinkSync(path.join(H5, 'dot'), path.join(H5, '.claude'));
    for (const args of [[], ['--print'], ['--uninstall']]) { r = run(H5, H5, ...args); assert.strictEqual(r.status, 0, 'interno ' + args + ': ' + r.stderr); }

    // ---- formatos inválidos: --print falla igual que instalar
    const H6 = mk('casa6'), f6 = path.join(mk('casa6', '.claude'), 'settings.json');
    for (const bad of ['[]', 'null', '"x"', '{', '{"hooks":[]}', '{"hooks":null}', '{"hooks":{"Stop":{}}}']) {
      fs.writeFileSync(f6, bad);
      for (const args of [['--print'], []]) { r = run(H6, H6, ...args); assert.strictEqual(r.status, 1, bad + ' ' + args + ': ' + r.stdout); assert.strictEqual(rd(f6), bad, bad + ': intacto'); }
    }

    // ---- settings.json con BOM
    const bom = '\uFEFF{"model":"x","hooks":{"Stop":[{"hooks":[{"type":"command","command":"ajeno"}]}]}}';
    fs.writeFileSync(f6, bom);
    r = run(H6, H6, '--print'); assert.strictEqual(r.status, 0, r.stderr); assert.strictEqual(JSON.parse(r.stdout).model, 'x');
    r = run(H6, H6); assert.strictEqual(r.status, 0, r.stderr);
    let j = JSON.parse(rd(f6));
    assert.ok(j.model === 'x' && rd(f6).includes('"ajeno"') && rd(f6).includes('agent-office-report.js'), 'BOM: instala sin perder');
    assert.strictEqual(rd(f6 + '.bak-agent-office'), bom, 'BOM: respaldo idéntico');
    const lib = require(path.join(root, 'lib', 'hooks.js'));
    fs.writeFileSync(f6, '\uFEFF' + rd(f6));
    assert.ok(lib.isInstalled(f6) && lib.missingEvents(f6).length === 0 && lib.inspect(f6, H6).state === 'ok', 'BOM: estado');
    r = run(H6, H6, '--uninstall'); assert.strictEqual(r.status, 0, r.stderr);
    j = JSON.parse(rd(f6)); assert.ok(j.model === 'x' && rd(f6).includes('"ajeno"') && !rd(f6).includes('agent-office-report.js'), 'BOM: quita');
  } finally { fs.rmSync(D, { recursive: true, force: true }); }
};
