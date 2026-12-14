#!/usr/bin/env node
// Prueba la extensión SIN abrir VS Code: simula la API `vscode` y comprueba que la
// extensión arranca el servidor, registra sus comandos, arma el panel, instala los hooks
// de verdad (en una carpeta temporal) y reacciona cuando un agente te necesita.
'use strict';
process.env.OFFICE_NO_AUTH = '1';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const shared = process.argv.includes('--shared');
const PORT = shared ? 4796 : 4797;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (p, port = PORT) => (await fetch(`http://127.0.0.1:${port}${p}`)).json();
const post = (p, body, port = PORT) => fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-'));
process.env.HOME = tmp; process.env.USERPROFILE = tmp; // os.homedir() apunta a la carpeta temporal

// ---- API de vscode simulada
const messages = [], errors = [], commands = {}, providers = {};
let status = null;
const vscode = {
  StatusBarAlignment: { Right: 2 }, ViewColumn: { Beside: -2 },
  ThemeColor: class { constructor(id) { this.id = id; } },
  Uri: { parse: (s) => { const u = new URL(s); return { scheme: u.protocol.replace(':', ''), authority: u.host, fsPath: u.pathname, toString: () => s }; } },
  window: {
    state: { focused: true },
    createStatusBarItem: () => (status = { show() {}, dispose() {} }),
    registerWebviewViewProvider: (id, p) => { providers[id] = p; return { dispose() {} }; },
    createWebviewPanel: () => ({ webview: { options: {}, html: '' }, reveal() {}, onDidDispose() {} }),
    showInformationMessage: async (m) => { messages.push(m); return undefined; },
    showErrorMessage: async (m) => { errors.push(m); },
    showQuickPick: async (items) => items[0],
  },
  commands: { registerCommand: (id, fn) => { commands[id] = fn; return { dispose() {} }; }, executeCommand: async () => {} },
  workspace: { getConfiguration: () => ({ get: (k) => ({ port: PORT, notifyWhenWaiting: false })[k] }), workspaceFolders: undefined, onDidChangeConfiguration: () => ({ dispose() {} }) },
  env: { asExternalUri: async (u) => u, openExternal: async () => true },
};
const origLoad = Module._load;
Module._load = function (request, ...rest) { return request === 'vscode' ? vscode : origLoad.call(this, request, ...rest); };
const ext = require(path.join(ROOT, 'extension.js'));
const ctx = { subscriptions: [], extensionPath: ROOT, globalStorageUri: { fsPath: path.join(tmp, 'storage') }, globalState: { get: () => undefined, update: async () => {} } };

