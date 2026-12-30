#!/usr/bin/env node
// Lo ejecuta Claude Code en cada evento (hook). Lee el JSON del evento por stdin
// y se lo manda al servidor de Agent Office. Nunca bloquea ni rompe a Claude:
// si el servidor no está encendido, termina en silencio con código 0.
// Único caso en que imprime algo: pendientes que asignaste a ese agente desde el panel y, en PreCompact,
// una guía corta de qué conservar al resumir (texto plano; nunca bloquea la compactación).
// Uso: node agent-office-report.js [puerto] [--codex | --antigravity --event=Nombre]      (puerto por defecto 4747)
// Con --antigravity (EXPERIMENTAL, Google Antigravity) es SOLO observador: imprime la respuesta neutra que pide cada evento y sale con 0.
// Con --copilot (EXPERIMENTAL, GitHub Copilot en VS Code) es SOLO observador: va a /api/copilot/hook, no imprime nada y sale con 0.
// Si Copilot ejecuta ESTE hook como hook de Claude (lee ~/.claude/settings.json), el evento se marca agent_office_source:'copilot' y el servidor lo descarta:
// criterio = existe COPILOT_HOOK_DIR (solo la define Copilot dentro de un hook suyo; COPILOT_CLI/COPILOT_HOME/COPILOT_PROJECT_DIR podrían heredarse a un terminal donde corra Claude Code, así que NO se usan).
// LÍMITE conocido: si Claude Code se lanza desde un terminal de Copilot que hereda COPILOT_HOOK_DIR, los eventos de ESE Claude también se marcan
// como de Copilot y el servidor los descarta (no aparecen en Agent Office). Es el precio de no mezclar ambos mundos.
// Con --codex (EXPERIMENTAL, OpenAI Codex) marca el evento como de Codex; imprime lo mismo que para Claude: pendientes (UserPromptSubmit) y autopiloto (Stop, en JSON).
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Token local de Agent Office (si no existe, sigue sin él: nunca rompe a Claude Code)
// LÍMITE conocido: este hook manda el token local al puerto que recibe (argumento o OFFICE_PORT); si ese puerto lo ocupara otro programa, lo recibiría.
let token = '';
try { token = fs.readFileSync(path.join(os.homedir(), '.agent-office', 'token'), 'utf8').trim(); } catch { /* sin token */ }

const codex = process.argv.includes('--codex');
const fromCopilot = !codex && !process.argv.includes('--antigravity') && !process.argv.includes('--copilot') && !!process.env.COPILOT_HOOK_DIR;
const port = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || Number(process.env.OFFICE_PORT) || 4747;
if (process.argv.includes('--antigravity')) { antigravity(); return; } // camino aparte: Claude y Codex siguen igual
if (process.argv.includes('--copilot')) { copilot(); return; }
let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (data += c));
process.stdin.on('end', () => {
  if (codex) { try { const o = JSON.parse(data || '{}'); if (o && typeof o === 'object' && !Array.isArray(o)) { o.agent_office_source = 'codex'; data = JSON.stringify(o); } } catch { data = '{}'; } }
  // Solo se envía la marca mínima (nunca prompt, tool_result, transcript ni rutas): el servidor igual lo descarta.
  if (fromCopilot) { try { const o = JSON.parse(data || '{}'), str = (v) => (typeof v === 'string' ? v.slice(0, 80) : ''); data = o && typeof o === 'object' && !Array.isArray(o) ? JSON.stringify({ hook_event_name: str(o.hook_event_name), session_id: str(o.session_id || o.sessionId), agent_office_source: 'copilot' }) : '{}'; } catch { data = '{}'; } }
  const req = http.request(
    { host: '127.0.0.1', port, path: '/api/hook', method: 'POST', headers: token ? { 'Content-Type': 'application/json', 'X-AO-Token': token } : { 'Content-Type': 'application/json' }, timeout: 800 },
    (res) => {
      // Si el servidor devuelve pendientes asignados (solo en UserPromptSubmit), Claude Code
      // los recibe como contexto adicional del mensaje: todo lo que se imprime por stdout se añade.
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (out += c));
      res.on('end', () => {
        if (fromCopilot) process.exit(0); // observador: nada por stdout. Codex recibe contexto (UserPromptSubmit) y autopiloto (Stop) igual que Claude
        try {
          const j = JSON.parse(out);
          if (j && j.hookOutput && typeof j.hookOutput === 'object') process.stdout.write(JSON.stringify(j.hookOutput) + '\n'); // p. ej. autopiloto en Stop
          else if (j && typeof j.context === 'string' && j.context) process.stdout.write(j.context + '\n');
        } catch { /* sin contexto */ }
        process.exit(0);
      });
    }
  );
  req.on('error', () => process.exit(0));
  req.on('timeout', () => {
    req.destroy();
    process.exit(0);
  });
  req.end(data || '{}');
});
setTimeout(() => process.exit(0), 3000).unref();

