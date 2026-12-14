'use strict';
// setKey de settings.json (enlaces, cambios ajenos), guía de PreCompact sin cortar palabras y solo .jsonl.
// NO prueba: El aviso de conversación larga completo (ver 19).
// Se ejecuta en orden dentro de selftest.js y comparte el servidor principal y los datos temporales (ver helpers.js).
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, http, net, J, hook, wait, state, roleOf, stopSrv, PORT, DATA, CLAUDE_DIR, base, srv } = T;
  const __dirname = T.scriptsDir; // las rutas de estas pruebas son relativas a scripts/ (como antes de dividir el archivo)
    // ---- 0.10.11: settings.json seguro (sin seguir enlaces en el respaldo, sin pisar ediciones ajenas), guía sin cortar palabras, solo .jsonl
    {
      const hooksLib = require(path.join(__dirname, '..', 'lib', 'hooks'));
      const R = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-sk-')));
      try {
        const target = path.join(R, 'settings.json'), key = 'autoCompactWindow';
        fs.writeFileSync(target, JSON.stringify({ theme: 'dark' }));
        // un enlace plantado como respaldo no se sigue: se reemplaza y el archivo ajeno queda intacto
        const victim = path.join(R, 'victima.txt'); fs.writeFileSync(victim, 'no me toques');
        fs.symlinkSync(victim, target + '.bak-agent-office');
        hooksLib.setKey({ target, root: R, key, update: () => ({ set: 200000 }) });
        assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'no me toques', 'el enlace del respaldo no se sigue');
        assert.ok(!fs.lstatSync(target + '.bak-agent-office').isSymbolicLink(), 'el respaldo es un archivo normal');
        assert.strictEqual(JSON.parse(fs.readFileSync(target, 'utf8')).autoCompactWindow, 200000);
        // un temporal enlazado tampoco se sigue
        const tmpLink = `${target}.agent-office-${process.pid}.tmp`; fs.symlinkSync(victim, tmpLink);
        hooksLib.setKey({ target, root: R, key, update: () => ({ set: 300000 }) });
        assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'no me toques', 'el temporal enlazado no se sigue');
        assert.strictEqual(JSON.parse(fs.readFileSync(target, 'utf8')).autoCompactWindow, 300000);
        // si otra herramienta edita el archivo mientras se guarda, no se pisa su cambio
        let err = null;
        try { hooksLib.setKey({ target, root: R, key, update: () => { fs.writeFileSync(target, JSON.stringify({ theme: 'light', otraHerramienta: true, relleno: 'x'.repeat(50) })); return { set: 400000 }; } }); } catch (e) { err = e; }
        assert.ok(err && err.code === 'CHANGED', 'avisa si el archivo cambió mientras se guardaba: ' + (err && err.message));
        const now = JSON.parse(fs.readFileSync(target, 'utf8')); assert.ok(now.otraHerramienta && now.theme === 'light' && now.autoCompactWindow === undefined, 'la edición ajena se conserva');
        assert.ok(!fs.readdirSync(R).some((n) => n.endsWith('.tmp')), 'sin temporales sobrantes');
      } finally { fs.rmSync(R, { recursive: true, force: true }); }
    }
    {
      const D9 = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-guide-')));
      const b9 = 'http://127.0.0.1:4781';
      const srv9 = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4781', OFFICE_DATA: D9, HOME: D9, USERPROFILE: D9, OFFICE_NO_SEED: '1' }, stdio: 'ignore' });
      const K9 = async (m, u, b) => (await fetch(b9 + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).text();
      try {
        for (let i = 0; i < 30; i++) { try { await fetch(b9 + '/api/state'); break; } catch { await wait(100); } }
        const long = 'palabra '.repeat(80);
        await K9('POST', '/api/context', { what: long, who: long, tech: long, rules: long, dir: D9 }).catch(() => {});
        await K9('PUT', '/api/context', { what: long, who: long, tech: long, rules: long }).catch(() => {});
        const g = await K9('POST', '/api/hook', { session_id: 'g1', cwd: D9, hook_event_name: 'PreCompact', trigger: 'auto' });
        const guide = (() => { try { return JSON.parse(g).context || g; } catch { return g; } })();
        assert.ok(guide.length <= 600, 'la guía respeta el tope: ' + guide.length);
        if (guide.length > 550) assert.ok(/(palabra|…|\.)$/.test(guide.trim()), 'la guía no termina a media palabra: «' + guide.slice(-20) + '»');
        // el tamaño de la conversación solo se mide en archivos .jsonl
        fs.writeFileSync(path.join(D9, 'conv.txt'), 'a'.repeat(2000000)); fs.writeFileSync(path.join(D9, 'conv.jsonl'), 'a'.repeat(2000000));
        await K9('POST', '/api/hook', { session_id: 't1', cwd: D9, hook_event_name: 'UserPromptSubmit', prompt: 'mensaje de prueba con txt', transcript_path: path.join(D9, 'conv.txt') });
        await K9('POST', '/api/hook', { session_id: 'j1', cwd: D9, hook_event_name: 'UserPromptSubmit', prompt: 'mensaje de prueba con jsonl', transcript_path: path.join(D9, 'conv.jsonl') });
        const longs = JSON.parse(await K9('GET', '/api/state')).settings.longChats || [];
        assert.ok(longs.some((l) => l.sessionId === 'j1') && !longs.some((l) => l.sessionId === 't1'), 'solo cuenta el .jsonl, no cualquier archivo del home');
      } finally { await stopSrv(srv9); fs.rmSync(D9, { recursive: true, force: true }); }
    }
};
