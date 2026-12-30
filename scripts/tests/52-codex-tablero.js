'use strict';
// Codex usa el tablero como Claude: tarea de chat, $po-plan, plan del PO y aviso si «Tu IA» no lo incluye.
// NO prueba: un Codex real.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait, stopSrv } = T;
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-cxb-')), P = path.join(H, 'proy'); fs.mkdirSync(P);
  const b = 'http://127.0.0.1:4798';
  const env = { ...process.env, HOME: H, USERPROFILE: H, OFFICE_PORT: '4798', OFFICE_DATA: path.join(H, 'data'), OFFICE_NO_SEED: '1', OFFICE_NO_AUTH: '1', OFFICE_KEEP_DONE: '1' };
  delete env.OFFICE_NO_CHAT_TASKS;
  const srv = spawn(process.execPath, [path.join(T.scriptsDir, '..', 'server', 'server.js')], { env, stdio: 'ignore' });
  const K = async (m, u, body) => (await fetch(b + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const cx = (o) => K('POST', '/api/hook', { session_id: 'z', cwd: P, agent_office_source: 'codex', ...o });
  try {
    for (let i = 0; i < 30; i++) { try { await fetch(b + '/api/state'); break; } catch { await wait(100); } }
    await cx({ hook_event_name: 'UserPromptSubmit', prompt: 'crea un readme del proyecto por favor' });
    let s = await K('GET', '/api/state');
    assert.ok(s.settings.codexIgnored && !s.tasks.length, 'con «Claude» se descarta y se avisa');
    await K('PUT', '/api/settings', { provider: 'codex' });
    await K('POST', '/api/registry', { name: 'Product Owner', kind: 'sub', role: 'po' });
    const conDir = (await K('POST', '/api/tasks', { title: 'Con carpeta', cwd: P })).task;
    const sinDir = (await K('POST', '/api/tasks', { title: 'Carpeta inventada', cwd: path.join(H, 'no-existe') })).task;
    assert.ok(conDir.dir && !sinDir.dir, 'la tarea guarda su proyecto solo si la carpeta existe');
    await K('POST', '/api/tasks', { agent: 'proy', title: 'Pendiente solo para Codex' });
    await K('PUT', '/api/settings', { autopilot: true });
    const cc = (o) => K('POST', '/api/hook', { session_id: 'claude1', cwd: P, ...o });
    const a = await cc({ hook_event_name: 'UserPromptSubmit', prompt: 'revisa el proyecto entero por favor' });
    const z = await cc({ hook_event_name: 'Stop', last_assistant_message: 'listo' });
    assert.ok(!JSON.stringify([a, z]).includes('Pendiente solo para Codex'), 'con «Codex», Claude no recibe pendientes ni por autopiloto');
    await K('PUT', '/api/settings', { autopilot: false });
    const r = await cx({ hook_event_name: 'UserPromptSubmit', prompt: '[$po-plan](/x/SKILL.md) crea un readme con las funciones de la app' });
    assert.ok(/Product Owner/.test(r.context || ''), 'el PO recibe la orden: ' + JSON.stringify(r));
    s = await K('GET', '/api/state');
    assert.ok(!s.settings.codexIgnored && s.ideas.length === 1 && s.tasks.some((t) => t.source === 'chat' && t.status === 'doing'), 'idea y tarea de chat');
    assert.ok(s.agents.some((a) => a.id === 'cx:z'), 'el agente de Codex aparece');
    assert.ok(s.settings.codexSeenAt > 0 && (await K('GET', '/api/codex/status')).eventsSeen, 'queda anotado que Codex ya funcionó aquí');
    await cx({ hook_event_name: 'Stop', last_assistant_message: '```agent-office-plan\n- [product-owner] Escribir el README\n```' });
    s = await K('GET', '/api/state');
    assert.ok(s.tasks.some((t) => /Escribir el README/.test(t.title)), 'el plan de Codex crea las tareas');
  } finally { await stopSrv(srv); fs.rmSync(H, { recursive: true, force: true }); }
};
