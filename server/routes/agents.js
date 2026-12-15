'use strict';
// Rutas de agentes: ficha, registro de subagentes, actividad y prompt copiable.
// NO crea archivos de subagente por su cuenta (usa agent-files.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AGENT_MARK, agentFilePath, subagentFile } = require('../agent-files');
const codexLib = require('../../lib/codex');
const hooksLib = require('../../lib/hooks');
const { agentSpecs } = require('../codex');
const prov = require('../provider');
const { geminiOn } = require('../gemini');
const { assignKey, regFor, regKey, resolveAgent, saveRegistry } = require('../agents');
const { scheduleBroadcast } = require('../broadcast');
const { NEXT, send } = require('../http-util');
const { promptFor } = require('../prompt-context');
const { safeWrite, webSrc } = require('../security');
const { S, save } = require('../state');
const { saveTasks } = require('../tasks');
const { cleanList, nid, num, slugify, tildeText } = require('../utils');

module.exports = function (req, res, url, m, p, body) {
  let mm;
  if (m === 'PATCH' && (mm = p.match(/^\/api\/agents\/(.+)$/))) {
    const a = resolveAgent(decodeURIComponent(mm[1]));
    if (!a) return send(res, 404, { error: 'agente no encontrado' });
    if (typeof body.team === 'string') {
      a.teamOverride = body.team;
      const reg = regFor(a);
      if (reg) { reg.team = body.team; saveRegistry(); } // los registrados recuerdan su equipo
    }
    if (typeof body.role === 'string') { // el puesto elegido a mano se recuerda por nombre / tipo de subagente
      if (body.role && !S.config.roles.some((r) => r.id === body.role)) return send(res, 400, { error: 'puesto desconocido' });
      S.config.assignments[assignKey(a)] = body.role || '-';
      const reg = regFor(a);
      if (reg) { reg.role = body.role; saveRegistry(); }
      save('config.json', S.config);
    }
    if (typeof body.alias === 'string') { // nombre de pila: solo se muestra, no cambia cómo se identifica al agente
      const al = body.alias.replace(/\s+/g, ' ').trim().slice(0, 24);
      if (al) S.config.aliases[assignKey(a)] = al; else delete S.config.aliases[assignKey(a)];
      save('config.json', S.config);
    }
    scheduleBroadcast();
    return send(res, 200, { ok: true });
  }
  // ---- registro de agentes y subagentes
  if (m === 'GET' && p === '/api/registry') return send(res, 200, { registry: S.registry });
  if (m === 'POST' && p === '/api/registry') {
    const name = String(body.name || '').trim().slice(0, 40);
    const kind = body.kind === 'main' ? 'main' : body.kind === 'sub' ? 'sub' : '';
    if (!name) return send(res, 400, { error: 'falta el nombre' });
    if (!kind) return send(res, 400, { error: 'kind debe ser "main" o "sub"' });
    const role = String(body.role || '');
    if (role && !S.config.roles.some((r) => r.id === role)) return send(res, 400, { error: 'puesto desconocido' });
    const team = String(body.team || '');
    if (team && !S.config.teams.some((t) => t.id === team)) return send(res, 400, { error: 'equipo desconocido' });
    const slug = kind === 'sub' ? slugify(name) : '';
    if (kind === 'sub' && !slug) return send(res, 400, { error: 'el nombre del subagente debe tener letras o números' });
    const entry = { id: nid('g'), name, kind, role, team, parent: kind === 'sub' ? String(body.parent || '').slice(0, 40) : '', slug, instructions: String(body.instructions || '').slice(0, 2000), duties: cleanList(body.duties, 20, 140), commands: cleanList(body.commands, 12, 140), createdAt: Date.now() };
    if (S.registry.some((r) => r.kind === kind && regKey(r).toLowerCase() === regKey(entry).toLowerCase())) return send(res, 409, { error: `ya existe ${kind === 'sub' ? 'un subagente' : 'un agente'} llamado «${name}»` });
    S.registry.push(entry); saveRegistry();
    if (role) { S.config.assignments[regKey(entry)] = role; save('config.json', S.config); }
    let task = null;
    const title = String(body.task || '').trim().slice(0, 160);
    if (title) { const now = Date.now(); task = { id: nid('t'), key: regKey(entry), title, status: 'todo', source: webSrc(req), createdAt: now, updatedAt: now, delivered: false }; S.tasks.push(task); saveTasks(); }
    scheduleBroadcast();
    return send(res, 200, { ok: true, entry, task });
  }
  // Crear en Claude Code todos los subagentes registrados (no pisa los que Agent Office no creó)
  if (m === 'POST' && p === '/api/registry/export-all') {
    const out = prov.exportAll(S.registry.filter((x) => x.kind === 'sub')); // sigue la IA elegida (Claude = .md como siempre)
    scheduleBroadcast();
    return send(res, out.status, out.body);
  }
  if ((mm = p.match(/^\/api\/registry\/([^/]+)$/))) {
    const r = S.registry.find((x) => x.id === decodeURIComponent(mm[1]));
    if (!r) return send(res, 404, { error: 'no está en el registro' });
    if (m === 'PATCH') {
      if (body.role !== undefined) {
        if (body.role && !S.config.roles.some((x) => x.id === body.role)) return send(res, 400, { error: 'puesto desconocido' });
        r.role = String(body.role); if (r.role) S.config.assignments[regKey(r)] = r.role; else delete S.config.assignments[regKey(r)]; save('config.json', S.config);
      }
      if (body.team !== undefined) r.team = String(body.team);
      if (body.parent !== undefined && r.kind === 'sub') r.parent = String(body.parent).slice(0, 40);
      if (typeof body.instructions === 'string') r.instructions = body.instructions.slice(0, 2000);
      if (Array.isArray(body.duties)) r.duties = cleanList(body.duties, 20, 140);
      if (Array.isArray(body.commands)) r.commands = cleanList(body.commands, 12, 140);
      saveRegistry(); scheduleBroadcast();
      return send(res, 200, { ok: true, entry: r });
    }
    if (m === 'DELETE') {
      S.registry = S.registry.filter((x) => x !== r); saveRegistry();
      if (url.searchParams.get('tasks') === '1') { S.tasks = S.tasks.filter((t) => t.key !== regKey(r)); saveTasks(); }
      // opcional: borrar también el archivo del subagente en Claude Code (solo si lo creó Agent Office)
      let file = 'no-pedido';
      if (url.searchParams.get('file') === '1' && r.kind === 'sub') {
        const fp = agentFilePath(r);
        try {
          const txt = fs.readFileSync(fp, 'utf8');
          if (txt.includes(AGENT_MARK)) { fs.unlinkSync(fp); file = 'borrado'; } else file = 'ajeno'; // no se toca un archivo que no creó Agent Office
        } catch { file = 'no-existia'; }
      }
      scheduleBroadcast();
      return send(res, 200, { ok: true, file });
    }
  }
  if ((mm = p.match(/^\/api\/registry\/([^/]+)\/(definition|export)$/))) {
    const r = S.registry.find((x) => x.id === decodeURIComponent(mm[1]));
    if (!r) return send(res, 404, { error: 'no está en el registro' });
    if (r.kind !== 'sub') return send(res, 400, { error: 'solo los subagentes tienen archivo en Claude Code' });
    const content = subagentFile(r), file = agentFilePath(r);
    if (m === 'GET' && mm[2] === 'definition') return send(res, 200, { content, path: file });
    if (m === 'POST' && mm[2] === 'export') {
      const pv = prov.providerOf();
      if (pv === 'none') return send(res, 400, { ok: false, deferred: true, error: geminiOn() ? 'Con Gemini (experimental) Agent Office solo observa: no escribí ningún archivo. Si conectas Claude Code o Codex en Ajustes -> Tu IA, vuelve a intentarlo.' : 'Elegiste «Aún no tengo ninguna»: no escribí ningún archivo. Elige Claude Code o Codex en Ajustes -> Tu IA y vuelve a intentarlo.' });
      let cxRes = null;
      if (pv === 'codex' || pv === 'both') { // Codex: el .toml del agente (no pisa uno ajeno ni sigue enlaces)
        try { cxRes = codexLib.exportAgents(agentSpecs([r])); } catch { cxRes = { created: [], skipped: [r.slug], links: [], errors: [{ slug: r.slug, code: 'ERROR' }] }; }
        if (pv === 'codex') {
          const okC = cxRes.created.includes(r.slug), tf = path.join(codexLib.agentsDir(), r.slug + '.toml');
          if (!okC) return send(res, 400, { ok: false, path: tildeText(tf), files: { codex: cxRes }, error: tildeText(cxRes.links.length ? 'ese archivo (o una carpeta del camino) es un enlace simbólico; por seguridad no lo toqué' : cxRes.errors.length ? 'no pude escribir en la carpeta de Codex; revisa los permisos' : 'ya existe un archivo de Codex con ese nombre que no creó Agent Office; no lo toqué'), exists: !cxRes.links.length && !cxRes.errors.length });
          scheduleBroadcast();
          return send(res, 200, { ok: true, provider: pv, path: tildeText(tf), content: fs.readFileSync(tf, 'utf8'), files: { codex: cxRes } });
        }
      }
      let existing = null; try { existing = fs.readFileSync(file, 'utf8'); } catch { /* no existe */ }
      if (existing !== null && !existing.includes(AGENT_MARK) && body.overwrite !== true) return send(res, 409, { error: 'ya existe un subagente con ese nombre que no creó Agent Office', exists: true, path: file, ...(cxRes ? { files: { codex: cxRes } } : {}) });
      if (existing !== null && existing !== content) { try { hooksLib.backupNumbered(file); } catch { /* si el archivo es un enlace, safeWrite lo rechaza abajo */ } } // respaldo numerado de lo que había
      if (!safeWrite(file, content, undefined, os.homedir())) return send(res, 400, { error: 'ese archivo (o una carpeta del camino) es un enlace simbólico que sale de tu carpeta personal; por seguridad no lo toqué', path: file });
      scheduleBroadcast();
      return send(res, 200, { ok: true, path: file, content, ...(cxRes ? { provider: pv, files: { codex: cxRes } } : {}) });
    }
  }
  // ---- actividad reciente (de un agente, o de todos)
  if (m === 'GET' && p === '/api/activity') {
    const limit = num(url.searchParams.get('limit'), 1, 500, 100), key = url.searchParams.get('key');
    const list = S.events.filter((e) => !key || String(e.key || e.agent).toLowerCase() === key.toLowerCase()).slice(-limit).reverse();
    return send(res, 200, { events: list });
  }
  if (m === 'GET' && (mm = p.match(/^\/api\/agents\/(.+)\/activity$/))) {
    const id = decodeURIComponent(mm[1]);
    const limit = num(url.searchParams.get('limit'), 1, 500, 40);
    const a = resolveAgent(id), reg = a && regFor(a), key = a && assignKey(a).toLowerCase();
    // un agente registrado conserva su historial entre sesiones (se une por nombre)
    const list = S.events.filter((e) => e.agentId === id || (reg && String(e.key || e.agent).toLowerCase() === key)).slice(-limit).reverse();
    return send(res, 200, { events: list });
  }
  if (m === 'GET' && (mm = p.match(/^\/api\/agents\/(.+)\/prompt$/))) {
    const a = resolveAgent(decodeURIComponent(mm[1]));
    if (!a) return send(res, 404, { error: 'agente no encontrado' });
    return send(res, 200, { prompt: promptFor(assignKey(a)) });
  }
  return NEXT;
};
