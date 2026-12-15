'use strict';
// Decisiones humanas (aceptar, devolver, rechazar) con texto opcional: valida, sanea, elige quién recibe la respuesta y crea las subtareas.
// NO entrega nada a los agentes (prompt-context.js) ni escribe el texto en CLAUDE.md o ia-reports.
const { assignKey, pickByRole, regKey } = require('./agents');
const { didWork, onTaskDone, startRollback } = require('./flow');
const { unbind } = require('./parallel');
const { S } = require('./state');
const { pushTask, saveTasks } = require('./tasks');
const { plainText, slugify } = require('./utils');

const NOTE_MAX = 600;
const FINAL = ['accepted', 'rejected'];

// Texto escrito por la persona: una sola línea, sin caracteres de control o invisibles y sin las comillas ``` o ~~~ (así ningún bloque
// agent-office-* puede activarse). Las palabras se conservan todas.
function answerText(raw) {
  return String(raw || '')
    .replace(/(?![\n\r\t‍])[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[`~]{3,}/g, '') // la racha entera, aunque mezcle ` y ~ (si no, «``~~~`» volvería a formar ```)
    .replace(/\s+/g, ' ').trim();
}

// ---- quién puede recibir un pendiente: alguien registrado o una sesión de Claude Code (abierta o ya vista)
const isClaudeMain = (a) => a.kind === 'main' && a.source === 'claude-code';
const MAIN_EVENT = /^cc:[^:]+$/;
function deliverableKey(key) {
  const k = String(key || '').toLowerCase();
  if (!k) return '';
  const r = S.registry.find((x) => regKey(x).toLowerCase() === k) || S.registry.find((x) => slugify(regKey(x)) === slugify(k));
  if (r) return regKey(r);
  const a = [...S.agents.values()].find((x) => isClaudeMain(x) && assignKey(x).toLowerCase() === k);
  if (a) return assignKey(a);
  const e = S.events.find((x) => MAIN_EVENT.test(x.agentId) && String(x.key).toLowerCase() === k);
  return e ? e.key : '';
}
// Dueño de la respuesta: quien preguntó, o el dueño actual; si ninguno existe: PO, Developer en Jefe, dev-fixer o la última sesión de Claude.
function ownerFor(t) {
  const own = deliverableKey(t.from) || deliverableKey(t.key);
  if (own) return own;
  const r = pickByRole('po') || pickByRole('lead') || pickByRole('dev');
  if (r) return regKey(r);
  const live = [...S.agents.values()].filter(isClaudeMain).sort((a, b) => b.lastSeen - a.lastSeen)[0];
  if (live) return assignKey(live);
  const last = [...S.events].reverse().find((x) => MAIN_EVENT.test(x.agentId));
  return last ? last.key : '';
}
const isDecided = (t) => t.status === 'done' && (FINAL.includes(t.outcome) || !!(t.decision && FINAL.includes(t.decision.status)));
const ALREADY = { code: 409, body: { error: 'Esta tarea ya fue decidida (aceptada o rechazada).' } };

function followUp(t, fields) {
  const key = ownerFor(t);
  const n = pushTask({ key, routed: !!key, version: t.version || '', parent: t, ...fields });
  if (!key) n.routeNote = 'No hay ningún agente que pueda recibirla: asígnala desde el Tablero.';
  return n;
}

// Devuelve { code, body } para la ruta POST /api/tasks/:id/decision
function decide(id, body) {
  const t = S.tasks.find((x) => x.id === id);
  if (!t) return S.doneLog.some((d) => d.id === id && FINAL.includes(d.outcome)) ? ALREADY : { code: 404, body: { error: 'pendiente no encontrado' } };
  const act = String(body.action || ''), now = Date.now();
  if (!['accept', 'return', 'reject'].includes(act)) return { code: 400, body: { error: 'action debe ser accept, return o reject' } };
  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') return { code: 400, body: { error: '"note" debe ser texto.' } };
  const raw = String(body.note || '').trim();
  if (raw.length > NOTE_MAX) return { code: 400, body: { error: `El texto es demasiado largo: ${raw.length} caracteres (máximo ${NOTE_MAX}). Acórtalo y vuelve a enviar.` } };
  if (isDecided(t)) return ALREADY;
  const text = answerText(raw);
  if (raw && !text) return { code: 400, body: { error: 'El texto solo tiene símbolos que se quitan por seguridad (``` o ~~~). Escríbelo con palabras o bórralo.' } };
  // pestaña atrasada: la tarea se devolvió y todavía no ha vuelto a pedir decisión
  const pending = t.status === 'review' || !!(t.decision && t.decision.status === 'pending');
  if (act !== 'return' && t.returnMode && !pending) return { code: 409, body: { error: 'Esta tarea fue devuelta al agente y ya no está pendiente de decisión.' } };
  const q = answerText((t.decision && t.decision.q) || t.decisionQ || t.lastQ || '');
  const reply = text ? { action: act, q, text, at: now } : null;
  if (t.dir === null) delete t.dir; // decidirla desde el panel libera una tarea antigua sin carpeta
  if (reply) t.reply = reply; else delete t.reply;
  const out = { ok: true };

  if (act === 'return') {
    const key = ownerFor(t);
    unbind(t);
    t.status = 'todo'; t.delivered = false; t.key = key; t.routed = key ? true : t.routed;
    t.note = text; t.decision = null; t.summary = ''; t.actions = ''; if (q) t.lastQ = q;
    t.returnMode = body.mode === 'redo' ? 'redo' : 'fix'; t.askWho = ['me', 'po', 'both'].includes(body.askWho) ? body.askWho : 'me'; t.returns = (t.returns || 0) + 1;
    if (t.kind === 'decision') t.kind = '';
  } else {
    t.status = 'done'; t.doneAt = now; t.outcome = act === 'accept' ? 'accepted' : 'rejected'; t.note = text;
    t.decision = { ...(t.decision || {}), status: t.outcome, at: now };
    const name = plainText(t.title, 100);
    if (act === 'accept') {
      t.returnMode = '';
      // la subtarea va ANTES de encadenar el flujo: si no, la limpieza de «Hecho» podría quitar la original sin su continuación
      if (reply) out.followUpId = followUp(t, { title: `Continuar: ${name}`.slice(0, 160), detail: `La persona ACEPTÓ «${name}» y respondió. Continúa el trabajo teniendo en cuenta su respuesta.`, followUp: 'continue', fromDecision: reply }).id;
      onTaskDone(t);
    } else {
      t.flowed = true;
      let back = null;
      // una tarjeta creada por el bloque de decisión no guarda resumen ni hora: ahí manda la casilla que marcó la persona
      if (body.rollback !== false && (didWork(t) || (t.kind === 'decision' && body.rollback === true)) && !t.rollbackId) {
        back = startRollback(t, ''); t.rolledBack = true; // el motivo viaja en `reply`, no dentro del detalle (así no se recorta ni se repite)
        if (!deliverableKey(back.key)) back.key = ownerFor(t);
        if (reply) { back.fromDecision = reply; out.followUpId = back.id; }
      }
      if (reply && !back) out.followUpId = followUp(t, { title: `Rechazada: ${name}`.slice(0, 160), detail: `La persona RECHAZÓ «${name}». No continúes esa tarea ni deshagas nada: ten en cuenta su motivo y confirma en 1 frase.`, kind: 'rejection', followUp: 'rejection', fromDecision: reply }).id;
    }
  }
  t.updatedAt = now; saveTasks();
  return { code: 200, body: out };
}

module.exports = { NOTE_MAX, answerText, decide };
