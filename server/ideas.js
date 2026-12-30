'use strict';
// Ideas para el Product Owner: /PO-Plan, instrucciones para planificar y consulta al squad.
// NO crea las tareas del plan (plan.js).
const { poEntry, roleName, roleOfEntry, squadEntries } = require('./agents');
const { scheduleCtxSync } = require('./context');
const { fits, projDir, withDir } = require('./project');
const { scheduleReportSync } = require('./reports');
const { S, eco, save } = require('./state');
const { nid } = require('./utils');

const saveIdeas = () => { save('ideas.json', S.ideas); scheduleReportSync(); scheduleCtxSync(); };
// /PO-Plan <texto>: lo que escribes después del comando (o el marcador que deja el atajo instalado)
function parsePoPlan(prompt) {
  const raw = String(prompt || '');
  let m = /^\s*\/po-plan\b[ \t]*([\s\S]*)$/i.exec(raw) || /^\s*\[?\$po-plan\b(?:\]\([^)]*\))?[ \t]*([\s\S]*)$/i.exec(raw) || /AGENT-OFFICE-PO-PLAN:[ \t]*([\s\S]*?)(?:\n\s*\n(?:El usuario pide|Sigue las instrucciones)|$)/.exec(raw);
  return m ? m[1].trim() : null;
}
function createPlanIdea(text, dir) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const title = clean.split(/\n/)[0].replace(/\s+/g, ' ').slice(0, 100);
  const body = clean.slice(0, 2000);
  const dup = S.ideas.find((i) => i.viaCommand && i.text === body && (i.dir || '') === (dir || '') && Date.now() - i.createdAt < 120000); // el hook y el atajo no la duplican
  if (dup) return { idea: dup, reused: true };
  const idea = { id: nid('i'), title, text: body, status: 'new', delivered: false, createdAt: Date.now(), opinions: [], plan: '', taskIds: [], viaCommand: true, ...withDir(dir) };
  S.ideas.push(idea); if (S.ideas.length > 100) S.ideas = S.ideas.slice(-100);
  saveIdeas();
  return { idea, reused: false };
}
function ideaBrief(i) {
  const po = poEntry(), squad = squadEntries();
  const rn = (r) => roleName(roleOfEntry(r));
  if (eco()) return [
    `Agent Office: idea para planificar antes de ejecutar (id ${i.id}). Título: ${i.title}`, i.text ? `Detalle: ${i.text.length > 400 ? i.text.slice(0, 400) + '…' : i.text}` : '', // Modo ahorro: 400 caracteres
    po ? `Delégala al Product Owner (subagent_type "${po.slug || po.name}") para que la revise con el squad.` : 'No hay Product Owner: haz tú ese papel.',
    i.viaCommand ? 'Vino de /PO-Plan: es OBLIGATORIO delegar al PO y que consulte al squad antes de repartir; no implementes tú.' : '',
    i.viaCommand ? consultBrief() : '',
    `Cierra con el bloque agent-office-plan (primera línea "idea: ${i.id}", luego una línea por tarea "- [subagent_type] Tarea concreta y verificable").`,
  ].filter(Boolean).join('\n');
  return [
    `Contexto de Agent Office: el usuario registró en su panel una idea para planificar antes de ejecutar nada (id ${i.id}).`,
    `Título: ${i.title}`, i.text ? `Detalle: ${i.text}` : '',
    po ? `Pidió que el Product Owner (subagent_type "${po.slug || po.name}") la revise con el squad.` : 'No hay un Product Owner registrado: pidió que Claude haga ese papel.',
    squad.length ? 'Squad registrado:' : 'No hay subagentes registrados en el squad.',
    ...squad.map((r) => `- subagent_type "${r.slug}"${rn(r) ? ' (' + rn(r) + ')' : ''}`),
    i.viaCommand ? 'El usuario lo pidió con /PO-Plan: es OBLIGATORIO que primero delegues al Product Owner y que él consulte al squad antes de repartir nada. No implementes tú ni saltes la consulta.' : '',
    i.viaCommand ? consultBrief() : '',
    'Lo que el usuario espera: que cada integrante del squad dé su opinión, riesgos, puntos de mejora y cómo la resolvería; que el Product Owner resuma un plan y lo termine con este bloque, una línea por tarea y con el subagent_type de quien la hará:',
    '```agent-office-plan', `idea: ${i.id}`, '- [subagent_type] Tarea concreta y verificable', '```',
  ].filter(Boolean).join('\n');
}
// El PO no planifica solo: antes de repartir pide el punto de vista de cada puesto del equipo y piensa en los escenarios posibles
function consultBrief() {
  if (eco()) {
    const pick = ['qa', 'lead'].map((role) => squadEntries().find((r) => roleOfEntry(r) === role)).filter(Boolean);
    const who = pick.length ? pick.map((r) => `"${r.slug}" (${roleName(roleOfEntry(r))})`).join(' y ') : 'quien haga de QA y de desarrollo';
    const ux = squadEntries().find((r) => roleOfEntry(r) === 'ux');
    return `ANTES de planificar consulta a ${who} (delega la pregunta) sobre riesgos y casos borde, y cierra el plan con una línea "escenarios:" y el bloque agent-office-plan.${ux ? ` Reparte las tareas de diseño y de código front a "${ux.slug}" y el resto de desarrollo al Developer en Jefe o al dev-fixer.` : ''}`;
  }
  const squad = squadEntries().filter((r) => roleOfEntry(r) !== 'writer');
  const rn = (r) => roleName(roleOfEntry(r));
  return [
    'ANTES de planificar, consulta al squad: pídele a cada puesto su punto de vista, desde lo suyo (delega la pregunta con la herramienta de subagentes):',
    ...(squad.length ? squad.map((r) => `- subagent_type "${r.slug}"${rn(r) ? ' (' + rn(r) + ')' : ''}: ${{ ux: 'cómo se vería y usaría en pantalla, responsive y accesibilidad', qa: 'qué más podría fallar y cómo probarlo', dev: 'cómo lo corregiría y qué podría romper', lead: 'impacto en lo que ya está construido', sec: 'riesgos de seguridad y de datos', scrum: 'bloqueos, dependencias y cobertura' }[roleOfEntry(r)] || 'su opinión y riesgos'}`) : ['- (no hay otros agentes registrados: considera tú esos puntos de vista)']),
    'Con eso piensa en los escenarios posibles (regresiones, casos borde, impacto en otras partes, qué pasa si la corrección falla) y cierra el plan con una línea "escenarios:" que los resuma, antes de las tareas.',
  ].join('\n');
}
const ideasFor = (agent) => {
  const po = poEntry();
  const here = projDir(agent.cwd);
  return S.ideas.filter((i) => i.status === 'new' && !i.delivered && i.dir !== null && (!i.dir || fits(i, here)) && (!po || i.viaCommand // /PO-Plan se entrega a quien lo escribió
    || (po.kind === 'sub' ? !po.parent || po.parent.toLowerCase() === agent.name.toLowerCase() : po.name.toLowerCase() === agent.name.toLowerCase())));
};

module.exports = { consultBrief, createPlanIdea, ideaBrief, ideasFor, parsePoPlan, saveIdeas };
