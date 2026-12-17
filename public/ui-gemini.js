'use strict';
// Agent Office — «Gemini» (Antigravity) en «Tu IA»: casilla aparte (se combina con Claude Code, Codex o ninguna), estado, conectar y quitar.
// EXPERIMENTAL y solo observa: no promete que Gemini reciba tareas ni contexto. Qué NO hace: no toca el servidor, no cambia «provider»
// y no muestra el texto técnico de los avisos recibidos. Usa /api/gemini/status, /api/gemini y /api/gemini/connect|disconnect.
// Todos sus nombres empiezan por «gm»/«GM_» (los scripts clásicos comparten ámbito global). Se carga antes de ui-provider.js y ui-welcome.js.
  const GM_TAG = '<span class="pv-tag exp">Experimental · solo observa</span>';
  const GM_HONEST = [
    'Agent Office solo observa a Gemini: no le manda tareas, contexto ni comandos.',
    'Puede que el menú de hooks no se vea en el editor. Para comprobar la conexión, pídele a Gemini algo que use una herramienta (por ejemplo, «lee el archivo README»).',
    'Es experimental: todavía no está probado con un Gemini real.',
  ];
  const GM_FIX = {
    BADJSON: 'Qué hacer: corrige o renombra el archivo de hooks de Gemini y vuelve a pulsar el botón.',
    LINK: 'Qué hacer: cambia ese enlace por un archivo o carpeta normal y vuelve a pulsar el botón.',
    CHANGED: 'Qué hacer: vuelve a pulsar el botón.',
    FOREIGN: 'Qué hacer: quita o renombra ese bloque en el archivo de hooks de Gemini y vuelve a pulsar el botón.',
    NONODE: 'Qué hacer: instala Node y vuelve a pulsar el botón.',
  };
  const gmFail = (r) => {
    if (!r || !r.error) return 'No se pudo completar. Qué hacer: revisa que Agent Office esté abierto e inténtalo otra vez.';
    if (/Qué hacer:/.test(r.error)) return String(r.error); // el servidor ya dio el consejo real (permisos…)
    return String(r.error) + ' ' + (GM_FIX[r.code] || 'Qué hacer: revisa los permisos de tu carpeta personal e inténtalo otra vez.');
  };
  // Estado en palabras simples (lo usan Ajustes y la bienvenida); la regla de qué mostrar vive en ui-conn.js
  function gmStateHtml(x) {
    let t = cnState(x, 'gemini', x && x.hooksFile);
    if (cnKind(x) === 'ok') t += `<br><span class="mut">${(x.lastEvents || []).length ? 'Ya se recibieron avisos de Gemini.' : 'Todavía no se ha recibido ningún aviso de Gemini.'}</span>`;
    return t;
  }
  let gmInfo = null, gmBusy = false, gmMsg = '', gmBad = false, gmLast = null;
  function gmSet(el, html) { if (el && el.gmHtml !== html) { el.gmHtml = html; el.innerHTML = html; } }
  // La estructura se crea una sola vez: así no se pierde el foco y los avisos (aria-live) se anuncian
  function gmRender() {
    const box = $('#geminiBox'); if (!box) return;
    if (!$('#gmChk')) {
      box.innerHTML = `<fieldset class="pv-fs"><legend><b>Además, ¿usas Gemini?</b></legend>
          <label class="pv-opt"><input type="checkbox" id="gmChk" aria-describedby="gmHelp"><span><b>Gemini (Antigravity)</b> ${GM_TAG}<small id="gmHelp">Se puede combinar con cualquier opción de arriba. Marcarlo solo anota que lo usas; para verlo trabajar pulsa «Conectar Gemini». Si lo desmarcas, también se quita la conexión.</small></span></label></fieldset>
        <div class="pv-panel" id="gmPanel" hidden><b>Tu IA: Gemini</b>
          <p class="small" id="gmStatusP" tabindex="-1">Estado: <span id="gmStatus"></span></p>
          <div class="row"><button type="button" class="primary" id="gmConn" hidden>Conectar Gemini</button><button type="button" id="gmRetry" hidden>Reintentar Gemini</button><button type="button" id="gmRemove" hidden>Quitar de Gemini</button></div>
          <p id="gmMsg" class="small" role="status" aria-live="polite"></p>
          <ul class="small mut pv-honest">${GM_HONEST.map((t) => `<li>${t}</li>`).join('')}</ul></div>
        <p id="gmOut" class="small" role="status" aria-live="polite"></p>`;
    }
    const on = gmOn(), chk = $('#gmChk');
    const had = box.contains(document.activeElement) ? document.activeElement : null;
    chk.checked = on;
    chk.closest('label').classList.toggle('on', on);
    $('#gmPanel').hidden = !on;
    gmSet($('#gmStatus'), gmStateHtml(gmInfo));
    // un solo botón de conectar según el estado; mientras carga no hay ninguno (sin parpadeo)
    const pl = cnPlan(gmInfo, 'gemini');
    $('#gmConn').hidden = !pl.conn; $('#gmConn').textContent = pl.conn || 'Conectar Gemini';
    $('#gmRetry').hidden = !pl.retry; $('#gmRemove').hidden = !pl.remove;
    // aria-disabled (no «disabled»): el botón conserva el foco; el clic se ignora
    for (const id of ['#gmConn', '#gmRetry', '#gmRemove']) $(id).setAttribute('aria-disabled', String(gmBusy));
    cnKeepFocus(box, had, on ? $('#gmStatusP') : chk);
    // con el panel oculto, el aviso sale debajo de la casilla
    for (const [el, show] of [[$('#gmMsg'), on], [$('#gmOut'), !on]]) {
      const t = show ? gmMsg : '';
      if (el.textContent !== t) el.textContent = t;
      el.className = 'small ' + (gmBad ? 'warn' : 'ok');
    }
  }
  async function gmLoad() {
    const n = cnTick('gm');
    let r; try { r = await api('GET', '/api/gemini/status'); } catch (e) { r = null; }
    if (!cnFresh('gm', n)) return;
    gmInfo = r && r.ok ? r : { error: (r && r.error) || '' };
    gmRender();
  }
  async function gmCall(path, body, wait, done) {
    if (gmBusy) return;
    gmBusy = true; gmMsg = wait; gmBad = false; gmRender();
    let r; try { r = await api('POST', path, body); } catch (e) { r = null; }
    gmBusy = false;
    if (r && r.ok) {
      if (r.status) { cnTick('gm'); gmInfo = r.status; S.settings = Object.assign({}, S.settings, { gemini: r.status.gemini }); }
      gmMsg = done; gmBad = false;
    } else { gmMsg = '✘ ' + gmFail(r); gmBad = true; }
    gmRender(); pvRender(); gmLoad();
  }
  document.addEventListener('change', (e) => {
    const t = e.target; if (!t || t.id !== 'gmChk') return;
    const on = t.checked;
    if (gmBusy) { t.checked = !on; return; }
    gmCall('/api/gemini', { enabled: on }, on ? 'Guardando…' : 'Quitando…', on ? 'Anotado. Ahora pulsa «Conectar Gemini».' : 'Listo. Agent Office ya no está conectado a Gemini.');
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('button');
    if (!t) return;
    if (t.getAttribute('aria-disabled') === 'true') return;
    if (t.id === 'gmConn') gmCall('/api/gemini/connect', {}, 'Conectando…', 'Listo, conecté Gemini. Pídele algo que use una herramienta para comprobarlo.');
    else if (t.id === 'gmRetry') gmLoad();
    else if (t.id === 'gmRemove') gmCall('/api/gemini/disconnect', {}, 'Quitando…', 'Listo. Agent Office ya no está conectado a Gemini.');
    else if (t.dataset && t.dataset.tab === 'config') gmLoad();
  });
  cnWatch(() => { if (!gmBusy && $('#geminiBox') && $('#geminiBox').offsetParent) gmLoad(); });
  function gmOnState() { const on = gmOn(); if (on !== gmLast) { gmLast = on; gmLoad(); } gmRender(); }
