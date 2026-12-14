'use strict';
// Agent Office — pestaña Reportes: hallazgos de QA, cobertura, visor de ia-reports y mdToHtml.
// NO toca el tablero ni las reuniones.
  function mdToHtml(md) {
    const inl = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
    const out = []; let inCode = false, list = false, tbl = false, para = [], skipCode = false, item = null;
    const flushItem = () => { if (item !== null) { out.push(`<li>${inl(item)}</li>`); item = null; } };
    const flush = () => { flushItem(); if (para.length) { out.push(`<p>${inl(para.join(' '))}</p>`); para = []; } };
    const close = () => { flush(); if (list) { out.push('</ul>'); list = false; } if (tbl) { out.push('</table>'); tbl = false; } };
    for (const line of md.split('\n')) {
      if (/^```/.test(line)) {
        if (inCode) { if (!skipCode) out.push('</pre>'); inCode = false; skipCode = false; continue; }
        close(); inCode = true; skipCode = /^```\s*mermaid/i.test(line);
        out.push(skipCode ? '<p class="mut small">Diagrama: ábrelo en el README del proyecto.</p>' : '<pre>'); continue;
      }
      if (inCode) { if (!skipCode) out.push(esc(line)); continue; }
      let m;
      if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); const n = Math.min(4, m[1].length + 1); out.push(`<h${n}>${inl(m[2])}</h${n}>`); }
      else if (/^\s*---+\s*$/.test(line)) { close(); out.push('<hr>'); }
      else if (/^\s*\|/.test(line)) { if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; if (!tbl) { close(); out.push('<table class="acttbl">'); tbl = true; } out.push('<tr>' + line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => `<td>${inl(c.trim().replace(/\\\|/g, '|'))}</td>`).join('') + '</tr>'); }
      else if ((m = line.match(/^\s*[-*]\s+(.*)/)) || (m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flush(); if (tbl) close(); if (!list) { out.push('<ul>'); list = true; } item = m[1]; }
      else if (!line.trim()) close();
      else if (list && item !== null && /^\s{2,}\S/.test(line)) item += ' ' + line.trim();
      else if (list && /^\s{2,}\S/.test(line)) out.push(`<li class="cont">${inl(line.trim())}</li>`);
      else { if (list || tbl) close(); para.push(line.trim().replace(/^>\s?/, '')); }
    }
    close(); return out.join('');
  }

  // ------------------------------------------------------------------ pestaña Reportes (hallazgos de QA y cobertura por versión)
  const F_STATUS = { open: ['🟡', 'Reportado'], fixing: ['🛠', 'En corrección'], retest: ['🔁', 'En re-prueba'], closed: ['✅', 'Cerrado'] };
  const SEV = { bloqueante: ['⛔', 'sev-b'], alta: ['🔴', 'sev-a'], media: ['🟠', 'sev-m'], baja: ['🟢', 'sev-l'] };
  let repSig = '';
  // Carpeta ia-reports/: ruta, archivos por área (más nuevos primero) y lector de cada reporte
  let repOpen = '';
  const AREA_ICON = { qa: '🧪', cobertura: '📋', planes: '🎯', reuniones: '🗓' };
  async function repFolderBar(box, atEnd) {
    let info; try { info = await api('GET', '/api/reports/files'); } catch { return; }
    if (!info || !info.dir) return;
    const old = box.querySelector('#repFolder'); if (old) old.remove();
    const wrap = document.createElement('div'); wrap.id = 'repFolder'; wrap.className = 'cov';
    const files = info.files || [];
    const when = (t) => new Date(t).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });
    const list = Object.entries(info.areas || {}).map(([area, name]) => {
      const mine = files.filter((f) => f.area === area);
      return `<details class="repArea" ${mine.length ? 'open' : ''}><summary><b>${AREA_ICON[area] || '📁'} ${esc(area)}/</b> <span class="mut small">${esc(name)} · ${mine.length} archivo(s)</span></summary>
        ${mine.length ? `<ul class="small">${mine.map((f) => `<li><a href="#" data-rel="${esc(f.rel)}">${esc(f.title)}</a> <span class="mut">· ${esc(f.name)} · ${when(f.mtime)}</span></li>`).join('')}</ul>` : '<p class="mut small">Aún no hay reportes en esta área.</p>'}</details>`;
    }).join('');
    wrap.innerHTML = `<b>📁 Carpeta ia-reports/ (archivos .md)</b>
      <p class="small">Cada reporte se guarda solo como archivo, por área y por versión o mejora. Ábrelos aquí o desde el explorador de tu editor.</p>
      <p class="small"><code>${esc(info.dir)}</code> · ${info.count} archivo(s)${info.error ? ` · <span class="warn">✘ ${esc(info.error)}</span>` : ''}</p>
      <div class="row"><button id="repCopy">Copiar ruta</button><button id="repSync">Guardar ahora</button><span id="repMsg" class="mut small"></span></div>
      ${list}<div id="repView" class="manual"></div>`;
    atEnd ? box.append(wrap) : box.prepend(wrap);
    $('#repCopy').onclick = async () => { try { await navigator.clipboard.writeText(info.dir); $('#repMsg').textContent = '✔ Ruta copiada'; } catch { $('#repMsg').textContent = 'Cópiala a mano'; } };
    $('#repSync').onclick = async () => { const r = await api('POST', '/api/reports/sync'); $('#repMsg').textContent = r.ok ? '✔ Archivos al día' : failText('escribir los archivos', r, 'revisa los permisos de la carpeta de reportes.'); repFolderBar(box, atEnd); };
    const show = async (rel) => {
      repOpen = rel; const v = $('#repView');
      try { const t = await (await fetch('/api/reports/file?path=' + encodeURIComponent(rel))).text(); v.innerHTML = `<div class="row"><button id="repClose">✕ Cerrar</button><span class="mut small">${esc(rel)}</span></div>` + mdToHtml(t); $('#repClose').onclick = () => { repOpen = ''; v.innerHTML = ''; }; }
      catch { v.innerHTML = '<p class="mut">No pude abrir ese reporte.</p>'; }
    };
    wrap.querySelectorAll('a[data-rel]').forEach((el) => { el.onclick = (e) => { e.preventDefault(); show(el.dataset.rel); }; });
    if (repOpen && files.some((f) => f.rel === repOpen)) show(repOpen);
  }
  function renderReports(force) {
    const W = S.workflow || { findings: [], reports: [] };
    const sig = JSON.stringify(W);
    if (!force && sig === repSig) return;
    repSig = sig;
    const versions = [...new Set([...W.findings.map((f) => f.version), ...W.reports.map((r) => r.version)])];
    const box = $('#tab-reports');
    if (!versions.length) {
      box.innerHTML = `<h3>📊 Reportes por versión o mejora</h3><p class="mut">Aún no hay reportes. Cuando <b>QA</b> encuentre hallazgos, aquí verás —por versión o mejora— cuántos hay, en qué estado están y el <b>reporte de cobertura</b> del Scrum Master.</p>
        <ol class="small"><li>QA termina su tarea y reporta hallazgos (aunque no bloqueen).</li><li>Se avisa solo al <b>Scrum Master</b> y al <b>Product Owner</b>.</li><li>El PO arma un plan y el <b>dev-fixer</b> corrige.</li><li>QA (y <b>Ciberseguridad</b>, si hubo hallazgos de seguridad) <b>vuelven a probar</b> y el <b>Reporter</b> actualiza ROADMAP y README.</li></ol>`;
      repFolderBar(box, true); // debajo de las instrucciones
      return;
    }
    box.innerHTML = `<h3>📊 Reportes por versión o mejora</h3>` + versions.map((v) => {
      const fs_ = W.findings.filter((f) => f.version === v), rep = W.reports.find((r) => r.version === v);
      const cnt = (s) => fs_.filter((f) => f.status === s).length;
      return `<div class="verbox"><h4>🏷 ${esc(v)} <span class="mut small">${fs_.length} hallazgo(s)</span></h4>
        <div class="chips">${Object.entries(F_STATUS).map(([k, [ic, n]]) => `<span class="chipst">${ic} ${n}: <b>${cnt(k)}</b></span>`).join('')}</div>
        ${(W.conts || []).filter((c) => c.version === v && (c.scenarios || c.plan)).slice(-1).map((c) => `<div class="cov"><b>🎯 Plan del PO y puntos de vista del squad</b>${c.scenarios ? `<p><b>Escenarios considerados:</b> ${esc(c.scenarios)}</p>` : '<p class="mut small">El PO no resumió escenarios en su plan.</p>'}${c.plan ? `<p><b>Tareas:</b> ${esc(c.plan)}</p>` : ''}</div>`).join('')}
        ${rep ? `<div class="cov"><b>📋 Reporte de cobertura</b> <small class="mut">${esc(rep.by)} · ${ago(rep.at)}</small>
          <p><b>Avances:</b> ${esc(rep.avances || '—')}</p><p><b>Bugs:</b> ${esc(rep.bugs || '—')}</p><p><b>Hallazgos:</b> ${esc(rep.hallazgos || '—')}</p><p><b>Siguiente:</b> ${esc(rep.siguiente || '—')}</p></div>` : '<p class="mut small">El Scrum Master aún no entrega el reporte de cobertura de esta versión.</p>'}
        ${fs_.length ? `<div class="mtwrap"><table class="mttbl"><thead><tr><th>Sev.</th><th>Hallazgo</th><th>De</th><th>Estado</th></tr></thead><tbody>${fs_.map((f) => `<tr><td data-l="Sev."><span class="sev ${SEV[f.severity][1]}">${SEV[f.severity][0]} ${esc(f.severity)}</span></td><td data-l="Hallazgo">${f.category === 'seguridad' ? '<span class="badge" title="Hallazgo de seguridad (Ciberseguridad)">🛡 Seguridad</span> ' : ''}<b>${esc(f.title)}</b>${f.detail ? `<br><small class="mut">${esc(f.detail)}</small>` : ''}</td><td data-l="De">${esc(f.from)}</td><td data-l="Estado">${F_STATUS[f.status][0]} ${F_STATUS[f.status][1]}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
    }).join('');
    repFolderBar(box);
  }
