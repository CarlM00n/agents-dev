'use strict';
// Agent Office — ayuda corta con pestañas (openHelp, HELP, BUTTONS, CHAT). NO convierte Markdown (mdToHtml está en ui-reports.js)
// ni abre otras ventanas aparte de la de ayuda.
  // ------------------------------------------------------------------ ayuda corta, con pestañas
  const phrase = (txt) => `<div class="phrase"><code>${esc(txt)}</code><button data-copy="${esc(txt)}" title="Copiar">Copiar</button></div>`;
  const HELP = () => `
    <h2>🚀 Empezar en 5 pasos</h2>
    <p class="mut">Agent Office te <b>muestra</b> qué hacen tus agentes de ${obsOnly() ? esc(obsName()) + ' (experimental)' : 'Claude Code'}${obsOnly() ? '. Solo observa: no les manda trabajo.' : ' y te deja <b>repartirles trabajo</b>.'}</p>
    <ol class="steps">
      ${obsOnly() ? '<li><b>Conecta ' + esc(obsName()) + '.</b> En <b>Ajustes → Tu IA</b>, pulsa el botón <b>Conectar</b> de cada una.</li>' : '<li><b>Conecta Claude Code.</b> Acepta el aviso «Instalar hooks» una sola vez y abre una sesión nueva.</li>'}
      <li><b>Elige cómo empezar.</b> «💻 Voy a programar» te da un equipo listo; «✨ Crear desde cero» te deja armarlo tú.</li>
      ${obsOnly() ? '' : '<li><b>Instala los comandos.</b> Pulsa <b>⌨ Instalar comandos de chat</b> (en la pestaña Agentes). Si elegiste programar, ya se instalaron.</li>'}
      ${obsOnly() ? '<li><b>Pide algo en ' + esc(obsName()) + '</b> que use una herramienta. Los comandos como <code>/PO-Plan</code> son solo de Claude Code.</li>' : '<li><b>Pide algo en el chat de Claude.</b> Escribe <code>/PO-Plan</code> y lo que necesitas.</li>'}
      <li><b>Míralo trabajar.</b> Haz clic en un agente, o revisa el <b>Tablero</b> y los <b>Reportes</b>.</li>
    </ol>
    <h3>💡 Sugerencias</h3>
    <ul>
      <li>¿Primera vez? Pulsa <b>▶ Demo</b> para ver cómo se ve la oficina.</li>
      <li>Cuenta qué es tu proyecto en <b>Ajustes → 📝 Contexto del proyecto</b>; ${obsOnly() ? 'lo lee Claude Code, no ' + esc(obsName()) : 'Claude lo lee al iniciar sesión'}.</li>
      <li>Solo las decisiones importantes te piden Aceptar, Devolver o Rechazar; lo demás termina solo en «Hecho».</li>
      ${obsOnly() ? '<li>Agent Office <b>observa</b> a ' + esc(obsName()) + ', no ' + obsV('lo controla ni le manda', 'las controla ni les manda') + ' tareas o contexto.</li>' : '<li>Agent Office <b>observa</b> a Claude, no lo controla: Claude responde cuando tú escribes (o con el 🤖 Autopiloto).</li>'}
    </ul>`;
  const BUTTONS = `
    <h2>🔘 Qué hace cada botón</h2>
    <table class="acttbl">
      <tr><td><b>▶ Demo</b></td><td>Muestra agentes de mentira trabajando unos segundos, para ver cómo se ve la oficina. No toca tus datos reales.</td></tr>
      <tr><td><b>🧹 Quitar demo</b></td><td>Quita al instante los agentes de la demo. Aparece solo mientras hay demo.</td></tr>
      <tr><td><b>🧹 Limpiar</b></td><td>Quita los agentes de la vista (no borra tu equipo).</td></tr>
      <tr><td><b>＋ Agente o subagente</b></td><td>Crea un agente nuevo con su nombre y puesto.</td></tr>
      <tr><td><b>⌨ Instalar comandos de chat</b></td><td>Crea los atajos en tu IA con un clic: /PO-Plan… en Claude Code y $po-plan… en Codex.</td></tr>
      <tr><td><b>🧹 Limpiar todo</b> (Tablero)</td><td>Vacía el tablero. Pide confirmación y se puede deshacer.</td></tr>
      <tr><td><b>❓ ¿Ya terminó?</b> (tarjeta)</td><td>Sale tras 10 minutos sin señales. Tú decides si está hecha.</td></tr>
      <tr><td><b>＋ Nueva tarea</b> (Tablero)</td><td>Crea una tarea y elige quién la hace.</td></tr>
      <tr><td><b>🎯 Centrar / 🧊 Ver en 3D</b></td><td>Mueve la cámara o cambia entre 3D y 2D.</td></tr>
      <tr><td><b>✏️ Editar oficina</b></td><td>Mueve las salas de lugar.</td></tr>
      <tr><td><b>📝 Contexto del proyecto</b> (Ajustes)</td><td>Guarda qué es tu proyecto en su CLAUDE.md.</td></tr>
    </table>`;
  const CHAT = () => `
    <h2>⌨ Comandos de chat</h2>
    <p class="warn small">⚠ Funcionan en el chat de <b>Claude Code</b> (con <code>/</code>) y de <b>Codex</b> (con <code>$</code>), no en Copilot ni en otros chats.</p>
    <div class="row"><button class="primary" id="cmdInstall">⌨ Instalar comandos de chat (1 clic)</button><span id="cmdState" class="mut small"></span></div>
    <p class="mut small">Claude Code: se guardan en <code>~/.claude/commands</code>; después reinicia tu sesión o escribe <code>/clear</code>. Codex: se guardan en <code>~/.agents/skills</code> y se escriben <code>$po-plan</code>, <code>$tarea</code>, <code>$oficina</code>, <code>$revisar</code> (abre un chat nuevo). En Codex, <code>$po-plan</code> crea las tareas directamente, sin la consulta al equipo ni la cadena de QA. Experimental.</p>
    <table class="acttbl"><tr><th>Escribe</th><th>Qué hace</th></tr>
      <tr><td><code>/PO-Plan Quiero un modo oscuro</code></td><td>El Product Owner planifica con el equipo y reparte tareas.</td></tr>
      <tr><td><code>/tarea qa-login | Probar el registro</code></td><td>Crea una tarea para ese agente.</td></tr>
      <tr><td><code>/oficina</code></td><td>Te cuenta quién hace qué.</td></tr>
      <tr><td><code>/revisar</code></td><td>Repasa lo que está «En revisión».</td></tr></table>
    <h3>Frases para pegar (cambia los nombres por los tuyos)</h3>
    ${phrase('Usa el subagente qa-login para probar el formulario de registro')}
    ${phrase('Cuando termines, dime en palabras simples qué hiciste y qué falta')}
    <p class="mut small">Útiles de Claude Code: <code>/agents</code> (ver subagentes), <code>/hooks</code> (ver la conexión), <code>/clear</code> (empezar limpio).</p>`;

  function openHelp(tab = 'start') {
    const tabs = [['start', '🚀 Empezar'], ['buttons', '🔘 Botones'], ['chat', '⌨ Comandos'], ['manual', '📖 Manual']];
    openModal(`<div class="htabs" role="tablist" aria-label="Ayuda">${tabs.map(([id, n]) => `<button data-htab="${id}" role="tab" aria-selected="${id === tab}" class="${id === tab ? 'on' : ''}">${n}</button>`).join('')}</div><div id="hbody"></div>`, 'help', true);
    const body = $('#hbody');
    const show = async (id) => {
      mbody.querySelectorAll('[data-htab]').forEach((b) => { b.classList.toggle('on', b.dataset.htab === id); b.setAttribute('aria-selected', b.dataset.htab === id ? 'true' : 'false'); });
      if (id === 'start') body.innerHTML = HELP();
      else if (id === 'buttons') body.innerHTML = BUTTONS;
      else if (id === 'chat') {
        body.innerHTML = CHAT();
        const st = await (await fetch('/api/commands')).json().catch(() => null);
        if (st && st.commands && $('#cmdState')) $('#cmdState').textContent = st.commands.every((c) => c.installed) ? '✔ Ya están instalados' : 'Aún no instalados';
        $('#cmdInstall').onclick = () => installCmds($('#cmdState'), $('#cmdInstall'));
      } else {
        body.innerHTML = '<p class="mut">Cargando…</p>';
        try { const t = await (await fetch('/api/readme')).text(); body.innerHTML = '<div class="manual">' + mdToHtml(t) + '</div>'; } catch { body.innerHTML = '<p>No pude cargar el manual.</p>'; }
      }
    };
    mbody.onclick = async (e) => {
      const b = e.target.closest('[data-htab]'); if (b) show(b.dataset.htab);
      const c = e.target.closest('[data-copy]'); if (c) flash(c, (await copyText(c.dataset.copy)) ? '✔ Copiado' : 'No se pudo');
    };
    show(tab);
  }
  $('#btnHelp').onclick = () => openHelp('start');
