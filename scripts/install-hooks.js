#!/usr/bin/env node
// Instala (o quita) los hooks de Claude Code que alimentan la oficina.
//   node scripts/install-hooks.js              -> todos tus proyectos (~/.claude/settings.json)
//   node scripts/install-hooks.js --project    -> solo la carpeta actual (.claude/settings.json)
//   node scripts/install-hooks.js --uninstall  -> quita los hooks de Agent Office
//   node scripts/install-hooks.js --print      -> solo muestra el JSON, no escribe nada
//   node scripts/install-hooks.js --port 4800   -> si cambiaste el puerto
// (Si usas la extensión de VS Code, no necesitas este script: ella lo hace con un clic.)
'use strict';
const path = require('path');
const hooks = require('../lib/hooks');

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const pi = argv.indexOf('--port');
const port = pi >= 0 ? Number(argv[pi + 1]) || 4747 : 4747;
const unknown = argv.filter((a, i) => !['--project', '--uninstall', '--print', '--port'].includes(a) && !(pi >= 0 && i === pi + 1 && !a.startsWith('-')));
if (unknown.length) {
  console.error(`Opción desconocida: ${unknown.join(' ')}. No instalé ni cambié nada.${unknown.includes('--remove') ? ' Para quitar los hooks usa --uninstall.' : ''}\nOpciones válidas: --project, --uninstall, --print, --port <número>.`);
  process.exit(1);
}
const project = has('--project');
const target = project ? hooks.projectSettingsPath() : hooks.userSettingsPath();
const root = project ? process.cwd() : require('os').homedir(); // un enlace que salga de esta carpeta no se sigue
const scriptPath = path.resolve(__dirname, '..', 'hooks', 'agent-office-report.js');

try {
  const { blocked } = hooks.resolveLink(target, root);
  if (blocked) throw Object.assign(new Error('enlace'), { code: 'LINK', blocked });
  if (has('--print')) {
    console.log(JSON.stringify(hooks.install({ target, scriptPath, port, uninstall: has('--uninstall'), dryRun: true }).settings, null, 2));
    process.exit(0);
  }
  if (has('--uninstall')) hooks.removeSafe({ target, root });
  else hooks.installSafe({ target, root, scriptPath, port });
  console.log(has('--uninstall') ? 'Hooks quitados de:' : 'Hooks instalados en:', target);
  console.log('Reinicia tus sesiones de Claude Code para que los lean.');
} catch (e) {
  if (e.blocked === 'broken') console.error(`No toqué nada: ${target} es un enlace roto, o su carpeta .claude lo es (apunta a algo que no existe).`);
  else if (e.code === 'LINK') console.error(`No toqué nada: ${target} es un enlace (o está dentro de uno) roto, que no apunta a un archivo o que sale de ${project ? 'la carpeta del proyecto' : 'tu carpeta personal'}.`);
  else if (e.code === 'CHANGED') console.error(e.message);
  else console.error(`No pude leer o guardar ${target} (¿tiene comentarios o un error de formato?). No toqué nada.\n${e.message}`);
  process.exit(1);
}
