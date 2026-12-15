'use strict';
// Dos proyectos no se mezclan: CLAUDE.md, guía al compactar, contexto entregado, ia-reports y datos antiguos sin carpeta.
// Además: ruta de Node de los hooks de Antigravity (dentro de Electron, rutas con espacios y rutas que ya no existen).
// NO prueba con Claude Code ni con Antigravity reales.
module.exports = async (T) => {
  const { assert, fs, os, path, spawn, spawnSync, wait, stopSrv } = T;
  const root = path.join(T.scriptsDir, '..');
  const D = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-dos proyectos-')));
  const mk = (...p) => { const d = path.join(D, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
  const A = mk('uno', 'app'), B = mk('dos', 'app'); // mismo nombre de carpeta
  mk('uno', 'app', '.git'); // la subcarpeta solo se hereda dentro de un mismo repositorio
  const SUB = mk('uno', 'app', 'sub'), NESTED = mk('uno', 'app', 'ajeno'); mk('uno', 'app', 'ajeno', '.git');
  const LINK = path.join(D, 'enlace'); fs.symlinkSync(A, LINK);
  const DATA = mk('data');
  const rd = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  const S0 = '<!-- agent-office:inicio -->', E0 = '<!-- agent-office:fin -->';
  const CA = path.join(A, 'CLAUDE.md'), CB = path.join(B, 'CLAUDE.md');

  // datos de la versión anterior: descripción global y tareas sin carpeta, y un bloque ya contaminado en B
  fs.writeFileSync(CB, `# Notas de B\n\n${S0}\nDESCRIPCION-VIEJA TAREA-ANTIGUA\n${E0}\n\nFin de B\n`);
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ projectCtx: { what: 'DESCRIPCION-VIEJA' }, ctxAuto: true, ctxBackups: { [CA]: true, [CB]: true }, reportsCwd: B }));
  const old = { id: 'old1', key: 'app', title: 'TAREA-ANTIGUA', status: 'doing', source: 'user', createdAt: 1, updatedAt: 1, delivered: true };
  fs.writeFileSync(path.join(DATA, 'tasks.json'), JSON.stringify([old]));
  fs.writeFileSync(path.join(DATA, 'donelog.json'), JSON.stringify([{ id: 'old2', key: 'app', title: 'HECHA-ANTIGUA', at: 2, outcome: 'accepted', source: 'user' }]));

  const PORT = 4760, base = 'http://127.0.0.1:' + PORT;
  const srv = spawn(process.execPath, [path.join(root, 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: DATA, HOME: D, USERPROFILE: D, OFFICE_NO_SEED: '1', OFFICE_KEEP_DONE: '1', OFFICE_NO_CHAT_TASKS: '', OFFICE_CTX_DELAY_MS: '100', OFFICE_REPORT_DELAY_MS: '100' }, stdio: 'ignore' });
  const K = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json', Origin: base }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, text: t }; } };
  const hk = async (sid, cwd, b) => { const r = await fetch(base + '/api/hook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: sid, cwd, ...b }) }); return r.text(); };
  const say = (sid, cwd, prompt) => hk(sid, cwd, { hook_event_name: 'UserPromptSubmit', prompt });
  const stop = (sid, cwd, msg) => hk(sid, cwd, { hook_event_name: 'Stop', last_assistant_message: msg });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/state'); break; } catch { await wait(100); } }

    // ---- lo antiguo: el bloque contaminado se reescribe limpio y la descripción sin carpeta no se copia a nadie
    let t = rd(CB);
    assert.ok(t.startsWith('# Notas de B\n') && t.includes('Fin de B') && t.includes(S0) && !/VIEJA|ANTIGUA/.test(t), 'bloque contaminado limpio: ' + t);
    assert.ok(!fs.existsSync(CA), 'no se crea nada en un proyecto sin contexto propio');
    let g = await K('GET', '/api/context');
    assert.ok(!g.saved && g.old && g.old.what === 'DESCRIPCION-VIEJA' && !g.ctx.what, 'la descripción antigua solo se muestra para volver a guardarla');

    // ---- cada proyecto, lo suyo
    await say('a', A, 'crea la pantalla ALFA del proyecto uno');
    assert.ok((await K('PUT', '/api/context', { what: 'PROYECTO-UNO' })).ok);
    await say('b', B, 'crea la pantalla BETA del proyecto dos');
    assert.ok((await K('PUT', '/api/context', { what: 'PROYECTO-DOS' })).ok);
    await say('s', SUB, 'crea la pantalla SUBCARPETA del proyecto uno');
    await say('n', NESTED, 'crea la pantalla ANIDADA de otro repositorio');
    await say('l', LINK, 'crea la pantalla ENLACE del proyecto uno');
    await wait(600);
    let a = rd(CA), b = rd(CB);
    assert.ok(/PROYECTO-UNO/.test(a) && /ALFA/.test(a) && /SUBCARPETA/.test(a) && /ENLACE/.test(a), 'A tiene lo suyo, subcarpeta y enlace: ' + a);
    assert.ok(!/PROYECTO-DOS|BETA|ANIDADA|ANTIGUA|VIEJA/.test(a), 'A no tiene nada ajeno: ' + a);
    assert.ok(/PROYECTO-DOS/.test(b) && /BETA/.test(b) && !/PROYECTO-UNO|ALFA|SUBCARPETA|ANIDADA|ENLACE|ANTIGUA|VIEJA/.test(b), 'B solo tiene lo suyo: ' + b);
    const tasks = (await K('GET', '/api/tasks')).tasks;
    assert.strictEqual(tasks.find((x) => /ENLACE/.test(x.title)).dir, A, 'se guarda la ruta real');
    assert.strictEqual(tasks.find((x) => x.id === 'old1').dir, null, 'lo antiguo queda sin carpeta');

    // ---- guía al compactar
    const ga = await hk('a', A, { hook_event_name: 'PreCompact' }), gs = await hk('s', SUB, { hook_event_name: 'PreCompact' }), gb = await hk('b', B, { hook_event_name: 'PreCompact' });
    assert.ok(/PROYECTO-UNO/.test(ga) && !/PROYECTO-DOS|VIEJA/.test(ga), 'guía de A: ' + ga);
    assert.ok(/PROYECTO-UNO/.test(gs), 'la subcarpeta usa la de su proyecto: ' + gs);
    assert.ok(/PROYECTO-DOS/.test(gb) && !/PROYECTO-UNO/.test(gb), 'guía de B: ' + gb);
    assert.ok(!/PROYECTO-/.test(await hk('n', NESTED, { hook_event_name: 'PreCompact' })), 'un repositorio anidado no hereda la descripción');

    // ---- panel: sin carpeta hasta que se entrega; lo entregado en A no vuelve a salir en B
    const mine = (await K('POST', '/api/tasks', { key: 'app', title: 'PANEL-PENDIENTE de la persona' })).task;
    assert.strictEqual(mine.dir, undefined);
    await wait(500);
    assert.ok(!/PANEL-PENDIENTE/.test(rd(CA) + rd(CB)), 'sin carpeta no se escribe en ninguna');
    assert.ok(/PANEL-PENDIENTE/.test(await say('a', A, 'ok')), 'se entrega a la sesión que escribe');
    await wait(500);
    assert.ok(/PANEL-PENDIENTE/.test(rd(CA)) && !/PANEL-PENDIENTE/.test(rd(CB)), 'queda en el proyecto donde se entregó');
    await K('POST', `/api/tasks/${mine.id}/decision`, { action: 'return', note: 'falta un detalle' });
    assert.ok(!/PANEL-PENDIENTE/.test(await say('b', B, 'ok')), 'una tarea de A no se entrega en B');
    assert.ok(/PANEL-PENDIENTE/.test(await say('a', A, 'ok')), 'sí en A');

    // ---- ia-reports: mismo filtro
    const found = (title) => '```agent-office-findings\nversion: 1.0\n- [baja] ' + title + '\n```';
    await say('a', A, 'ok'); await stop('a', A, found('HALLAZGO-UNO'));
    await say('b', B, 'ok'); await stop('b', B, found('HALLAZGO-DOS'));
    await say('a', A, '/po-plan IDEA-SECRETA-UNO para mejorar la pantalla');
    await say('b', B, 'ok'); // el proyecto actual es B
    await K('POST', '/api/meetings/start', { type: 'daily' });
    await K('PATCH', '/api/meetings/active', { notes: 'NOTA de la reunión de dos' });
    await K('POST', '/api/meetings/close', {});
    await K('POST', '/api/reports/sync', {});
    const all = (dir) => { const r = path.join(dir, 'ia-reports'); return fs.existsSync(r) ? fs.readdirSync(r, { recursive: true }).filter((n) => String(n).endsWith('.md')).map((n) => rd(path.join(r, String(n)))).join('\n') : ''; };
    const rb = all(B);
    assert.ok(/HALLAZGO-DOS/.test(rb) && /NOTA de la reunión/.test(rb) && /BETA/.test(rb), 'reportes de B: ' + rb);
    assert.ok(!/HALLAZGO-UNO|ALFA|SUBCARPETA|IDEA-SECRETA|ANIDADA|ANTIGUA|PANEL-PENDIENTE/.test(rb), 'reportes de B sin nada ajeno: ' + rb);
    await say('a', A, 'ok'); await K('POST', '/api/reports/sync', {});
    const ra = all(A);
    assert.ok(/HALLAZGO-UNO/.test(ra) && !/HALLAZGO-DOS|BETA|NOTA de la reunión|ANTIGUA/.test(ra), 'reportes de A: ' + ra);
  } finally { await stopSrv(srv, PORT); }

  // ---- Node de los hooks de Antigravity
  try {
    const ag = require('../../lib/antigravity');
    const bin = mk('carpeta con espacios', 'bin'), node = path.join(bin, 'node');
    fs.symlinkSync(process.execPath, node);
    const electron = { execPath: '/Applications/Editor.app/Code Helper (Plugin)', electron: true, home: D, extra: [] };
    assert.strictEqual(ag.nodePath({ ...electron, env: { PATH: bin } }), node, 'dentro de Electron se busca el Node de verdad');
    assert.strictEqual(ag.nodePath({ ...electron, env: { PATH: '' }, extra: [node] }), node, 'también en sitios habituales');
    assert.strictEqual(ag.nodePath({ execPath: node, electron: false }), node);
    assert.throws(() => ag.nodePath({ ...electron, env: { PATH: '' } }), (e) => e.code === 'NONODE', 'sin Node avisa claro');

    const H = mk('casa con espacios');
    ag.connect({ home: H });
    assert.deepStrictEqual(ag.status({ home: H }).missing, []);
    const file = ag.hooksFile({ home: H }), j = JSON.parse(rd(file));
    const cmd = j['agent-office'].Stop[0].command;
    const r = spawnSync('/bin/sh', ['-c', cmd.replace('--antigravity', '9 --antigravity')], { input: '{}', encoding: 'utf8', env: { PATH: '', HOME: H }, timeout: 8000 });
    assert.ok(r.status === 0 && /"decision"/.test(r.stdout), 'el comando corre con espacios y sin PATH: ' + r.stderr);
    j['agent-office'].Stop[0].command = cmd.replace(/^"[^"]+"/, '"/ya no existe/node"');
    fs.writeFileSync(file, JSON.stringify(j));
    assert.deepStrictEqual(ag.status({ home: H }).missing, ['/ya no existe/node'], 'estado detecta la ruta rota');
    ag.connect({ home: H });
    assert.deepStrictEqual(ag.status({ home: H }).missing, [], 'conectar otra vez lo arregla');
  } finally { fs.rmSync(D, { recursive: true, force: true }); }
};
