'use strict';
// Resumen de actividad por agente (standup) en datos y en Markdown.
// NO modifica el estado.
const { EDIT_TOOLS } = require('./constants');
const { S } = require('./state');

// ------------------------------------------------------------------ standup
function standup(hours) {
  const since = Date.now() - hours * 3600e3;
  const by = new Map();
  for (const e of S.events) {
    if (e.t < since) continue;
    let r = by.get(e.agentId);
    if (!r) by.set(e.agentId, (r = { agent: e.agent, team: e.team, role: e.role || '', tools: 0, files: new Set(), commands: 0, done: new Set(), spawns: [], results: [], waiting: 0 }));
    if (e.type === 'tool') { r.tools++; if (EDIT_TOOLS.has(e.tool) && e.detail) r.files.add(e.detail); if (e.tool === 'Bash') r.commands++; }
    if (e.type === 'done' && e.detail) r.done.add(e.detail);
    if (e.type === 'spawn') r.spawns.push(e.detail);
    if (e.type === 'result' && e.detail) r.results.push(e.detail);
    if (e.type === 'waiting') r.waiting++;
  }
  return [...by.values()];
}
function standupMd(hours) {
  const rows = standup(hours);
  const teamName = (id) => (S.config.teams.find((t) => t.id === id) || { name: id }).name;
  const colName = (id) => (S.config.columns.find((c) => c.id === id) || { name: id }).name;
  const lines = [`# Standup — ${new Date().toLocaleDateString('es')} (últimas ${hours} h)`, ''];
  if (!rows.length) lines.push('_Sin actividad registrada en este periodo._', '');
  const teams = [...new Set(rows.map((r) => r.team))];
  for (const t of teams) {
    lines.push(`## ${teamName(t)}`, '');
    for (const r of rows.filter((x) => x.team === t)) {
      const rl = S.config.roles.find((x) => x.id === r.role);
      lines.push(`### ${r.agent}${rl ? ` — ${rl.emoji ? rl.emoji + ' ' : ''}${rl.name}` : ''}`);
      if (r.done.size) lines.push(`- ✅ Completó: ${[...r.done].slice(-8).join(' · ')}`);
      lines.push(`- 🛠 ${r.tools} acciones, ${r.commands} comandos${r.files.size ? ', editó: ' + [...r.files].slice(0, 10).join(', ') : ''}`);
      if (r.spawns.length) lines.push(`- 🧩 Subagentes lanzados: ${r.spawns.slice(-6).join(' · ')}`);
      if (r.results.length) lines.push(`- 📝 Resultado: ${r.results.slice(-3).join(' | ')}`);
      if (r.waiting) lines.push(`- ⏳ Esperó tu atención ${r.waiting} ${r.waiting === 1 ? 'vez' : 'veces'}`);
      lines.push('');
    }
  }
  const openTasks = S.tasks.filter((t) => t.status !== 'done');
  if (openTasks.length) {
    lines.push('## Checklist por agente', '');
    for (const k of [...new Set(openTasks.map((t) => t.key))]) {
      lines.push(`**${k}**`);
      for (const t of openTasks.filter((x) => x.key === k)) lines.push(`- [ ] ${t.title}${t.status === 'doing' ? ' _(en curso)_' : ''}`);
    }
    lines.push('');
  }
  const open = S.cards.filter((c) => c.col === 'doing' || c.col === 'todo');
  if (open.length) {
    lines.push('## Pendiente', '');
    for (const c of open.slice(0, 20)) lines.push(`- [${colName(c.col)}] ${c.title}${c.agentName ? ' — ' + c.agentName : ''}`);
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = { standup, standupMd };