// ---- Google Antigravity (experimental). Solo viaja al servidor local: evento, ids, nombre de la carpeta y de la herramienta.
// NUNCA el mensaje, argumentos, resultados ni rutas. Usa una ruta propia (/api/antigravity/hook): un servidor antiguo responde 404 y no pasa nada.
function antigravity() {
  const argEvent = (process.argv.find((a) => a.startsWith('--event=')) || '').slice(8);
  let event = argEvent, raw = '', done = false;
  const finish = () => {
    if (done) return; done = true;
    // Stop exige «decision»: cualquier valor distinto de "continue" deja parar. En el resto, {} no cambia nada.
    try { fs.writeSync(1, (event === 'Stop' ? '{"decision":""}' : '{}') + '\n'); } catch { /* sin salida */ }
    process.exit(0);
  };
  setTimeout(finish, 3000).unref();
  process.stdin.on('error', finish);
  process.stdin.on('data', (c) => { if (raw.length < 4e6) raw += c; });
  process.stdin.on('end', () => {
    try {
      let o = null; try { o = JSON.parse(raw); } catch { /* entrada rota */ }
      if (!o || typeof o !== 'object' || Array.isArray(o)) { logEvent(event, null); return finish(); }
      const str = (v) => (typeof v === 'string' ? v : '');
      event = argEvent || str(o.hookEventName);
      logEvent(event, o);
      const dir = str(o.cwd) || str(Array.isArray(o.workspacePaths) ? o.workspacePaths[0] : '');
      const body = JSON.stringify({ event, conversationId: str(o.conversationId), rootConversationId: str(o.rootConversationId), folder: dir ? path.basename(dir) : '', tool: str(o.toolCall && o.toolCall.name), fullyIdle: o.fullyIdle !== false });
      const headers = { 'Content-Type': 'application/json' }; if (token) headers['X-AO-Token'] = token;
      const req = http.request({ host: '127.0.0.1', port, path: '/api/antigravity/hook', method: 'POST', headers, timeout: 800 }, (res) => { res.resume(); res.on('end', finish); });
      req.on('error', finish);
      req.on('timeout', () => { req.destroy(); finish(); });
      req.end(body);
    } catch { finish(); }
  });
}
// Diagnóstico: hora, evento y NOMBRES de campos (nunca valores). Tope ~64 KB. No sigue enlaces.
function logEvent(event, o) {
  try {
    const dir = path.join(os.homedir(), '.agent-office'), file = path.join(dir, 'antigravity-events.log');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (st && !st.isFile()) return;
    if (st && st.size > 65536) { const keep = fs.readFileSync(file, 'utf8').slice(-32768); fs.writeFileSync(file, keep.slice(keep.indexOf('\n') + 1)); }
    const names = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).slice(0, 30).map((k) => (/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k) ? k : '?')).join(',') : '-');
    const ev = /^[A-Za-z]{1,30}$/.test(event) ? event : '?';
    const line = `${new Date().toISOString()} ${ev} campos: ${o ? names(o) : '(entrada no válida)'}${o && o.toolCall ? ' | toolCall: ' + names(o.toolCall) : ''}\n`;
    fs.appendFileSync(file, line, { mode: 0o600 });
  } catch { /* el diagnóstico nunca rompe nada */ }
}

