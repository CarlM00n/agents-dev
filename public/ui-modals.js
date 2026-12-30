'use strict';
// Agent Office — ventanas (openModal/closeModal), utilidades compartidas (roleLabel, whoOf, chip…), comandos de chat,
// contexto del proyecto, compactar y pantalla de bienvenida. NO pinta tablero, reuniones ni reportes.
// Se carga PRIMERO entre los ui-*.js: los demás usan sus nombres (scripts clásicos, ámbito global compartido).
// (La sangría de 2 espacios viene del archivo original: se movió el código tal cual, sin reformatear.)
  const modal = $('#modal'), mbody = $('#mbody');
  let modalKind = '';

  // ------------------------------------------------------------------ ventanas
  let modalOpener = null; // quién tenía el foco antes de abrir la ventana: se le devuelve al cerrar
  function openModal(html, kind = '', wide = false) {
    if (modal.hidden) modalOpener = document.activeElement;
    mbody.innerHTML = html;
    const box = modal.querySelector('.mbox');
    box.classList.toggle('wide', wide);
    const h = mbody.querySelector('h2'); // el título de la ventana la nombra para los lectores de pantalla
    if (h) { h.id = 'mTitle'; box.setAttribute('aria-labelledby', 'mTitle'); box.removeAttribute('aria-label'); } else { box.removeAttribute('aria-labelledby'); box.setAttribute('aria-label', 'Ventana'); }
    modal.hidden = false; modalKind = kind;
    setTimeout(() => { const first = mbody.querySelector('[autofocus], input[type=text], textarea, button, input'); (first || box).focus(); }, 30);
  }
  function closeModal() {
    const was = !modal.hidden;
    mbody.onclick = null; mbody.oninput = null; mbody.onchange = null; modal.hidden = true; mbody.innerHTML = ''; modalKind = '';
    if (was) { // el foco vuelve a quien abrió la ventana; si no hubo (o ya no existe), al botón Ayuda: nunca queda en BODY
      let from = modalOpener;
      if (from && from.dataset && from.dataset.dec && !document.contains(from)) from = document.querySelector(`[data-dec="${CSS.escape(from.dataset.dec)}"][data-id="${CSS.escape(from.dataset.id)}"]`); // el tablero se repintó: el mismo botón de la tarjeta nueva
      const back = from && from !== document.body && from.focus && document.contains(from) && !from.disabled ? from : $('#btnHelp');
      if (back) { try { back.focus(); } catch { /* sin foco */ } }
    }
    modalOpener = null;
  }
  $('#mClose').onclick = closeModal;
  modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeModal(); });
  // Tab se queda dentro de la ventana mientras esté abierta (aria-modal): del último control pasa al primero y al revés
  const modalFocusables = () => [...modal.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')].filter((x) => !x.disabled && x.tabIndex >= 0 && !x.closest('[hidden]') && x.type !== 'hidden');
  document.addEventListener('keydown', (e) => {
    if (modal.hidden) return;
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    const list = modalFocusables(), box = modal.querySelector('.mbox'), cur = document.activeElement;
    if (!list.length) { e.preventDefault(); box.focus(); return; }
    const first = list[0], last = list[list.length - 1];
    if (!modal.contains(cur) || cur === box) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  });
  const flash = (el, msg, ms = 1600) => { if (!el) return; const old = el.textContent; el.textContent = msg; setTimeout(() => { el.textContent = old; }, ms); };

  // ------------------------------------------------------------------ utilidades
  const roleLabel = (id) => { const r = (S.config.roles || []).find((x) => x.id === id); return r ? (r.emoji ? r.emoji + ' ' : '') + r.name : ''; };
  const statusLabel = (a) => (a.placeholder ? 'en espera' : (STATUS[a.status] || STATUS.idle)[0].toLowerCase());
  // Agentes a los que se les puede asignar trabajo: principales, registrados y subagentes con nombre propio
  function assignable() {
    const seen = new Set(), out = [];
    for (const a of [...S.agents].sort((p, q) => !!p.clone - !!q.clone)) { // el original antes que su Clon
      if (!(a.kind === 'main' || a.regId || (a.subagentType && a.subagentType !== 'general-purpose'))) continue;
      // Antigravity y Codex solo se observan: no se ofrecen. Si hay un registrado con ese nombre, sale su ficha de registro.
      if (watchOnly(a) && (!regOf(taskKey(a)) || S.agents.some((x) => x.placeholder && taskKey(x).toLowerCase() === taskKey(a).toLowerCase()))) continue;
      const k = a.kind + ':' + taskKey(a).toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k); out.push(a);
    }
    return out;
  }
  const ownerOrder = (key) => { const w = whoOf(key); return w ? [teamIdx(w.team), (S.config.roles || []).findIndex((r) => r.id === w.role) + 1 || 998, w.kind === 'main' ? 0 : 1, w.name] : [997, 0, 0, '']; };
  const cmpOwner = (p, q) => { const a = ownerOrder(p.key), b = ownerOrder(q.key); return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || String(a[3]).localeCompare(b[3]) || q.updatedAt - p.updatedAt; };
  const agentLabel = (a) => `${a.kind === 'sub' ? '🧩' : '🧑‍💼'} ${visName(a, { name: a.name, noClone: true })}${a.role ? ' · ' + roleLabel(a.role) : ''} · ${statusLabel(a)}`;
  function agentOptions(selectedKey, noneLabel) {
    const opt = (a) => `<option value="${esc(a.id)}" ${taskKey(a).toLowerCase() === String(selectedKey || '').toLowerCase() && selectedKey ? 'selected' : ''}>${esc(agentLabel(a))}</option>`;
    const list = assignable(), teams = [...new Set(list.map((a) => a.team))].sort((p, q) => teamIdx(p) - teamIdx(q));
    return (noneLabel ? `<option value="">${esc(noneLabel)}</option>` : '')
      + teams.map((t) => `<optgroup label="${esc(teamOf(t).name)}">${orderGroup(list.filter((a) => a.team === t)).map(opt).join('')}</optgroup>`).join('');
  }
  const regOf = (key) => (S.registry || []).find((r) => (r.kind === 'sub' ? r.slug : r.name).toLowerCase() === String(key).toLowerCase());
  function whoOf(key) { // quién es el dueño de una tarea, para mostrarlo en la tarjeta
    if (!key) return null;
    const same = S.agents.filter((x) => taskKey(x).toLowerCase() === key.toLowerCase()), a = same.find((x) => !x.clone && !watchOnly(x) && iaOf(x)) || same.find((x) => !x.clone && !watchOnly(x)) || same.find((x) => !x.clone) || same[0];
    if (a) return { name: visName(a, { noClone: true }), html: visHtml(a, { noClone: true }), team: a.team, role: a.role, kind: a.kind };
    const r = regOf(key);
    return r ? { name: r.name, team: r.team, role: r.role, kind: r.kind } : { name: key, team: 'general', role: '', kind: 'main' };
  }
  const chip = (who) => (who ? `<span class="who" style="border-color:${esc(teamColor(who.team))}">${who.kind === 'sub' ? '🧩' : '🧑‍💼'} ${who.html || esc(who.name)}${who.role ? ' <small>' + esc(roleLabel(who.role)) + '</small>' : ''}</span>` : '<span class="who none">⚠ Sin asignar</span>');
  const copyBtn = async (btn, text) => flash(btn, (await copyText(text)) ? '✔ Copiado' : 'No se pudo copiar');

  // ------------------------------------------------------------------ comandos de chat en 1 clic
  const CMD_HOW = {
    claude: 'En Claude Code escribe /PO-Plan, /tarea, /oficina o /revisar (reinicia la sesión o escribe /clear).',
    codex: 'En Codex escribe $po-plan, $tarea, $oficina o $revisar (abre un chat nuevo). Codex puede pedirte permiso para conectarse a tu equipo.',
  };
  const cmdHow = (r) => ((r && r.ias) || ['claude']).map((ia) => CMD_HOW[ia]).join(' ');
  async function installCmds(msgEl, btn) {
    if (btn) btn.disabled = true;
    if (msgEl) msgEl.textContent = 'Instalando…';
    const r = await api('POST', '/api/commands/install');
    if (btn) btn.disabled = false;
    if (msgEl) { msgEl.textContent = r.ok ? '✔ Listo. ' + cmdHow(r) : '✘ ' + (r.error || 'No se pudo instalar. Revisa los permisos de tu carpeta de Claude.'); msgEl.classList.toggle('warn', !r.ok); }
    return r;
  }
  $('#btnCmds').onclick = () => installCmds($('#cmdMsg'), $('#btnCmds'));

  // ------------------------------------------------------------------ contexto del proyecto (CLAUDE.md)
  async function openContext() {
    const st = await api('GET', '/api/context');
    const ph = { what: 'Ej.: Una tienda en línea de zapatos', who: 'Ej.: Clientes que compran desde el celular', tech: 'Ej.: React, Node y PostgreSQL', rules: 'Ej.: No tocar la carpeta de pagos. Todo texto en español.' };
    const q = { what: '1. ¿Qué es el proyecto?', who: '2. ¿Para quién es?', tech: '3. ¿Qué tecnologías usa?', rules: '4. Reglas importantes: ¿qué NO se debe tocar?' };
    openModal(`<h2>📝 Contexto del proyecto</h2>
      <p class="mut small">Responde lo que quieras (todo es opcional, pero escribe al menos una). Cada proyecto tiene su propia descripción y solo sus tareas. Se guarda en el archivo <code>CLAUDE.md</code> de tu proyecto${st.cwd ? ' (<code>' + esc(st.file) + '</code>)' : ''}, y solo dentro de un bloque marcado: <b>el resto de tu archivo no se toca</b>. Antes del primer cambio se hace una copia de respaldo (<code>CLAUDE.md.bak-agent-office</code>).</p>
      ${st.cwd ? '' : '<p class="warn small">⚠ Aún no sé cuál es tu proyecto. Abre Claude Code en la carpeta del proyecto y escribe un mensaje; después guarda.</p>'}
      ${st.old ? `<details class="small warn"><summary>⚠ Tu descripción anterior no tenía carpeta: no se escribe en ningún proyecto. Vuelve a escribirla aquí si es de este.</summary>${(st.fields || []).filter(([k]) => st.old[k]).map(([k]) => `<p><b>${q[k] || k}</b> ${esc(st.old[k])}</p>`).join('')}</details>` : ''}
      <div class="form">${(st.fields || []).map(([k]) => `<label>${q[k] || k}<textarea data-ctx="${k}" rows="2" maxlength="${st.max || 400}" placeholder="${esc(ph[k] || '')}">${esc((st.ctx || {})[k] || '')}</textarea></label>`).join('')}</div>
      <label class="small"><input type="checkbox" id="ctxAuto" ${st.auto ? 'checked' : ''}> Mantener al día solo (añade «Decisiones recientes» y «Tareas abiertas» en ese bloque)</label>
      <p class="mut small">Límite honesto: Agent Office solo ve tus mensajes y la última respuesta de Claude; es el mejor esfuerzo, no una memoria perfecta. Claude Code lee CLAUDE.md al iniciar la sesión (reinicia la sesión o escribe /clear para que lo lea). La actualización automática solo empieza cuando guardas tu contexto, y la puedes apagar aquí.</p>
      <div class="actions"><button class="primary" id="ctxSave">Guardar contexto</button><button id="okClose">Cerrar</button></div>
      <p id="ctxMsg" class="small"></p>`, 'context', true);
    $('#okClose').onclick = closeModal;
    $('#ctxAuto').onchange = async (e) => { const r = await api('PUT', '/api/context/auto', { auto: e.target.checked }); $('#ctxMsg').textContent = r.auto ? '✔ Se mantendrá al día solo.' : '✔ Actualización automática apagada. Solo se escribe cuando pulsas Guardar.'; };
    $('#ctxSave').onclick = async () => {
      const body = {}; mbody.querySelectorAll('[data-ctx]').forEach((t) => { body[t.dataset.ctx] = t.value; });
      const r = await api('PUT', '/api/context', body), m = $('#ctxMsg');
      m.classList.toggle('warn', !r.ok);
      m.textContent = r.ok ? '✔ Guardado en ' + r.path + (r.wrote ? '' : ' (ya estaba igual)') : '✘ ' + (r.error || 'No se pudo guardar');
    };
  }
  $('#ctxOpen').onclick = openContext;
  async function compactCall(path, body) {
    const m = $('#cpMsg'); m.textContent = '…';
    try {
      const r = await api('POST', path, body);
      m.textContent = r && r.ok ? (r.active ? '✔ Listo: Claude Code compactará cerca de ' + Number(r.value).toLocaleString('es') + ' tokens. Reinicia tus sesiones de Claude Code para que lo lea.' : '✔ Todo como antes. ' + (r.note || '')) : ((r && r.error) || 'No pude hacerlo.');
    } catch (e) { m.textContent = (e && e.message) || 'No pude hacerlo.'; }
  }
  $('#cpOn').onclick = () => compactCall('/api/compact-window', { value: Number($('#cpValue').value) });
  $('#cpOff').onclick = () => compactCall('/api/compact-window/undo', {});

  // Crea el equipo (paso 2 de la bienvenida, o «Agregar el equipo base» en Ajustes) y cuenta el resultado en palabras simples.
  async function chooseSetup(mode) {
    const bad = (txt) => { const m = $('#setupMsg'); if (m) { m.className = 'warn small'; m.textContent = txt; } else { openModal(`<h2>No se pudo crear el equipo</h2><p>${esc(txt)}</p><div class="actions"><button class="primary" id="okClose">Cerrar</button></div>`); $('#okClose').onclick = closeModal; } };
    const btns = mbody.querySelectorAll('#setupDev, #setupScratch'); btns.forEach((b) => { b.disabled = true; });
    const r = await api('POST', '/api/setup', { mode });
    btns.forEach((b) => { b.disabled = false; });
    if (!r || !r.ok) {
      const list = ((r && r.errors) || []).slice(0, 3).map((x) => (typeof x === 'string' ? x : (x && (x.error || x.message)) || '')).filter(Boolean);
      return bad(failText('crear el equipo', { error: (r && r.error) || list.join(' · ') }, 'puedes pulsar el botón otra vez. Si sigue igual, revisa que Agent Office pueda escribir en tu carpeta personal, o elige «Crear desde cero» y arma tu equipo con ＋ Agente.'));
    }
    closeModal();
    const prov = r.provider || 'claude', ia = prov === 'codex' ? 'Codex' : prov === 'both' ? 'Claude Code y Codex' : prov === 'none' ? 'tu IA' : 'Claude Code';
    const cmdOk = !!(r.commands && r.commands.ok);
    const notes = [r.notice, r.commandsNotice].filter(Boolean).map((t) => `<p class="warn small"><span aria-hidden="true">⚠</span> ${esc(t)}</p>`).join('');
    const ctxBtn = '<button id="ctxFromSetup">📝 Contar de qué trata mi proyecto</button>';
    let inner;
    if (r.deferred) inner = `<h2><span aria-hidden="true">📝</span> Tu equipo quedó anotado</h2><p>${obsOnly() ? 'Con ' + esc(obsName()) + ' Agent Office solo observa, así que' : 'Como todavía no conectaste ninguna IA,'} los ${r.agents ? '<b>' + r.agents + '</b> ' : ''}ayudantes se crearán ${obsOnly() ? 'si conectas Claude Code o Codex' : 'cuando la conectes'}.</p><p><b>${obsOnly() ? 'Si también usas uno de ellos:' : 'Qué hacer:'}</b> entra a <b>Ajustes → Tu IA</b>, elige Claude Code, Codex o las dos y pulsa el botón <b>Conectar</b> de su panel.</p>${notes}`;
    else if (mode === 'dev') inner = `<h2><span aria-hidden="true">✅</span> Tu equipo está listo</h2><p>Se crearon <b>${r.agents}</b> ayudantes de IA, cada uno con su puesto.</p>${cmdOk ? '<p>También quedaron listos los atajos de chat. ' + esc(cmdHow(r.commands)) + '</p>' : prov !== 'none' ? `<p class="warn small"><span aria-hidden="true">⚠</span> No se pudieron instalar los atajos de chat${r.commands && r.commands.error ? ' (' + esc(r.commands.error) + ')' : ''}. Qué hacer: pulsa <b>⌨ Instalar comandos de chat</b> en la pestaña Agentes.</p>` : ''}${notes}<p><b>Qué hacer ahora:</b> reinicia ${ia}${prov === 'codex' ? '' : ' (o escribe <code>/clear</code> en Claude Code)'} para que vea a tus ayudantes.</p>${prov === 'claude' || prov === 'both' ? '<p class="mut small">Prueba: en el chat escribe <code>/PO-Plan</code> y lo que necesitas.</p>' : ''}`;
    else inner = `<h2><span aria-hidden="true">✨</span> Empezamos desde cero</h2><p>No se creó ningún agente. Pulsa <b>＋ Agente o subagente</b> para crear los tuyos. Si luego quieres el equipo listo, está en <b>Ajustes → Agregar el equipo base</b>.</p>${notes}`;
    openModal(`${inner}<div class="actions">${obsOnly() ? '' : ctxBtn}<button class="primary" id="okClose">Entendido</button></div>`);
    $('#okClose').onclick = closeModal;
    if ($('#ctxFromSetup')) $('#ctxFromSetup').onclick = openContext;
  }
