'use strict';
// Agent Office — bloque «Tu IA» (Ajustes): elegir Claude Code, Codex o las dos, y conectar/quitar Codex.
// Qué hace: guarda settings.provider y llama a /api/codex/status|install|uninstall; pinta el estado en palabras simples.
// Qué NO hace: no cambia nada de lo que ya existe para Claude, no toca el servidor y no controla Codex.
// Todos sus nombres empiezan por «pv»/«PV_» porque los scripts clásicos comparten el ámbito global. Se carga antes de ui-extra.js.
  const PV_OPTS = [
    ['claude', 'Claude Code', 'Es lo que ya usas. Funciona completo.', ''],
    ['codex', 'Codex (ChatGPT)', 'Agent Office mostrará a tus agentes de Codex.', 'Experimental'],
    ['both', 'Las dos', 'Claude Code y Codex a la vez en la misma oficina.', 'Experimental'],
    ['none', 'Aún no tengo ninguna', 'Puedes mirar la oficina y conectar tu IA después.', ''],
  ];
  const PV_HONEST = [
    'No es un enlace de cuenta: Agent Office no entra a tu cuenta de ChatGPT.',
    'Solo ve lo que Codex le avisa por sus hooks.',
    'En Codex, escribe /hooks y confía en el hook de Agent Office.',
    'Con Codex funciona el tablero igual que con Claude, salvo la guía al compactar y las copias en paralelo (solo se sugieren).',
    'Después de conectar, reinicia Codex.',
  ];
  // La etiqueta de Codex dice lo que de verdad pasó en este equipo: solo «funciona» si ya llegó un mensaje suyo
  const pvCodexTag = () => { const at = (S.settings || {}).codexSeenAt; return at ? '✔ Funciona en este equipo · último mensaje: ' + new Date(at).toLocaleString('es') : 'Experimental · aún no llegó ningún mensaje de Codex'; };
  let pvInfo = null, pvIas = null, pvCMsg = '', pvNote = '', pvNoteBad = false, pvMsg = '', pvBusy = false, pvShown = '';
  const pvProvider = () => (S.settings && S.settings.provider) || 'claude';
  const pvYes = (ok) => (ok ? '<b class="pv-y">Sí</b>' : '<b class="pv-n">No</b>');
  const pvErr = (r) => {
    const t = r && r.error ? String(r.error) : '';
    if (/Qué hacer:/.test(t)) return t; // el servidor ya dio el consejo real (permisos…)
    return 'No se pudo completar. ' + (t && t.length < 200 ? t + ' ' : '') + 'Qué hacer: revisa que Agent Office esté abierto y los permisos de tu carpeta personal, y vuelve a pulsar el botón.';
  };
  function pvStatusHtml() {
    if (!pvInfo) return '<p class="mut small" role="status">Mirando el estado de Codex…</p>';
    if (pvInfo.error) return `<p class="warn small" role="status">${esc(pvErr(pvInfo))}</p>`;
    const d = pvInfo.detected || {}, h = pvInfo.hooks || {}, ag = pvInfo.agents || {};
    const notes = [...(h.warnings || []), ...(pvInfo.notes || [])];
    return `<ul class="pv-st" aria-label="Estado de Codex">
        <li>¿Encontré Codex en este equipo? ${pvYes(d.found)}${d.found ? '' : ' <span class="mut">No encontré Codex en este equipo; aun así puedes conectarlo.</span>'}</li>
        <li>¿Hooks instalados? ${pvYes(h.hooksInstalled)}${h.hooksInstalled && (h.missing || []).length ? ' <span class="warn">(faltan algunos)</span>' : ''}</li>
        <li>¿Agentes creados en Codex? ${pvYes((ag.exported || []).length > 0)} <span class="mut">${(ag.exported || []).length} de ${ag.total || 0}</span></li>
        <li>¿Codex ya me avisó de algo? ${pvYes(pvInfo.eventsSeen)}${pvInfo.eventsSeen ? '' : ' <span class="mut">Aprueba los hooks con /hooks, recarga VS Code y envía un mensaje en un chat nuevo de Codex.</span>'}</li>
      </ul>
      ${h.hooksDisabledInConfig ? '<p class="warn small">Tus hooks de Codex están apagados en su configuración. Enciéndelos para que Agent Office vea algo.</p>' : ''}
      ${notes.length ? `<ul class="small pv-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
  }
  function pvClaudeHtml() {
    const x = pvIas && pvIas.claude, pl = cnPlan(x, 'claude');
    // sin «Quitar»: el servidor no tiene ruta para desconectar Claude Code; conectada = solo el estado
    return `<div class="pv-panel" id="pvPanelC"><b>Tu IA: Claude Code</b>
      <p class="small" id="pvStC" tabindex="-1">Estado: ${cnState(x, 'claude', x && x.settingsFile)}</p>
      ${pl.conn || pl.retry ? `<div class="row">${pl.conn ? `<button class="primary" id="pvConnC" ${pvBusy ? 'aria-disabled="true"' : ''}>${esc(pl.conn)}</button>` : ''}${pl.retry ? `<button id="pvRetryC" ${pvBusy ? 'aria-disabled="true"' : ''}>${esc(pl.retryLabel)}</button>` : ''}</div>` : ''}
      <p id="pvCMsg" class="small ${/^✘/.test(pvCMsg) ? 'warn' : 'ok'}" role="status" aria-live="polite">${esc(pvCMsg)}</p></div>`;
  }
  function pvRender() {
    const box = $('#providerBox'); if (!box) return;
    const cur = pvProvider(), wantCodex = cur === 'codex' || cur === 'both', wantClaude = cur === 'claude' || cur === 'both';
    const cx = cnPlan(pvIas && pvIas.codex, 'codex');
    const sig = JSON.stringify([gmOn(), cplOn(), (S.settings || {}).codexSeenAt, cur, pvInfo, pvIas, pvMsg, pvCMsg, pvNote, pvBusy]);
    if (sig === pvShown) return;
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'text') return;
    const focusId = box.contains(document.activeElement) ? document.activeElement.id : '';
    const keepAg = $('#pvAgents') ? $('#pvAgents').checked : true;
    pvShown = sig;
    box.innerHTML = `<fieldset class="pv-fs"><legend><b>🤖 ¿Qué IA usas?</b></legend>
      ${PV_OPTS.map(([v, n0, h0, tag]) => [v, v === 'none' && obsList().length ? 'Ni Claude Code ni Codex' : n0, v === 'none' && obsList().length ? 'Agent Office solo observará a ' + obsName() + ' (marcado abajo).' : h0, tag]).map(([v, name, help, tag0]) => [v, name, help, v === 'codex' || v === 'both' ? pvCodexTag() : tag0]).map(([v, name, help, tag]) => `<label class="pv-opt ${cur === v ? 'on' : ''}"><input type="radio" name="pvProv" value="${v}" id="pvR-${v}" ${cur === v ? 'checked' : ''}>
        <span><b>${name}</b>${v === 'claude' ? ' <span class="pv-tag ok">por defecto</span>' : ''}${tag ? ` <span class="pv-tag exp">${tag}</span>` : ''}<small>${help}</small></span></label>`).join('')}
    </fieldset>
    <p id="pvNote" class="small ${pvNoteBad ? 'warn' : 'ok'}" role="status" aria-live="polite">${esc(pvNote)}</p>
    ${cur === 'none' && !obsList().length ? '<p class="mut small">Sin una IA conectada no verás a nadie trabajar todavía. Elige Claude Code o Codex cuando quieras.</p>' : ''}
    ${wantClaude ? pvClaudeHtml() : ''}
    ${wantCodex ? `<div class="pv-panel" id="pvPanel"><b>Tu IA: Codex</b>
      <p class="small" id="pvStX" tabindex="-1">Estado: ${cnState(pvIas && pvIas.codex, 'codex', pvIas && pvIas.codex && pvIas.codex.hooksFile)}</p>
      ${pvStatusHtml()}
      ${cx.conn ? `<label class="small pv-chk"><input type="checkbox" id="pvAgents" ${keepAg ? 'checked' : ''}> Crear también mis agentes en Codex</label>` : ''}
      ${cx.conn || cx.retry || cx.remove ? `<div class="row">${cx.conn ? `<button class="primary" id="pvInstall" ${pvBusy ? 'aria-disabled="true"' : ''}>${cx.conn === 'Conectar Codex' ? 'Conectar Codex' : esc(cx.conn)}</button>` : ''}${cx.retry ? `<button id="pvRetryX" ${pvBusy ? 'aria-disabled="true"' : ''}>${esc(cx.retryLabel)}</button>` : ''}${cx.remove ? `<button id="pvRemove" ${pvBusy ? 'aria-disabled="true"' : ''}>Quitar de Codex</button>` : ''}</div>` : ''}
      <p id="pvMsg" class="small ${/^✘/.test(pvMsg) ? 'warn' : 'ok'}" role="status" aria-live="polite">${esc(pvMsg)}</p>
      <ul class="small mut pv-honest">${PV_HONEST.map((t) => `<li>${t}</li>`).join('')}</ul></div>` : ''}`;
    // si el botón con foco desapareció (p. ej. «Conectar» tras conectar), el foco pasa al estado de su panel: nunca queda en <body>
    if (focusId) { const el = document.getElementById(focusId) || document.getElementById(/C$/.test(focusId) ? 'pvStC' : 'pvStX'); if (el && el.offsetParent) el.focus(); }
  }
  async function pvLoad() {
    const n = cnTick('pv');
    try { const r = await api('GET', '/api/provider/status'); pvIas = r && r.ias ? r.ias : { claude: { error: '' }, codex: { error: '' } }; } catch (e) { pvIas = { claude: { error: '' }, codex: { error: '' } }; }
    if (!cnFresh('pv', n)) return;
    if (pvProvider() === 'claude' || pvProvider() === 'none') { pvRender(); return; }
    let info; try { info = await api('GET', '/api/codex/status'); } catch (e) { info = { error: 'No pude leer el estado.' }; }
    if (!cnFresh('pv', n)) return;
    pvInfo = info;
    if (pvInfo && pvInfo.ok === false) pvInfo = { error: pvInfo.error || 'No pude leer el estado.' };
    pvRender();
  }
  async function pvSetProvider(v) {
    pvMsg = ''; pvShown = ''; // al cambiar de opción se limpia el resultado anterior
    const r = await api('PUT', '/api/settings', { provider: v });
    pvNote = ''; pvNoteBad = false;
    if (r && r.error) { pvMsg = '✘ ' + pvErr(r); pvShown = ''; }
    else {
      S.settings = Object.assign({}, S.settings, { provider: v }); pvMsg = '';
      if (r && (r.exportOk === false || r.exportError)) { pvNote = 'Elegiste tu IA (quedó guardado), pero ' + (r.exportError || r.exportNotice || 'no se pudieron crear los archivos de tus agentes. Puedes reintentar con «Crear todos en mi IA» en Agentes.'); pvNoteBad = true; }
      else if (r && r.exportNotice) pvNote = r.exportNotice;
    }
    pvRender(); pvLoad();
  }
  async function pvConnClaude() {
    pvBusy = true; pvCMsg = 'Conectando…'; pvRender();
    let r; try { r = await api('POST', '/api/provider/connect', { provider: 'claude' }); } catch (e) { r = { error: '' }; }
    pvBusy = false;
    if (r && r.ok) pvCMsg = (r.summary || 'Listo, conecté Claude Code.') + ' Reinicia Claude Code (o escribe /clear) para que lo vea.';
    else pvCMsg = '✘ ' + (r && r.summary ? r.summary : pvErr(r));
    pvRender(); pvLoad();
  }
  async function pvAct(kind) {
    pvBusy = true; pvMsg = kind === 'install' ? 'Conectando…' : 'Quitando…'; pvRender();
    const withAg = !!($('#pvAgents') && $('#pvAgents').checked);
    let r; try { r = await api('POST', '/api/codex/' + kind, withAg ? { agents: true } : {}); } catch (e) { r = { error: '' }; }
    pvBusy = false;
    if (r && r.ok) pvMsg = kind === 'install' ? 'Listo. Ahora reinicia Codex, escribe /hooks y confía en el hook de Agent Office.' : 'Listo. Agent Office ya no está conectado a Codex.';
    else pvMsg = '✘ ' + pvErr(r);
    pvRender(); pvLoad();
  }
  document.addEventListener('change', (e) => { const t = e.target; if (t && t.name === 'pvProv') pvSetProvider(t.value); });
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('button');
    if (!t) return;
    if (t.getAttribute('aria-disabled') === 'true') return;
    if (t.id === 'pvInstall') pvAct('install');
    else if (t.id === 'pvConnC') pvConnClaude();
    else if (t.id === 'pvRetryC' || t.id === 'pvRetryX') pvLoad();
    else if (t.id === 'pvRemove') pvAct('uninstall');
    else if (t.dataset && t.dataset.tab === 'config') pvLoad();
  });
  cnWatch(() => { const tc = $('#tab-config'); if (!pvBusy && tc && !tc.hidden) pvLoad(); });
  let pvLastProv = null;
  function pvOnState() { const c = pvProvider(); if (c !== pvLastProv) { pvLastProv = c; pvLoad(); } pvRender(); }
