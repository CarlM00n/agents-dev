'use strict';
// Agent Office — bienvenida de DOS PASOS: paso 1 «¿Qué IA usas?» (Claude Code, Codex, las dos o ninguna) y paso 2 «¿Cómo quieres empezar?».
// Qué hace: pinta las dos ventanas, muestra el estado de cada IA, conecta con un clic y guarda la elección con POST /api/provider.
// Qué NO hace: no cambia nada si cierras la ventana (al volver se retoma), no toca el servidor y no crea el equipo
// (eso lo hace chooseSetup, en ui-modals.js). Todos sus nombres empiezan por «wl»/«WL_» (los scripts clásicos comparten ámbito global).
// Se carga después de ui-provider.js y antes de ui-extra.js, que llama a wlMaybe() con cada estado nuevo.
  const WL_OPTS = [
    ['claude', '💻', 'Claude Code', 'Es lo más probado en Agent Office.'],
    ['codex', '🧠', 'Codex (ChatGPT)', 'Agent Office mostrará a tus agentes de Codex.'],
    ['both', '🤝', 'Las dos', 'Claude Code y Codex a la vez, en la misma oficina.'],
    ['none', '🕐', 'Aún no tengo ninguna', 'Puedes mirar la oficina y conectar tu IA después.'],
  ];
  const WL_NAME = { claude: 'Claude Code', codex: 'Codex' };
  let wlGem = false, wlGemTouched = false, wlGemInfo = null, wlAutoNone = false;
  let wlCop = false, wlCopTouched = false, wlCopInfo = null; // Copilot (experimental, solo observa): casilla aparte, como Gemini
  const wlAny = () => wlGem || wlCop;
  const wlObs = () => [wlGem && 'Gemini', wlCop && 'Copilot'].filter(Boolean).join(' y ');
  let wlP = false, wlS = false, wlPick = '', wlInfo = null, wlNote = '', wlNoteBad = false, wlBusy = false, wlWarn = '';
  const wlIa = (id) => (wlInfo && wlInfo.ias && wlInfo.ias[id]) || null;
  const wlStateHtml = (id) => {
    const x = wlIa(id);
    if (!x) return '<span class="mut">Mirando…</span>';
    const cls = x.state === 'connected' ? 'ok' : 'warn';
    let t = `<b class="${cls}">${x.state === 'connected' ? '✔ ' : '⚠ '}${esc(x.label || '')}</b>`;
    if (x.state === 'connected' && id === 'codex') t += ' <span class="mut">En Codex, escribe /hooks y confía en el hook de Agent Office.</span>';
    if (x.state === 'not-found') t += ' <span class="mut">No la encuentro en este equipo; puedes conectarla igual.</span>';
    return t;
  };
  function wlCardHtml([v, emo, name, help]) {
    if (v === 'none' && wlAny()) { name = 'Ni Claude Code ni Codex'; help = 'Solo uso ' + wlObs() + ', o conectaré otra después.'; }
    const ids = v === 'both' ? ['claude', 'codex'] : v === 'none' ? [] : [v];
    const need = ids.some((i) => { const x = wlIa(i); return !x || x.state !== 'connected'; });
    const tag = v === 'codex' || v === 'both' ? '<span class="pv-tag exp">Experimental · sin probar con un Codex real</span>' : '';
    const status = ids.map((i) => `<div class="small">${ids.length > 1 ? esc(WL_NAME[i]) + ': ' : ''}${wlStateHtml(i)}</div>`).join('');
    const conn = ids.length && need && wlPick === v ? `<button type="button" id="wlConnect" ${wlBusy ? 'disabled' : ''}>Conectar${v === 'both' ? ' las dos' : ' ' + esc(WL_NAME[v])}</button>` : '';
    return `<div class="wl-card ${wlPick === v ? 'on' : ''}"><label class="pv-opt ${wlPick === v ? 'on' : ''}"><input type="radio" name="wlProv" value="${v}" ${wlPick === v ? 'checked' : ''}>
      <span><b><span aria-hidden="true">${emo}</span> ${name}</b> ${tag}<small>${help}</small></span></label>${wlPick === v && ids.length ? `<div class="wl-st">${status}${conn}</div>` : ''}</div>`;
  }
  function wlPaint() {
    const box = $('#wlBox'); if (!box || !$('#wlNote')) return;
    const go = $('#wlGo'); if (go) go.disabled = wlBusy; // mientras guarda o conecta no se puede pulsar otra vez
    const atGem = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#wlGemSt'));
    const atCop = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#wlCopSt'));
    box.innerHTML = WL_OPTS.map(wlCardHtml).join('');
    const none = wlPick === 'none';
    const nt = $('#wlNote');
    nt.className = 'small ' + (wlNoteBad ? 'warn' : 'ok');
    nt.textContent = wlNote;
    $('#wlNone').hidden = !none || wlAny();
    $('#wlGem').checked = wlGem;
    $('#wlGem').closest('label').classList.toggle('on', wlGem);
    $('#wlGemSt').hidden = !wlGem;
    const gmNeed = !(wlGemInfo && wlGemInfo.state === 'connected');
    $('#wlGemSt').innerHTML = `<div class="small">${gmStateHtml(wlGemInfo)}</div><div class="small mut">${gmNeed ? 'Al conectar, Agent Office añade sus avisos (hooks) a tu configuración de Gemini. ' : ''}Solo observa: no le manda tareas ni contexto. Para comprobarlo, pídele algo que use una herramienta (puede que su menú de hooks no se vea).</div>${gmNeed ? `<button type="button" id="wlGemConn" ${wlBusy ? 'disabled' : ''}>Conectar Gemini</button>` : ''}`;
    $('#wlCop').checked = wlCop;
    $('#wlCop').closest('label').classList.toggle('on', wlCop);
    $('#wlCopSt').hidden = !wlCop;
    const cpNeed = !(wlCopInfo && wlCopInfo.state === 'connected');
    $('#wlCopSt').innerHTML = `<div class="small">${cplStateHtml(wlCopInfo)}</div><div class="small mut">${cpNeed ? 'Al conectar, Agent Office añade un archivo de avisos (hooks) en tu carpeta de Copilot. ' : ''}Solo observa: no le manda tareas ni contexto. Después de conectar, cierra VS Code del todo (Cmd+Q) y ábrelo otra vez. No ve el agente de Copilot en la nube de GitHub.</div>${cpNeed ? `<button type="button" id="wlCopConn" ${wlBusy ? 'disabled' : ''}>Conectar Copilot</button>` : ''}`;
    if (atGem) wlGemFocus();
    if (atCop) wlCopFocus();
    const r = box.querySelector('input:checked'); if (r && document.activeElement === document.body) r.focus();
  }
  function wlCopFocus() { const b = $('#wlCopConn'); (b && !b.disabled ? b : $('#wlCop')).focus(); }
  function wlGemFocus() { const b = $('#wlGemConn'); (b && !b.disabled ? b : $('#wlGem')).focus(); }
  async function wlLoad() {
    try { const r = await api('GET', '/api/provider/status'); wlInfo = r && r.ias ? r : null; } catch (e) { wlInfo = null; }
    try { const g = await api('GET', '/api/gemini/status'); wlGemInfo = g && g.ok ? g : { error: (g && g.error) || '' }; } catch (e) { wlGemInfo = { error: '' }; }
    try { const c = await api('GET', '/api/copilot/status'); wlCopInfo = c && c.ok ? c : { error: (c && c.error) || '' }; } catch (e) { wlCopInfo = { error: '' }; }
    wlPaint();
  }
  async function wlGemConnect() {
    wlBusy = true; wlGemTouched = true; wlNote = 'Conectando…'; wlNoteBad = false; $('#wlGem').focus(); wlPaint(); $('#wlGem').focus();
    const r = await api('POST', '/api/gemini/connect', {});
    wlBusy = false;
    if (r && r.ok) { wlGemInfo = r.status; wlNote = 'Listo, conecté Gemini. Pídele algo que use una herramienta para comprobarlo.'; wlNoteBad = false; }
    else { wlNote = gmFail(r) + ' Puedes seguir y conectarlo después en Ajustes → Tu IA.'; wlNoteBad = true; }
    wlPaint(); wlGemFocus(); wlLoad();
  }
  async function wlCopConnect() {
    wlBusy = true; wlCopTouched = true; wlNote = 'Conectando…'; wlNoteBad = false; $('#wlCop').focus(); wlPaint(); $('#wlCop').focus();
    const r = await api('POST', '/api/copilot/connect', {});
    wlBusy = false;
    if (r && r.ok) { wlCopInfo = r.status; wlNote = 'Listo, conecté Copilot. Cierra VS Code del todo (Cmd+Q) y ábrelo otra vez.'; wlNoteBad = false; }
    else { wlNote = cplFail(r) + ' Puedes seguir y conectarlo después en Ajustes → Tu IA.'; wlNoteBad = true; }
    wlPaint(); wlCopFocus(); wlLoad();
  }
  function wlStep1() {
    wlPick = ''; wlNote = ''; wlNoteBad = false; wlBusy = false;
    wlGem = gmOn(); wlGemTouched = false; wlAutoNone = false; wlCop = cplOn(); wlCopTouched = false;
    openModal(`<p class="mut small" id="wlStepN">Paso 1 de 2</p><h2>👋 ¿Qué IA usas?</h2>
      <p class="mut">Agent Office muestra a los agentes de la IA que ya usas. Elige una; puedes cambiarla cuando quieras en <b>Ajustes → Tu IA</b>.</p>
      <fieldset class="pv-fs"><legend class="small">Elige una opción</legend><div id="wlBox"></div></fieldset>
      <fieldset class="pv-fs wl-gem"><legend class="small">Además (opcional)</legend><label class="pv-opt"><input type="checkbox" id="wlGem" name="wlGem"><span><b><span aria-hidden="true">🔭</span> También uso Gemini (Antigravity)</b> ${GM_TAG}<small>Se puede combinar con cualquier opción de arriba.</small></span></label><div class="wl-st" id="wlGemSt" hidden></div>
        <label class="pv-opt"><input type="checkbox" id="wlCop" name="wlCop"><span><b><span aria-hidden="true">🧑‍✈️</span> También uso GitHub Copilot (VS Code)</b> ${CPL_TAG}<small>Se puede combinar con cualquier opción de arriba. Solo observa.</small></span></label><div class="wl-st" id="wlCopSt" hidden></div></fieldset>
      <p><button type="button" class="wl-link" id="wlDunno">No sé cuál uso</button></p>
      <p class="warn small" id="wlNone" hidden><span aria-hidden="true">⚠</span> Sin una IA conectada no veré a nadie trabajar todavía. <b>Puedes seguir y conectar tu IA después en Ajustes → Tu IA.</b></p>
      <p id="wlNote" class="small" role="status" aria-live="polite"></p>
      <div class="actions"><button class="primary" id="wlGo">Continuar</button></div>`, 'welcome', true);
    wlPaint(); wlLoad();
    mbody.onchange = (e) => { if (e.target && (e.target.name === 'wlGem' || e.target.name === 'wlCop')) { if (e.target.name === 'wlGem') { wlGem = e.target.checked; wlGemTouched = true; } else { wlCop = e.target.checked; wlCopTouched = true; } wlNote = ''; wlNoteBad = false; if (wlAny() && !wlPick) { wlPick = 'none'; wlAutoNone = true; } else if (!wlAny() && wlAutoNone) { wlPick = ''; wlAutoNone = false; } wlPaint(); } else if (e.target && e.target.name === 'wlProv') { wlPick = e.target.value; wlAutoNone = false; wlNote = ''; wlNoteBad = false; wlPaint(); const r = mbody.querySelector('input:checked'); if (r) r.focus(); } };
    mbody.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'wlDunno') { wlPick = 'claude'; wlAutoNone = false; wlNote = 'Si no estás seguro, empieza con Claude Code: no pasa nada si te equivocas, lo cambias en Ajustes → Tu IA.'; wlNoteBad = false; wlPaint(); }
      else if (b.id === 'wlConnect') wlConnect();
      else if (b.id === 'wlGemConn') wlGemConnect();
      else if (b.id === 'wlCopConn') wlCopConnect();
      else if (b.id === 'wlGo') wlContinue();
    };
  }
  async function wlConnect() {
    wlBusy = true; wlNote = 'Conectando…'; wlNoteBad = false; wlPaint();
    const r = await api('POST', '/api/provider/connect', { provider: wlPick });
    wlBusy = false;
    const sum = r && r.summary ? String(r.summary) : '';
    if (r && r.ok) {
      const ia = wlPick === 'both' ? 'Claude Code y Codex' : WL_NAME[wlPick];
      wlNote = (sum ? sum + ' ' : 'Listo, conecté ' + ia + '. ') + 'Reinicia ' + ia + ' para que lo vea' + (wlPick !== 'claude' ? ' y, en Codex, escribe /hooks y confía en el hook de Agent Office' : '') + '.'; wlNoteBad = false;
    } else {
      wlNote = sum ? sum + ' Puedes seguir y conectar lo que falte después en Ajustes → Tu IA.' : failText('conectar ' + (wlPick === 'both' ? 'las IA' : WL_NAME[wlPick]), r, 'puedes seguir y conectarla después en Ajustes → Tu IA.');
      wlNoteBad = true;
    }
    wlLoad(); wlPaint();
  }
  async function wlContinue() {
    if (!wlPick) { wlNote = 'Elige una opción para continuar (si no sabes, pulsa «No sé cuál uso»).'; wlNoteBad = true; wlPaint(); return; }
    wlBusy = true; wlPaint();
    // Gemini va ANTES de guardar la IA: así el paso 2 no se abre a medias
    let gmWarn = '';
    if (wlGem) {
      const g = await api('POST', '/api/gemini/connect', {});
      if (!g || !g.ok) { await api('POST', '/api/gemini', { enabled: true }); gmWarn = 'Gemini quedó anotado, pero no se pudo conectar. ' + gmFail(g) + ' Puedes reintentarlo en Ajustes → Tu IA.'; }
    } else if (wlGemTouched || gmOn()) {
      const g = await api('POST', '/api/gemini', { enabled: false });
      if (!g || !g.ok) { wlBusy = false; wlNote = gmFail(g); wlNoteBad = true; wlPaint(); return; }
    }
    S.settings = Object.assign({}, S.settings, { gemini: wlGem });
    if (wlCop) {
      const c = await api('POST', '/api/copilot/connect', {});
      if (!c || !c.ok) { await api('POST', '/api/copilot', { enabled: true }); gmWarn = [gmWarn, 'Copilot quedó anotado, pero no se pudo conectar. ' + cplFail(c) + ' Puedes reintentarlo en Ajustes → Tu IA.'].filter(Boolean).join(' '); }
    } else if (wlCopTouched || cplOn()) {
      const c = await api('POST', '/api/copilot', { enabled: false });
      if (!c || !c.ok) { wlBusy = false; wlNote = cplFail(c); wlNoteBad = true; wlPaint(); return; }
    }
    S.settings = Object.assign({}, S.settings, { copilot: wlCop });
    const r = await api('POST', '/api/provider', { provider: wlPick });
    wlBusy = false;
    const saved = !!(r && r.providerChosen && r.provider === wlPick); // el servidor guarda la IA aunque falle crear los archivos
    if (!saved && (!r || r.ok === false || r.error)) { wlNote = failText('guardar tu elección', r, 'pulsa Continuar otra vez. Si sigue igual, puedes cerrar esta ventana y elegir tu IA en Ajustes → Tu IA.'); wlNoteBad = true; wlPaint(); return; }
    S.settings = Object.assign({}, S.settings, { provider: wlPick, providerChosen: true, needsProvider: false });
    wlWarn = r && (r.exportOk === false || r.exportError) ? 'Tu IA quedó guardada, pero ' + (r.exportError || r.exportNotice || 'no se pudieron crear los archivos de tus agentes todavía') + '. Puedes reintentar con «Crear todos en mi IA» en la pestaña Agentes.' : (r && r.exportNotice) || '';
    wlWarn = [gmWarn, wlWarn].filter(Boolean).join(' ');
    closeModal(); wlS = true; wlStep2();
  }
  function wlStep2() {
    const none = (S.settings || {}).provider === 'none';
    openModal(`<p class="mut small">Paso 2 de 2</p><h2>🚀 ¿Cómo quieres empezar?</h2>
      <p class="mut">Elige una vez. Después puedes cambiar, borrar o agregar ayudantes cuando quieras.</p>
      <div class="two">
        <div class="cov"><h3><span aria-hidden="true">💻</span> Voy a programar</h3><p class="small"><b>Un equipo listo:</b> 8 ayudantes de IA que se reparten el trabajo (planear, programar, probar).</p>${none ? `<p class="small mut">${obsOnly() ? esc(obsName()) + ' ' + obsV('solo se observa', 'solo se observan') + ': el equipo quedará anotado y se creará si conectas Claude Code o Codex.' : 'Aún no conectaste tu IA: el equipo quedará anotado y se creará cuando la conectes.'}</p>` : ''}<button class="primary" id="setupDev">Crear mi equipo</button></div>
        <div class="cov"><h3><span aria-hidden="true">✨</span> Crear desde cero</h3><p class="small">No se crea nada. Tú armas tu propio equipo con <b>＋ Agente o subagente</b>, con los puestos y nombres que quieras.</p><button id="setupScratch">Empezar desde cero</button></div>
      </div><p id="setupMsg" class="small ${wlWarn ? 'warn' : ''}" role="status" aria-live="polite">${esc(wlWarn)}</p>`, 'setup', true);
    $('#setupDev').onclick = () => chooseSetup('dev');
    $('#setupScratch').onclick = () => chooseSetup('scratch');
  }
  // Orden: primero la IA (paso 1) y luego el equipo (paso 2). Cada ventana sale una vez por carga de la página;
  // si cierras la del paso 1 sin continuar no se guarda nada y al recargar vuelve a salir.
  function wlMaybe() {
    const st = S.settings || {};
    if (st.needsProvider) { if (!wlP) { wlP = true; wlStep1(); } return; }
    if (st.needsSetup && !wlS) { wlS = true; wlStep2(); }
  }
