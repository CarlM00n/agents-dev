'use strict';
// Demostración con agentes «(demo)» y su limpieza.
// NO toca agentes ni tarjetas reales.
const { scheduleBroadcast } = require('./broadcast');
const { handleGeneric } = require('./hooks');
const { S, save } = require('./state');

// Los agentes de la demo llevan «(demo)» en el nombre y el prefijo «demo:» en su id: nunca chocan con los agentes registrados.
const DEMO_LAST_MS = 23000;
function startDemo() {
  if (S.demoTimers.length) return false; // ya está corriendo: no se duplican los temporizadores
  const g = (at, ev) => S.demoTimers.push(setTimeout(() => handleGeneric({ source: 'demo', ...ev }), at));
  const V = 'Valentina (demo)', C = 'Caso-login (demo)', A = 'Auto-CI (demo)', R = 'Reporter (demo)';
  g(0, { agent: V, team: 'qa', status: 'thinking', task: 'Crear pruebas E2E del login' });
  g(1500, { agent: V, team: 'qa', status: 'working', tool: 'Bash', detail: 'npx playwright test' });
  g(2500, { agent: C, parent: V, team: 'qa', status: 'working', tool: 'Edit', detail: 'login.spec.ts', task: 'Escribir caso: login inválido' });
  g(3000, { agent: A, team: 'auto', status: 'working', tool: 'Bash', detail: 'npm run build', task: 'Preparar pipeline CI' });
  g(4500, { agent: R, team: 'rep', status: 'thinking', task: 'Resumen de la ejecución' });
  g(7000, { agent: V, team: 'qa', status: 'working', tool: 'Edit', detail: 'login.page.ts' });
  g(9000, { agent: A, team: 'auto', status: 'waiting', detail: '¿Puedo instalar dependencias?' });
  g(11000, { agent: C, parent: V, team: 'qa', status: 'done', task: 'Escribir caso: login inválido' });
  g(13000, { agent: R, team: 'rep', status: 'working', tool: 'Write', detail: 'reporte.md' });
  g(15000, { agent: A, team: 'auto', status: 'working', tool: 'Bash', detail: 'npm test' });
  g(17000, { agent: V, team: 'qa', status: 'done', task: 'Crear pruebas E2E del login' });
  g(19000, { agent: R, team: 'rep', status: 'done', task: 'Resumen de la ejecución' });
  g(DEMO_LAST_MS, { agent: A, team: 'auto', status: 'done', task: 'Preparar pipeline CI' });
  const end = setTimeout(() => { S.demoTimers = []; }, DEMO_LAST_MS + 200); if (end.unref) end.unref();
  S.demoTimers.push(end);
  return true;
}
// Quita al instante los agentes y tarjetas de la demo, sin tocar nada real.
function clearDemo() {
  S.demoTimers.forEach(clearTimeout); S.demoTimers = [];
  let n = 0;
  for (const [id, a] of [...S.agents]) if (a.source === 'demo' || id.startsWith('demo:')) { S.agents.delete(id); n++; }
  const before = S.cards.length;
  S.cards = S.cards.filter((c) => c.source !== 'demo');
  if (S.cards.length !== before) save('cards.json', S.cards);
  scheduleBroadcast();
  return n;
}

module.exports = { clearDemo, startDemo };