// ---- GitHub Copilot (experimental). Solo viaja al servidor local: evento, ids, nombre de la carpeta, huella corta de la carpeta y nombre de la herramienta.
// NUNCA el mensaje, argumentos, resultados, transcript ni rutas. Ruta propia (/api/copilot/hook). Siempre sale con 0 y sin escribir nada.
function copilot() {
  const argEvent = (process.argv.find((a) => a.startsWith('--event=')) || '').slice(8);
  let raw = '', done = false;
  const finish = () => { if (done) return; done = true; process.exit(0); };
  setTimeout(finish, 3000).unref();
  process.on('uncaughtException', finish);
  process.stdin.on('error', finish);
  process.stdin.on('data', (c) => { if (raw.length < 4e6) raw += c; });
  process.stdin.on('end', () => {
    try {
      let o = null; try { o = JSON.parse(raw); } catch { /* entrada rota */ }
      if (!o || typeof o !== 'object' || Array.isArray(o)) { logCopilot(argEvent, null); return finish(); }
      const str = (v) => (typeof v === 'string' ? v : '');
      const event = str(o.hook_event_name) || argEvent; // Copilot manda el nombre canónico («Notification»); el del archivo puede ir en minúscula
      logCopilot(event, o);
      const dir = str(o.cwd);
      const project = dir ? require('crypto').createHash('sha1').update(dir).digest('hex').slice(0, 10) : '';
      const body = JSON.stringify({ event, sessionId: str(o.session_id) || str(o.sessionId), project, folder: dir ? path.basename(dir) : '', tool: str(o.tool_name), notice: str(o.notification_type).slice(0, 40) });
      const headers = { 'Content-Type': 'application/json' }; if (token) headers['X-AO-Token'] = token;
      const req = http.request({ host: '127.0.0.1', port, path: '/api/copilot/hook', method: 'POST', headers, timeout: 800 }, (res) => { res.resume(); res.on('end', finish); });
      req.on('error', finish);
      req.on('timeout', () => { req.destroy(); finish(); });
      req.end(body);
    } catch { finish(); }
  });
}
// Diagnóstico: hora, evento y NOMBRES de campos (nunca valores). Tope ~64 KB. Permisos 0600. No sigue enlaces.
function logCopilot(event, o) {
  try {
    const dir = path.join(os.homedir(), '.agent-office'), file = path.join(dir, 'copilot-events.log');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (st && !st.isFile()) return;
    const c = fs.constants;
    if (st && st.size > 65536) { const keep = fs.readFileSync(file, 'utf8').slice(-32768); const fd = fs.openSync(file, c.O_WRONLY | c.O_TRUNC | c.O_NOFOLLOW); try { fs.writeSync(fd, keep.slice(keep.indexOf('\n') + 1)); } finally { fs.closeSync(fd); } }
    const names = (x) => Object.keys(x).slice(0, 30).map((k) => (/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k) ? k : '?')).join(',');
    const ev = /^[A-Za-z]{1,30}$/.test(event) ? event : '?';
    const line = `${new Date().toISOString()} ${ev} campos: ${o ? names(o) : '(entrada no válida)'}\n`;
    const fd = fs.openSync(file, c.O_WRONLY | c.O_APPEND | c.O_CREAT | c.O_NOFOLLOW, 0o600);
    try { fs.fchmodSync(fd, 0o600); fs.writeSync(fd, line); } finally { fs.closeSync(fd); }
  } catch { /* el diagnóstico nunca rompe nada */ }
}
