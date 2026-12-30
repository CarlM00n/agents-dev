'use strict';
// Agent Office — tablero de tareas: columnas, filtro por agente, subtareas, tarjetas, decisiones, ideas y autopiloto.
// NO toca reuniones ni reportes.
  // ------------------------------------------------------------------ tablero de tareas
  const COLS = [['todo', 'Por hacer'], ['doing', 'En curso'], ['done', 'Hecho']];
  // Traspasos del flujo: cada paso nuevo es una subtarea de la tarea general
  const ST_IC = { todo: '⏳', doing: '🔧', review: '🙋', done: '✔' };
  function subInfo(t) {
    const all = S.tasks || [], nm = (k) => (whoOf(k) || {}).name || k || 'sin asignar';
    const parent = t.parentId && all.find((x) => x.id === t.parentId);
    const kids = all.filter((x) => x.parentId === t.id);
    const open = kids.filter((x) => x.status !== 'done');
    return (parent ? `<div class="subof small" title="Esta tarea nació de un traspaso del flujo">↳ Subtarea de «${esc(parent.title)}»${t.handoffFrom ? ` · ${esc(nm(t.handoffFrom))} → ${esc(nm(t.key))}` : ''}</div>` : '')
      + (kids.length ? `<div class="subs small"><b>Subtareas:</b>${open.length ? ` <span class="mut">ahora con ${esc([...new Set(open.map((x) => nm(x.key)))].join(', '))}</span>` : ''}<ul>${kids.map((x) => `<li>${ST_IC[x.status] || ''} ${esc(x.title)} <span class="mut">→ ${esc(nm(x.key))}</span></li>`).join('')}</ul></div>` : '');
  }
  // Respuesta escrita en una decisión, en corto (texto completo al pasar el cursor). Siempre escapado.
  const decShort = (s) => { const x = String(s || ''); return x.length > 90 ? x.slice(0, 89).trimEnd() + '…' : x; };
  const DEC_DID = { accept: 'Aceptaste', return: 'Devolviste', reject: 'Rechazaste' };
  function replyHtml(t) {
    const r = t.fromDecision || t.reply;
    if (!r || !r.text) return '';
    const head = (DEC_DID[r.action] || 'Respondiste') + (t.fromDecision ? ' y respondiste' : ' con');
    return `<div class="reply small">${t.fromDecision && r.q ? `<div class="mut" title="${esc(r.q)}">❓ ${esc(decShort(r.q))}</div>` : ''}<div title="${esc(r.text)}">💬 ${head}: «${esc(decShort(r.text))}»</div></div>`;
  }
  const KIND_BADGE = { coverage: ['📊', 'Reporte de cobertura'], contingency: ['🛡', 'Plan de contingencia'], retest: ['🔁', 'Re-prueba de QA'], docs: ['📝', 'Actualizar ROADMAP y README'], rollback: ['⏪', 'Deshacer cambios (rechazo)'], verify: ['🧪', 'Prueba de QA'], security: ['🔐', 'Revisión de seguridad'], rejection: ['✖', 'Aviso de tu rechazo'] };
  // ------------------------------------------------------------------ copias en paralelo (solo se sugiere a Claude; nada se lanza desde aquí)
  let parSig = '', parFocus = '', parError = '';
  function parNotesHtml() {
    const par = S.parallel || {}, prov = (S.settings || {}).provider;
    const sugs = prov === 'none' ? [] : par.suggestions || [];
    const sug = sugs.map((s) => `<div class="par-note sug"><b>${s.ok ? '👥 Se pueden hacer dos a la vez' : '⏸ Mejor una después de otra'}</b><p>${esc(s.text)}</p><p class="mut">En espera: «${esc(s.taskTitle)}»</p>${s.ok && s.worktree ? '<p class="mut">Tu proyecto usa git: la copia puede trabajar aparte y sus cambios no se juntan solos.</p>' : ''}${s.ok && !par.enabled ? `<button type="button" data-par-on aria-label="Activar «Copias en paralelo» para ${esc(s.name)}">Activar «Copias en paralelo»</button>` : ''}</div>`).join('');
    const warn = (par.warnings || []).map((w) => `<div class="par-note clash"><b>⚠ ${esc(w.title || 'Un archivo lo editaron dos: ' + w.file)}</b><p>${esc(w.text)}</p></div>`).join('');
    return warn + sug + (parError ? `<p class="msg" role="alert">${esc(parError)}</p>` : '');
  }
  // Los mismos avisos en la pestaña Agentes (la que se ve al abrir). Solo se repinta si cambian: así no se vuelven a anunciar.
  function renderParallel() {
    const box = $('#parBox'), html = parNotesHtml();
    if (html === parSig) return;
    parSig = html;
    const had = box.contains(document.activeElement);
    box.innerHTML = html;
    if (had || (parFocus === 'agents' && !box.querySelector('[data-par-on]'))) { parFocus = ''; box.focus(); }
  }
  async function setParallel(on) {
    const r = await api('PUT', '/api/settings', { parallelCopies: on });
    parError = r.ok ? '' : failText((on ? 'activar' : 'apagar') + ' «Copias en paralelo»', r, 'comprueba que Agent Office siga encendido y vuelve a intentarlo.');
    if (!r.ok) { parFocus = ''; renderParallel(); renderTasks(true); }
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-par-on]');
    if (!btn) return;
    parFocus = btn.closest('#parBox') ? 'agents' : 'board'; // el botón desaparece al activarse: el foco pasa a un sitio que sigue ahí
    setParallel(true);
  });
  // Tarjeta «sin aviso de fin» y copia que la está haciendo
  const LOST_START = 'No llegó el aviso de que terminara'; // el servidor deja esta nota en `summary`
  const cloneOf = (t) => (t.status === 'doing' && !t.lost && t.inst ? (S.agents || []).find((a) => a.id === t.inst && a.clone) : null);
  const lostHtml = (t) => (t.lost && t.status === 'doing' ? `<div class="lost-box"><div>${esc(t.summary || 'No llegó el aviso de que terminara. Revísala.')}</div><div class="lost-acts"><button type="button" data-lost="done" data-id="${esc(t.id)}" aria-label="Ya está hecha: ${esc(t.title)}">✔ Ya está hecha</button><button type="button" data-lost="todo" data-id="${esc(t.id)}" aria-label="Volver a Por hacer: ${esc(t.title)}">↩ A «Por hacer»</button></div></div>` : '');

  // Revisión de confirmación: sin señales hace rato. Agent Office no puede preguntarle a la IA, así que pregunta a la persona.
  const askHtml = (t) => (t.ask && !t.lost && t.status === 'doing' ? `<div class="lost-box"><div>❓ ¿Ya terminó? Hace rato que no llegan señales.</div><div class="lost-acts"><button type="button" data-lost="done" data-id="${esc(t.id)}" aria-label="Sí, terminó: ${esc(t.title)}">✔ Sí, terminó</button><button type="button" data-alive="${esc(t.id)}" aria-label="Sigue en curso: ${esc(t.title)}">⏳ Sigue en curso</button><button type="button" data-lost="todo" data-id="${esc(t.id)}" aria-label="Volver a Por hacer: ${esc(t.title)}">↩ A «Por hacer»</button></div></div>` : '');

  let boardSig = '', filterKey = '*', findText = '';
  // El filtro y la búsqueda comparan por CLAVE y también aceptan el texto visible («copilot», «agent-office(copilot)»)
  const visOwners = (key) => S.agents.filter((a) => a.kind === 'main' && !a.clone && key && lc(taskKey(a)) === lc(key));
  const visOwner = (key) => { const l = visOwners(key); return l.find((x) => !watchOnly(x) && iaOf(x)) || l[0]; };
  const soloObserva = (key) => { const l = visOwners(key); return l.length > 0 && l.every(watchOnly); }; // todos los agentes con esa clave solo se observan
  function resolveFilter(x) {
    if (x === '*' || x === '') return x;
    const m = S.agents.find((a) => lc(visName(a, { noClone: true })) === lc(x));
    return m ? taskKey(m) : x;
  }
  const matchFind = (t) => {
    const q = lc(findText).trim(); if (!q) return true;
    if (lc(t.key).includes(q) || lc((whoOf(t.key) || {}).name).includes(q)) return true;
    const o = visOwner(t.key); // solo el dueño que se ve en la tarjeta (el de Claude si lo hay), no otro agente con la misma clave
    return !!o && (lc(visName(o)).includes(q) || lc(IA_NAME[iaOf(o)]).includes(q));
  };
  const lc = (x) => String(x == null ? '' : x).toLowerCase(); // el filtro no distingue mayúsculas
  const sendState = (t) => (t.status === 'done' ? '' : t.source === 'claude' ? '' : t.delivered ? '<span class="sent" title="Ya se le entregó a Claude">📨 entregada</span>' : t.dir === null ? `<span class="unsent" title="Es de antes de separar por proyecto: no sé de qué carpeta es y no se entrega sola">⏸ de antes, en espera</span> <button data-release="${esc(t.id)}" title="Se entregará en el proyecto donde escribas tu próximo mensaje">Entregar</button>` : t.key ? obsOnly() || soloObserva(t.key) ? '<span class="unsent" title="' + (obsOnly() ? esc(obsName()) + ' no ' + obsV('recibe', 'reciben') : 'Esta IA solo se observa y no recibe') + ' tareas: queda anotada en el tablero">📌 anotada</span>' : '<span class="unsent" title="Se entrega a Claude cuando envíes tu siguiente mensaje (o al terminar, con el autopiloto)">⏳ por entregar</span>' : '');
  function renderTasks(force) {
    const sig = JSON.stringify([S.parallel, S.tasks, S.ideas, S.settings, S.po, filterKey, S.agents.map((a) => [a.id, a.name, a.alias, visName(a), a.source, a.clone, a.role, a.status, a.placeholder, a.team]), S.registry, findText]);
    if (!force && sig === boardSig) return;
    boardSig = sig;
    // filtro por agente
    filterKey = resolveFilter(filterKey);
    // el filtro lista a TODOS los agentes (registrados y activos, como «Asignar a…»), no solo a los que hoy tienen tareas
    const taskKeys = [...new Set((S.tasks || []).map((t) => t.key))].filter(Boolean);
    const everyone = assignable(), known = new Set(everyone.map((a) => taskKey(a).toLowerCase()));
    const extra = []; // dueños que ya no existen como agente (sin repetir «Ghost» y «ghost»)
    for (const k of taskKeys) { const lk = String(k).toLowerCase(); if (!known.has(lk)) { known.add(lk); extra.push(k); } }
    const keys = [...everyone.map(taskKey), ...extra];
    if (filterKey !== '*' && filterKey !== '' && !keys.some((k) => lc(k) === lc(filterKey))) filterKey = '*';
    const f = $('#bFilter');
    const nOpen = (k) => (S.tasks || []).filter((t) => lc(t.key) === lc(k) && t.status !== 'done').length;
    const fopt = (k, name) => `<option value="${esc(k)}">${esc(name)}${nOpen(k) ? ` (${nOpen(k)})` : ''}</option>`;
    const fteams = [...new Set(everyone.map((a) => a.team))].sort((p, q) => teamIdx(p) - teamIdx(q));
    f.innerHTML = '<option value="*">Todos los agentes</option><option value="">⚠ Solo sin asignar</option>'
      + fteams.map((t) => `<optgroup label="${esc(teamOf(t).name)}">${orderGroup(everyone.filter((a) => a.team === t)).map((a) => fopt(taskKey(a), visName(a, { noClone: true, name: a.alias || a.name }))).join('')}</optgroup>`).join('')
      + (extra.length ? `<optgroup label="Sin agente">${extra.map((k) => fopt(k, (whoOf(k) || {}).name || k)).join('')}</optgroup>` : '');
    f.value = filterKey;
    const show = (t) => (filterKey === '*' || lc(t.key) === lc(filterKey) || (filterKey === '' && !t.key)) && matchFind(t);
    const ap = S.settings && S.settings.autopilot;
    const ideas = (S.ideas || []).filter((i) => i.status !== 'done').slice().reverse();
    const IDEA_ST = { new: ['🟡', 'Por enviar al PO'], analyzing: ['🔵', 'El squad la está analizando'], planned: ['🟢', 'Plan listo'] };
    const ideaHtml = ideas.length ? `<div class="ideas"><h4>💡 Ideas para el Product Owner <span>${ideas.length}</span></h4>${ideas.map((i) => `<div class="idea" data-idea="${esc(i.id)}"><b>${esc(i.title)}</b><span class="ist">${IDEA_ST[i.status][0]} ${IDEA_ST[i.status][1]}${i.status === 'planned' ? ' · ' + i.taskIds.length + ' tareas' : ''}</span></div>`).join('')}</div>`
      : '<p class="mut small tip">💡 ¿Una mejora o idea grande? Usa <b>＋ Nueva tarea</b> y elige «Que la planifique el Product Owner»: el squad opina y se crea el plan solo.</p>';
    // decisiones humanas: se ven siempre arriba, en la columna que sea
    const pend = (S.tasks || []).filter((t) => t.status === 'review' || (t.decision && t.decision.status === 'pending'));
    const decCard = (t) => `<div class="card task review" data-id="${esc(t.id)}"><div class="ttl">🙋 ${esc(t.title)}</div>
      <div class="meta">${t.key ? chip(whoOf(t.key)) : t.from ? `<span class="who">de ${esc(t.from)}</span>` : ''}</div>
      ${t.decision && t.decision.q ? `<div class="sum">❓ ${esc(t.decision.q)}</div>` : ''}${t.summary ? `<div class="sum">📝 ${esc(t.summary)}</div>` : ''}${t.actions ? `<div class="acts">🛠 ${esc(t.actions)}</div>` : ''}
      <div class="rv"><button class="ok" data-dec="accept" data-id="${esc(t.id)}">✔ Aceptar</button><button data-dec="return" data-id="${esc(t.id)}">↩ Devolver</button><button class="no" data-dec="reject" data-id="${esc(t.id)}">✖ Rechazar</button></div></div>`;
    const decHtml = pend.length ? `<div class="decs"><h4>🙋 Necesitan tu decisión <span>${pend.length}</span></h4><p class="mut small">Solo decisiones importantes. Lo demás termina solo en «Hecho».</p>${pend.map(decCard).join('')}</div>` : '';
    const cols = COLS.map(([id, name]) => {
      let list = (S.tasks || []).filter((t) => t.status === id && show(t)).sort(id === 'done' ? (p, q) => q.updatedAt - p.updatedAt : (p, q) => !!q.lost - !!p.lost || cmpOwner(p, q));
      const total = list.length; if (id === 'done') list = list.slice(0, 15);
      return `<div class="col" data-col="${id}"><h4>${name} <span>${total}</span></h4>${list.map((t) => { const cl = cloneOf(t), lost = t.lost && t.status === 'doing'; return `
        <div class="card task ${t.key ? '' : 'loose'} ${t.status === 'review' ? 'review' : ''}${cl ? ' clone' : ''}${lost ? ' lost' : ''}" draggable="true" data-id="${esc(t.id)}">
          <div class="ttl">${esc(t.title)}</div>${subInfo(t)}
          <div class="meta">${chip(whoOf(t.key))}${cl ? `<span class="badge clone-badge">⧉ La hace ${esc(cl.alias || cl.name)}</span>` : ''}${lost ? `<span class="badge lost-badge">⚠ ${t.unsure ? 'Revísala' : 'Sin aviso de fin'}</span>` : ''}${t.source === 'chat' ? '<span class="badge" title="Nació de un mensaje tuyo en el chat de Claude">💬 Chat</span>' : ''}${t.source === 'po' ? '<span class="badge po" title="Creada por el Product Owner">🎯 PO</span>' : t.source === 'claude' ? '<span class="badge" title="De la lista de tareas de Claude">🤖</span>' : ''}${t.followUp === 'continue' ? '<span class="badge" title="Sigue a una decisión que aceptaste">▶ Continúa</span>' : ''}${KIND_BADGE[t.kind] ? `<span class="badge" title="${KIND_BADGE[t.kind][1]}">${KIND_BADGE[t.kind][0]}</span>` : t.fix ? '<span class="badge" title="Corrección de un hallazgo de QA">🛠</span>' : ''}${t.needsDecision && t.status !== 'done' ? '<span class="badge dec" title="Al terminar, te pedirá tu decisión">🙋</span>' : ''}${t.routeNote ? `<span class="badge po" title="${esc(t.routeNote)}">🎯 Asignada por el PO</span>` : ''}${t.returnMode && t.status !== 'done' ? `<span class="badge" title="La devolviste: ${t.returnMode === 'redo' ? 'rehacer desde cero' : 'revisar y corregir'}">↩ Devuelta</span>` : ''}${t.outcome === 'rejected' ? '<span class="badge rej">✖ Rechazada</span>' : t.outcome === 'accepted' ? '<span class="badge acc">✔ Aceptada</span>' : ''}${sendState(t)}</div>
          ${lostHtml(t)}${askHtml(t)}
          ${t.status === 'done' && t.summary && !t.summary.startsWith(LOST_START) ? `<div class="sum">📝 ${esc(t.summary)}</div>${t.actions ? `<div class="acts">🛠 ${esc(t.actions)}</div>` : ''}` : t.note && !t.reply ? `<div class="note">↩ Ajuste pedido: ${esc(t.note)}</div>` : ''}${replyHtml(t)}
          ${t.status !== 'done' && t.source !== 'claude' ? `<div class="asg"><select data-asg="${esc(t.id)}" title="Asignar a…"><option value="">${t.key ? 'Quitar asignación' : '➜ Asignar a…'}</option>${agentOptions(t.key)}</select>${t.key ? '' : `<button data-toidea="${esc(t.id)}" title="Que el Product Owner la analice con el squad y la reparta">💡 Al PO</button>`}</div>` : ''}
          <button class="x" data-tdel="${esc(t.id)}" title="Borrar" aria-label="Borrar">×</button>
        </div>`; }).join('') || '<div class="mut small empty">—</div>'}</div>`;
    }).join('');
    const cur = document.activeElement, keepId = cur && cur.id && $('#taskBoard').contains(cur) ? cur.id : ''; // al repintar no se pierde el foco del interruptor
    const pc = !!(S.settings || {}).parallelCopies, cost = (S.parallel || {}).costNote || 'Trabajar con dos a la vez gasta más tokens.';
    const cxWarn = (S.settings || {}).codexIgnored ? '<p class="warn small">⚠ Están llegando avisos de Codex, pero «Tu IA» no lo incluye y se descartan. Entra a <b>Ajustes → Tu IA</b> y elige <b>Las dos</b> o <b>Codex</b>.</p>' : '';
    const cxNote = ['codex', 'both'].includes((S.settings || {}).provider) ? '<p class="mut small">Con Codex funciona igual que con Claude, salvo «Guía al compactar» (Codex no la admite) y las copias en paralelo (solo se sugieren). Los hooks deben estar aprobados en Codex con /hooks.</p>' : '';
    $('#taskBoard').innerHTML = `${cxWarn}${cxNote}${obsOnly() ? '<p class="warn small">Con ' + esc(obsName()) + ' Agent Office solo observa: las tareas quedan anotadas en el tablero y no se entregan. Las opciones de abajo sirven cuando conectas Claude Code.</p>' : ''}<div class="apbar"><label class="sw" title="Cuando Claude termine y haya tareas nuevas asignadas, seguirá trabajando solo con ellas"><input type="checkbox" id="apToggle" ${ap ? 'checked' : ''}><span class="knob"></span><span class="swn">🤖 Autopiloto</span><small class="mut">⚠ El autopiloto gasta más tokens. ${obsOnly() ? 'No funciona con ' + obsName() + '. Estado: ' + (ap ? 'activado' : 'apagado') + '.' : ap ? 'Estado: activado. Cuando Claude termina una respuesta, retoma solo las tareas nuevas. Si Claude está quieto, escríbele «sigue» una vez para arrancar.' : 'Estado: apagado. Las tareas llegan cuando escribes tu siguiente mensaje.'}</small></label><label class="sw" title="Manda menos texto a Claude: instrucciones más cortas, sin repetir lo que los agentes ya tienen en su archivo, y solo crea tarea con los mensajes que piden trabajo"><input type="checkbox" id="ecoToggle" ${(S.settings || {}).ecoMode !== false ? 'checked' : ''}><span class="knob"></span><span class="swn">💸 Modo ahorro</span><small class="mut">(instrucciones más cortas para gastar menos tokens) · ≈ ${((S.settings || {}).ctxTokensToday || 0).toLocaleString('es')} tokens de contexto enviados hoy</small></label><label class="sw" title="El Product Owner revisa las tareas nuevas: si no tienen dueño, o su dueño no existe, las manda al agente del puesto que corresponde"><input type="checkbox" id="arToggle" ${(S.settings || {}).autoRoute !== false ? 'checked' : ''}><span class="knob"></span><span class="swn">🎯 El PO asigna las tareas sin dueño</span><small class="mut">(a QA, desarrollo, documentación… según lo que dice la tarea)</small></label><label class="sw" title="Cuando Claude Code va a resumir la conversación (compactar), Agent Office le deja una nota corta de qué conservar"><input type="checkbox" id="chToggle" ${(S.settings || {}).compactHints !== false ? 'checked' : ''}><span class="knob"></span><span class="swn">🧠 Guía al compactar</span><small class="mut">(una nota corta: decisiones, plan, tareas abiertas y reglas)</small></label><label class="sw" title="Cada mensaje tuyo en el chat de Claude crea una tarea en el tablero"><input type="checkbox" id="ctToggle" ${(S.settings || {}).chatTasks !== false ? 'checked' : ''}><span class="knob"></span><span class="swn">💬 Una tarea por cada mensaje del chat</span><small class="mut">(no cuenta «sigue», «gracias» ni comandos)</small></label><label class="sw" title="Cuando una tarea y todas sus subtareas terminan, salen solas de «Hecho»"><input type="checkbox" id="acToggle" ${(S.settings || {}).autoCleanDone !== false ? 'checked' : ''}><span class="knob"></span><span class="swn">🧹 Limpiar «Hecho» solo</span><small class="mut">(sale cuando termina toda la cadena de la tarea)</small></label><label class="sw" title="Agent Office puede sugerirle a Claude que use dos agentes del mismo puesto a la vez"><input type="checkbox" id="pcToggle" ${pc ? 'checked' : ''}><span class="knob"></span><span class="swn">👥 Copias en paralelo</span><small class="mut">⚠ ${esc(cost)} Solo se le sugiere a Claude: Agent Office no lanza copias. Estado: ${pc ? 'activado' : 'apagado'}.</small></label></div>${parNotesHtml()}${ideaHtml}${decHtml}<div class="cols">${cols}</div>`;
    if (parFocus === 'board' && !$('#taskBoard [data-par-on]')) { parFocus = ''; $('#pcToggle').focus(); }
    else if (keepId && document.getElementById(keepId)) document.getElementById(keepId).focus();
  }
  $('#bFilter').onchange = (e) => { filterKey = e.target.value; renderTasks(true); };
  $('#bFind').oninput = (e) => { findText = e.target.value; renderTasks(true); };
  $('#clearDone').onclick = () => api('POST', '/api/tasks/clear');
  $('#clearAll').onclick = () => {
    openModal(`<h2>🧹 Limpiar todo el tablero</h2><p>Se quitan <b>todas</b> las tareas (por hacer, en curso y hechas) y el historial de tarjetas. Las ideas y los reportes no se tocan. Se guarda una copia para poder deshacerlo.</p><p class="msg" id="caMsg" role="alert"></p><div class="actions"><button type="button" class="primary" id="caGo">Sí, limpiar todo</button><button type="button" id="okClose">Cancelar</button></div>`, 'clearall');
    $('#okClose').onclick = closeModal;
    $('#caGo').onclick = async () => {
      const r = await api('POST', '/api/tasks/clear', { scope: 'all' });
      if (!r.ok) { $('#caMsg').textContent = failText('limpiar el tablero', r, 'comprueba que Agent Office siga encendido y vuelve a intentarlo.'); return; }
      openModal(`<h2>✅ Tablero limpio</h2><p>${r.removed ? 'Se quitaron ' + r.removed + ' elementos.' : 'Ya estaba vacío.'}</p><p class="msg" id="caMsg" role="alert"></p><div class="actions">${r.removed ? '<button type="button" id="caUndo">↩ Deshacer</button>' : ''}<button type="button" class="primary" id="okClose">Cerrar</button></div>`, 'clearall');
      $('#okClose').onclick = closeModal;
      if (r.removed) $('#caUndo').onclick = async () => { const u = await api('POST', '/api/tasks/restore'); if (u.ok) closeModal(); else $('#caMsg').textContent = u.error || 'No pude recuperarlo.'; };
    };
  };
  const tb = $('#taskBoard');
  tb.addEventListener('dragstart', (e) => { const c = e.target.closest('.card'); if (c) e.dataTransfer.setData('text/plain', c.dataset.id); });
  tb.addEventListener('dragover', (e) => { const c = e.target.closest('.col'); if (c) { e.preventDefault(); c.classList.add('over'); } });
  tb.addEventListener('dragleave', (e) => { const c = e.target.closest('.col'); if (c) c.classList.remove('over'); });
  tb.addEventListener('drop', (e) => {
    const c = e.target.closest('.col'); if (!c) return;
    e.preventDefault(); c.classList.remove('over');
    const id = e.dataTransfer.getData('text/plain');
    if (id) api('PATCH', '/api/tasks/' + encodeURIComponent(id), { status: c.dataset.col });
  });
  tb.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.asg) api('PATCH', '/api/tasks/' + encodeURIComponent(t.dataset.asg), t.value ? { agent: t.value } : { key: '' });
    if (t.id === 'apToggle') setAutopilot(t.checked);
    if (t.id === 'arToggle') api('PUT', '/api/settings', { autoRoute: t.checked });
    if (t.id === 'ecoToggle') api('PUT', '/api/settings', { ecoMode: t.checked });
    if (t.id === 'chToggle') api('PUT', '/api/settings', { compactHints: t.checked });
    if (t.id === 'ctToggle') api('PUT', '/api/settings', { chatTasks: t.checked });
    if (t.id === 'pcToggle') setParallel(t.checked);
    if (t.id === 'acToggle') api('PUT', '/api/settings', { autoCleanDone: t.checked });
  });
  tb.addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.alive) api('PATCH', '/api/tasks/' + encodeURIComponent(t.dataset.alive), { alive: true });
    else if (t.dataset && t.dataset.lost) { api('PATCH', '/api/tasks/' + encodeURIComponent(t.dataset.id), { status: t.dataset.lost }).then((r) => { if (r.ok) $('#btnNewTask').focus(); }); }
    else if (t.dataset && t.dataset.dec) openDecision(t.dataset.id, t.dataset.dec);
    else if (t.dataset && t.dataset.tdel) api('DELETE', '/api/tasks/' + encodeURIComponent(t.dataset.tdel));
    else if (t.dataset && t.dataset.toidea) toIdea(t.dataset.toidea);
    else if (t.dataset && t.dataset.release) api('PATCH', '/api/tasks/' + encodeURIComponent(t.dataset.release), { status: 'todo' });
    else if (t.closest('.idea')) openIdea(t.closest('.idea').dataset.idea);
    else if (t.closest('.who') && !t.closest('.who.none')) { /* reservado */ }
  });
  // ------------------------------------------------------------------ decisiones: Aceptar, Devolver y Rechazar usan la misma ventana
  const DEC_UI = {
    accept: { title: '✔ Aceptar', go: 'Aceptar', label: '¿Quieres responder o añadir algo?', ph: 'Ej.: Sí, usa la opción 2' },
    return: { title: '↩ Devolver', go: 'Devolver al agente', label: '¿Qué hay que corregir?', ph: 'Ej.: Falta probar sin permisos' },
    reject: { title: '✖ Rechazar', go: 'Rechazar', label: '¿Por qué se rechaza?', ph: 'Ej.: Fuera de alcance' },
  };
  // Cuándo llega la respuesta. Agent Office no controla a Claude: nunca se promete que llega si está quieto.
  function decWhen(act, task) {
    const st = S.settings || {};
    if (st.provider === 'none') return 'Agent Office no puede entregar tu respuesta a tu IA actual: la decisión solo queda anotada en el tablero.';
    const what = act === 'return' ? 'La devolución' : 'Lo que escribas';
    const tail = act === 'accept' ? ' Sin texto, solo queda aceptada.' : act === 'reject' ? ' Sin texto ni cambios que deshacer, solo queda rechazada.' : '';
    // quien preguntó no está registrado (una sesión): su respuesta solo la recoge una sesión de la misma carpeta
    const own = task.from || task.key;
    const where = own && !regOf(own) && !(act === 'reject' && (S.agents || []).some((a) => a.role === 'dev'))
      ? ` Si «${own}» es una sesión de Claude Code, solo le llega a una sesión abierta en esa misma carpeta.` : '';
    return (st.autopilot
      ? what + ' le llega a Claude al terminar Claude su respuesta (autopiloto activado). Si Claude está quieto, no le llega hasta que le escribas en el chat.'
      : what + ' le llega a Claude con tu siguiente mensaje en el chat (autopiloto apagado).') + where + tail;
  }
  function openDecision(id, act) {
    const ui = DEC_UI[act], task = (S.tasks || []).find((x) => x.id === id);
    if (!ui || !task) return;
    const q = (task.decision && task.decision.q) || task.decisionQ || task.lastQ || '';
    const extra = act === 'return'
      ? '<label>¿Cómo lo retoma?<select id="rvMode"><option value="fix">🔧 Revisar lo hecho y corregirlo</option><option value="redo">⏮ Volver al punto de partida y rehacerla desde cero</option></select></label><label>Si le falta contexto, que pregunte a…<select id="rvAsk"><option value="me">🙋 Yo (la persona)</option><option value="po">🎯 El Product Owner</option><option value="both">Ambos</option></select></label>'
      : act === 'reject' ? '<label class="chk"><input type="checkbox" id="rvRb" checked><span>⏪ Si ya se cambió algo, deshacerlo y que QA verifique que todo funcione <small class="mut">(evita quedarnos con una versión a medias)</small></span></label>' : '';
    openModal(`<h2>${ui.title}</h2><p class="mut">${esc(task.title)}</p>
      <div class="decq"><b>Pregunta del agente</b><p>${q ? esc(q) : '<span class="mut">No dejó una pregunta escrita.</span>'}</p></div>
      <div class="form">
        <div class="decfield"><label for="rvNote">${ui.label} <small class="mut">(opcional)</small></label><textarea id="rvNote" rows="3" maxlength="600" aria-describedby="rvCount rvWhen" placeholder="${ui.ph}"></textarea><small class="mut" id="rvCount">0 de 600 caracteres</small></div>
        ${extra}
      </div>
      <p class="mut small" id="rvWhen">🕒 ${esc(decWhen(act, task))}</p>
      <div class="msg" id="rvMsg" role="alert"></div>
      <div class="actions"><button type="button" class="primary" id="rvGo">${ui.go}</button><button type="button" id="okClose">Cancelar</button></div>`, 'decision');
    const note = $('#rvNote'), go = $('#rvGo');
    note.oninput = () => { $('#rvCount').textContent = note.value.length + ' de 600 caracteres'; };
    $('#okClose').onclick = closeModal;
    go.onclick = () => sendDecision(id, act, go);
  }
  async function sendDecision(id, act, go) {
    const body = { action: act, note: $('#rvNote').value };
    if (act === 'return') { body.mode = $('#rvMode').value; body.askWho = $('#rvAsk').value; }
    if (act === 'reject') body.rollback = $('#rvRb').checked;
    const msg = $('#rvMsg'); go.disabled = true; msg.textContent = '';
    // fetch directo (no `api`): aquí hace falta el código de respuesta para decir qué hacer
    const r = await fetch(`/api/tasks/${encodeURIComponent(id)}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : {};
    if (!go.isConnected) return; // la persona cerró la ventana mientras se enviaba: no tocar lo que haya abierto después
    if (r && r.ok) { closeModal(); $('#btnNewTask').focus(); return; } // la tarjeta que abrió la ventana desaparece: el foco va a un botón que sigue ahí
    const code = r ? r.status : 0, gone = code === 404 || code === 409;
    const fix = code === 409 ? 'cierra esta ventana; en el tablero ya se ve cómo quedó.'
      : code === 404 ? 'cierra esta ventana y revisa el tablero: la tarjeta ya no está.'
        : code === 400 ? 'acorta o corrige el texto y vuelve a pulsar el botón.'
          : 'comprueba que Agent Office siga encendido y vuelve a pulsar el botón; tu texto sigue aquí.';
    msg.textContent = failText('guardar tu decisión', data, fix);
    go.disabled = gone; // si la tarea ya no admite decisión, reintentar no sirve
    if (gone) $('#okClose').focus();
  }
  async function toIdea(taskId) {
    const r = await api('POST', '/api/ideas', { fromTask: taskId });
    if (r.ok) ideaSent(r.idea, r.hasPO);
  }
  function setAutopilot(on) {
    if (!on) { api('PUT', '/api/settings', { autopilot: false }); return; }
    renderTasks(true); // vuelve a mostrar apagado hasta que confirmes
    openModal(`<h2>🤖 Activar el autopiloto</h2>
      ${obsOnly() ? '<p class="warn">Con ' + esc(obsName()) + ' no funciona: solo sirve con Claude Code.</p>' : ''}
      <p>Cuando Claude termine una respuesta y haya <b>tareas nuevas asignadas</b> (por ti o por el Product Owner), <b>seguirá trabajando solo</b> con ellas, sin que tengas que escribir.</p>
      <ul><li>Solo lo hace <b>una vez por cada mensaje tuyo</b> (no entra en bucles).</li><li>Puede usar más de tu cupo de Claude, porque trabaja más tiempo.</li><li>Lo apagas cuando quieras desde este mismo interruptor.</li></ul>
      <div class="actions"><button id="apGo" class="primary">Activar</button><button id="okClose">Ahora no</button></div>`);
    $('#okClose').onclick = closeModal; $('#apGo').onclick = async () => { await api('PUT', '/api/settings', { autopilot: true }); closeModal(); };
  }

  // nueva tarea o idea
  function newTaskForm() {
    const hasPO = !!S.po;
    openModal(`<h2>＋ Nueva tarea</h2>
      <form id="ntForm" class="form">
        <label>¿Qué hay que hacer?<input type="text" name="title" maxlength="160" required placeholder="Ej.: Permitir pagar con QR" autocomplete="off"></label>
        <div class="kinds">
          <label class="kind"><input type="radio" name="mode" value="direct" checked><span><b>👤 La asigno yo</b><small>Eliges quién la hace (puede estar en espera).</small></span></label>
          <label class="kind"><input type="radio" name="mode" value="po"><span><b>🎯 Que la planifique el Product Owner</b><small>El PO consulta al squad (opinión, riesgos, mejoras), arma un plan y crea y reparte las tareas.</small></span></label>
        </div>
        <div id="ntDirect"><label>Asignar a<select name="agent">${agentOptions('', 'Sin asignar (la reparto después)')}</select></label>
          <label class="chk"><input type="checkbox" name="needsDecision"> 🙋 Requiere mi decisión al terminar <small class="mut">(solo para decisiones importantes; si no, termina sola en «Hecho»)</small></label></div>
        <div id="ntPo" hidden>
          <label>Más detalle <small class="mut">(opcional, ayuda al squad)</small><textarea name="text" rows="3" placeholder="Qué problema resuelve, para quién, restricciones…"></textarea></label>
          ${hasPO ? `<p class="mut small">Product Owner: <b>${esc(S.po.name)}</b></p>` : `<p class="warn">Aún no tienes un agente con el puesto <b>Product Owner</b>. <button type="button" id="mkPO">Crear Product Owner</button><br><small class="mut">Si prefieres, igual puedes enviar la idea: Claude hará ese papel.</small></p>`}
        </div>
        <div class="msg" id="ntMsg"></div>
        <div class="actions"><button type="submit" class="primary">Crear</button><button type="button" id="okClose">Cancelar</button></div>
      </form>`, 'newtask');
    const f = $('#ntForm');
    f.querySelectorAll('[name=mode]').forEach((r) => { r.onchange = () => { $('#ntDirect').hidden = f.mode.value !== 'direct'; $('#ntPo').hidden = f.mode.value !== 'po'; }; });
    $('#okClose').onclick = closeModal;
    if ($('#mkPO')) $('#mkPO').onclick = () => addAgentForm({ kind: 'sub', name: 'Product Owner', role: 'po', instructions: 'Recibes ideas y mejoras, consultas al squad (opinión, riesgos, mejoras y cómo lo resolverían), resumes un plan y repartes las tareas a quien corresponda.' });
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (f.mode.value === 'po') {
        const r = await api('POST', '/api/ideas', { title: f.title.value, text: f.text.value });
        return r.ok ? ideaSent(r.idea, r.hasPO) : ($('#ntMsg').textContent = failText('guardar la idea', r, 'revisa que el título no esté vacío y vuelve a enviar.'));
      }
      const r = await api('POST', '/api/tasks', { title: f.title.value, agent: f.agent.value, key: '', needsDecision: !!f.needsDecision.checked });
      if (r.ok) closeModal(); else $('#ntMsg').textContent = failText('crear la tarea', r, 'revisa que tenga título y un agente, y vuelve a intentarlo.');
    };
  }
  $('#btnNewTask').onclick = newTaskForm;

  function ideaSent(idea, hasPO) {
    openModal(`<h2>💡 Idea enviada al Product Owner</h2>
      <p>«<b>${esc(idea.title)}</b>» quedó en el tablero. ${obsOnly() ? '<b>' + esc(obsName()) + ' no la ' + obsV('recibe', 'reciben') + '.</b> Si conectas Claude Code, le llegará con tu siguiente mensaje.' : `Le llegará a Claude <b>cuando escribas tu siguiente mensaje</b> en Claude Code${S.settings && S.settings.autopilot ? ' (o al terminar su respuesta actual, porque el autopiloto está activado)' : ''}.`}</p>
      <p class="mut small" ${obsOnly() ? 'hidden' : ''}>Después: el squad opina → el Product Owner arma el plan → las tareas aparecen en el tablero ya asignadas${hasPO ? '' : ' (no hay PO registrado: Claude hará ese papel)'}.</p>
      <div class="actions"><button id="cpIdea" class="primary">📋 Copiar el pedido para pegarlo ya en Claude</button><button id="okClose">Listo</button></div>`);
    $('#okClose').onclick = closeModal;
    $('#cpIdea').onclick = async (e) => { const r = await api('GET', `/api/ideas/${encodeURIComponent(idea.id)}/prompt`); copyBtn(e.target, r.prompt || ''); };
  }
  function openIdea(id) {
    const i = (S.ideas || []).find((x) => x.id === id); if (!i) return;
    const tasks = (S.tasks || []).filter((t) => t.ideaId === i.id);
    const ST = { new: obsOnly() ? '🟡 Sin enviar: ' + obsName() + ' no ' + obsV('recibe', 'reciben') + ' ideas' : '🟡 Por enviar: llegará con tu próximo mensaje', analyzing: '🔵 El squad la está analizando', planned: '🟢 Plan listo', done: '✔ Cerrada' };
    openModal(`<h2>💡 ${esc(i.title)}</h2>
      <p class="mut">${ST[i.status]}</p>${i.text ? `<p>${esc(i.text)}</p>` : ''}
      <h3>Opiniones del squad</h3>${i.opinions.length ? i.opinions.map((o) => `<div class="op"><b>${esc(o.name)}</b>: ${esc(o.text)}</div>`).join('') : '<p class="mut small">Todavía nadie opinó. Aparecen aquí cuando cada subagente termina su consulta.</p>'}
      <h3>Plan y tareas</h3>${tasks.length ? '<ul>' + tasks.map((t) => `<li>${esc(t.title)} → ${chip(whoOf(t.key))}</li>`).join('') + '</ul>' : '<p class="mut small">Aún no hay plan. Cuando el Product Owner termine, sus tareas se crean solas.</p>'}
      <details class="paste"><summary>¿No se creó el plan solo? Pega aquí la respuesta de Claude</summary>
        <textarea id="planText" rows="5" placeholder="Pega el mensaje que incluye el bloque agent-office-plan"></textarea><div class="actions"><button id="planGo">Crear tareas del plan</button><span class="mut small" id="planMsg"></span></div></details>
      <div class="actions"><button id="cpIdea">📋 Copiar pedido para Claude</button><button id="reIdea">↻ Volver a enviar</button><button id="doneIdea" class="primary">✔ Cerrar idea</button><button id="delIdea">🗑 Borrar</button></div>`, 'idea', true);
    $('#cpIdea').onclick = async (e) => { const r = await api('GET', `/api/ideas/${encodeURIComponent(i.id)}/prompt`); copyBtn(e.target, r.prompt || ''); };
    $('#reIdea').onclick = async () => { await api('PATCH', `/api/ideas/${encodeURIComponent(i.id)}`, { status: 'new' }); closeModal(); };
    $('#doneIdea').onclick = async () => { await api('PATCH', `/api/ideas/${encodeURIComponent(i.id)}`, { status: 'done' }); closeModal(); };
    $('#delIdea').onclick = async () => { await api('DELETE', `/api/ideas/${encodeURIComponent(i.id)}`); closeModal(); };
    $('#planGo').onclick = async () => {
      const r = await api('POST', `/api/ideas/${encodeURIComponent(i.id)}/plan`, { text: $('#planText').value });
      if (r.ok) openIdea(i.id); else $('#planMsg').textContent = failText('guardar el plan', r, 'revisa el texto y vuelve a intentarlo.');
    };
  }
