'use strict';
// Flujo de calidad: qué pasa cuando una tarea termina (QA, seguridad, correcciones, deshacer, documentación).
// NO lee mensajes de agentes ni decide quién es el dueño inicial de una tarea.
const { entryByRole, fixerKey, regKey, roleOfKey } = require('./agents');
const { scheduleBroadcast } = require('./broadcast');
const { EDIT_TOOLS } = require('./constants');
const { fits } = require('./project');
const { scheduleReportSync } = require('./reports');
const { S, save } = require('./state');
const { pushTask, saveTasks } = require('./tasks');
const { list3, plainText, plural } = require('./utils');

// ------------------------------------------------------------ flujo de calidad: QA → Scrum/PO → dev-fixer → QA
// Todas las tareas terminan en «Hecho». Solo pasan por «Tu decisión» las que de verdad necesitan una decisión humana.
// "Editó 3 archivos (a.ts, b.ts y c.ts), ejecutó 2 comandos…" a partir de lo que hizo desde `since`
function actionsSummary(key, since, inst, dir) { // con instancia atada, solo cuenta lo que hizo ELLA (no su copia)
  const mine = S.events.filter((e) => e.t >= since && e.type === 'tool' && (!dir || fits(e, dir)) && (inst ? e.agentId === inst : String(e.key || e.agent).toLowerCase() === String(key).toLowerCase()));
  if (!mine.length) return '';
  const files = [...new Set(mine.filter((e) => EDIT_TOOLS.has(e.tool) && e.detail).map((e) => e.detail))];
  const reads = mine.filter((e) => e.tool === 'Read').length, cmds = mine.filter((e) => e.tool === 'Bash').length;
  const searches = mine.filter((e) => ['Grep', 'Glob', 'WebSearch', 'WebFetch'].includes(e.tool)).length;
  const parts = [];
  if (files.length) parts.push(`editó ${plural(files.length, 'archivo', 'archivos')} (${list3(files)})`);
  if (cmds) parts.push(`ejecutó ${plural(cmds, 'comando', 'comandos')}`);
  if (reads) parts.push(`leyó ${plural(reads, 'archivo', 'archivos')}`);
  if (searches) parts.push(`hizo ${plural(searches, 'búsqueda', 'búsquedas')}`);
  if (!parts.length) return '';
  const t = parts.join(', ').replace(/, ([^,]*)$/, ' y $1');
  return t.charAt(0).toUpperCase() + t.slice(1) + '.';
}
const saveFlow = () => { save('workflow.json', S.flow); scheduleReportSync(); };
const setFindings = (cont, status) => { for (const f of S.flow.findings) if (cont.findingIds.includes(f.id)) f.status = status; };
function docsTask(version, what, parent) {
  const rep = entryByRole('writer');
  if (S.tasks.some((t) => t.kind === 'docs' && t.version === version && t.status !== 'done' && (!parent || (t.dir || '') === (parent.dir || '')))) return;
  pushTask({ key: rep ? regKey(rep) : '', title: `Actualizar ROADMAP.md y README.md (${version})`, detail: `Resume en ROADMAP.md y README.md lo avanzado: ${plainText(what, 200)}. Conserva lo que ya está escrito y añade lo nuevo bajo la versión «${version}».`, kind: 'docs', version, parent });
}
// Rechazo con marcha atrás: si la tarea ya cambió algo, el dev deshace SOLO eso y QA verifica que todo funcione.
const didWork = (t) => !!(t.summary || t.actions || t.startedAt || t.status === 'review');
function startRollback(t, reason) {
  const dev = entryByRole('dev'), qa = entryByRole('qa');
  const q = plainText((t.decision && t.decision.q) || '', 220);
  const what = plainText(t.summary || t.actions || '', 300) || (t.kind === 'decision' ? `lo que hayas cambiado por esa decisión${q ? ` (preguntaste: ${q})` : ''}; si no cambiaste nada, dilo y no toques nada` : 'lo que se hizo en esa tarea');
  const r = pushTask({ key: dev ? regKey(dev) : (t.key || ''), title: `Deshacer cambios de «${plainText(t.title, 80)}» (rechazada)`,
    detail: `La persona RECHAZÓ la tarea «${t.title}»${reason ? ` (motivo: ${reason})` : ''}. Deshaz SOLO lo que esa tarea cambió: ${what}.\nSi el proyecto usa git, revisa con «git status» y «git diff» y vuelve atrás únicamente esos cambios (git revert o git restore); no toques nada más. Si no hay git, deshazlo a mano.\nAl terminar, di en 1-2 frases qué deshiciste. Después QA verifica que todo funcione.`,
    kind: 'rollback', rollbackOf: t.id, qaKey: qa ? regKey(qa) : '', version: t.version || '', parent: t });
  t.rollbackId = r.id;
  return r;
}
// ¿Se editó algún archivo trabajando en esta tarea? (quien la tiene o la sesión a la que se entregó). Sin eventos: no se sabe → false.
function changedCode(t) {
  if (!t.startedAt) return false;
  const key = String(t.key).toLowerCase(), sid = t.deliveredTo;
  return S.events.some((e) => e.t >= t.startedAt && e.type === 'tool' && EDIT_TOOLS.has(e.tool) && (!t.dir || fits(e, t.dir))
    && (t.inst ? e.agentId === t.inst : String(e.key || e.agent).toLowerCase() === key || (sid && (e.agentId === sid || String(e.agentId).startsWith(sid + ':')))));
}
// Si el PO terminó su tarea sin entregar el plan (por ejemplo, corrigió él mismo), Agent Office arma las correcciones para el dev-fixer
function autoPlan(cont, parent) {
  const fk = fixerKey(), now = Date.now();
  const fs_ = S.flow.findings.filter((f) => cont.findingIds.includes(f.id) && f.status !== 'closed');
  for (const f of fs_) {
    pushTask({ key: fk, title: `Corregir: ${f.title}`.slice(0, 160), detail: `Hallazgo de QA (${f.severity})${f.detail ? ': ' + f.detail : ''}.\nSi el Product Owner ya lo corrigió, verifícalo, completa lo que falte y dilo en 1-2 frases. Después QA vuelve a probar.`, source: 'po', contId: cont.id, fix: true, version: cont.version, autoPlanned: true, createdAt: now, updatedAt: now, parent });
  }
  if (fs_.length) { cont.status = 'fixing'; setFindings(cont, 'fixing'); }
  return fs_.length;
}
// Se llama cuando una tarea termina (la marca el agente o la persona). Encadena el siguiente paso del flujo.
const UX_SEC_RE = /\b(datos personales|datos sensibles|seguridad|security|privacidad|contrase[ñn]\w*|tokens?|secretos?)\b/i;
function onTaskDone(t) {
  if (t.flowed) return;
  t.flowed = true;
  if (t.kind === 'contingency') {
    const c = S.flow.conts.find((x) => x.id === t.contId);
    if (c && c.status === 'awaiting') autoPlan(c, t);
  }
  // Funcionalidad terminada por el Developer en Jefe: pasa a QA según el flujo
  const doneRole = roleOfKey(t.key);
  if ((doneRole === 'lead' || doneRole === 'ux') && !t.kind && !t.fix && !t.retest && !t.qaTaskId
    && (t.followUp !== 'continue' || changedCode(t))) { // «Continuar:» sin cambios nuevos no se vuelve a probar
    const qa = entryByRole('qa'), isUx = doneRole === 'ux', who = isUx ? 'El diseñador UX/UI' : 'El Developer en Jefe';
    const q = pushTask({ key: qa ? regKey(qa) : '', title: `Probar: ${plainText(t.title, 100)}`, detail: `${who} terminó «${t.title}». Resumen de lo que hizo: ${plainText(t.summary || t.actions || 'sin resumen', 300)}.\nProbar lo nuevo y lo que pudo afectar.${isUx ? ' Verifica también que se vea bien en pantallas chicas y grandes (responsive) y la accesibilidad básica (contraste, teclado, textos alternativos).' : ''} Si hay hallazgos, repórtalos con el bloque de hallazgos (aunque no bloqueen).`, kind: 'verify', featureOf: t.id, version: t.version || '', parent: t });
    t.qaTaskId = q.id;
    // en paralelo a QA: revisión de seguridad (si hay un agente con el puesto Ciberseguridad)
    const sec = (!isUx || UX_SEC_RE.test(t.title + ' ' + (t.detail || ''))) ? entryByRole('sec') : null; // el diseñador solo pasa por seguridad si la tarea habla de datos o seguridad
    if (sec) {
      const st = pushTask({ key: regKey(sec), title: `Revisar seguridad: ${plainText(t.title, 100)}`, detail: `${who} terminó «${t.title}». Resumen de lo que hizo: ${plainText(t.summary || t.actions || 'sin resumen', 300)}.\nRevisa la seguridad de lo nuevo y del proyecto:\n- Los riesgos principales de OWASP Top 10 que apliquen.\n- Dependencias vulnerables y librerías por actualizar (usa npm audit u otras herramientas si existen en esta máquina; si no hay, dilo).\n- Secretos o claves olvidados en el código, archivos o historial.\n- Protección de datos personales: qué se guarda, qué se escribe en logs y qué permisos tienen los archivos.\n- Rutas, inyección y enlaces simbólicos.\nReporta lo hallado con el bloque de hallazgos, añadiendo la línea «categoria: seguridad» (aunque no bloqueen). Recuerda: no es una auditoría certificada; di qué no pudiste revisar.`, kind: 'security', featureOf: t.id, version: t.version || '', parent: t });
      t.secTaskId = st.id;
    }
  }
  if (t.kind === 'verify') docsTask(t.version || 'General', `se implementó y QA probó: ${t.title.replace(/^Probar: /, '')}`, t);
  if (t.kind === 'rollback') {
    pushTask({ key: t.qaKey || '', title: `Verificar que todo funcione tras deshacer «${plainText(t.title.replace(/^Deshacer cambios de «|» \(rechazada\)$/g, ''), 80)}»`,
      detail: 'Se deshicieron cambios por un rechazo. Repite las pruebas principales (y las de lo que se tocó) y confirma que no quedó nada roto ni a medias. Si encuentras algo, repórtalo con el bloque de hallazgos; si todo está bien, dilo en 1-2 frases.', kind: 'retest', rollbackOf: t.rollbackOf, version: t.version || '', parent: t });
  }
  const cont = t.contId && S.flow.conts.find((c) => c.id === t.contId);
  if (cont && t.fix) {
    const fixes = S.tasks.filter((x) => x.contId === cont.id && x.fix);
    if (fixes.length && fixes.every((x) => x.status === 'done') && cont.status === 'fixing') {
      cont.status = 'retest'; setFindings(cont, 'retest');
      const secRep = entryByRole('sec'), qaRep = entryByRole('qa');
      const extra = cont.security ? (roleOfKey(cont.qaKey) === 'sec' ? qaRep : secRep) : null; // con hallazgos de seguridad, también re-prueba la otra parte
      if (extra && regKey(extra) !== cont.qaKey) pushTask({ key: regKey(extra), title: `Volver a probar (${cont.version}): ${cont.security && roleOfKey(regKey(extra)) === 'sec' ? 'seguridad de las correcciones' : 'correcciones de los hallazgos'}`, detail: `El dev-fixer corrigió: ${fixes.map((x) => x.title).join('; ')}. Repite las pruebas${roleOfKey(regKey(extra)) === 'sec' ? ' de seguridad (también si se actualizaron librerías)' : ''} y reporta si queda algo (con el bloque de hallazgos).`, kind: 'retest', contId: cont.id, retest: true, version: cont.version, parent: t });
      pushTask({ key: cont.qaKey, title: `Volver a probar (${cont.version}): correcciones de los hallazgos`, detail: `El dev-fixer corrigió: ${fixes.map((x) => x.title).join('; ')}. Repite las pruebas y reporta si queda algo (con el bloque de hallazgos).`, kind: 'retest', contId: cont.id, retest: true, version: cont.version, parent: t });
    }
  } else if (cont && t.retest) {
    if (!S.tasks.filter((x) => x.contId === cont.id && x.retest).every((x) => x.status === 'done')) { saveFlow(); saveTasks(); scheduleBroadcast(); return; } // falta la otra re-prueba
    cont.status = 'closed'; setFindings(cont, 'closed');
    docsTask(cont.version, `los hallazgos de ${cont.version} se corrigieron y QA los verificó`, t);
  } else if (t.kind === 'coverage') {
    docsTask(t.version || 'General', t.summary || t.title, t);
  }
  saveFlow(); saveTasks(); scheduleBroadcast();
}
// Cuando un agente termina, sus tareas en curso pasan a «Hecho» con un resumen en palabras de lo que hizo.
// Solo van a «Tu decisión» las marcadas como que requieren una decisión humana.
function finishTasks(match, result) {
  const now = Date.now(), summary = plainText(result, 260), done = [];
  let n = 0;
  for (const t of S.tasks) {
    if (t.status !== 'doing' || t.source === 'claude' || !match(t)) continue;
    delete t.lost;
    const who = t.inst && S.agents.get(t.inst); // emparejado sin confirmar: sus pasos podrían ser de otra instancia
    t.summary = summary; t.actions = who && who.guess && !who.confirmed ? '' : actionsSummary(t.key, t.startedAt || now - 3600e3, t.inst, t.dir); t.updatedAt = now;
    if (t.needsDecision) { delete t.reply; t.status = 'review'; t.reviewAt = now; t.decision = { status: 'pending', q: t.decisionQ || 'Revisa lo que hizo el agente y decide.' }; }
    else { t.status = 'done'; t.outcome = 'ok'; t.doneAt = now; done.push(t); }
    n++;
  }
  done.forEach(onTaskDone);
  if (n) { saveTasks(); scheduleBroadcast(); }
  return n;
}

module.exports = { didWork, finishTasks, onTaskDone, saveFlow, setFindings, startRollback };
