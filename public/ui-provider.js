'use strict';
// Agent Office — bloque «Tu IA» (Ajustes): elegir Claude Code, Codex o las dos, y conectar/quitar Codex.
// Qué hace: guarda settings.provider y llama a /api/codex/status|install|uninstall; pinta el estado en palabras simples.
// Qué NO hace: no cambia nada de lo que ya existe para Claude, no toca el servidor y no controla Codex (solo observa).
// Todos sus nombres empiezan por «pv»/«PV_» porque los scripts clásicos comparten el ámbito global. Se carga antes de ui-extra.js.
  const PV_OPTS = [
    ['claude', 'Claude Code', 'Es lo que ya usas. Funciona completo.', ''],
    ['codex', 'Codex (ChatGPT)', 'Agent Office mostrará a tus agentes de Codex.', 'Experimental · sin probar con un Codex real'],
    ['both', 'Las dos', 'Claude Code y Codex a la vez en la misma oficina.', 'Codex es experimental'],
    ['none', 'Aún no tengo ninguna', 'Puedes mirar la oficina y conectar tu IA después.', ''],
  ];
  const PV_HONEST = [
    'No es un enlace de cuenta: Agent Office no entra a tu cuenta de ChatGPT.',
    'Solo ve lo que Codex le avisa por sus hooks.',
    'En Codex, escribe /hooks y confía en el hook de Agent Office.',
    'En Codex Agent Office solo observa: no le manda contexto ni comandos.',
    'Después de conectar, reinicia Codex.',
  ];
  let pvInfo = null, pvIas = null, pvCMsg = '', pvNote = '', pvNoteBad = false, pvMsg = '', pvBusy = false, pvShown = '';
  const pvProvider = () => (S.settings && S.settings.provider) || 'claude';
  const pvYes = (ok) => (ok ? '<b class="pv-y">Sí</b>' : '<b class="pv-n">No</b>');
  const pvErr = (r) => {
    const t = r && r.error ? String(r.error) : '';
    return 'No se pudo completar. ' + (t && t.length < 200 ? t : 'Revisa que Agent Office esté abierto e inténtalo otra vez.');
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
        <li>¿Codex ya me avisó de algo? ${pvYes(pvInfo.eventsSeen)}</li>
      </ul>
      ${h.hooksDisabledInConfig ? '<p class="warn small">Tus hooks de Codex están apagados en su configuración. Enciéndelos para que Agent Office vea algo.</p>' : ''}
      ${notes.length ? `<ul class="small pv-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
  }
  function pvClaudeHtml() {
    const x = pvIas && pvIas.claude;
    const st = !x ? '<span class="mut">Mirando…</span>' : `<b class="${x.state === 'connected' ? 'ok' : 'warn'}">${x.state === 'connected' ? '✔ ' : '⚠ '}${esc(x.label || '')}</b>${x.state === 'not-found' ? ' <span class="mut">No la encuentro en este equipo; puedes conectarla igual.</span>' : ''}`;
    return `<div class="pv-panel" id="pvPanelC"><b>Tu IA: Claude Code</b>
      <p class="small">Estado: ${st}</p>
      <div class="row"><button class="primary" id="pvConnC" ${pvBusy ? 'disabled' : ''}>Conectar Claude Code</button></div>
      <p id="pvCMsg" class="small ${/^✘/.test(pvCMsg) ? 'warn' : 'ok'}" role="status" aria-live="polite">${esc(pvCMsg)}</p></div>`;
  }
  function pvRender() {
    const box = $('#providerBox'); if (!box) return;
    const cur = pvProvider(), wantCodex = cur === 'codex' || cur === 'both', wantClaude = cur === 'claude' || cur === 'both';
    const sig = JSON.stringify([gmOn(), cplOn(), cur, pvInfo, pvIas, pvMsg, pvCMsg, pvNote, pvBusy]);
    if (sig === pvShown) return;
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'text') return;
    const focusId = box.contains(document.activeElement) ? document.activeElement.id : '';
    const keepAg = $('#pvAgents') ? $('#pvAgents').checked : true;
    pvShown = sig;
    box.innerHTML = `<fieldset class="pv-fs"><legend><b>🤖 ¿Qué IA usas?</b></legend>
      ${PV_OPTS.map(([v, n0, h0, tag]) => [v, v === 'none' && obsList().length ? 'Ni Claude Code ni Codex' : n0, v === 'none' && obsList().length ? 'Agent Office solo observará a ' + obsName() + ' (marcado abajo).' : h0, tag]).map(([v, name, help, tag]) => `<label class="pv-opt ${cur === v ? 'on' : ''}"><input type="radio" name="pvProv" value="${v}" id="pvR-${v}" ${cur === v ? 'checked' : ''}>
        <span><b>${name}</b>${v === 'claude' ? ' <span class="pv-tag ok">por defecto</span>' : ''}${tag ? ` <span class="pv-tag exp">${tag}</span>` : ''}<small>${help}</small></span></label>`).join('')}
    </fieldset>
    <p id="pvNote" class="small ${pvNoteBad ? 'warn' : 'ok'}" role="status" aria-live="polite">${esc(pvNote)}</p>
    ${cur === 'none' && !obsList().length ? '<p class="mut small">Sin una IA conectada no verás a nadie trabajar todavía. Elige Claude Code o Codex cuando quieras.</p>' : ''}
    ${wantClaude ? pvClaudeHtml() : ''}
    ${wantCodex ? `<div class="pv-panel" id="pvPanel"><b>Tu IA: Codex</b>
      ${pvStatusHtml()}
      <label class="small pv-chk"><input type="checkbox" id="pvAgents" ${keepAg ? 'checked' : ''}> Crear también mis agentes en Codex</label>
      <div class="row"><button class="primary" id="pvInstall" ${pvBusy ? 'disabled' : ''}>Conectar Codex</button><button id="pvRemove" ${pvBusy ? 'disabled' : ''}>Quitar de Codex</button></div>
      <p id="pvMsg" class="small ${/^✘/.test(pvMsg) ? 'warn' : 'ok'}" role="status" aria-live="polite">${esc(pvMsg)}</p>
      <ul class="small mut pv-honest">${PV_HONEST.map((t) => `<li>${t}</li>`).join('')}</ul></div>` : ''}`;
    if (focusId && document.getElementById(focusId)) document.getElementById(focusId).focus();
  }
  async function pvLoad() {
    try { const r = await api('GET', '/api/provider/status'); pvIas = r && r.ias ? r.ias : null; } catch (e) { pvIas = null; }
    if (pvProvider() === 'claude' || pvProvider() === 'none') { pvRender(); return; }
    try { pvInfo = await api('GET', '/api/codex/status'); } catch (e) { pvInfo = { error: 'No pude leer el estado.' }; }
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
    if (t.id === 'pvInstall') pvAct('install');
    else if (t.id === 'pvConnC') pvConnClaude();
    else if (t.id === 'pvRemove') pvAct('uninstall');
    else if (t.dataset && t.dataset.tab === 'config') pvLoad();
  });
  let pvLastProv = null;
  function pvOnState() { const c = pvProvider(); if (c !== pvLastProv) { pvLastProv = c; pvLoad(); } pvRender(); }
