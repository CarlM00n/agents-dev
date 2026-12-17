'use strict';
// Agent Office — une y expone window.ExtraUI e inicializa (onState: avisos, banner de conversación larga y refresco por pestaña).
// Se carga al final, después de ui-modals/help/agents/reports/board/meetings .js. NO define pantallas propias.
  let lastAct = 0, lastRows = 0;
  const hiddenLong = new Set(); // sesiones cuyo aviso ocultaste (se recuerda al recargar)
  try { JSON.parse(localStorage.getItem('ao-hidden-long') || '[]').forEach((x) => hiddenLong.add(x)); } catch { /* sin almacenamiento: queda en memoria */ }
  function onExtraState() {
    wlMaybe();
    pvOnState();
    gmOnState();
    cplOnState();
    let aw = document.getElementById('authWarn');
    if (S.settings && S.settings.authWarn) {
      if (!aw) { aw = document.createElement('div'); aw.id = 'authWarn'; aw.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;background:#7a5a00;color:#fff;padding:8px 12px;border-radius:8px;font-size:13px;text-align:center'; document.body.appendChild(aw); }
      aw.textContent = '⚠ Un hook de Claude Code llegó sin permiso. Recarga VS Code para actualizar los hooks.';
    } else if (aw) aw.remove();
    let lc = document.getElementById('longChat');
    const longs = ((S.settings || {}).longChats || []).filter((l) => !hiddenLong.has(l.sessionId));
    if (longs.length) {
      if (!lc) { lc = document.createElement('div'); lc.id = 'longChat'; lc.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:9998;background:#1f4f7a;color:#fff;padding:8px 12px;border-radius:8px;font-size:13px;text-align:center'; document.body.appendChild(lc); }
      lc.style.bottom = aw ? '48px' : '8px';
      lc.textContent = ''; longs.forEach((l) => { const d = document.createElement('div'); d.textContent = `Tu conversación en «${l.folder}» va larga (≈${l.tokens.toLocaleString('es')} tokens, cálculo aproximado). Conviene escribir /compact `; const x = document.createElement('button'); x.textContent = '×'; x.title = 'Ocultar'; x.setAttribute('aria-label', 'Ocultar aviso'); x.onclick = () => { hiddenLong.add(l.sessionId); try { localStorage.setItem('ao-hidden-long', JSON.stringify([...hiddenLong].slice(-30))); } catch { /* sin almacenamiento */ } d.remove(); if (!lc.childNodes.length) lc.remove(); }; d.appendChild(x); lc.appendChild(d); });
    } else if (lc) lc.remove();
    $('#btnDemoClear').hidden = !S.agents.some((a) => a.source === 'demo');
    const cs = $('#ctxState'); if (cs && S.settings) cs.textContent = S.settings.ctxSaved ? (S.settings.ctxAuto ? ' ✔ Guardado · se mantiene al día' : ' ✔ Guardado · actualización apagada') : '';
    renderDue();
    renderParallel();
    if (!$('#tab-board').hidden) renderTasks();
    if (!$('#tab-reports').hidden) renderReports();
    const now = Date.now();
    if (modalKind === 'activity' && now - lastAct > 2500) { lastAct = now; renderActivity(); }
    if (M.active && !$('#tab-meetings').hidden && now - lastRows > 4000) {
      lastRows = now;
      api('GET', '/api/meetings/active').then((a) => { if (a.rows && M.active && $('#mtTable')) { if (a.active) Object.assign(M.active, { askedAt: a.active.askedAt, askedTo: a.active.askedTo, reports: a.active.reports }); M.rows = a.rows; $('#mtTable').innerHTML = rowsTable(); const s = $('#mtAskState'); if (s) s.innerHTML = askState(); } });
    }
  }
  window.ExtraUI = { short10, shortDone, chooseSetup, onState: onExtraState, openMeetings, renderTasks, renderReports, openActivity, regAction, openModal, closeModal };
  connect(); // conexión en vivo (app.js): solo cuando ya están cargadas todas las pantallas