async function scenarioNormal() {
  await ext.activate(ctx);
  assert.deepStrictEqual(errors, [], 'no debe haber errores al activar');
  assert.ok((await get('/api/state')).agents, 'el servidor debe responder');

  // comandos del package.json == comandos registrados
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const c of pkg.contributes.commands) assert.ok(commands[c.command], 'falta registrar ' + c.command);
  assert.ok(providers['agentOffice.view'], 'falta el panel (webview view)');
  assert.ok(pkg.contributes.views.agentOffice.some((v) => v.id === 'agentOffice.view'), 'el id del panel debe coincidir con el package.json');
  assert.ok(fs.existsSync(path.join(ROOT, pkg.icon)), 'falta el icono');
  assert.ok(fs.existsSync(path.join(ROOT, pkg.contributes.viewsContainers.panel[0].icon)), 'falta el icono del panel');

  // el panel apunta al servidor local y tiene una política de seguridad (CSP) acorde
  const view = { webview: { options: {}, html: '' }, onDidDispose() {} };
  await providers['agentOffice.view'].resolveWebviewView(view);
  assert.ok(view.webview.options.enableScripts);
  assert.ok(view.webview.html.includes(`<iframe src="http://127.0.0.1:${PORT}/"`), 'el iframe debe apuntar al servidor');
  assert.ok(view.webview.html.includes(`frame-src http://127.0.0.1:${PORT}`), 'la CSP debe permitir ese origen');
  assert.ok(!view.webview.html.includes('unsafe-eval'));

  // primer uso (sin elegir IA en la bienvenida): NO ofrece hooks de Claude; la persona elige y conecta en el paso 1
  await wait(500);
  assert.ok(!messages.some((m) => m.includes('puede escuchar a Claude Code')), 'sin IA elegida no debe ofrecer hooks de Claude');
  assert.ok(!fs.existsSync(path.join(tmp, '.claude', 'settings.json')), 'sin IA elegida no se toca ~/.claude');
  // con Codex o sin IA tampoco
  for (const prov of ['codex', 'none']) {
    assert.strictEqual((await post('/api/provider', { provider: prov })).status, 200);
    await ext._test.offerHooks();
    assert.ok(!messages.some((m) => m.includes('puede escuchar a Claude Code')), prov + ': no debe ofrecer hooks de Claude');
    assert.ok(!fs.existsSync(path.join(tmp, '.claude')), prov + ': no se toca ~/.claude');
  }
  // con Claude elegido: ofrece instalar los hooks (como siempre)
  assert.strictEqual((await post('/api/provider', { provider: 'claude' })).status, 200);
  await ext._test.offerHooks();
  assert.ok(messages.some((m) => m.includes('puede escuchar a Claude Code')), 'debe ofrecer instalar los hooks');

  // instala hooks de verdad (carpeta temporal) y funcionan de punta a punta
  await commands['agentOffice.installHooks']();
  const settingsFile = path.join(tmp, '.claude', 'settings.json');
  const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  const cmd = s.hooks.PreToolUse[0].hooks[0].command;
  assert.ok(cmd.includes('agent-office-report.js') && cmd.trim().endsWith(String(PORT)), 'el hook debe llevar el puerto elegido: ' + cmd);
  const stable = path.join(tmp, '.agent-office', 'agent-office-report.js');
  assert.ok(fs.existsSync(stable), 'copia estable del script de hooks');
  // asíncrono: el servidor corre en ESTE proceso y un spawnSync lo dejaría sin atender al hook (el hook se rendía a los 800 ms)
  const r = await new Promise((res) => { const c = spawn(process.execPath, [stable, String(PORT)]); c.on('exit', (status) => res({ status })); c.stdin.end(JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'ext1', cwd: '/x/qa-tests', prompt: 'hola' })); });
  assert.strictEqual(r.status, 0);
  assert.ok((await get('/api/state')).agents.some((a) => a.id === 'cc:ext1'), 'el hook instalado debe llegar al servidor');

  // la barra de estado avisa cuando un agente te necesita
  await post('/api/hook', { hook_event_name: 'Notification', session_id: 'ext1', cwd: '/x/qa-tests', message: 'Claude necesita permiso' });
  await wait(2600);
  assert.ok(String(status.text).includes('te necesita'), 'la barra debe avisar: ' + status.text);
  assert.ok(status.backgroundColor && status.backgroundColor.id === 'statusBarItem.warningBackground');
  await post('/api/hook', { hook_event_name: 'Stop', session_id: 'ext1', cwd: '/x/qa-tests' });
  await wait(2600);
  assert.ok(!String(status.text).includes('te necesita'), 'el aviso debe quitarse: ' + status.text);

  // reunión programada: llega el aviso y la barra de estado lo indica
  const srvMod = require(path.join(ROOT, 'server', 'server.js'));
  const nowD = new Date(), hhmm = String(nowD.getHours()).padStart(2, '0') + ':' + String(nowD.getMinutes()).padStart(2, '0');
  const putSched = await fetch(`http://127.0.0.1:${PORT}/api/meetings/schedule`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ schedule: [{ id: 'm1', type: 'daily', name: 'Daily', days: [0, 1, 2, 3, 4, 5, 6], time: hhmm, enabled: true }] }) });
  assert.strictEqual(putSched.status, 200);
  srvMod._test.meetingTick();
  await wait(2600);
  assert.ok(messages.some((m) => m.includes('es hora de «Daily»')), 'avisa de la reunión programada');
  assert.ok(String(status.text).includes('Toca: Daily'), 'la barra de estado indica la reunión: ' + status.text);

  // al actualizar la extensión, la copia estable del script (versión vieja) se deja al día sola
  const stableCopy = path.join(tmp, '.agent-office', 'agent-office-report.js');
  fs.writeFileSync(stableCopy, '// script viejo');
  ext._test.refreshHookScript();
  assert.strictEqual(fs.readFileSync(stableCopy, 'utf8'), fs.readFileSync(path.join(ROOT, 'hooks', 'agent-office-report.js'), 'utf8'), 'el script del hook se actualiza');

  // quitar hooks
  await commands['agentOffice.removeHooks']();
  assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(settingsFile, 'utf8'))).includes('agent-office-report.js'), 'los hooks deben quitarse');

  // enlaces simbólicos: con ~/.claude/settings.json apuntando FUERA de la carpeta personal, instalar y quitar fallan sin escribir fuera
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-out-')), outFile = path.join(outDir, 'ajeno.json');
  const outText = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "/x/agent-office-report.js"' }] }] } });
  fs.writeFileSync(outFile, outText); fs.rmSync(settingsFile); fs.symlinkSync(outFile, settingsFile);
  errors.length = 0;
  await commands['agentOffice.installHooks']();
  assert.ok(errors.some((m) => /no pude instalar los hooks/.test(m) && /enlace/.test(m)), 'instalar con enlace debe avisar: ' + errors.join('|'));
  assert.strictEqual(fs.readFileSync(outFile, 'utf8'), outText, 'no se escribió fuera de la carpeta personal (instalar)');
  errors.length = 0;
  await commands['agentOffice.removeHooks']();
  assert.ok(errors.some((m) => /no pude quitar los hooks/.test(m) && /enlace/.test(m)), 'quitar con enlace debe avisar: ' + errors.join('|'));
  assert.strictEqual(fs.readFileSync(outFile, 'utf8'), outText, 'no se escribió fuera de la carpeta personal (quitar)');
  // la copia estable del hook que es un enlace no se pisa al actualizar
  const hookLinkTarget = path.join(outDir, 'hook-ajeno.js'); fs.writeFileSync(hookLinkTarget, '// ajeno');
  fs.rmSync(stableCopy); fs.symlinkSync(hookLinkTarget, stableCopy); ext._test.refreshHookScript();
  assert.strictEqual(fs.readFileSync(hookLinkTarget, 'utf8'), '// ajeno', 'refreshHookScript no escribe a través de un enlace');
  fs.rmSync(stableCopy); fs.rmSync(settingsFile); fs.rmSync(outDir, { recursive: true, force: true });
  errors.length = 0;

  // al desactivar, el puerto se libera
  ext.deactivate();
  await wait(300);
  await assert.rejects(get('/api/state'), 'tras desactivar, el servidor debe cerrarse');
}

