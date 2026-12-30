'use strict';
// EXPERIMENTAL: pegamento entre el servidor y lib/codex.js (OpenAI Codex CLI). No ejecuta Codex ni controla sus agentes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const codex = require('../lib/codex');
const { AGENT_MARK, subagentFile } = require('./agent-files');
const { ROOT } = require('./constants');
const { safeWrite } = require('./security');
const { S } = require('./state');

// Equipo del registro -> especificaciones para TOML (se reutiliza el texto del subagente de Claude, sin su frontmatter ni `model`: los modelos de Claude no valen en Codex)
function agentSpecs(list) {
  return (list || S.registry).filter((r) => r.kind === 'sub' && r.slug).map((r) => {
    const md = subagentFile(r);
    const m = /\ndescription: ("(?:[^"\\]|\\.)*")/.exec(md);
    let description = r.name; try { if (m && m[1]) description = JSON.parse(m[1]); } catch { /* se queda el nombre */ }
    let body = md.replace(/^---\n[\s\S]*?\n---\n/, '');
    const at = body.lastIndexOf(AGENT_MARK); if (at >= 0) body = body.slice(0, at) + body.slice(at + AGENT_MARK.length); // la marca del final, no un texto igual dentro de las instrucciones
    body = body.trim();
    return { slug: r.slug, name: r.slug, description, instructions: body };
  });
}

// Copia estable del hook (como hace `npm run office`) y devuelve su ruta
function hookScript() {
  const dest = path.join(os.homedir(), '.agent-office', 'agent-office-report.js');
  const ok = safeWrite(dest, fs.readFileSync(path.join(ROOT, 'hooks', 'agent-office-report.js'), 'utf8'), 0o644, os.homedir());
  if (!ok) throw Object.assign(new Error('El hook de ~/.agent-office es un enlace simbólico; no lo toqué.'), { code: 'LINK' });
  return dest;
}

function codexStatus() {
  const d = codex.detect();
  const h = codex.status();
  const seen = [...S.agents.values()].filter((a) => a.source === 'codex');
  const our = codex.listOurAgents();
  return {
    experimental: true, provider: ['claude', 'codex', 'both', 'none'].includes(S.settings.provider) ? S.settings.provider : 'claude',
    detected: { found: d.found, dirExists: d.dirExists, onPath: !!d.onPath, dir: d.dir },
    hooks: h,
    agents: { dir: codex.agentsDir(), exported: our, total: agentSpecs().length },
    eventsSeen: seen.length > 0 || !!S.settings.codexSeenAt, // ¿ya llegó algún aviso de Codex? (se recuerda)
    lastMessageAt: S.settings.codexSeenAt || 0,
    notes: [
      'Experimental: no se ha probado con un Codex real.',
      'Agent Office no controla a Codex: por hooks le entrega pendientes al escribirle y, con el autopiloto, al terminar. No admite la guía al compactar.',
      'Codex pide revisar y confiar los hooks nuevos: abre /hooks dentro de Codex. Agent Office no puede comprobarlo.',
      'Reinicia las sesiones de Codex abiertas para que lean los hooks.',
    ],
  };
}

function codexInstall(body) {
  const out = { ok: true, hooks: null, agents: null };
  const r = codex.installHooks({ scriptPath: hookScript(), port: S.PORT });
  out.hooks = { file: r.file, events: codex.EVENTS.slice() };
  if (body.agents === true) out.agents = codex.exportAgents(agentSpecs());
  out.notes = codexStatus().notes;
  return out;
}
function codexUninstall(body) {
  const r = codex.removeHooks();
  const out = { ok: true, hooks: { file: r.file, changed: r.changed }, agents: null };
  if (body.agents === true) out.agents = { removed: codex.removeAgents() };
  return out;
}

module.exports = { agentSpecs, codexInstall, codexStatus, codexUninstall, hookScript };
