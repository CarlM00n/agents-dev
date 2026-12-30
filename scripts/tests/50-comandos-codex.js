'use strict';
// Comandos de chat para Codex (skills en ~/.agents/skills): contenido, instalación en 1 clic y que no pise skills ajenas.
// NO prueba: que un Codex real las cargue o las ejecute.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, J, wait, stopSrv } = T;
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-skills-'));
  const b = 'http://127.0.0.1:4796';
  const srv = spawn(process.execPath, [path.join(T.scriptsDir, '..', 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: '4796', OFFICE_DATA: path.join(H, 'data'), HOME: H, USERPROFILE: H, OFFICE_CLAUDE_DIR: path.join(H, '.claude'), OFFICE_NO_SEED: '1', OFFICE_NO_AUTH: '1' }, stdio: 'ignore' });
  const K = async (m, u, body) => { const r = await fetch(b + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; };
  const skill = (n) => path.join(H, '.agents', 'skills', n, 'SKILL.md');
  try {
    for (let i = 0; i < 30; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
    // una skill propia con el mismo nombre se respeta
    fs.mkdirSync(path.dirname(skill('tarea')), { recursive: true });
    fs.writeFileSync(skill('tarea'), '---\nname: tarea\ndescription: la mia\n---\nmia\n');
    await K('POST', '/api/provider', { provider: 'codex' });
    let r = await K('POST', '/api/commands/install');
    assert.ok(r.status === 409 && /tarea/.test(r.error), 'avisa de la skill ajena: ' + r.error);
    assert.ok(/mia/.test(fs.readFileSync(skill('tarea'), 'utf8')), 'no pisa la ajena');
    fs.rmSync(path.dirname(skill('tarea')), { recursive: true });
    // conectar Codex instala las 4 skills
    r = await K('POST', '/api/provider/connect', { provider: 'codex' });
    assert.ok(r.ok && r.commands.ok, JSON.stringify(r.commands));
    for (const n of ['po-plan', 'tarea', 'oficina', 'revisar']) {
      const t = fs.readFileSync(skill(n), 'utf8');
      assert.ok(t.startsWith(`---\nname: ${n}\ndescription: "Agent Office - `), 'cabecera de ' + n);
      assert.ok(/allow_implicit_invocation: false/.test(fs.readFileSync(path.join(path.dirname(skill(n)), 'agents', 'openai.yaml'), 'utf8')), 'solo a mano');
    }
    const po = fs.readFileSync(skill('po-plan'), 'utf8');
    assert.ok(po.includes(b + '/api/tasks') && po.includes('.agent-office/token.hdr"') && /SOLO planificas/.test(po), 'po-plan crea tareas con el token');
    for (const n of ['po-plan', 'tarea', 'oficina', 'revisar']) assert.ok(/fuera del sandbox/.test(fs.readFileSync(skill(n), 'utf8')), 'avisa del sandbox: ' + n);
    assert.ok(!fs.existsSync(path.join(H, '.claude', 'commands')), 'con Codex no toca los comandos de Claude');
    assert.ok((await K('GET', '/api/commands')).commands.every((c) => c.ia === 'codex' && c.installed));
    // con «las dos» quedan ambos
    await K('POST', '/api/provider', { provider: 'both' });
    r = await K('POST', '/api/commands/install');
    assert.ok(r.ok && r.ias.join() === 'claude,codex' && fs.existsSync(path.join(H, '.claude', 'commands', 'PO-Plan.md')), JSON.stringify(r));
  } finally { await stopSrv(srv); fs.rmSync(H, { recursive: true, force: true }); }
};
