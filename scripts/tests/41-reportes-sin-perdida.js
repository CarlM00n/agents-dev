'use strict';
// No se pierde ni se mezcla: copia antes de reescribir un reporte, cada reporte en su proyecto, TodoWrite por carpeta,
// subcarpetas solo dentro de un repositorio git, tareas antiguas en espera, carpeta de reportes compartida y «node» de un proyecto.
// Servidor propio en 4755 con HOME temporal. NO prueba con Claude Code ni con Antigravity reales.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, wait, stopSrv } = T;
  const root = path.join(T.scriptsDir, '..');
  const D = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-perdida-')));
  const mk = (...p) => { const d = path.join(D, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
  const A = mk('uno', 'app'), B = mk('dos', 'app'), MADRE = mk('madre'), HIJO = mk('madre', 'hijo');
  mk('uno', 'app', '.git'); mk('dos', 'app', '.git');
  const DATA = mk('data'), HOME = mk('casa');
  const rd = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  const ls = (d) => { try { return fs.readdirSync(d).sort(); } catch { return []; } };
  fs.writeFileSync(path.join(DATA, 'tasks.json'), JSON.stringify([{ id: 'vieja', key: 'app', title: 'TAREA-DE-ANTES', status: 'todo', source: 'user', createdAt: 1, updatedAt: 1, delivered: false }]));
  // reportes de la versión anterior (de datos que ya no tienen carpeta)
  const table = (rel) => `# Viejo\n\n| Severidad | Hallazgo | Detalle | De | Estado |\n|---|---|---|---|---|\n| alta | ANTIGUO ${rel} | d | qa | Reportado |\n`;
  const plain = (rel) => `# Viejo\n\n## Avances\nANTIGUO ${rel}\n`;
  const OLD = { 'qa/1-0.md': table, 'qa/general.md': table, 'seguridad/1-0.md': table, 'cobertura/1-0.md': plain, 'planes/contingencia-1-0.md': plain, 'planes/idea-mejora.md': plain, 'reuniones/2020-01-01-daily-aaaa.md': plain };
  for (const [rel, make] of Object.entries(OLD)) {
    fs.mkdirSync(path.join(A, 'ia-reports', path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(A, 'ia-reports', rel), make(rel));
  }

  const PORT = 4755, base = 'http://127.0.0.1:' + PORT;
  const srv = spawn(process.execPath, [path.join(root, 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: DATA, HOME, USERPROFILE: HOME, OFFICE_NO_SEED: '1', OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '1', OFFICE_CTX_DELAY_MS: '100', OFFICE_REPORT_DELAY_MS: '100' }, stdio: 'ignore' });
  const K = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json', Origin: base }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); try { return JSON.parse(t); } catch { return { text: t }; } };
  const hk = async (sid, cwd, b) => (await fetch(base + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: sid, cwd, ...b }) })).text();
  const say = (sid, cwd, prompt = 'ok') => hk(sid, cwd, { hook_event_name: 'UserPromptSubmit', prompt });
  const stop = (sid, cwd, msg) => hk(sid, cwd, { hook_event_name: 'Stop', last_assistant_message: msg });
  const block = (kind, body) => '```agent-office-' + kind + '\n' + body + '\n```';
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }

    // ---- tarea de antes (sin carpeta): espera a que la persona la libere; una nueva del panel sí se entrega
    await K('POST', '/api/tasks', { key: 'app', title: 'TAREA-NUEVA del panel' });
    const ctx = await say('a', A);
    assert.ok(/TAREA-NUEVA/.test(ctx) && !/TAREA-DE-ANTES/.test(ctx), 'la antigua no se entrega sola: ' + ctx);
    await K('PATCH', '/api/tasks/vieja', { status: 'todo' });
    assert.ok(/TAREA-DE-ANTES/.test(await say('a', A)), 'al liberarla se entrega');

    // ---- A termina estando B como proyecto actual; los reportes antiguos no se pierden
    await say('b', B);
    await stop('a', A, block('findings', 'version: 1.0\n- [alta] NUEVO-A :: d') + '\n' + block('coverage', 'version: 1.0\navances: AVANCE-A'));
    await stop('a', A, block('findings', 'version: General\n- [baja] GENERAL-A'));
    await wait(700);
    const RA = path.join(A, 'ia-reports');
    assert.ok(/NUEVO-A/.test(rd(path.join(RA, 'qa', '1-0.md'))) && /AVANCE-A/.test(rd(path.join(RA, 'cobertura', '1-0.md'))) && /GENERAL-A/.test(rd(path.join(RA, 'qa', 'general.md'))), 'el reporte de A se escribe en A');
    for (const rel of ['qa/1-0.md', 'qa/general.md', 'cobertura/1-0.md']) assert.ok(rd(path.join(RA, rel + '.bak-agent-office')).includes('ANTIGUO ' + rel), 'copia de ' + rel);
    for (const rel of ['seguridad/1-0.md', 'planes/contingencia-1-0.md', 'planes/idea-mejora.md', 'reuniones/2020-01-01-daily-aaaa.md']) assert.ok(rd(path.join(RA, rel)).includes('ANTIGUO'), 'lo que no se reescribe queda igual: ' + rel);
    assert.ok(/qa\/1-0\.md\.bak-agent-office/.test(rd(path.join(RA, 'README.md'))), 'el índice lista las copias');
    assert.ok(!/NUEVO-A/.test(ls(path.join(B, 'ia-reports', 'qa')).map((n) => rd(path.join(B, 'ia-reports', 'qa', n))).join('')), 'B no recibe lo de A');
    // un hallazgo más no hace copias nuevas
    const copies = () => ls(path.join(RA, 'qa')).filter((n) => n.includes('.bak')).length;
    const before = copies();
    await stop('a', A, block('findings', 'version: 1.0\n- [baja] OTRO-A'));
    await wait(500);
    assert.ok(/OTRO-A/.test(rd(path.join(RA, 'qa', '1-0.md'))));
    assert.strictEqual(copies(), before, 'sin copias de más');

    // ---- TodoWrite: misma carpeta final, listas separadas
    const todo = (sid, cwd, content) => hk(sid, cwd, { hook_event_name: 'PostToolUse', tool_name: 'TodoWrite', tool_input: { todos: [{ content, status: 'pending' }] } });
    const claude = async () => (await K('GET', '/api/tasks')).tasks.filter((t) => t.source === 'claude').map((t) => t.title).sort();
    await todo('a', A, 'TODO-DE-A'); await todo('b', B, 'TODO-DE-B');
    assert.deepStrictEqual(await claude(), ['TODO-DE-A', 'TODO-DE-B']);
    await todo('a', A, 'TODO-DE-A-2');
    assert.deepStrictEqual(await claude(), ['TODO-DE-A-2', 'TODO-DE-B']);

    // ---- carpeta madre sin git: el hijo no hereda su descripción
    await say('h', HIJO); await say('m', MADRE);
    assert.ok((await K('PUT', '/api/context', { what: 'SOLO-LA-MADRE' })).ok);
    assert.ok(/SOLO-LA-MADRE/.test(await hk('m', MADRE, { hook_event_name: 'PreCompact' })));
    assert.ok(!/SOLO-LA-MADRE/.test(await hk('h', HIJO, { hook_event_name: 'PreCompact' })), 'el hijo no hereda');

    // ---- carpeta de reportes propia fuera de los proyectos: un archivo por proyecto
    await stop('b', B, block('findings', 'version: 1.0\n- [alta] NUEVO-B'));
    const OUT = mk('casa', 'informes');
    const set = await K('PUT', '/api/reports/dir', { dir: OUT });
    assert.ok(set.ok, JSON.stringify(set));
    const files = ls(path.join(OUT, 'qa')).filter((n) => n.endsWith('--1-0.md')).map((n) => rd(path.join(OUT, 'qa', n)));
    assert.strictEqual(files.length, 2, ls(path.join(OUT, 'qa')).join());
    assert.ok(files.every((t) => /NUEVO-A/.test(t) !== /NUEVO-B/.test(t)), 'sin mezclar');
  } finally { await stopSrv(srv, PORT); }

  try {
    // ---- subcarpetas: solo dentro de un repositorio; la carpeta personal nunca es «padre»
    const { within } = require('../../server/project');
    assert.ok(within(mk('uno', 'app', 'src'), A) && !within(HIJO, MADRE) && within(MADRE, MADRE));
    mk('madre', '.git');
    assert.ok(within(HIJO, MADRE));
    const prev = process.env.HOME; process.env.HOME = MADRE;
    try { assert.ok(!within(HIJO, MADRE) && !within(HIJO, D), 'HOME no es padre'); } finally { process.env.HOME = prev; }

    // ---- un «node» puesto por un proyecto en el PATH no se usa
    const ag = require('../../lib/antigravity');
    const fake = (dir) => { fs.writeFileSync(path.join(dir, 'node'), '#!/bin/sh\necho v99.0.0\n', { mode: 0o755 }); return path.join(dir, 'node'); };
    const PJ = mk('proyecto-node'); fs.writeFileSync(path.join(PJ, 'package.json'), '{}');
    const bad = mk('proyecto-node', 'bin'), nm = mk('suelto', 'node_modules', '.bin'), good = mk('sitio', 'bin');
    fake(bad); fake(nm); const goodNode = fake(good);
    const o = { execPath: '/x/Code Helper', electron: true, home: HOME, extra: [] };
    assert.throws(() => ag.nodePath({ ...o, env: { PATH: [bad, nm].join(path.delimiter) } }), (e) => e.code === 'NONODE');
    assert.strictEqual(ag.nodePath({ ...o, extra: [goodNode], env: { PATH: bad } }), goodNode, 'primero las rutas conocidas');
    assert.throws(() => ag.nodePath({ ...o, cwd: path.join(D, 'sitio'), env: { PATH: good } }), (e) => e.code === 'NONODE', 'dentro de la carpeta actual');
  } finally { fs.rmSync(D, { recursive: true, force: true }); }
};
