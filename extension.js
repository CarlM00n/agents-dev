'use strict';
// Agent Office — extensión para VS Code y Antigravity (que es un fork de VS Code).
// Arranca el servidor dentro del editor, muestra la oficina en un panel junto a tu
// terminal (o en una pestaña), avisa cuando Claude te necesita e instala los hooks.
const vscode = require('vscode');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const hooks = require('./lib/hooks');
const { safeWrite } = require('./server/security');
const server = require('./server/server');

const cfg = () => vscode.workspace.getConfiguration('agentOffice');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let ctx = null;
let statusItem = null;
let pollTimer = null;
const notifiedDue = new Set();
let tabPanel = null;
const views = new Set();
const state = { port: 4747, owned: false, ready: false, error: '' };
const notified = new Set();

// ------------------------------------------------------------------ red local
function getJson(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname, timeout: 1500 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}
const probe = async (port) => {
  for (let i = 0; i < 4; i++) {
    try { const s = await getJson(port, '/api/state'); if (s && Array.isArray(s.agents)) return true; } catch { /* reintento */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};

// ------------------------------------------------------------------ servidor
async function startServer() {
  state.port = Number(cfg().get('port')) || 4747;
  state.error = '';
  try {
    await server.start({ port: state.port, dataDir: ctx.globalStorageUri.fsPath });
    state.owned = true; state.ready = true;
  } catch (e) {
    state.owned = false;
    if (e && e.code === 'EADDRINUSE' && (await probe(state.port))) state.ready = true; // otra ventana ya lo tiene: nos conectamos
    else {
      state.ready = false;
      state.error = e && e.code === 'EADDRINUSE' ? `El puerto ${state.port} lo usa otro programa. Cámbialo en Ajustes → Agent Office.` : String((e && e.message) || e);
      vscode.window.showErrorMessage('Agent Office: ' + state.error);
    }
  }
  refreshViews();
}

// ------------------------------------------------------------------ paneles
async function pageHtml() {
  if (!state.ready) {
    return `<!doctype html><body style="font:14px system-ui;padding:16px;color:#ccc">
      <p>Agent Office no pudo iniciar${state.error ? ': ' + esc(state.error) : ''}.</p>
      <p>Usa el comando <b>Agent Office: Reiniciar servidor</b>.</p></body>`;
  }
  const local = vscode.Uri.parse(`http://127.0.0.1:${state.port}/`);
  const external = await vscode.env.asExternalUri(local); // en remoto (SSH/WSL) reenvía el puerto
  const src = external.toString();
  const origin = `${external.scheme}://${external.authority}`;
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${esc(origin)} http://127.0.0.1:${state.port} http://localhost:${state.port}; style-src 'unsafe-inline';">
<style>html,body{margin:0;padding:0;height:100%;background:#0f1420}iframe{border:0;width:100%;height:100%;display:block}</style>
</head><body><iframe src="${esc(src)}" allow="clipboard-read; clipboard-write"></iframe></body></html>`;
}
async function refreshViews() {
  const html = await pageHtml();
  for (const w of [...views, tabPanel && tabPanel.webview].filter(Boolean)) w.html = html;
}

const viewProvider = {
  async resolveWebviewView(view) {
    view.webview.options = { enableScripts: true };
    views.add(view.webview);
    view.onDidDispose(() => views.delete(view.webview));
    view.webview.html = await pageHtml();
  },
};

async function openTab() {
  if (tabPanel) { tabPanel.reveal(); return; }
  tabPanel = vscode.window.createWebviewPanel('agentOffice.tab', 'Agent Office', vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
  tabPanel.onDidDispose(() => { tabPanel = null; });
  tabPanel.webview.options = { enableScripts: true };
  tabPanel.webview.html = await pageHtml();
}

// ------------------------------------------------------------ barra de estado
async function poll() {
  let s;
  try {
    s = await getJson(state.port, '/api/state');
    if (!state.ready) { state.ready = true; refreshViews(); }
  } catch {
    // Si la otra ventana que tenía el servidor se cerró, lo tomamos nosotros.
    if (!state.owned) { statusItem.text = '$(warning) Agent Office'; await startServer(); }
    return;
  }
  const agents = (s.agents || []).filter((a) => !a.placeholder); // los registrados en espera no cuentan como activos
  const busy = agents.filter((a) => a.status === 'working' || a.status === 'thinking').length;
  const waiting = agents.filter((a) => a.status === 'waiting');
  const due = (s.meetings && s.meetings.due) || [];
  statusItem.text = waiting.length ? `$(bell) ${waiting.length} te necesita${waiting.length > 1 ? 'n' : ''}`
    : due.length ? `$(calendar) Toca: ${due[0].name}` : `$(organization) ${busy}/${agents.length} activos`;
  statusItem.backgroundColor = waiting.length ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  statusItem.tooltip = agents.length
    ? agents.map((a) => `${a.kind === 'sub' ? '   ↳ ' : ''}${a.name}: ${a.status}${a.detail ? ' · ' + a.detail : ''}`).join('\n')
    : 'Sin agentes todavía. Clic para abrir la oficina.';

  // aviso cuando un agente espera tu respuesta y no estás mirando el editor
  const ids = new Set(waiting.map((a) => a.id));
  for (const a of waiting) {
    if (notified.has(a.id)) continue;
    notified.add(a.id);
    if (cfg().get('notifyWhenWaiting') && !vscode.window.state.focused) {
      vscode.window.showInformationMessage(`Agent Office: «${a.name}» te necesita${a.detail ? ' — ' + a.detail : ''}`, 'Abrir oficina').then((c) => c && openTab());
    }
  }
  for (const id of [...notified]) if (!ids.has(id)) notified.delete(id);

  // aviso de reunión programada (una sola vez por reunión)
  for (const d of due) {
    if (notifiedDue.has(d.id)) continue;
    notifiedDue.add(d.id);
    vscode.window.showInformationMessage(`Agent Office: es hora de «${d.name}». Abre la oficina y entra en la pestaña Reuniones.`, 'Abrir oficina').then((c) => c && openTab());
  }
}

// -------------------------------------------------------------------- hooks
const hasNode = () => { try { return cp.spawnSync('node', ['-v'], { shell: process.platform === 'win32' }).status === 0; } catch { return false; } };

async function installHooks(scope) {
  try {
    if (!scope) {
      const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
      const pick = await vscode.window.showQuickPick(
        [{ label: 'Todos mis proyectos', description: '~/.claude/settings.json', scope: 'user' }]
          .concat(folder ? [{ label: 'Solo este proyecto', description: folder.name + '/.claude/settings.json', scope: 'project' }] : []),
        { placeHolder: '¿Dónde instalar los hooks de Claude Code?' }
      );
      if (!pick) return;
      scope = pick.scope;
    }
    // copia estable del script: así los hooks siguen funcionando aunque la extensión se actualice
    const scriptPath = path.join(os.homedir(), '.agent-office', 'agent-office-report.js');
    if (!safeWrite(scriptPath, fs.readFileSync(path.join(ctx.extensionPath, 'hooks', 'agent-office-report.js'), 'utf8'), 0o644, os.homedir())) throw new Error('el hook de ~/.agent-office es un enlace simbólico (o está dentro de uno); no lo toqué');
    const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
    const project = scope === 'project' && folder;
    const target = project ? hooks.projectSettingsPath(folder.uri.fsPath) : hooks.userSettingsPath();
    hooks.installSafe({ target, root: project ? folder.uri.fsPath : os.homedir(), scriptPath, port: state.port }); // sin seguir enlaces que salgan de la carpeta
    const warn = hasNode() ? '' : ' Ojo: no encuentro «node» en tu PATH y los hooks lo necesitan.';
    vscode.window.showInformationMessage('Agent Office: hooks instalados. Reinicia tus sesiones de Claude Code para que empiecen a aparecer.' + warn);
  } catch (e) {
    vscode.window.showErrorMessage('Agent Office: no pude instalar los hooks (' + ((e && e.message) || e) + '). No se modificó nada.');
  }
}
function removeHooks() {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  const targets = [hooks.userSettingsPath()].concat(folder ? [hooks.projectSettingsPath(folder.uri.fsPath)] : []);
  let n = 0; const errs = [];
  for (const t of targets) {
    try { if (hooks.isInstalled(t)) { const root = folder && t === hooks.projectSettingsPath(folder.uri.fsPath) ? folder.uri.fsPath : os.homedir(); if (hooks.removeSafe({ target: t, root }).changed) n++; } } catch (e) { errs.push((e && e.message) || String(e)); } // enlace que sale de la carpeta o settings ilegible: se deja intacto
  }
  if (errs.length) vscode.window.showErrorMessage('Agent Office: no pude quitar los hooks (' + errs[0] + ') No se modificó ese archivo.');
  else vscode.window.showInformationMessage(n ? 'Agent Office: hooks quitados.' : 'Agent Office: no había hooks instalados.');
}
// Si los hooks ya usan la copia estable del script, la deja al día con la de esta versión
// (así la entrega de pendientes funciona tras actualizar, sin volver a tocar settings.json).
function refreshHookScript() {
  try {
    const dst = path.join(os.homedir(), '.agent-office', 'agent-office-report.js');
    if (!fs.existsSync(dst)) return;
    const src = path.join(ctx.extensionPath, 'hooks', 'agent-office-report.js');
    const txt = fs.readFileSync(src, 'utf8');
    if (txt !== fs.readFileSync(dst, 'utf8')) safeWrite(dst, txt, 0o644, os.homedir()); // si es un enlace, no se toca
  } catch { /* no es crítico */ }
}

// IA elegida en Agent Office (paso 1 de la bienvenida). Un servidor sin esos campos (versión anterior) = Claude, como siempre.
async function providerSkip() {
  try {
    const st = (await getJson(state.port, '/api/state')).settings || {};
    if (st.needsProvider === true) return true; // primer uso: la persona elige su IA en la bienvenida y ahí se conectan los hooks
    return st.provider === 'codex' || st.provider === 'none'; // sin Claude Code: no se tocan los hooks de ~/.claude
  } catch { return false; } // sin respuesta: se conserva el comportamiento de siempre (solo ofrece, no instala sin tu permiso)
}
async function offerHooks() {
  refreshHookScript();
  if (await providerSkip()) return;
  // ya instaladas pero de una versión anterior (faltan eventos nuevos): ofrecer actualizar
  if (hooks.isInstalled() && hooks.missingEvents().length) {
    const c = await vscode.window.showInformationMessage('Agent Office: hay hooks nuevos para seguir mejor a tus subagentes. ¿Actualizar los de Claude Code?', 'Actualizar', 'Ahora no');
    if (c === 'Actualizar') await installHooks('user');
    return;
  }
  if (hooks.isInstalled() || ctx.globalState.get('hooksPrompt') === 'never') return;
  const c = await vscode.window.showInformationMessage(
    'Agent Office puede escuchar a Claude Code para mostrar a tus agentes. Para eso añade unos hooks en ~/.claude/settings.json (se hace copia de seguridad).',
    'Instalar', 'Ahora no', 'No preguntar más'
  );
  if (c === 'Instalar') await installHooks('user');
  else if (c === 'No preguntar más') await ctx.globalState.update('hooksPrompt', 'never');
}

// ----------------------------------------------------------------- ciclo
async function activate(context) {
  ctx = context;
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.text = '$(organization) Agent Office';
  statusItem.command = 'agentOffice.open';
  statusItem.show();

  context.subscriptions.push(
    statusItem,
    vscode.window.registerWebviewViewProvider('agentOffice.view', viewProvider, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('agentOffice.open', openTab),
    vscode.commands.registerCommand('agentOffice.focus', () => vscode.commands.executeCommand('agentOffice.view.focus')),
    vscode.commands.registerCommand('agentOffice.openInBrowser', () => vscode.env.openExternal(vscode.Uri.parse(`http://127.0.0.1:${state.port}/`))),
    vscode.commands.registerCommand('agentOffice.installHooks', () => installHooks()),
    vscode.commands.registerCommand('agentOffice.removeHooks', removeHooks),
    vscode.commands.registerCommand('agentOffice.restart', async () => { server.stop(); await startServer(); vscode.window.showInformationMessage('Agent Office: servidor reiniciado.'); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('agentOffice.port')) {
        vscode.window.showInformationMessage('Agent Office: cambiaste el puerto. Ejecuta «Agent Office: Reiniciar servidor» y luego «Instalar hooks de Claude Code» otra vez.');
      }
    })
  );

  await startServer();
  pollTimer = setInterval(() => poll().catch(() => {}), 2000);
  context.subscriptions.push({ dispose: () => clearInterval(pollTimer) });
  poll().catch(() => {});
  offerHooks().catch(() => {});
}

function deactivate() {
  clearInterval(pollTimer);
  if (state.owned) server.stop();
}

module.exports = { activate, deactivate, _test: { refreshHookScript, offerHooks } };
