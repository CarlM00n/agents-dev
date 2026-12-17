'use strict';
// Agent Office — alta de agentes y subagentes, perfil del agente, crear todos los archivos y actividad ampliada.
// NO toca tareas, reuniones ni reportes.
  // ------------------------------------------------------------------ alta de agentes y subagentes
  function addAgentForm(preset = {}) {
    const kind = preset.kind || 'sub';
    const roles = (S.config.roles || []).map((r) => `<option value="${esc(r.id)}" ${r.id === preset.role ? 'selected' : ''}>${esc((r.emoji ? r.emoji + ' ' : '') + r.name)}</option>`).join('');
    const teams = S.config.teams.filter((t) => t.id !== 'break').map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    const mains = [...new Set([...(S.registry || []).filter((r) => r.kind === 'main').map((r) => r.name), ...S.agents.filter((a) => a.kind === 'main' && !a.placeholder).map((a) => a.name)])];
    openModal(`
      <h2>＋ Agregar agente o subagente</h2>
      <form id="addForm" class="form">
        <div class="kinds">
          <label class="kind"><input type="radio" name="kind" value="sub" ${kind === 'sub' ? 'checked' : ''}><span><b>🧩 Subagente</b><small>Un ayudante especializado al que Claude le delega trabajo (QA, desarrollador, PO…).</small></span></label>
          <label class="kind"><input type="radio" name="kind" value="main" ${kind === 'main' ? 'checked' : ''}><span><b>🧑‍💼 Agente principal</b><small>Una sesión de Claude Code (un proyecto). Se activa al abrir Claude Code en esa carpeta.</small></span></label>
        </div>
        <label>Nombre <small class="mut" id="nameHelp"></small><input type="text" name="name" maxlength="40" value="${esc(preset.name || '')}" placeholder="Ej.: Tester de pagos" required autocomplete="off"></label>
        <div class="two">
          <label>Puesto<select name="role"><option value="">(sin puesto)</option>${roles}</select></label>
          <label>Equipo (sala)<select name="team"><option value="">Automático según el puesto</option>${teams}</select></label>
        </div>
        <div id="subOnly">
          <label>Reporta a <small class="mut">(quién le pasa el trabajo)</small><select name="parent"><option value="">Cualquier agente principal que reciba mi mensaje</option>${mains.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
          <label>¿Qué debe hacer? <small class="mut">(opcional)</small><textarea name="instructions" rows="3" placeholder="Ej.: Revisa los casos de pago y escribe pruebas. No toques el código de producción.">${esc(preset.instructions || '')}</textarea></label>
          <label class="chk"><input type="checkbox" name="export" checked> Crear también su archivo en ${esc(iaWord())} <small class="mut">(así lo puede usar por su nombre)</small></label>
        </div>
        <label>Primera tarea <small class="mut">(opcional)</small><input type="text" name="task" maxlength="160" placeholder="Ej.: Probar el flujo de reembolso" autocomplete="off"></label>
        <div class="msg" id="addMsg"></div>
        <div class="actions"><button type="submit" class="primary">Crear</button><button type="button" id="addCancel">Cancelar</button></div>
      </form>`, 'add');
    const f = $('#addForm');
    const sync = () => {
      const k = f.kind.value;
      $('#subOnly').hidden = k !== 'sub';
      $('#nameHelp').textContent = k === 'main' ? '(igual que la carpeta del proyecto)' : '';
      f.name.placeholder = k === 'main' ? 'Ej.: api-pagos' : 'Ej.: Tester de pagos';
    };
    f.querySelectorAll('[name=kind]').forEach((r) => { r.onchange = sync; }); sync();
    $('#addCancel').onclick = closeModal;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const k = f.kind.value, msg = $('#addMsg');
      msg.textContent = 'Creando…';
      const r = await api('POST', '/api/registry', { kind: k, name: f.name.value, role: f.role.value, team: f.team.value, parent: k === 'sub' ? f.parent.value : '', instructions: k === 'sub' ? f.instructions.value : '', task: f.task.value });
      if (!r.ok) { msg.textContent = failText('crear el agente', r, 'revisa que tenga un nombre (sin repetir otro) y vuelve a intentarlo.'); return; }
      let file = null;
      if (k === 'sub' && f.export.checked) file = await api('POST', `/api/registry/${encodeURIComponent(r.entry.id)}/export`, {});
      createdView(r.entry, r.task, file);
    };
  }
  function usageText(entry, task) {
    return entry.kind === 'sub' ? `Usa el subagente "${entry.slug}" para: ${task ? task.title : '…'}` : '';
  }
  function createdView(entry, task, file) {
    const isSub = entry.kind === 'sub', usage = usageText(entry, task);
    const fileMsg = !isSub ? '' : file && file.ok ? `<p class="ok">📁 Archivo creado: <code>${esc(file.path)}</code><br><small class="mut">${(S.settings || {}).provider === 'codex' ? 'Si Codex ya estaba abierto, reinícialo para que lo vea.' : 'Si tu sesión de Claude Code ya estaba abierta, reiníciala (o usa <code>/agents</code>) para que lo vea.'}</small></p>`
      : file && file.deferred ? `<p class="mut">📝 ${obsOnly() ? 'Con '+obsName()+' Agent Office solo observa: su archivo se creará si conectas Claude Code o Codex en Ajustes → Tu IA.' : 'Aún no hay IA conectada: su archivo se creará cuando la conectes en Ajustes → Tu IA.'}</p>`
      : file && file.exists ? `<p class="warn">⚠ Ya existe un archivo con ese nombre que no creó Agent Office, así que no lo toqué. <button id="forceExp">Reemplazarlo</button></p>`
      : file ? `<p class="warn">⚠ ${esc(failText('crear el archivo', file, 'usa el botón «📁 Crear en mi IA» de su ficha para reintentar.'))}</p>` : `<p class="mut">No creaste el archivo: ${esc(iaWord())} no conocerá a este subagente hasta que lo crees (botón «📁 Crear en mi IA» en su ficha).</p>`;
    openModal(`
      <h2>✅ «${esc(entry.name)}» creado</h2>
      <p>${isSub ? 'Ya aparece en la oficina como <b>registrado</b>, sentado en su sala y en espera.' : obsOnly() ? 'Quedó registrado. Con ' + esc(obsName()) + ' Agent Office solo observa: este agente se activaría con Claude Code, en la carpeta con este nombre.' : 'Aparecerá activo cuando abras Claude Code dentro de la carpeta con este nombre.'}${task ? `<br>Su primera tarea quedó en el tablero.` : ''}</p>
      ${fileMsg}
      ${isSub ? `<p><b>${obsOnly() ? 'Frase para Claude Code (' + obsName() + ' no ' + obsV('conoce', 'conocen') + ' a este ayudante):' : 'Cómo pedírselo a Claude:'}</b></p><pre class="out">${esc(usage || `Usa el subagente "${entry.slug}" para: …`)}</pre><div class="actions"><button id="cpUse" class="primary">📋 Copiar</button><button id="addAnother">＋ Agregar otro</button><button id="okClose">Listo</button></div>`
        : '<div class="actions"><button id="addAnother">＋ Agregar otro</button><button id="okClose" class="primary">Listo</button></div>'}`, 'created');
    $('#okClose').onclick = closeModal;
    $('#addAnother').onclick = () => addAgentForm({ kind: entry.kind });
    if ($('#cpUse')) $('#cpUse').onclick = (e) => copyBtn(e.target, usage || `Usa el subagente "${entry.slug}" para: `);
    if ($('#forceExp')) $('#forceExp').onclick = async () => { const r = await api('POST', `/api/registry/${encodeURIComponent(entry.id)}/export`, { overwrite: true }); createdView(entry, task, r); };
  }
  $('#btnAddAgent').onclick = () => addAgentForm();

  // acciones de la ficha de un agente registrado
  async function regAction(action, agentId) {
    const a = S.agents.find((x) => x.id === agentId); if (!a) return;
    if (action === 'save') {
      const parent = a.parentId && S.agents.find((x) => x.id === a.parentId);
      const r = await api('POST', '/api/registry', { kind: a.kind, name: a.kind === 'sub' ? a.subagentType : a.name, role: a.role, parent: parent ? parent.name : '' });
      if (!r.ok) openModal(`<h2>No se pudo guardar</h2><p>${esc(failText('guardar el agente', r, 'cierra esta ventana y vuelve a intentarlo.'))}</p><div class="actions"><button id="okClose">Cerrar</button></div>`), $('#okClose').onclick = closeModal;
      return;
    }
    const entry = (S.registry || []).find((r) => r.id === a.regId); if (!entry) return;
    if (action === 'profile') { profileModal(entry); return; }
    if (action === 'usage') {
      const t = `Usa el subagente "${entry.slug}" para: `;
      const extra = (entry.commands || []).length ? `<h3>Otras frases de su perfil</h3><pre class="out">${entry.commands.map(esc).join('\n')}</pre>` : '';
      openModal(`<h2>${obsOnly() ? 'Frase para Claude Code' : 'Cómo pedírselo a Claude'}</h2>${obsOnly() ? '<p class="warn small">' + esc(obsName()) + ' no ' + obsV('conoce', 'conocen') + ' a este ayudante: la frase sirve en Claude Code.</p>' : ''}<pre class="out">${esc(t)}…</pre>${extra}<p class="mut small">También puedes escribir <code>@agent-${esc(entry.slug)}</code> en Claude Code y elegirlo de la lista.</p><div class="actions"><button id="cpUse" class="primary">📋 Copiar</button><button id="okClose">Cerrar</button></div>`);
      $('#okClose').onclick = closeModal; $('#cpUse').onclick = (e) => copyBtn(e.target, t);
    } else if (action === 'export') {
      const run = async (overwrite) => {
        const r = await api('POST', `/api/registry/${encodeURIComponent(entry.id)}/export`, overwrite ? { overwrite: true } : {});
        openModal(`<h2>${r.ok ? '📁 Archivo guardado' : '⚠ No se guardó'}</h2><p>${r.ok ? `<code>${esc(r.path)}</code><br><small class="mut">Si tu sesión de Claude Code ya estaba abierta, reiníciala (o usa <code>/agents</code>).</small>` : esc(failText('crear el archivo del agente', r, 'revisa que tu carpeta de Claude permita escribir, o usa «Reemplazarlo» si ya existe.'))}</p><div class="actions">${r.exists ? '<button id="force" class="primary">Reemplazarlo</button>' : ''}<button id="okClose">Cerrar</button></div>`);
        $('#okClose').onclick = closeModal; if ($('#force')) $('#force').onclick = () => run(true);
      };
      run(false);
    } else if (action === 'del') {
      openModal(`<h2>🗑 Quitar «${esc(entry.name)}» del registro</h2><p>Dejará de aparecer cuando esté en espera.</p><label class="chk"><input type="checkbox" id="delTasks"> Borrar también sus tareas</label>${entry.kind === 'sub' ? '<label class="chk"><input type="checkbox" id="delFile"> Borrar también su archivo en Claude Code <small class="mut">(así Claude ya no podrá usarlo por su nombre; solo se borra si lo creó Agent Office)</small></label>' : ''}<div class="actions"><button id="delGo" class="primary">Quitar</button><button id="okClose">Cancelar</button></div>`);
      $('#okClose').onclick = closeModal;
      $('#delGo').onclick = async () => {
        const q = [$('#delTasks').checked ? 'tasks=1' : '', $('#delFile') && $('#delFile').checked ? 'file=1' : ''].filter(Boolean).join('&');
        const r = await api('DELETE', `/api/registry/${encodeURIComponent(entry.id)}${q ? '?' + q : ''}`); AO.selectAgent(null); closeModal();
        const msg = { borrado: '🗑 También se borró su archivo en Claude Code.', ajeno: '⚠ Se quitó del registro, pero su archivo en Claude Code NO se borró porque no lo creó Agent Office (bórralo tú si quieres).', 'no-existia': 'Se quitó del registro (no tenía archivo en Claude Code).' }[r.file];
        if (msg) openModal(`<h2>Listo</h2><p>${msg}</p><div class="actions"><button id="okClose" class="primary">Cerrar</button></div>`), $('#okClose').onclick = closeModal;
      };
    }
  }

  // ------------------------------------------------------------------ perfil del agente: actividades, instrucciones y frases
  const DUTY_HINTS = {
    qa: ['Probar lo que se le asigne', 'Reportar todos los hallazgos, aunque no bloqueen', 'Volver a probar las correcciones'],
    dev: ['Implementar lo que se le asigne', 'Corregir bugs con cambios pequeños y seguros', 'Explicar qué cambió'],
    devops: ['Mantener el pipeline y los despliegues', 'Avisar cuando algo falle'],
    po: ['Priorizar ideas y hallazgos', 'Armar planes y repartir tareas'],
    scrum: ['Generar el reporte de cobertura', 'Detectar bloqueos del equipo'],
    writer: ['Actualizar ROADMAP.md y README.md', 'Resumir lo avanzado'],
    design: ['Proponer mejoras de diseño y usabilidad'],
    analyst: ['Investigar y resumir hallazgos con datos'],
    reviewer: ['Revisar cambios y señalar riesgos'],
    arch: ['Proponer la estructura y decisiones técnicas'],
  };
  function profileModal(entry) {
    const st = { duties: [...(entry.duties || [])], commands: [...(entry.commands || [])] };
    const roles = (S.config.roles || []).map((r) => `<option value="${esc(r.id)}" ${r.id === entry.role ? 'selected' : ''}>${esc((r.emoji ? r.emoji + ' ' : '') + r.name)}</option>`).join('');
    const listHtml = (k, ph) => `<div class="plist" data-list="${k}">${st[k].map((v, i) => `<div class="pitem"><input type="text" data-i="${i}" value="${esc(v)}" maxlength="140"><button type="button" class="x" data-del="${i}" title="Quitar" aria-label="Quitar">×</button></div>`).join('') || '<p class="mut small">Nada todavía.</p>'}</div>
      <div class="row"><input type="text" id="add_${k}" placeholder="${esc(ph)}" maxlength="140" autocomplete="off"><button type="button" data-add="${k}">＋ Añadir</button></div>`;
    const render = () => {
      for (const k of ['duties', 'commands']) $(`#sec_${k}`).innerHTML = listHtml(k, k === 'duties' ? 'Ej.: Probar siempre con un usuario sin permisos' : 'Ej.: Usa el subagente ' + (entry.slug || entry.name) + ' para …');
    };
    openModal(`<h2>⚙ Perfil de «${esc(entry.name)}»</h2>
      <p class="mut small">Aquí afinas lo que debe hacer. Los cambios se guardan en el registro y, si quieres, también en su archivo de Claude Code.</p>
      <div class="form">
        <label>Puesto<select id="pfRole"><option value="">(sin puesto)</option>${roles}</select></label>
        <label>Qué debe hacer (en sus propias palabras)<textarea id="pfIns" rows="4" maxlength="2000" placeholder="Ej.: Pruebas el login y reportas cualquier hallazgo, aunque sea pequeño.">${esc(entry.instructions || '')}</textarea></label>
        <h3>✅ Actividades que debe hacer <button type="button" id="pfHints" class="small" title="Añade ideas típicas de su puesto">💡 Sugerir por su puesto</button></h3><div id="sec_duties"></div>
        <h3>💬 Frases o comandos para pedírselo</h3><div id="sec_commands"></div>
        ${entry.kind === 'sub' ? '<label class="chk"><input type="checkbox" id="pfFile" checked> 📁 Actualizar también su archivo en Claude Code <small class="mut">(solo si lo creó Agent Office)</small></label>' : ''}
        <div class="msg" id="pfMsg"></div>
        <div class="actions"><button id="pfSave" class="primary">Guardar cambios</button><button id="okClose">Cancelar</button></div>
      </div>`, 'profile', true);
    render();
    $('#okClose').onclick = closeModal;
    mbody.oninput = (e) => { const t = e.target; if (t.dataset && t.dataset.i !== undefined) st[t.closest('[data-list]').dataset.list][+t.dataset.i] = t.value; };
    mbody.onclick = (e) => {
      const t = e.target;
      if (t.dataset && t.dataset.del !== undefined) { st[t.closest('[data-list]').dataset.list].splice(+t.dataset.del, 1); render(); }
      else if (t.dataset && t.dataset.add) { const inp = $('#add_' + t.dataset.add), v = inp.value.trim(); if (v) { st[t.dataset.add].push(v); render(); $('#add_' + t.dataset.add).focus(); } }
      else if (t.id === 'pfHints') { for (const h of DUTY_HINTS[$('#pfRole').value] || []) if (!st.duties.includes(h)) st.duties.push(h); render(); }
    };
    $('#pfSave').onclick = async () => {
      const body = { role: $('#pfRole').value, instructions: $('#pfIns').value, duties: st.duties.map((x) => x.trim()).filter(Boolean), commands: st.commands.map((x) => x.trim()).filter(Boolean) };
      const r = await api('PATCH', `/api/registry/${encodeURIComponent(entry.id)}`, body);
      if (!r.ok) { $('#pfMsg').textContent = failText('guardar el perfil', r, 'revisa los campos y vuelve a pulsar Guardar.'); return; }
      let fileMsg = '';
      if (entry.kind === 'sub' && $('#pfFile') && $('#pfFile').checked) {
        const x = await api('POST', `/api/registry/${encodeURIComponent(entry.id)}/export`, {});
        fileMsg = x.ok ? ' Su archivo en Claude Code también se actualizó (reinicia la sesión de Claude para que lo vea).' : x.exists ? ' Su archivo en Claude Code NO se tocó porque no lo creó Agent Office.' : '';
      }
      openModal(`<h2>✔ Perfil guardado</h2><p>${fileMsg || 'Quedó guardado en el registro.'}</p><div class="actions"><button id="okClose" class="primary">Cerrar</button></div>`); $('#okClose').onclick = closeModal;
    };
  }

  // ------------------------------------------------------------------ crear todos los subagentes en Claude Code
  $('#btnExportAll').onclick = async () => {
    const r = await api('POST', '/api/registry/export-all');
    const made = r.created || [], errs = (r.errors || []).map((x) => (typeof x === 'string' ? x : (x && (x.error || x.message)) || '')).filter(Boolean);
    const extraMsg = (r.notice ? `<p class="${r.deferred ? 'mut' : 'warn'} small">${esc(r.notice)}</p>` : '') + (errs.length ? `<p class="warn small">No se pudo crear: ${errs.slice(0, 5).map(esc).join(' · ')}.</p>` : '');
    openModal(`<h2>${r.deferred ? '📝 Anotado para cuando conectes tu IA' : r.ok && made.length ? '📁 Subagentes creados en ' + esc(iaWord()) : '📁 Crear en mi IA'}</h2>
      ${r.deferred ? `<p>${obsOnly() ? 'Con ' + esc(obsName()) + ' Agent Office solo observa, así que no se creó ningún archivo. Se crearán si conectas Claude Code o Codex' : 'Todavía no elegiste ninguna IA, así que no se creó ningún archivo. Se crearán cuando la conectes'} en <b>Ajustes → Tu IA</b>.</p>${extraMsg}` : r.ok ? `<p>${made.length ? `Se crearon o actualizaron <b>${made.length}</b>: ${made.map((x) => `<code>${esc(x)}</code>`).join(', ')}.` : 'No había nada que crear.'}</p>
      ${(r.skipped || []).filter((x) => !(r.links || []).includes(x)).length ? `<p class="warn small">No se tocaron (ya existían y no los creó Agent Office): ${r.skipped.filter((x) => !(r.links || []).includes(x)).map(esc).join(', ')}.</p>` : ''}
      ${(r.links || []).length ? `<p class="warn small">No se tocaron porque ${esc(r.reason || 'es un enlace simbólico')} (por seguridad): ${r.links.map(esc).join(', ')}.</p>` : ''}
      ${extraMsg}
      <p class="mut small">${r.dir ? 'Carpeta: <code>' + esc(r.dir) + '</code>. ' : ''}Si tu sesión ya estaba abierta, reiníciala (en Claude Code también sirve <code>/agents</code>) para que los vea.</p>` : `<p>${esc(failText('crear los archivos', r, 'revisa los permisos de la carpeta de tu IA y vuelve a pulsar el botón.'))}</p>${extraMsg}`}
      <div class="actions"><button id="okClose" class="primary">Cerrar</button></div>`);
    $('#okClose').onclick = closeModal;
  };

  // ------------------------------------------------------------------ actividad ampliada
  let actView = null;
  async function renderActivity() {
    if (!actView || modalKind !== 'activity') return;
    const url = actView.scope === 'all' ? '/api/activity?limit=300' : `/api/agents/${encodeURIComponent(actView.id)}/activity?limit=300`;
    const r = await api('GET', url);
    if (modalKind !== 'activity') return;
    const list = (r.events || []).filter((e) => actView.group === 'all' || eventGroup(e) === actView.group);
    $('#actBody').innerHTML = activityTable(list, actView.scope === 'all');
    $('#actCount').textContent = `${list.length} acciones`;
  }
  function openActivity(id) {
    const a = S.agents.find((x) => x.id === id);
    actView = { id, scope: 'one', group: 'all' };
    openModal(`<h2>Actividad ${a ? 'de «' + esc(a.name) + '»' : ''}</h2>
      <div class="row filters"><select id="actScope"><option value="one">Solo este agente</option><option value="all">Toda la oficina</option></select>
      <select id="actGroup">${Object.entries(EVENT_GROUPS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><span class="mut" id="actCount"></span></div>
      <div id="actBody" class="bigtable"></div>`, 'activity', true);
    $('#actScope').onchange = (e) => { actView.scope = e.target.value; renderActivity(); };
    $('#actGroup').onchange = (e) => { actView.group = e.target.value; renderActivity(); };
    renderActivity();
  }
