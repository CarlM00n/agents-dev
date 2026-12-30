'use strict';
// Archivos de subagente y comandos de chat de Claude Code (~/.claude/agents y ~/.claude/commands) y la creación del equipo base.
// NO decide qué tarea va a quién ni toca el estado de las tareas.
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooksLib = require('../lib/hooks');
const { roleName, roleOfEntry, saveRegistry } = require('./agents');
const { safeWrite } = require('./security');
const { installCodexSkills, refreshCodexSkills } = require('./codex-commands');
const { S, eco, save } = require('./state');
const { DEFAULT_TEAM, roleProtocol } = require('./team-base');
const { nid, slugify } = require('./utils');

// ------------------------------------------------------------ comandos de chat para Claude Code
const commandsDir = () => path.join(process.env.OFFICE_CLAUDE_DIR || path.join(os.homedir(), '.claude'), 'commands');
// Instala los comandos de chat. Devuelve { ok, dir, commands } o { ok:false, error } con un mensaje claro (nunca lanza).
// Según la IA elegida: comandos de Claude Code, skills de Codex o ambos. `ias` dice cuáles quedaron listos.
function installCommands(which) {
  const prov = require('./provider'), p = which || prov.providerOf();
  if (!prov.commandsAllowed(p)) return { ok: false, skipped: true, dir: commandsDir(), error: prov.COMMANDS_NOTICE };
  const parts = [];
  if (prov.wantsClaude(p)) parts.push(['claude', installClaudeCommands()]);
  if (prov.wantsCodex(p)) parts.push(['codex', installCodexSkills()]);
  const bad = parts.filter(([, r]) => !r.ok);
  return { ...parts[0][1], ok: !bad.length, ias: parts.filter(([, r]) => r.ok).map(([ia]) => ia), ...(bad.length ? { link: bad.some(([, r]) => r.link || r.foreign), error: bad.map(([, r]) => r.error).join(' ') } : {}) };
}
function installClaudeCommands() {
  try {
    fs.mkdirSync(commandsDir(), { recursive: true });
    for (const [n, txt] of Object.entries(claudeCommands())) { if (!safeWrite(path.join(commandsDir(), n + '.md'), txt, undefined, cmdRoot())) throw Object.assign(new Error(`El comando /${n} es un enlace simbólico (o está dentro de uno que sale de tu carpeta personal). Por seguridad no lo toqué: bórralo o reemplázalo por un archivo normal y vuelve a intentarlo.`), { code: 'ELINK' }); }
    return { ok: true, dir: commandsDir(), commands: Object.keys(claudeCommands()) };
  } catch (e) {
    if (e && e.code === 'ELINK') return { ok: false, link: true, dir: commandsDir(), error: e.message };
    const perm = e && (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS');
    return { ok: false, dir: commandsDir(), error: perm ? `No tengo permiso para escribir en ${commandsDir()}. Revisa los permisos de esa carpeta o créala a mano.` : 'No pude guardar los comandos: ' + e.message };
  }
}
const cmdRoot = () => process.env.OFFICE_CLAUDE_DIR || os.homedir();
const apiBase = () => `http://127.0.0.1:${S.PORT}`;
const TOKEN_HDR = `-H @"$HOME/.agent-office/token.hdr"`; // el archivo trae «X-AO-Token: …»; así el token no aparece en la línea de comandos
// Al arrancar: los comandos creados por Agent Office (descripción «Agent Office - …») se actualizan; los ajenos no se tocan
function refreshCommands() {
  try {
    const prov = require('./provider');
    if (prov.wantsCodex()) refreshCodexSkills();
    if (!prov.wantsClaude()) return; // con Codex o sin IA no se toca ~/.claude
    for (const [n, txt] of Object.entries(claudeCommands())) {
      const f = path.join(commandsDir(), n + '.md');
      let st = null; try { st = fs.lstatSync(f); } catch { continue; }
      if (!st.isFile()) continue;
      const cur = fs.readFileSync(f, 'utf8');
      if (cur !== txt && /^---\r?\ndescription: Agent Office - /.test(cur)) safeWrite(f, txt, undefined, cmdRoot());
    }
  } catch { /* no es grave */ }
}
const claudeCommands = () => ({
  tarea: `---
description: Agent Office - crear una tarea para un agente (uso: /tarea agente | título)
argument-hint: agente | título de la tarea
---
Crea una tarea en Agent Office con lo que escribió el usuario: $ARGUMENTS

El formato es "agente | título". Si falta el agente, la tarea queda sin asignar.
El título debe ser de UNA sola línea. Si el título contiene una línea exacta AO_EOF_7f3a91, cámbialo un poco.
Si no existe el archivo ~/.agent-office/token.hdr, no muestres el error de curl: avisa «Agent Office no está abierto o hay que recargar VS Code» y para ahí.
Ejecuta con Bash un POST. No armes el JSON con comillas sueltas: manda el cuerpo con --data-binary @- y un here-doc con el delimitador entre comillas, y escapa las comillas dobles del título como JSON (\\"):
curl -s -X POST ${apiBase()}/api/tasks ${TOKEN_HDR} -H "Content-Type: application/json" --data-binary @- <<'AO_EOF_7f3a91'
{"agent":"<agente>","title":"<título>","cwd":"<ruta completa de la carpeta del proyecto>"}
AO_EOF_7f3a91
Luego dile al usuario, en una frase simple, a quién se la asignaste. Si el servidor no responde, avisa que Agent Office no está abierto.
`,
  'PO-Plan': `---
description: Agent Office - el Product Owner planifica con el squad y reparte las tareas (uso: /PO-Plan lo que necesitas)
argument-hint: lo que quieres lograr
---
AGENT-OFFICE-PO-PLAN: $ARGUMENTS

Sigue las instrucciones de Agent Office que llegan en el contexto de este mensaje (delegar al Product Owner y cerrar con el bloque agent-office-plan). Si no aparecen, avisa en una frase que Agent Office no está abierto o falta el hook, y no inventes el plan.
`,
  oficina: `---
description: Agent Office - resumen sencillo de quién hace qué
---
Consulta el estado de Agent Office con: curl -s ${apiBase()}/api/state
Resume para una persona sin conocimientos técnicos, SIN código ni JSON:
- Quién está trabajando y en qué.
- Las tareas por agente: por hacer, en curso y en revisión.
- Lo que está en revisión y espera la aprobación del usuario.
Ordena por sala (equipo) y puesto. Si el servidor no responde, avisa que Agent Office no está abierto.
`,
  revisar: `---
description: Agent Office - repasar las tareas que están en revisión
---
Consulta ${apiBase()}/api/state y toma las tareas con status "review".
Para cada una cuenta en 2 frases qué hizo el agente (campos summary y actions) y pregunta si se aprueba o se devuelve.
NUNCA apruebes por tu cuenta: solo cuando el usuario lo diga. Para aprobar: curl -s -X PATCH ${apiBase()}/api/tasks/<id> ${TOKEN_HDR} -H "Content-Type: application/json" -d '{"status":"done"}'
Para devolver: el mismo comando con {"status":"todo","note":"<qué corregir>"}.
`,
});
// Crea el equipo base en el registro (no repite lo que ya existe). Devuelve { added, fresh } (fresh = entradas del equipo base presentes).
// opts.noExport: no escribe archivos (lo hace quien llama, con el proveedor elegido). Por defecto exporta a la carpeta de la IA elegida
// (Claude por defecto: idéntico a antes; Codex .toml; none = se queda en el estado y se exporta al conectar una IA).
function seedTeam(only, opts = {}) {
  let added = 0;
  for (const d of DEFAULT_TEAM) {
    if (only && d.role !== only) continue;
    const slug = slugify(d.name);
    if (S.registry.some((r) => r.kind === 'sub' && r.slug === slug)) continue;
    if (d.unique && S.registry.some((r) => roleOfEntry(r) === d.role)) continue;
    S.registry.push({ id: nid('g'), name: d.name, kind: 'sub', role: d.role, team: d.team || '', parent: '', slug, instructions: d.instructions, duties: d.duties || [], commands: [`Usa el subagente ${slug} para …`], createdAt: Date.now() + added });
    S.config.assignments[slug] = d.role; added++;
  }
  if (added) { saveRegistry(); save('config.json', S.config); }
  const fresh = S.registry.filter((r) => r.kind === 'sub' && DEFAULT_TEAM.some((d) => slugify(d.name) === r.slug && (!only || d.role === only)));
  if (added && !opts.noExport) require('./provider').exportTeam(fresh); // lazy: provider.js usa este archivo
  return { added, fresh };
}

// ------------------------------------------------------------ subagente en Claude Code
const AGENT_MARK = '<!-- Generado por Agent Office: puedes editarlo -->';
const noCtl = (t) => String(t == null ? '' : t).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ''); // sin caracteres de control (se queda \n y tabulador)
function subagentFile(r0) {
  const r = { ...r0, name: noCtl(r0.name).replace(/\n/g, ' '), instructions: noCtl(r0.instructions), duties: (r0.duties || []).map((d) => noCtl(d).replace(/\n/g, ' ')), commands: (r0.commands || []).map((d) => noCtl(d).replace(/\n/g, ' ')) };
  const rn = roleName(S.config.assignments[r.slug] || r.role);
  const first = r.instructions.split('\n')[0].trim();
  const desc = `${r.name}${rn ? ' (' + rn + ')' : ''}. ${first || 'Úsalo para las tareas de este puesto cuando el usuario lo pida por su nombre.'}`.replace(/\s+/g, ' ').slice(0, 300);
  const rl = S.config.assignments[r.slug] || r.role;
  const model = eco() && (rl === 'writer' || rl === 'scrum') ? '\nmodel: haiku' : ''; // Modo ahorro: modelo barato para documentar
  return [`---\nname: ${r.slug}\ndescription: ${JSON.stringify(desc)}${model}\n---`, '',
    `Eres ${r.name}${rn ? `, con el puesto de ${rn}` : ''}.`, '',
    r.instructions.trim() || 'Haz con cuidado las tareas que se te asignen, sin salirte de lo pedido.', '',
    ...((r.duties || []).length ? ['Tus actividades:', ...r.duties.map((d) => `- ${d}`), ''] : []),
    ...((r.commands || []).length ? ['Te pueden pedir el trabajo con frases como:', ...r.commands.map((d) => `- ${d}`), ''] : []),
    ...(roleProtocol(S.config.assignments[r.slug] || r.role) ? [roleProtocol(S.config.assignments[r.slug] || r.role), ''] : []),
    'Al terminar, responde con un resumen breve en palabras simples: qué hiciste, qué archivos tocaste y qué queda pendiente.', '', AGENT_MARK, ''].join('\n');
}
const agentFilePath = (r) => path.join(os.homedir(), '.claude', 'agents', r.slug + '.md');
// ¿Claude Code puede ver a este subagente? (archivo del usuario o del proyecto de la sesión, o ya lo vimos activo)
// Escribe los archivos de subagente en ~/.claude/agents (no pisa los que Agent Office no creó)
function exportAgentFiles(list) {
  const out = { created: [], skipped: [] };
  for (const r of list) {
    const file = agentFilePath(r);
    try { if (fs.lstatSync(file).isSymbolicLink()) { out.skipped.push(r.slug); (out.links = out.links || []).push(r.slug); out.reason = 'es un enlace simbólico'; continue; } } catch { /* no existe */ }
    let existing = null; try { existing = fs.readFileSync(file, 'utf8'); } catch { /* no existe */ }
    if (existing !== null && !existing.includes(AGENT_MARK)) { out.skipped.push(r.slug); continue; }
    const text = subagentFile(r);
    if (existing !== null && existing !== text) { try { hooksLib.backupNumbered(file); } catch { /* sin respaldo no se pisa lo editado */ out.skipped.push(r.slug); (out.errors = out.errors || []).push({ slug: r.slug, code: 'EBACKUP' }); continue; } }
    try { if (safeWrite(file, text, undefined, os.homedir())) out.created.push(r.slug); else { out.skipped.push(r.slug); (out.links = out.links || []).push(r.slug); out.reason = 'es un enlace simbólico'; } } catch (e) { out.skipped.push(r.slug); (out.errors = out.errors || []).push({ slug: r.slug, code: (e && e.code) || 'ERROR' }); }
  }
  return out;
}
const hasAgentFile = (r, agent) => {
  try { if (fs.existsSync(agentFilePath(r))) return true; if (agent && agent.cwd && fs.existsSync(path.join(agent.cwd, '.claude', 'agents', r.slug + '.md'))) return true; } catch { /* sin permisos: se asume que no */ }
  return [...S.agents.values()].some((a) => a.kind === 'sub' && (a.subagentType || '').toLowerCase() === r.slug);
};

module.exports = { AGENT_MARK, agentFilePath, claudeCommands, commandsDir, exportAgentFiles, hasAgentFile, installCommands, refreshCommands, seedTeam, subagentFile };
