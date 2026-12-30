'use strict';
// Tareas por agente: crear, enlazar subtareas, limpiar «Hecho», reflejar TodoWrite, tareas de chat y enrutado por puesto.
// NO encadena el flujo de calidad (flow.js) ni lee bloques de agentes (plan.js).
const { assignKey, keyExists, pickByRole, regKey, roleName } = require('./agents');
const { scheduleBroadcast } = require('./broadcast');
const { scheduleCtxSync } = require('./context');
const { fits, projDir, related, withDir } = require('./project');
const { S, eco, save } = require('./state');
const { nid } = require('./utils');

// Traspaso entre agentes: la tarea nueva queda como SUBTAREA de la tarea general (parentId/rootId) y asignada a quien sigue en el flujo.
const linkTask = (parent, child) => { if (parent && child) { child.parentId = parent.id; child.rootId = parent.rootId || parent.id; child.handoffFrom = parent.key || ''; if (child.dir === undefined && parent.dir !== undefined) child.dir = parent.dir; } return child; };
const pushTask = ({ parent, ...o }) => { const now = Date.now(); const t = { id: nid('t'), key: '', status: 'todo', source: 'auto', createdAt: now, updatedAt: now, delivered: false, ...o }; linkTask(parent, t); S.tasks.push(t); return t; };
// La tarea que un agente está trabajando ahora (de ahí salen sus traspasos)
const activeTaskFor = (key, inst, dir) => S.tasks.filter((t) => t.status === 'doing' && (!dir || fits(t, dir)) && t.key && String(t.key).toLowerCase() === String(key || '').toLowerCase()).sort((a, b) => ((inst && b.inst === inst) - (inst && a.inst === inst)) || b.updatedAt - a.updatedAt)[0] || null;
const saveTasks = () => { cleanDone(); save('tasks.json', S.tasks); scheduleCtxSync(); };
// «Hecho» se limpia solo: apenas TODA la cadena de una tarea general (ella y sus subtareas) está terminada, sale del tablero.
// Mientras quede una subtarea abierta, la tarea general se queda (así se ve en qué paso va). Lo borrado queda en doneLog para las reuniones.
function cleanDone() {
  if (S.settings.autoCleanDone === false || process.env.OFFICE_KEEP_DONE) return 0;
  const now = Date.now();
  const finished = (t) => t.status === 'done' && (t.flowed || t.source === 'claude' || now - (t.updatedAt || 0) > 60000);
  const groups = new Map();
  for (const t of S.tasks) { const k = t.rootId || t.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const drop = new Set();
  for (const g of groups.values()) if (g.every(finished)) g.forEach((t) => drop.add(t));
  if (!drop.size) return 0;
  for (const t of drop) S.doneLog.push({ id: t.id, key: t.key, title: t.title, at: t.doneAt || t.updatedAt || now, outcome: t.outcome || 'ok', source: t.source || '', ...withDir(t.dir) });
  S.doneLog = S.doneLog.slice(-300); save('donelog.json', S.doneLog);
  S.tasks = S.tasks.filter((t) => !drop.has(t));
  return drop.size;
}
function pruneTasks() {
  if (S.tasks.length <= 600) return;
  const keep = S.tasks.filter((t) => t.status !== 'done');
  const done = S.tasks.filter((t) => t.status === 'done').slice(-200);
  S.tasks = [...keep, ...done].sort((a, b) => a.createdAt - b.createdAt);
}
// La lista de tareas de Claude (TodoWrite) se refleja como pendientes "claude" del agente que la escribió.
function mirrorTodos(agent, todos) {
  if (!Array.isArray(todos)) return;
  const key = assignKey(agent), now = Date.now();
  const todoOf = agent.kind === 'sub' ? agent.id : ''; // dos instancias iguales a la vez no se pisan las listas
  const sibling = (id) => { const a = id && id !== todoOf && S.agents.get(id); return !!a && a.status !== 'done'; };
  const here = projDir(agent.cwd), titles = new Set(todos.map((t) => String((t && t.content) || '').slice(0, 160)));
  // otra carpeta con el mismo nombre es otro proyecto: su lista no se toca. Las antiguas (sin carpeta) solo se recogen si vienen en la lista.
  const sameList = (t) => t.todoBy === agent.id || (t.dir ? !!here && related(t.dir, here) : t.dir === null ? titles.has(t.title) : true);
  const old = S.tasks.filter((t) => t.key === key && t.source === 'claude' && !sibling(t.todoOf) && sameList(t));
  const gone = new Set(old);
  const next = [];
  for (const t of todos) {
    if (!t || !t.content) continue;
    const title = String(t.content).slice(0, 160);
    const status = t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'doing' : 'todo'; // las de Claude no pasan por revisión
    const prev = old.find((o) => o.title === title);
    next.push(prev ? Object.assign(prev, { todoOf, todoBy: agent.id, ...withDir(here), status, updatedAt: prev.status === status ? prev.updatedAt : now }) : { id: nid('t'), key, title, status, source: 'claude', createdAt: now, updatedAt: now, delivered: false, todoOf, todoBy: agent.id, ...withDir(here) });
  }
  S.tasks = S.tasks.filter((t) => !gone.has(t)).concat(next);
  pruneTasks(); saveTasks();
}
// ------------------------------------------------------------------ el PO como verificador de puestos y equipos
// Revisa las tareas nuevas: si no tienen dueño, o su dueño no existe o no tiene puesto, las manda al agente del puesto que corresponde.
const UX_RE = /\b(re)?dise[nñ]\w*|\b(ux|ui|interfaz|interfaces|pantallas?|estilos?|css|responsive|accesibilidad|maquetaci\w*|front-?end|front|m[oó]vil|mobile|web)\b/i;
const BACK_RE = /\b(endpoints?|api|servidor|server|base de datos|bd|sql|hooks?|backend|queries|query|migraci\w*|cron|rendimiento|performance|optimiz\w*|latencia)\b|\/api\//i;
const ROUTE_RULES = [
  ['writer', /\b(readme|roadmap|document\w*|changelog)\b/i],
  ['scrum', /\b(cobertura|bloqueos?|reporte de avances?)\b/i],
  ['po', /\b(prioriz\w*|planific\w*|backlog)\b/i],
  ['qa', /\b(prob\w*|test\w*|qa|verific\w*|valid\w*|regresi\w*|casos? borde|e2e|pruebas?)\b/i],
  ['ux', { test: (s) => UX_RE.test(s) && !BACK_RE.test(s) }],
  ['dev', /\b(corregir|corrige|arreglar|arregla|bug|fix|error(es)?)\b/i],
  ['lead', /\b(implement\w*|desarroll\w*|crear|agregar|añadir|funcionalidad|feature|construir|programar|rendimiento|performance|optimiz\w*|migraci\w*|base de datos|sql|refactor\w*)\b/i],
];
const roleForText = (txt) => { const r = ROUTE_RULES.find(([, re]) => re.test(String(txt || ''))); return r ? r[0] : ''; };
function routeTasks() {
  if (S.settings.autoRoute === false) return 0;
  let n = 0;
  for (const t of S.tasks) {
    if (t.status !== 'todo' || t.delivered || t.routed || t.source === 'claude' || t.kind === 'decision') continue;
    const had = t.key;
    const role = !had ? roleForText(t.title + ' ' + (t.detail || ''))
      : !keyExists(had) ? (S.config.roles.find((r) => { try { return r.match && new RegExp(r.match, 'i').test(had); } catch { return false; } }) || {}).id || roleForText(t.title)
      : ''; // si el dueño existe se respeta, aunque no tenga puesto
    t.routed = true; // se revisa una sola vez
    if (!role) continue;
    const to = pickByRole(role);
    if (!to) { t.routeNote = `Revisión del PO: no hay un agente con el puesto ${roleName(role)}.`; continue; }
    t.key = regKey(to); t.from = t.from || had || ''; t.updatedAt = Date.now();
    t.routeNote = `Revisión del PO: se asignó a ${to.name} (puesto ${roleName(role)})${had ? `, porque «${had}» no existe` : ', porque no tenía dueño'}.`;
    n++;
  }
  if (n) { saveTasks(); scheduleBroadcast(); }
  return n;
}
// Mensaje del chat → tarea del tablero (en curso, entregada). Se salta lo que no es trabajo: comandos, «sigue», «gracias», frases muy cortas.
const ACTION_VERB = /^(crea|crear|agrega|agregar|añade|añadir|implementa|implementar|corrige|corregir|arregla|arreglar|revisa|revisar|prueba|probar|haz|hacer|escribe|escribir|borra|borrar|elimina|eliminar|cambia|cambiar|actualiza|actualizar|documenta|documentar|refactoriza|mejora|mejorar|agent-office|po-plan|tarea)\b/i;
function chatTaskFor(main, prompt, poPlanText) {
  if (S.settings.chatTasks === false || process.env.OFFICE_NO_CHAT_TASKS) return null;
  let txt = String(poPlanText !== null && poPlanText !== undefined ? poPlanText : prompt || '').replace(/\s+/g, ' ').trim();
  if (poPlanText === null || poPlanText === undefined) { if (/^(\/|\[?\$(tarea|oficina|revisar)\b)/i.test(txt)) return null; } // /clear, /tarea… no son trabajo nuevo
  if (txt.length < 15 || txt.split(' ').length < 3) return null;
  const isPlan = poPlanText !== null && poPlanText !== undefined;
  if (eco() && !isPlan && txt.split(' ').length < 6 && !ACTION_VERB.test(txt)) return null; // Modo ahorro: charla corta no es trabajo
  const key = assignKey(main), now = Date.now();
  const title = (poPlanText !== null && poPlanText !== undefined ? 'PO-Plan: ' : '') + txt.slice(0, 110);
  const dup = S.tasks.find((t) => t.source === 'chat' && t.key === key && t.deliveredTo === main.id && t.title === title && now - t.createdAt < 60000);
  if (dup) return dup;
  const t = { id: nid('t'), key, title, detail: txt.length > 110 ? txt.slice(0, 600) : '', status: 'doing', source: 'chat', delivered: true, deliveredTo: main.id, createdAt: now, updatedAt: now, startedAt: now, ...withDir(projDir(main.cwd)) };
  S.tasks.push(t); pruneTasks(); saveTasks();
  return t;
}

module.exports = { activeTaskFor, chatTaskFor, linkTask, mirrorTodos, pruneTasks, pushTask, routeTasks, saveTasks };
