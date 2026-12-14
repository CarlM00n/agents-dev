#!/usr/bin/env node
// Lo ejecuta Claude Code en cada evento (hook). Lee el JSON del evento por stdin
// y se lo manda al servidor de Agent Office. Nunca bloquea ni rompe a Claude:
// si el servidor no está encendido, termina en silencio con código 0.
// Único caso en que imprime algo: pendientes que asignaste a ese agente desde el panel y, en PreCompact,
// una guía corta de qué conservar al resumir (texto plano; nunca bloquea la compactación).
// Uso: node agent-office-report.js [puerto] [--codex | --antigravity --event=Nombre]      (puerto por defecto 4747)
// Con --antigravity (EXPERIMENTAL, Google Antigravity) es SOLO observador: imprime la respuesta neutra que pide cada evento y sale con 0.
// Con --codex (EXPERIMENTAL, OpenAI Codex CLI) es SOLO observador: marca el evento como de Codex y no imprime nada ni devuelve bloqueos (siempre sale con 0).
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
const port = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || Number(process.env.OFFICE_PORT) || 4747;
if (process.argv.includes('--antigravity')) { antigravity(); return; } // camino aparte: Claude y Codex siguen igual
let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (data += c));
process.stdin.on('end', () => {
  if (codex) { try { const o = JSON.parse(data || '{}'); if (o && typeof o === 'object' && !Array.isArray(o)) { o.agent_office_source = 'codex'; data = JSON.stringify(o); } } catch { data = '{}'; } }
  const req = http.request(
    { host: '127.0.0.1', port, path: '/api/hook', method: 'POST', headers: token ? { 'Content-Type': 'application/json', 'X-AO-Token': token } : { 'Content-Type': 'application/json' }, timeout: 800 },
    (res) => {
      // Si el servidor devuelve pendientes asignados (solo en UserPromptSubmit), Claude Code
      // los recibe como contexto adicional del mensaje: todo lo que se imprime por stdout se añade.
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (out += c));
      res.on('end', () => {
        if (codex) process.exit(0); // observador: nada por stdout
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
