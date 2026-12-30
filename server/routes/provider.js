'use strict';
// Rutas del paso 1 de la bienvenida («¿Qué IA usas?»): estado por IA, elegir IA y conectar sus hooks.
// Las POST pasan por la misma protección de Origen/token que el resto (server.js). NO ejecutan ninguna IA.
const { scheduleBroadcast } = require('../broadcast');
const { NEXT, send } = require('../http-util');
const prov = require('../provider');
const { geminiOn } = require('../gemini');
const { installCommands } = require('../agent-files');

const BAD = 'provider debe ser "claude", "codex", "both" o "none"';
module.exports = function (req, res, url, m, p, body) {
  // Estado: por IA «connected» (conectada) | «needs-install» (falta instalar) | «not-found» (no encontrada). Solo lee archivos, no ejecuta nada.
  if (m === 'GET' && p === '/api/provider/status') return send(res, 200, prov.status());
  // Elegir IA: guarda provider + providerChosen=true en UNA escritura. Cerrar la pantalla sin llamar aquí no guarda nada.
  if (m === 'POST' && p === '/api/provider') {
    if (!prov.PROVIDERS.includes(body.provider)) return send(res, 400, { error: BAD });
    const prev = prov.choose(body.provider);
    const exp = prov.afterChange(prev); // si el equipo ya existía sin archivos (IA «none» antes), se crean ahora sin duplicar
    scheduleBroadcast();
    if (exp && !exp.ok) return send(res, 500, { ok: false, provider: body.provider, providerChosen: true, export: exp, ...prov.exportFields(exp), error: exp.errors.join(' ') });
    return send(res, 200, { ok: true, provider: body.provider, providerChosen: true, ...(exp ? { export: exp, ...prov.exportFields(exp) } : {}) });
  }
  // Conectar: instala los hooks de la IA elegida (o de body.provider). «none» no tiene nada que conectar.
  if (m === 'POST' && p === '/api/provider/connect') {
    const which = body.provider !== undefined ? body.provider : prov.providerOf();
    if (!prov.PROVIDERS.includes(which)) return send(res, 400, { error: BAD });
    if (which === 'none') return send(res, 400, { ok: false, error: geminiOn() ? 'Aquí no hay nada de Claude Code ni de Codex que conectar. Gemini (experimental) se conecta con su propio botón.' : 'Elegiste «Aún no tengo ninguna»: no hay nada que conectar. Elige Claude Code o Codex cuando quieras.' });
    const r = prov.connect(which);
    const exp = r.ok && (which === prov.providerOf()) ? prov.afterChange(which) : null;
    // Los comandos de chat (Claude: /PO-Plan…; Codex: $po-plan…) van junto con los hooks (misma función segura que «Crear mi equipo»). Si falla, la conexión de hooks sigue valiendo.
    let cmds = null;
    if (r.ok) { try { cmds = installCommands(which); } catch (e) { cmds = { ok: false, error: 'No pude instalar los comandos de chat: ' + e.message }; }
      const home = require('os').homedir(), hide = (t) => String(t || '').split(home).join('~'); // sin rutas completas en la respuesta
      cmds = { ok: !!cmds.ok, ...(cmds.skipped ? { skipped: true } : {}), ...(cmds.commands ? { commands: cmds.commands } : {}), ...(cmds.ias ? { ias: cmds.ias } : {}), ...(cmds.error ? { error: hide(cmds.error) } : {}) };
    }
    scheduleBroadcast();
    if (!r.ok) {
      const errs = Object.values(r.results).filter((x) => !x.ok).map((x) => x.error);
      return send(res, Object.values(r.results).some((x) => !x.ok && ['BADJSON', 'LINK', 'CHANGED'].includes(x.code)) ? 400 : 500, { ok: false, results: r.results, summary: prov.connectSummary(r.results), error: errs.join(' ') });
    }
    return send(res, 200, { ok: true, results: r.results, summary: prov.connectSummary(r.results), ...(exp ? { export: exp, ...prov.exportFields(exp) } : {}), ...(cmds ? { commands: cmds, commandsError: cmds.ok ? '' : (cmds.error || '') } : {}), status: prov.status() });
  }
  return NEXT;
};
