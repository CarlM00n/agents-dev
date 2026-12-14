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
const target = has('--project') ? hooks.projectSettingsPath() : hooks.userSettingsPath();
const scriptPath = path.resolve(__dirname, '..', 'hooks', 'agent-office-report.js');

try {
  const r = hooks.install({ target, scriptPath, port, uninstall: has('--uninstall'), dryRun: has('--print') });
  if (has('--print')) { console.log(JSON.stringify(r.settings, null, 2)); process.exit(0); }
  console.log(has('--uninstall') ? 'Hooks quitados de:' : 'Hooks instalados en:', r.target);
  console.log('Reinicia tus sesiones de Claude Code para que los lean.');
} catch (e) {
  console.error(`No pude leer ${target} (¿tiene comentarios o un error de formato?). No toqué nada.\n${e.message}`);
  process.exit(1);
}
