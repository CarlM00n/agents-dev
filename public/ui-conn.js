'use strict';
// Agent Office — estado de conexión de las 4 IAs (Claude Code, Codex, Gemini, Copilot): UNA sola regla para Ajustes y la bienvenida.
// Qué hace: convierte el `reason` del servidor (ok | stale | missing | not-found | unreadable) en palabras y en qué botones mostrar:
//   ok -> «✔ Conectada» y solo «Quitar» · stale -> «Reconectar» · missing -> «Conectar» · not-found -> «Conectar» con aviso ·
//   ilegible o error al leer -> solo «Reintentar» (no se ofrece conectar: no se sobrescribe un archivo que no se pudo leer) · cargando -> ningún botón.
//   También vuelve a pedir el estado cuando la ventana recupera el foco (conexión hecha por consola, hooks borrados a mano).
// Qué NO hace: no llama al servidor para conectar, no guarda nada y no marca «Conectada» por su cuenta (solo lo que el servidor confirma).
// Todos sus nombres empiezan por «cn»/«CN_» (los scripts clásicos comparten ámbito global). Se carga ANTES de ui-gemini.js.
  const CN_NAMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', copilot: 'Copilot' };
  const CN_LO = { claude: 'la', codex: 'la', gemini: 'lo', copilot: 'lo' }; // «conectarla» / «conectarlo»
  // Tipo de estado: load | err | ok | stale | missing | notfound | unreadable
  function cnKind(x) {
    if (x === null || x === undefined) return 'load';
    if (x.error !== undefined) return 'err';
    const r = x.reason;
    if (r === 'ok' || r === 'stale' || r === 'missing' || r === 'unreadable') return r;
    if (r === 'not-found') return 'notfound';
    // servidor sin `reason` (viejo): se deduce de los campos de siempre
    if (x.readable === false || x.settingsReadable === false) return 'unreadable';
    return x.state === 'connected' ? 'ok' : x.state === 'not-found' ? 'notfound' : 'missing';
  }
  // Qué botones corresponden: conn = texto del botón de conectar ('' = no se muestra), retry, remove
  function cnPlan(x, id) {
    const k = cnKind(x), n = CN_NAMES[id];
    return {
      kind: k,
      conn: k === 'stale' ? 'Reconectar ' + n : k === 'missing' || k === 'notfound' ? 'Conectar ' + n : '',
      retry: k === 'unreadable' || k === 'err',
      retryLabel: 'Reintentar ' + n, // nombre distinto por IA (varios «Reintentar» iguales confunden a quien usa lector de pantalla)
      remove: k === 'ok' || k === 'stale',
    };
  }
  // Estado en palabras simples. `file` = nombre del archivo ilegible (opcional)
  function cnState(x, id, file) {
    const k = cnKind(x), n = CN_NAMES[id], lo = CN_LO[id];
    if (k === 'load') return '<span class="mut">Mirando…</span>';
    if (k === 'err') return `<b class="warn">⚠ No pude leer el estado de ${n}.</b> <span class="mut">Qué hacer: revisa que Agent Office esté abierto y pulsa «Reintentar».</span>`;
    if (k === 'ok') return `<b class="ok">✔ ${esc(x.label || 'Conectada')}</b>`;
    if (k === 'stale') return `<b class="warn">⚠ Hay que volver a conectar</b> <span class="mut">La conexión con ${n} está incompleta o es vieja: pulsa «Reconectar».</span>`;
    if (k === 'unreadable') {
      const f = file ? `<code>${esc(file)}</code>` : 'de hooks', d = x && x.detail ? x.detail : '';
      const head = `<b class="warn">⚠ No pude leer la configuración de ${n}.</b> `;
      const LINKS = { 'link-out': 'es un enlace que sale de tu carpeta personal', 'link-broken': 'es un enlace roto', 'link-nofile': 'es un enlace a algo que no es un archivo' };
      if (LINKS[d]) return head + `<span class="mut">El archivo ${f} ${LINKS[d]}, y por seguridad Agent Office no escribe ahí. Qué hacer: reemplázalo por un archivo normal (o por un enlace que apunte a un archivo dentro de tu carpeta personal) y pulsa «Reintentar».</span>`;
      if (d === 'format') return head + `<span class="mut">El archivo ${f} tiene un formato que no esperaba (por ejemplo una lista <code>[]</code> en vez de un objeto). Para no perder nada, Agent Office no lo toca. Qué hacer: renómbralo o bórralo (si no lo necesitas) y pulsa «Reintentar».</span>`;
      return head + `<span class="mut">Qué hacer: revisa que el archivo${file ? ` <code>${esc(file)}</code>` : ''} no esté dañado ni sin permisos y pulsa «Reintentar». Mientras no se pueda leer, Agent Office no lo cambia.</span>`;
    }
    const em = x && x.detail === 'empty' ? ' <span class="mut">Tu archivo de configuración está vacío: se puede conectar sin perder nada.</span>' : '';
    if (k === 'notfound') return `<b class="warn">⚠ ${esc(x.label || 'No encontrada')}</b> <span class="mut">No encontré ${n} en este equipo; puedes conectar${lo} igual.</span>${em}`;
    return `<b class="warn">⚠ ${esc(x.label || 'Falta instalar')}</b>${em}`;
  }
  // Si el botón que tenía el foco desaparece, el foco pasa a `fallback` (un elemento con tabindex=-1): nunca queda en <body>
  function cnKeepFocus(box, had, fallback) {
    if (!had || !fallback) return;
    if (!had.isConnected || had.hidden || !had.offsetParent) fallback.focus();
  }
  // Números de petición: una respuesta lenta que llega tarde no pisa a una más nueva
  const cnSeq = {};
  const cnTick = (id) => (cnSeq[id] = (cnSeq[id] || 0) + 1);
  const cnFresh = (id, n) => cnSeq[id] === n;
  // Volver a pedir el estado al recuperar la ventana (con un respiro para no repetir en cadena)
  const cnWatchers = [];
  let cnLastAt = 0;
  function cnWatch(fn) { cnWatchers.push(fn); }
  function cnWake() {
    if (document.hidden) return;
    const t = Date.now(); if (t - cnLastAt < 800) return;
    cnLastAt = t;
    for (const f of cnWatchers) { try { f(); } catch (e) { /* un fallo aquí no debe romper la pantalla */ } }
  }
  document.addEventListener('visibilitychange', cnWake);
  window.addEventListener('focus', cnWake);
