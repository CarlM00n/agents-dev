'use strict';
// Agent Office — «GitHub Copilot» en «Tu IA»: casilla aparte (se combina con Claude Code, Codex, Gemini o ninguna), estado, conectar y quitar.
// EXPERIMENTAL y solo observa: no promete que Copilot reciba tareas ni contexto. Qué NO hace: no toca el servidor, no cambia «provider»
// y no muestra el texto técnico de los avisos recibidos. Usa /api/copilot/status, /api/copilot y /api/copilot/connect|disconnect.
// Todos sus nombres empiezan por «cpl»/«CPL_» (los scripts clásicos comparten ámbito global). Se carga antes de ui-provider.js y ui-welcome.js.
  const CPL_TAG = '<span class="pv-tag exp">Experimental · solo observa</span>';
  const CPL_HONEST = [
    'Agent Office solo observa a Copilot: no le manda tareas, contexto ni comandos.',
    'Después de conectar, cierra VS Code del todo (en Mac, Cmd+Q) y vuelve a abrirlo: si no, Copilot no carga la conexión.',
    'Solo ve a Copilot en tu equipo (el chat y el agente de VS Code). No ve el agente de Copilot que trabaja en la nube de GitHub.',
    'El plan gratis de Copilot puede servir, pero no está garantizado.',
    'Es experimental: el formato de sus avisos está en vista previa y puede cambiar. Todavía no está probado con un Copilot real.',
  ];
  const CPL_FIX = {
    BADJSON: 'Qué hacer: corrige o renombra el archivo de hooks de Copilot y vuelve a pulsar el botón.',
    LINK: 'Qué hacer: cambia ese enlace por un archivo o carpeta normal y vuelve a pulsar el botón.',
    CHANGED: 'Qué hacer: vuelve a pulsar el botón.',
    FOREIGN: 'Qué hacer: quita o renombra ese bloque en el archivo de hooks de Copilot y vuelve a pulsar el botón.',
    NONODE: 'Qué hacer: instala Node y vuelve a pulsar el botón.',
  };
  const cplFail = (r) => {
    if (!r || !r.error) return 'No se pudo completar. Qué hacer: revisa que Agent Office esté abierto e inténtalo otra vez.';
    return String(r.error) + ' ' + (CPL_FIX[r.code] || 'Qué hacer: revisa los permisos de tu carpeta personal e inténtalo otra vez.');
  };
  // Estado en palabras simples (lo usan Ajustes y la bienvenida)
  function cplStateHtml(x) {
    if (!x) return '<span class="mut">Mirando…</span>';
    if (x.error !== undefined) return '<span class="warn">No pude leer el estado de Copilot. Revisa que Agent Office esté abierto y vuelve a abrir esta pantalla.</span>';
    const ok = x.state === 'connected';
    let t = `<b class="${ok ? 'ok' : 'warn'}">${ok ? '✔ ' : '⚠ '}${esc(x.label || '')}</b>`;
    if (x.state === 'not-found') t += ' <span class="mut">No encontré Copilot en este equipo; puedes conectarlo igual.</span>';
    else if (x.readable === false) t += ` <span class="mut">Revisa que el archivo <code>${esc(x.hooksFile || '')}</code> no esté dañado ni sin permisos.</span>`;
    else if (x.connected && !ok) t += ' <span class="mut">La conexión está incompleta o vieja: pulsa «Conectar Copilot» otra vez.</span>';
    if (x.connected) t += `<br><span class="mut">${(x.lastEvents || []).length ? 'Ya se recibieron avisos de Copilot.' : 'Todavía no se ha recibido ningún aviso de Copilot. Recuerda cerrar VS Code del todo (Cmd+Q) y abrirlo otra vez.'}</span>`;
    return t;
  }
  let cplInfo = null, cplBusy = false, cplMsg = '', cplBad = false, cplLast = null;
  function cplSet(el, html) { if (el && el.cplHtml !== html) { el.cplHtml = html; el.innerHTML = html; } }
  // La estructura se crea una sola vez: así no se pierde el foco y los avisos (aria-live) se anuncian
  function cplRender() {
    const box = $('#copilotBox'); if (!box) return;
    if (!$('#cplChk')) {
      box.innerHTML = `<fieldset class="pv-fs"><legend><b>Además, ¿usas GitHub Copilot?</b></legend>
          <label class="pv-opt"><input type="checkbox" id="cplChk" aria-describedby="cplHelp"><span><b>GitHub Copilot (VS Code)</b> ${CPL_TAG}<small id="cplHelp">Se puede combinar con cualquier opción de arriba. Marcarlo solo anota que lo usas; para verlo trabajar pulsa «Conectar Copilot». Si lo desmarcas, también se quita la conexión.</small></span></label></fieldset>
        <div class="pv-panel" id="cplPanel" hidden><b>Tu IA: Copilot</b>
          <p class="small">Estado: <span id="cplStatus"></span></p>
          <div class="row"><button type="button" class="primary" id="cplConn">Conectar Copilot</button><button type="button" id="cplRemove">Quitar de Copilot</button></div>
          <p id="cplMsg" class="small" role="status" aria-live="polite"></p>
          <ul class="small mut pv-honest">${CPL_HONEST.map((t) => `<li>${t}</li>`).join('')}</ul></div>
        <p id="cplOut" class="small" role="status" aria-live="polite"></p>`;
    }
    const on = cplOn(), chk = $('#cplChk');
    chk.checked = on;
    chk.closest('label').classList.toggle('on', on);
    $('#cplPanel').hidden = !on;
    cplSet($('#cplStatus'), cplStateHtml(cplInfo));
    // aria-disabled (no «disabled»): el botón conserva el foco; el clic se ignora
    $('#cplConn').setAttribute('aria-disabled', String(cplBusy));
    $('#cplRemove').setAttribute('aria-disabled', String(cplBusy || !(cplInfo && cplInfo.connected)));
    // con el panel oculto, el aviso sale debajo de la casilla
    for (const [el, show] of [[$('#cplMsg'), on], [$('#cplOut'), !on]]) {
      const t = show ? cplMsg : '';
      if (el.textContent !== t) el.textContent = t;
      el.className = 'small ' + (cplBad ? 'warn' : 'ok');
    }
  }
  async function cplLoad() {
    let r; try { r = await api('GET', '/api/copilot/status'); } catch (e) { r = null; }
    cplInfo = r && r.ok ? r : { error: (r && r.error) || '' };
    cplRender();
  }
  async function cplCall(path, body, wait, done) {
    if (cplBusy) return;
    cplBusy = true; cplMsg = wait; cplBad = false; cplRender();
    let r; try { r = await api('POST', path, body); } catch (e) { r = null; }
    cplBusy = false;
    if (r && r.ok) {
      if (r.status) { cplInfo = r.status; S.settings = Object.assign({}, S.settings, { copilot: r.status.copilot }); }
      cplMsg = done; cplBad = false;
    } else { cplMsg = '✘ ' + cplFail(r); cplBad = true; }
    cplRender(); pvRender(); cplLoad();
  }
  document.addEventListener('change', (e) => {
    const t = e.target; if (!t || t.id !== 'cplChk') return;
    const on = t.checked;
    if (cplBusy) { t.checked = !on; return; }
    cplCall('/api/copilot', { enabled: on }, on ? 'Guardando…' : 'Quitando…', on ? 'Anotado. Ahora pulsa «Conectar Copilot».' : 'Listo. Agent Office ya no está conectado a Copilot.');
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('button');
    if (!t) return;
    if (t.getAttribute('aria-disabled') === 'true') return;
    if (t.id === 'cplConn') cplCall('/api/copilot/connect', {}, 'Conectando…', 'Listo, conecté Copilot. Ahora cierra VS Code del todo (Cmd+Q) y vuelve a abrirlo.');
    else if (t.id === 'cplRemove') cplCall('/api/copilot/disconnect', {}, 'Quitando…', 'Listo. Agent Office ya no está conectado a Copilot.');
    else if (t.dataset && t.dataset.tab === 'config') cplLoad();
  });
  function cplOnState() { const on = cplOn(); if (on !== cplLast) { cplLast = on; cplLoad(); } cplRender(); }
