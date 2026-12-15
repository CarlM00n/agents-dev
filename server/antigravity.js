'use strict';
// EXPERIMENTAL: eventos de Google Antigravity (ids ag:). SOLO observa: muestra al agente y su actividad.
// NO crea ni cierra tareas, tarjetas, hallazgos ni planes, no cambia reportsCwd ni devuelve contexto.
const antigravity = require('../lib/antigravity');
const { log, upsertAgent } = require('./agents');
const { scheduleBroadcast } = require('./broadcast');
const { S } = require('./state');

const cleanId = (v) => String(v || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80);
const cleanText = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n);

// Solo se aceptan si está conectado (desde «Tu IA» o con `node scripts/antigravity.js conectar`: la misma marca en ~/.agent-office).
function handleAntigravity(p) {
  const ev = p.event, cid = cleanId(p.conversationId);
  if (!antigravity.isConnected() || !antigravity.EVENTS.includes(ev) || !cid) return false;
  const root = cleanId(p.rootConversationId) || cid, isSub = root !== cid;
  const folder = cleanText(p.folder, 40), mainId = 'ag:' + root;
  const main = upsertAgent(mainId, { name: isSub ? undefined : folder, kind: 'main', source: 'antigravity' });
  if (main.name === 'agente') main.name = folder || 'antigravity';
  const a = isSub ? upsertAgent(`${mainId}:a:${cid}`, { name: 'subagente', kind: 'sub', parentId: mainId, source: 'antigravity' }) : main;
  if (a.status === 'done') { a.status = 'working'; a.doneAt = 0; }

  if (ev === 'SessionStart') { a.status = 'idle'; log(a, 'session', '', 'sesión iniciada'); }
  else if (ev === 'PreInvocation') { a.status = 'thinking'; }
  else if (ev === 'PostToolUse') {
    const tool = cleanText(p.tool, 30);
    a.status = 'working'; a.tool = ''; a.detail = tool; a.tools = (a.tools || 0) + 1;
    log(a, 'tool', tool, tool);
  } else if (p.fullyIdle === false) { a.status = 'working'; } // Stop con trabajo en segundo plano
  else {
    a.tool = ''; a.detail = '';
    if (isSub) { a.status = 'done'; a.doneAt = Date.now(); } else a.status = 'idle';
    log(a, 'done', '', '');
  }
  scheduleBroadcast();
  return true;
}
const antigravityStatus = () => ({ antigravity: true, experimental: true, connected: antigravity.isConnected(), agents: [...S.agents.values()].filter((a) => a.source === 'antigravity').length });

module.exports = { antigravityStatus, handleAntigravity };
