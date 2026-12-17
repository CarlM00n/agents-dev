'use strict';
// Agent Office — reuniones: agenda, reunión en vivo, historial, short10/shortDone. NO toca tablero ni reportes.
  // ------------------------------------------------------------------ reuniones
  const MT = {
    daily: ['🌅', 'Daily', '¿Qué hizo cada uno y qué lo bloquea?'],
    planning: ['🗓️', 'Planificación', 'Repartir el trabajo que viene'],
    review: ['🔍', 'Revisión', 'Ver lo que se terminó y corregir'],
    retro: ['🔁', 'Retrospectiva', 'Qué salió bien y qué mejorar'],
  };
  const DAYS = [[1, 'L'], [2, 'M'], [3, 'X'], [4, 'J'], [5, 'V'], [6, 'S'], [0, 'D']];
  const M = { active: null, rows: [], history: [], built: false, schedDirty: false, notesTimer: 0 };
  const tab = $('#tab-meetings');

  function buildMeetings() {
    tab.innerHTML = `<div id="mtDue"></div>
      <details class="mtinfo" open><summary>ℹ️ ¿Cómo funcionan las reuniones?</summary>
        <p>Tú diriges la reunión, pero <b>los agentes escriben su propio reporte</b> (qué hicieron, qué sigue, qué los frena). Agent Office lo junta con lo que realmente hicieron:</p>
        <ol><li><b>Empieza</b> la reunión y pulsa <b>🗣 Pedir reporte a los agentes</b>.</li>
        <li>${obsOnly() ? 'Con solo ' + esc(obsName()) + ' los agentes no reciben el pedido, porque Agent Office solo lo observa. Con Claude Code, responden' : 'Los agentes responden'} la próxima vez que Claude te conteste (con el 🤖 Autopiloto, solos al terminar). Se ve en la columna <b>💬 Reporte del agente</b>, junto a la tabla de lo que realmente hicieron.</li>
        <li>Tú escribes tu <b>resumen / bitácora de decisiones</b> y los <b>acuerdos</b>. Cada acuerdo con un agente elegido se convierte en <b>tarea</b>.</li>
        <li><b>Cierra</b>: queda el acta y, si lo dejas marcado, el resumen les llega a los agentes con su siguiente mensaje.</li></ol>
        <p class="mut small">${obsOnly() ? esc(obsName()) + ' no ' + obsV('recibe', 'reciben') + ' mensajes de Agent Office: la reunión solo muestra lo que se observó.' : 'Claude solo responde cuando le escribes: por eso el reporte llega con tu siguiente mensaje, no al instante.'}</p></details>
      <div id="mtHome">
        <h3>Empezar una reunión ahora</h3>
        <div class="mtstart">${Object.entries(MT).map(([k, [ic, n, d]]) => `<button data-start="${k}"><span class="mi">${ic}</span><b>${n}</b><small>${d}</small></button>`).join('')}</div>
        <h3>Programar reuniones <small class="mut">(se activan con el interruptor)</small></h3>
        <div id="mtSched"></div>
        <div class="row"><select id="mtAddType">${Object.entries(MT).map(([k, [, n]]) => `<option value="${k}">${n}</option>`).join('')}</select><button id="mtAdd">＋ Programar otra</button></div>
        <p class="mut small">A la hora, te avisa con una notificación en VS Code y un aviso aquí. Funciona mientras VS Code (o el servidor de Agent Office) esté abierto. Las reuniones no obligan a ${obsOnly() ? 'tu IA' : 'Claude'} a nada: arman el informe de lo que pasó y tú decides los acuerdos.</p>
        <h3>Reuniones anteriores</h3><div id="mtHist"></div>
        <details class="quick"><summary>📄 Resumen rápido del día (para copiar)</summary>
          <div class="row">Últimas <select id="sHours"><option>4</option><option selected>8</option><option>24</option><option>72</option></select> horas <button id="sGo">Generar</button> <button id="sCopy">Copiar</button></div>
          <pre id="sOut" class="out">Pulsa «Generar» para ver el resumen.</pre></details>
      </div>
      <div id="mtLive" hidden></div>`;
    $('#sGo').onclick = loadStandup;
    $('#sCopy').onclick = async (e) => copyBtn(e.target, $('#sOut').textContent);
    $('#mtAdd').onclick = () => { const t = $('#mtAddType').value; saveSchedule([...S.meetings.schedule, { id: 'm' + Date.now().toString(36), type: t, name: MT[t][1], days: [1, 2, 3, 4, 5], time: '09:30', enabled: true }]); };
    tab.addEventListener('click', onMeetingsClick);
    tab.addEventListener('change', onMeetingsChange);
    M.built = true;
  }
  async function saveSchedule(list) {
    const r = await api('PUT', '/api/meetings/schedule', { schedule: list });
    if (r.ok) { const s = await api('GET', '/api/meetings'); S.meetings.schedule = s.schedule; renderSchedule(); }
  }
  function renderSchedule() {
    const box = $('#mtSched'); if (!box) return;
    box.innerHTML = (S.meetings.schedule || []).map((m) => `
      <div class="sched ${m.enabled ? 'on' : ''}" data-sid="${esc(m.id)}">
        <label class="sw"><input type="checkbox" data-f="enabled" ${m.enabled ? 'checked' : ''}><span class="knob"></span></label>
        <b>${(MT[m.type] || [''])[0]} ${esc(m.name)}</b>
        <span class="days">${DAYS.map(([d, l]) => `<button type="button" class="day ${m.days.includes(d) ? 'on' : ''}" data-day="${d}">${l}</button>`).join('')}</span>
        <input type="time" data-f="time" value="${esc(m.time)}">
        <button class="x" data-sdel="1" title="Quitar" aria-label="Quitar">×</button>
      </div>`).join('') || '<p class="mut small">No hay reuniones programadas.</p>';
  }
  function schedFromDom(sid, mut) {
    return S.meetings.schedule.map((m) => (m.id === sid ? mut({ ...m, days: [...m.days] }) : m));
  }
  function onMeetingsChange(e) {
    const row = e.target.closest('.sched'); if (!row) return;
    const f = e.target.dataset.f;
    if (f === 'enabled') saveSchedule(schedFromDom(row.dataset.sid, (m) => ({ ...m, enabled: e.target.checked })));
    if (f === 'time' && e.target.value) saveSchedule(schedFromDom(row.dataset.sid, (m) => ({ ...m, time: e.target.value })));
  }
  function onMeetingsClick(e) {
    const t = e.target;
    if (t.closest('[data-start]')) return startMeeting(t.closest('[data-start]').dataset.start);
    if (t.dataset.day !== undefined && t.closest('.sched')) {
      const d = Number(t.dataset.day);
      return saveSchedule(schedFromDom(t.closest('.sched').dataset.sid, (m) => ({ ...m, days: m.days.includes(d) ? m.days.filter((x) => x !== d) : [...m.days, d] })));
    }
    if (t.dataset.sdel) return saveSchedule(S.meetings.schedule.filter((m) => m.id !== t.closest('.sched').dataset.sid));
    if (t.dataset.dueStart) return startMeeting(t.dataset.dueType, t.dataset.dueStart);
    if (t.dataset.dueNo) return api('POST', '/api/meetings/dismiss', { id: t.dataset.dueNo });
    if (t.closest('[data-hist]')) return openHistory(t.closest('[data-hist]').dataset.hist);
  }
  async function startMeeting(type, dueId) {
    const r = await api('POST', '/api/meetings/start', { type, dueId });
    if (!r.ok) return;
    M.active = r.active; M.rows = r.rows; renderLive();
  }
  function renderDue() {
    const due = (S.meetings && S.meetings.due) || [], box = $('#mtDue');
    $('#mtBadge').hidden = !due.length;
    if (!box) return;
    box.innerHTML = due.map((d) => `<div class="due">🔔 <b>Es hora de: ${esc(d.name)}</b><button class="primary" data-due-start="${esc(d.id)}" data-due-type="${esc(d.type)}">Iniciar</button><button data-due-no="${esc(d.id)}">Ahora no</button></div>`).join('');
  }
  async function renderHistory() {
    const r = await api('GET', '/api/meetings');
    M.history = r.history || [];
    if (r.active && !M.active) { M.active = r.active; const a = await api('GET', '/api/meetings/active'); M.rows = a.rows || []; }
    const box = $('#mtHist'); if (!box) return;
    box.innerHTML = M.history.slice().reverse().slice(0, 12).map((h) => `<div class="hist" data-hist="${esc(h.id)}"><b>${esc(h.name)}</b><span class="mut">${new Date(h.closedAt || h.startedAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}</span><small>${h.agreements.length} acuerdos</small></div>`).join('') || '<p class="mut small">Todavía no hay reuniones guardadas.</p>';
  }
  async function openHistory(id) {
    const h = await api('GET', `/api/meetings/history/${encodeURIComponent(id)}`);
    openModal(`<h2>${esc(h.name)} <small class="mut">${new Date(h.startedAt).toLocaleString('es')}</small></h2><pre class="out acta">${esc(h.md || '')}</pre><div class="actions"><button id="cpActa" class="primary">📋 Copiar acta</button><button id="delActa">🗑 Borrar</button><button id="okClose">Cerrar</button></div>`, 'acta', true);
    $('#okClose').onclick = closeModal; $('#cpActa').onclick = (e) => copyBtn(e.target, h.md || '');
    $('#delActa').onclick = async () => { await api('DELETE', `/api/meetings/history/${encodeURIComponent(id)}`); closeModal(); renderHistory(); };
  }

  // Resumen corto para la tabla de reuniones (el .md de la reunión queda completo)
  function short10(text) {
    const w = String(text == null ? '' : text).trim().split(/\s+/).filter(Boolean);
    const out = w.slice(0, 10).map((x) => (x.length > 30 ? x.slice(0, 30) + '…' : x)).join(' ');
    return w.length > 10 && !out.endsWith('…') ? out + '…' : out;
  }
  function shortDone(items) {
    const l = (items || []).filter(Boolean);
    if (!l.length) return { text: '', more: 0, full: '' };
    return { text: short10(l[0]), more: l.length - 1, full: l.join('\n') };
  }

  // reunión en curso
  function rowsTable() {
    const type = M.active ? M.active.type : 'daily';
    if (!M.rows.length) return '<p class="mut">Nadie ha trabajado en este periodo. Crea agentes con <b>＋ Agente o subagente</b> y asígnales tareas.</p>';
    const li = (l) => (l.length ? '<ul>' + l.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '<span class="mut">—</span>');
    const doneCell = (l) => { const d = shortDone(l); return d.text ? `<ul><li title="${esc(d.full)}">${esc(d.text)}${d.more ? ` <small class="mut">+${d.more} más</small>` : ''}</li></ul>` : '<span class="mut">—</span>'; };
    return `<div class="mtwrap"><table class="mttbl"><thead><tr><th>Agente</th><th>Puesto</th><th>✅ Hecho</th><th>▶ En curso</th><th>⏳ Por hacer</th><th>⚠ Bloqueo</th><th>💬 Reporte del agente</th></tr></thead><tbody>${M.rows.map((r) => `
      <tr style="--tc:${esc(teamColor(r.team))}"><td data-l="Agente" class="ag"><b>${r.kind === 'sub' ? '🧩' : '🧑‍💼'} ${visByKey(r.name, r.kind)}</b><small>${r.actions} acciones${r.live ? ' · activo' : ''}</small></td>
      <td data-l="Puesto">${esc(roleLabel(r.role) || '—')}</td>
      <td data-l="Hecho">${doneCell(r.done)}${type === 'review' && r.results.length ? r.results.map((x) => `<div class="res">📝 ${esc(x)}</div>`).join('') : ''}${r.files.length && type !== 'planning' ? `<div class="res">✏️ ${r.files.map(esc).join(', ')}</div>` : ''}</td>
      <td data-l="En curso">${li(r.doing)}</td><td data-l="Por hacer">${li(r.todo)}</td>
      <td data-l="Bloqueo">${r.blocked ? `<span class="warn">${esc(r.detail || 'Te necesita')}</span>` : r.waits ? `<small class="mut">te esperó ${r.waits}×</small>` : '<span class="mut">—</span>'}</td>
      <td data-l="Reporte">${r.report ? `<div class="rep"><b>✅</b> <span title="${esc(r.report.done || '')}">${esc(short10(r.report.done) || '—')}</span><br><b>▶</b> <span title="${esc(r.report.next || '')}">${esc(short10(r.report.next) || '—')}</span><br><b>⚠</b> <span title="${esc(r.report.blockers || '')}">${esc(short10(r.report.blockers) || '—')}</span></div>` : `<span class="mut small">${M.active && M.active.askedAt ? '⏳ esperando su reporte' : '—'}</span>`}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const askState = () => {
    const a = M.active; if (!a) return '';
    const got = Object.keys(a.reports || {}).length;
    return obsOnly() ? 'Con solo ' + esc(obsName()) + ' el pedido no llega: Agent Office solo lo observa.' : a.askedAt ? `Pedido a ${(a.askedTo || []).length} agente(s) · <b>${got}</b> reporte(s) recibido(s). Les llega con tu siguiente mensaje en Claude Code (o solos, al terminar, si activas el 🤖 Autopiloto).` : 'Aún no se ha pedido. Los reportes los escriben los propios agentes.';
  };
  function renderLive() {
    $('#mtHome').hidden = !!M.active; const box = $('#mtLive'); box.hidden = !M.active;
    if (!M.active) return;
    const a = M.active, [ic] = MT[a.type] || ['📅'];
    box.innerHTML = `
      <div class="mthead"><h3>${ic} ${esc(a.name)} <small class="mut">en curso</small></h3>
        <label class="mut small">Periodo <select id="mtSince"><option value="">Desde la última reunión</option><option value="8">Últimas 8 h</option><option value="24">Últimas 24 h</option><option value="72">Últimos 3 días</option><option value="168">Últimos 7 días</option></select></label>
        <button id="mtCancel" title="Descarta esta reunión sin guardarla">Cancelar</button></div>
      <div class="mtask"><button id="mtAsk" class="primary" title="Cada agente escribe qué hizo, qué sigue y qué lo frena">🗣 Pedir reporte a los agentes</button><small id="mtAskState" class="mut">${askState()}</small></div>
      <div id="mtTable">${rowsTable()}</div>
      <h3>📝 Tu resumen / bitácora de decisiones <small class="mut">(léelo todo y escribe qué se decide)</small></h3><textarea id="mtNotes" rows="5" placeholder="Ej.: Se prioriza el login. QA repite la prueba de pagos. Dev corrige el botón antes del viernes.">${esc(a.notes || '')}</textarea>
      <h3>✔ Acuerdos <small class="mut">(si eliges a alguien, se crea su tarea)</small></h3>
      <div id="mtAgs">${agreementsHtml()}</div>
      <form id="mtAgForm" class="row"><input id="mtAgText" type="text" placeholder="Ej.: Corregir la prueba del login" maxlength="160" autocomplete="off"><select id="mtAgWho">${agentOptions('', 'Sin asignar')}</select><button class="primary">Añadir</button></form>
      <label class="chk"><input type="checkbox" id="mtShare" checked> 📣 Compartir este resumen con los agentes <small class="mut">(se lo entregamos una vez, con su siguiente mensaje)</small></label>
      <div class="actions"><button id="mtClose" class="primary">✔ Cerrar y guardar reunión</button></div>`;
    $('#mtAsk').onclick = async () => { const r = await api('POST', '/api/meetings/active/ask'); if (r.ok) { M.active = { ...M.active, ...r.active }; $('#mtAskState').innerHTML = askState(); $('#mtTable').innerHTML = rowsTable(); } };
    $('#mtSince').onchange = async (e) => {
      const r = await api('PATCH', '/api/meetings/active', e.target.value ? { sinceHours: Number(e.target.value) } : { sinceHours: 24 });
      if (r.ok) { M.rows = r.rows; $('#mtTable').innerHTML = rowsTable(); }
    };
    $('#mtNotes').oninput = (e) => { clearTimeout(M.notesTimer); const v = e.target.value; M.notesTimer = setTimeout(() => api('PATCH', '/api/meetings/active', { notes: v }), 500); };
    $('#mtCancel').onclick = async () => { await api('POST', '/api/meetings/cancel'); M.active = null; renderLive(); renderHistory(); };
    $('#mtAgForm').onsubmit = async (e) => {
      e.preventDefault();
      const text = $('#mtAgText').value.trim(); if (!text) return;
      const r = await api('POST', '/api/meetings/active/agreements', { text, agent: $('#mtAgWho').value });
      if (r.ok) { M.active.agreements.push(r.agreement); $('#mtAgText').value = ''; $('#mtAgs').innerHTML = agreementsHtml(); }
    };
    $('#mtAgs').onclick = async (e) => {
      const id = e.target.dataset && e.target.dataset.agdel; if (!id) return;
      await api('DELETE', `/api/meetings/active/agreements/${encodeURIComponent(id)}`);
      M.active.agreements = M.active.agreements.filter((x) => x.id !== id); $('#mtAgs').innerHTML = agreementsHtml();
    };
    $('#mtClose').onclick = async () => {
      clearTimeout(M.notesTimer); await api('PATCH', '/api/meetings/active', { notes: $('#mtNotes').value });
      const r = await api('POST', '/api/meetings/close', { share: $('#mtShare').checked });
      if (!r.ok) return;
      M.active = null; renderLive(); renderHistory();
      openModal(`<h2>✅ Reunión guardada</h2><pre class="out acta">${esc(r.md)}</pre><div class="actions"><button id="cpActa" class="primary">📋 Copiar acta</button><button id="okClose">Cerrar</button></div>`, 'acta', true);
      $('#okClose').onclick = closeModal; $('#cpActa').onclick = (e2) => copyBtn(e2.target, r.md);
    };
  }
  const agreementsHtml = () => (M.active && M.active.agreements.length ? M.active.agreements.map((g) => `<div class="ag"><span>☐ ${esc(g.text)}</span>${g.key ? chip(whoOf(g.key)) : '<span class="who none">Sin asignar</span>'}<button class="x" data-agdel="${esc(g.id)}" title="Quitar acuerdo" aria-label="Quitar acuerdo">×</button></div>`).join('') : '<p class="mut small">Aún no hay acuerdos.</p>');

  async function openMeetings() {
    if (!M.built) buildMeetings();
    renderSchedule(); renderDue(); await renderHistory(); renderLive();
    if (M.active) { const a = await api('GET', '/api/meetings/active'); if (a.rows) { if (a.active) M.active = { ...M.active, ...a.active }; M.rows = a.rows; $('#mtTable').innerHTML = rowsTable(); const s = $('#mtAskState'); if (s) s.innerHTML = askState(); } }
  }