async function scenarioShared() {
  // Otra ventana (otro proceso) ya tiene el servidor: nos conectamos a él, y si se cierra, lo tomamos.
  const other = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], { env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA: path.join(tmp, 'other') }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 30; i++) { try { await get('/api/state'); break; } catch { await wait(100); } }
    await ext.activate(ctx);
    assert.deepStrictEqual(errors, [], 'conectarse a un servidor existente no es un error');
    await post('/api/event', { agent: 'Otro', status: 'working' });
    await wait(2500);
    assert.ok(String(status.text).includes('1/1'), 'debe ver los agentes del otro servidor: ' + status.text);
    other.kill();
    let took = false;
    for (let i = 0; i < 40 && !took; i++) { await wait(300); try { await get('/api/state'); took = true; } catch { /* aún no */ } }
    assert.ok(took, 'si la otra ventana se cierra, esta debe tomar el servidor');
    ext.deactivate();
  } finally { other.kill(); }
}

(async () => {
  await require('./tests/lock').lockTests();
  try {
    await (shared ? scenarioShared() : scenarioNormal());
    if (!shared) {
      const r = spawnSync(process.execPath, [__filename, '--shared'], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('falló el escenario de varias ventanas');
      console.log('✔ Todas las pruebas de la extensión pasaron');
    }
  } catch (e) {
    console.error('✘ Falló una prueba de la extensión:', e.message);
    process.exitCode = 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode || 0), 100);
  }
})();
