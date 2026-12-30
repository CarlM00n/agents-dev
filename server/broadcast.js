'use strict';
// Foto del estado (snapshot) que ven la página y la extensión, y su difusión en vivo (SSE).
// NO cambia el estado: solo lo lee y lo envía.
const { hasAgentFile } = require('./agent-files');
const { assignKey, isLiveFor, placeholderOf, poEntry, regFor, roleFor, teamFor } = require('./agents');
const { STYLE_OPTIONS } = require('./config');
const { MEETING_TYPES } = require('./constants');
const { copilotOn } = require('./copilot');
const { geminiOn } = require('./gemini');
const { ctxTokensToday, hasCtx, longChatList, longLimit } = require('./context');
const { COMMANDS_NOTICE, commandsAllowed, needsProvider } = require('./provider');
const par = require('./parallel');
const { S, eco } = require('./state');

// Agentes sin tareas pendientes (ni trabajando) descansan en la sala de descanso
const hasOpenTasks = (a) => (S.openByKey.get(assignKey(a).toLowerCase()) || 0) > 0;
const publicAgent = (a) => {
  const reg = regFor(a), clone = par.cloneSuffix(a), alias = S.config.aliases[assignKey(a)] || '';
  return {
    clone: !!clone,
    id: a.id, name: (reg && a.kind === 'sub' ? reg.name : a.name) + clone, kind: a.kind, parentId: a.parentId, status: a.status, tool: a.tool, detail: a.detail,
    task: a.task, team: teamFor(a), role: roleFor(a), teamOverride: a.teamOverride || '', tools: a.tools, source: a.source,
    createdAt: a.createdAt, lastSeen: a.lastSeen, cwd: a.cwd, result: a.result || '', subagentType: a.subagentType || '',
    placeholder: !!a.placeholder, regId: reg ? reg.id : '', alias: alias && alias + clone,
    openTasks: S.openByKey.get(assignKey(a).toLowerCase()) || 0,
    onBreak: (a.status === 'idle' || a.status === 'offline') && !hasOpenTasks(a),
  };
};
const snapshot = () => (S.openByKey = new Map(), S.tasks.forEach((t) => { if (t.status !== 'done' && t.key) S.openByKey.set(t.key.toLowerCase(), (S.openByKey.get(t.key.toLowerCase()) || 0) + 1); }), {
  now: Date.now(),
  parallel: par.parallelState(),
  // los registrados que no tienen sesión activa se muestran sentados y apagados
  agents: [...S.agents.values(), ...S.registry.filter((r) => !isLiveFor(r)).map(placeholderOf)].map(publicAgent),
  cards: S.cards, tasks: S.tasks, registry: S.registry.map((r) => (r.kind === 'sub' ? { ...r, inClaude: hasAgentFile(r) } : r)), ideas: S.ideas, settings: { provider: ['claude', 'codex', 'both', 'none'].includes(S.settings.provider) ? S.settings.provider : 'claude', providerChosen: !!S.settings.providerChosen, needsProvider: needsProvider(), gemini: geminiOn(), copilot: copilotOn(), pendingExport: !!S.settings.pendingExport, commandsNotice: commandsAllowed() ? '' : COMMANDS_NOTICE, ecoMode: eco(), parallelCopies: !!S.settings.parallelCopies, ctxTokensToday: ctxTokensToday(), chatTasks: S.settings.chatTasks !== false, needsSetup: !S.settings.teamSeeded && !process.env.OFFICE_NO_SEED, autopilot: S.settings.autopilot, autoCleanDone: S.settings.autoCleanDone !== false, autoRoute: S.settings.autoRoute !== false, codexIgnored: !!S.codexIgnoredAt, codexSeenAt: S.settings.codexSeenAt || 0, authWarn: S.authWarn.at && Date.now() - S.authWarn.at < 600000 ? { count: S.authWarn.count, at: S.authWarn.at } : null, compactHints: S.settings.compactHints !== false, longChatBytes: longLimit(), longChats: longChatList(), compactWindow: { active: !!S.settings.compactPrev, value: S.settings.compactSet || 0 }, ctxSaved: hasCtx(), ctxAuto: hasCtx() && S.settings.ctxAuto !== false }, workflow: { findings: S.flow.findings.slice(-200), reports: S.flow.reports, conts: S.flow.conts.map((c) => ({ id: c.id, version: c.version, status: c.status, qaKey: c.qaKey, scenarios: c.scenarios || '', plan: c.plan || '' })) }, layout: S.layout, config: S.config, styleOptions: STYLE_OPTIONS,
  po: (() => { const r = poEntry(); return r ? { id: r.id, name: r.name, kind: r.kind } : null; })(),
  meetings: { schedule: S.meetings.schedule, due: S.meetings.due, active: !!S.meetings.active, types: Object.fromEntries(Object.entries(MEETING_TYPES).map(([k, v]) => [k, v.name])) },
});
function scheduleBroadcast() {
  if (S.bTimer) return;
  S.bTimer = setTimeout(() => {
    S.bTimer = null;
    const msg = `data: ${JSON.stringify(snapshot())}\n\n`;
    for (const res of S.clients) res.write(msg);
  }, 80);
}

module.exports = { scheduleBroadcast, snapshot };
