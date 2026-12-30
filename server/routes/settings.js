'use strict';
// Rutas de ajustes: puesta en marcha, compactar antes, ajustes, manual, comandos de chat, distribución y configuración.
// NO decide reglas del flujo.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { claudeCommands, commandsDir, installCommands, seedTeam } = require('../agent-files');
const { codexSkillsStatus } = require('../codex-commands');
const { scheduleBroadcast } = require('../broadcast');
const { sanitizeRoles, sanitizeStyle, styleFor, withBreak } = require('../config');
const { ROOT } = require('../constants');
const prov = require('../provider');
const { COMPACT_KEY, COMPACT_MAX, COMPACT_MIN, LONG_MAX, LONG_MIN } = require('../context');
const { NEXT, send } = require('../http-util');
const { S, save } = require('../state');
const { saveTasks } = require('../tasks');
const { nid, num } = require('../utils');

const hooksLib = require('../../lib/hooks');
const claudeSettingsFile = () => path.join(process.env.OFFICE_CLAUDE_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
const claudeSettingsRoot = () => process.env.OFFICE_CLAUDE_DIR || os.homedir();
module.exports = function (req, res, url, m, p, body) {
  if (m === 'GET' && p === '/api/workflow') return send(res, 200, S.flow);
  // ---- primer uso: equipo base para programar, o empezar desde cero
  if (m === 'POST' && p === '/api/setup') {
    const mode = body.mode === 'dev' ? 'dev' : body.mode === 'scratch' ? 'scratch' : '';
    if (!mode) return send(res, 400, { error: 'mode debe ser "dev" o "scratch"' });
    // Idempotente: el equipo no se repite y los archivos se vuelven a escribir igual (sin duplicar). Se crean en la carpeta de la IA elegida (provider).
    let cmds = null, files = null, team = null;
    if (mode === 'dev') {
      team = seedTeam(undefined, { noExport: true });
      files = prov.exportTeam(team.fresh);
      cmds = installCommands(); // sin IA devuelve { ok:false, skipped:true, error: aviso } y no escribe nada
    }
    S.settings.teamSeeded = true; S.settings.setupMode = mode; S.settings.providerChosen = true; // quien llama directo a setup sin paso 1 queda con Claude (valor por defecto)
    save('settings.json', S.settings); scheduleBroadcast();
    const agents = S.registry.filter((r) => r.kind === 'sub').length;
    const out = { ok: true, mode, provider: prov.providerOf(), agents, commands: cmds, files: files ? files.files : {}, deferred: !!(files && files.deferred), notice: files ? files.notice : '', commandsNotice: cmds && cmds.skipped ? prov.COMMANDS_NOTICE : '' };
    if (files && !files.ok) return send(res, files.errors.some((e) => /enlace simb/.test(e)) ? 409 : 500, { ...out, ok: false, teamCreated: true, errors: files.errors, error: files.errors.join(' ') + ' Tu equipo quedó guardado en Agent Office; vuelve a intentarlo cuando se pueda escribir ahí.' });
    return send(res, 200, out);
  }
  // ---- «Compactar antes»: escribe/quita autoCompactWindow en ~/.claude/settings.json (solo cuando la persona lo pide)
  if (m === 'POST' && (p === '/api/compact-window' || p === '/api/compact-window/undo')) {
    const undo = p.endsWith('/undo');
    const v = Number(body.value);
    if (!undo && (!Number.isInteger(v) || v < COMPACT_MIN || v > COMPACT_MAX)) return send(res, 400, { error: `el valor debe ser un número entero entre ${COMPACT_MIN} y ${COMPACT_MAX}` });
    if (undo && !S.settings.compactPrev) return send(res, 400, { error: 'Agent Office no ha puesto este ajuste, así que no hay nada que deshacer.' });
    try {
      let note = '';
      hooksLib.setKey({ target: claudeSettingsFile(), root: claudeSettingsRoot(), key: COMPACT_KEY, update: (cur) => {
        if (!undo) { if (!S.settings.compactPrev) S.settings.compactPrev = { had: cur.had, value: cur.had ? cur.value : null }; return { set: v }; }
        if (!cur.had || cur.value !== S.settings.compactSet) { note = 'Ese valor ya lo habías cambiado tú, así que no lo toqué.'; return null; }
        return S.settings.compactPrev.had ? { set: S.settings.compactPrev.value } : { remove: true };
      } });
      if (undo) { delete S.settings.compactPrev; delete S.settings.compactSet; } else S.settings.compactSet = v;
      save('settings.json', S.settings); scheduleBroadcast();
      return send(res, 200, { ok: true, active: !undo, value: undo ? 0 : v, note });
    } catch (e) {
      return send(res, e.code === 'BADJSON' || e.code === 'LINK' ? 400 : 500, { ok: false, error: e.code === 'BADJSON' || e.code === 'LINK' ? e.message + ' No cambié nada.' : 'No pude guardar tus ajustes de Claude Code. Revisa que se puedan escribir.' });
    }
  }
  // ---- ajustes (autopiloto)
  if (m === 'PUT' && p === '/api/settings') {
    if (body.provider !== undefined && !prov.PROVIDERS.includes(body.provider)) return send(res, 400, { error: 'provider debe ser "claude", "codex", "both" o "none"' });
    let lbn;
    if (body.longChatBytes !== undefined) {
      const n = Number(body.longChatBytes);
      if (!Number.isFinite(n) || n < LONG_MIN || n > LONG_MAX) return send(res, 400, { error: `el umbral debe estar entre ${LONG_MIN} y ${LONG_MAX} bytes` });
      lbn = Math.round(n);
    }
    let exp = null; const prevProv = prov.providerOf();
    if (body.provider !== undefined) { S.settings.provider = body.provider; S.settings.providerChosen = true; } // elegir IA = provider + providerChosen juntos (se guardan en la misma escritura de abajo)
    if (typeof body.autopilot === 'boolean') S.settings.autopilot = body.autopilot;
    if (typeof body.autoRoute === 'boolean') S.settings.autoRoute = body.autoRoute;
    if (typeof body.ecoMode === 'boolean') S.settings.ecoMode = body.ecoMode;
    if (typeof body.parallelCopies === 'boolean') S.settings.parallelCopies = body.parallelCopies;
    if (typeof body.chatTasks === 'boolean') S.settings.chatTasks = body.chatTasks;
    if (typeof body.compactHints === 'boolean') S.settings.compactHints = body.compactHints;
    if (lbn !== undefined) S.settings.longChatBytes = lbn;
    if (typeof body.autoCleanDone === 'boolean') { S.settings.autoCleanDone = body.autoCleanDone; if (body.autoCleanDone) saveTasks(); }
    save('settings.json', S.settings);
    if (body.provider !== undefined) exp = prov.afterChange(prevProv); // equipo creado sin IA (o con error): se reintenta sin duplicar
    scheduleBroadcast();
    return send(res, 200, { ok: true, autopilot: S.settings.autopilot, parallelCopies: !!S.settings.parallelCopies, provider: prov.providerOf(), providerChosen: !!S.settings.providerChosen, ...(exp ? { export: exp, ...prov.exportFields(exp) } : {}) });
  }
  // Manual (README) dentro de la app
  if (m === 'GET' && p === '/api/readme') {
    for (const f of ['README.md', 'readme.md', 'Readme.md']) { // el paquete .vsix lo guarda como readme.md
      try { return send(res, 200, fs.readFileSync(path.join(ROOT, f), 'utf8'), 'text/plain; charset=utf-8'); } catch { /* prueba el siguiente */ }
    }
    return send(res, 404, { error: 'README no disponible' });
  }
  if (m === 'GET' && p === '/api/commands') return send(res, 200, { available: prov.commandsAllowed(), notice: prov.commandsAllowed() ? '' : prov.COMMANDS_NOTICE, dir: commandsDir(), commands: [...(prov.wantsClaude() || !prov.commandsAllowed() ? Object.keys(claudeCommands()).map((n) => ({ ia: 'claude', name: n, installed: fs.existsSync(path.join(commandsDir(), n + '.md')) })) : []), ...(prov.wantsCodex() ? codexSkillsStatus().map((c) => ({ ia: 'codex', ...c })) : [])] });
  if (m === 'POST' && p === '/api/commands/install') {
    const r = installCommands();
    return r.ok ? send(res, 200, r) : send(res, r.link || r.skipped ? 409 : 500, r);
  }
  if (m === 'PUT' && p === '/api/layout') {
    if (!Array.isArray(body.rooms)) return send(res, 400, { error: 'rooms debe ser una lista' });
    S.layout = {
      rooms: body.rooms.slice(0, 40).map((r, i) => ({
        id: String(r.id || nid('r')), team: String(r.team || 'general'),
        x: num(r.x, 0, 60, i * 7), y: num(r.y, 0, 60, 1), w: num(r.w, 3, 20, 6), h: num(r.h, 3, 20, 5),
      })),
    };
    save('layout.json', S.layout); scheduleBroadcast();
    return send(res, 200, { ok: true });
  }
  if (m === 'PUT' && p === '/api/config') {
    const okCols = Array.isArray(body.columns) && body.columns.length && body.columns.every((c) => c && c.id && c.name);
    const okTeams = Array.isArray(body.teams) && body.teams.length && body.teams.every((t) => t && t.id && t.name && /^#[0-9a-f]{6}$/i.test(t.color || ''));
    if (!okCols) return send(res, 400, { error: 'columns: lista no vacía de {id, name}' });
    if (!okTeams) return send(res, 400, { error: 'teams: lista no vacía de {id, name, color "#rrggbb", match}' });
    if (body.roles !== undefined && !Array.isArray(body.roles)) return send(res, 400, { error: 'roles debe ser una lista de {id, name, emoji, match, team, accessory}' });
    S.config = {
      roles: Array.isArray(body.roles) ? sanitizeRoles(body.roles) : S.config.roles,
      assignments: body.assignments && typeof body.assignments === 'object' && !Array.isArray(body.assignments) ? body.assignments : S.config.assignments,
      aliases: S.config.aliases || {},
      columns: body.columns.map((c) => ({ id: String(c.id), name: String(c.name) })),
      teams: withBreak(body.teams.map((t) => ({ id: String(t.id), name: String(t.name), color: t.color, match: String(t.match || ''), style: sanitizeStyle(t.style, styleFor(String(t.id))) }))),
    };
    save('config.json', S.config); scheduleBroadcast();
    return send(res, 200, { ok: true });
  }
  return NEXT;
};
