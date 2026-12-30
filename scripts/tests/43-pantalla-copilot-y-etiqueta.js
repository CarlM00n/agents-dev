'use strict';
// En PANTALLA: (1) «GitHub Copilot» en la bienvenida y en «Ajustes → Tu IA» (casilla aparte, conectar, quitar, textos honestos, combinada con Gemini)
// y (2) la etiqueta visible de IA «nombre(ia)» en lista, ficha, 2D, 3D, dueño de tareas, «Asignar a…», reuniones y filtros, a 360 y 725 px.
// Chrome sin cabeza (se SALTA si no hay). Puertos propios 4772-4775, HOME temporal. NO prueba un Copilot real ni lector de pantalla.
// La etiqueta es SOLO de pantalla: se comprueba que name, alias y claves del servidor no cambian. OFFICE_SHOTS=carpeta guarda capturas.
module.exports = async (T) => {
  const { assert, fs, path, os } = T;
  const rd = (f) => fs.readFileSync(path.join(T.scriptsDir, '..', 'public', f), 'utf8');
  const html = rd('index.html'), cp = rd('ui-copilot.js');
  assert.ok(html.indexOf('ui-copilot.js') > 0 && html.indexOf('ui-copilot.js') < html.indexOf('ui-provider.js') && html.includes('id="copilotBox"'), 'ui-copilot.js antes de ui-provider.js');
  assert.ok(cp.includes('Experimental · solo observa') && cp.includes('/api/copilot/connect') && cp.includes('/api/copilot/disconnect'), 'etiqueta y rutas');
  // sin nombres globales repetidos entre los scripts del cliente (incluye líneas con sangría) y ExtraUI sin duplicados
  const seen = new Map(), PUB = path.join(T.scriptsDir, '..', 'public');
  for (const f of fs.readdirSync(PUB).filter((x) => /^(app|ui-.*)\.js$/.test(x))) {
    for (const m of rd(f).matchAll(/^(?: {0,2})(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=)/gm)) {
      const n = m[1] || m[2];
      if (seen.has(n) && seen.get(n) !== f) assert.fail(`nombre global repetido «${n}» en ${seen.get(n)} y ${f}`);
      seen.set(n, f);
    }
  }
  for (const n of ['iaOf', 'iaNum', 'visName', 'visHtml', 'visByKey', 'visParts', 'cplOn', 'obsOnly', 'obsName']) assert.ok(seen.has(n), 'definido: ' + n);
  const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
  if (!CHROME || typeof WebSocket === 'undefined') { console.log('  ⚠ Prueba de PANTALLA omitida: no hay Chrome.'); return; }
  const { boot, browser, stop, cleanup } = require('./screen')(T, CHROME);
  const cop = require(path.join(T.scriptsDir, '..', 'lib', 'copilot.js'));
  const fits = "(()=>{const bad=[...document.querySelectorAll('.mbox:not([hidden]), #copilotBox *, #geminiBox *, #providerBox *, #wlGemSt *, #wlCopSt *, #agentList *, #taskBoard .card *')].filter(x=>x.offsetParent&&x.getBoundingClientRect().right>document.documentElement.clientWidth+1);const m=document.querySelector('#modal').hidden?null:document.querySelector('.mbox');return !bad.length&&(!m||m.scrollWidth<=m.clientWidth+1)&&document.documentElement.scrollWidth<=innerWidth+1})()";
  const clean = "!document.body.innerText.includes('${') && !document.body.innerText.includes('undefined') && !document.body.innerText.includes('()')";
  const shot = async (b, name) => { if (process.env.OFFICE_SHOTS) fs.writeFileSync(path.join(process.env.OFFICE_SHOTS, name + '.png'), Buffer.from(await b.shot(), 'base64')); };
  const text = (sel) => `((document.querySelector(${JSON.stringify(sel)})||{}).innerText||'')`;
  let port = 4771, ok = false;
  try {
    // ============================================================ PARTE 1: Copilot
    for (const w of [360, 725]) {
      const o = await boot(++port, { seed: true }), b = await browser(o.url, w), home = { home: o.home };
      const J = async (m, p, body) => (await fetch(o.url + p.replace(/^\//, ''), { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
      const st = async () => (await J('GET', '/api/state')).settings;
      assert.ok(await b.until(`${text('#mbody')}.includes('Paso 1 de 2') && !!document.querySelector('#wlCop')`), w + ': paso 1 con Copilot');
      assert.ok(await b.ev(`${text('#mbody')}.includes('GitHub Copilot') && ${text('#mbody')}.includes('Experimental · solo observa')`));
      assert.ok(await b.click('#wlCop', "document.querySelector('#wlCop').checked && document.querySelector('#wlBox input[value=none]').checked && !!document.querySelector('#wlCopConn')"), 'marcar Copilot elige «ni Claude ni Codex»');
      assert.ok(await b.ev(`${text('#wlCopSt')}.includes('Cmd+Q') && ${text('#wlCopSt')}.includes('nube de GitHub') && ${text('#mbody')}.includes('Solo uso Copilot') && document.querySelector('#wlNone').hidden`), 'textos honestos del paso 1');
      assert.ok(await b.ev(fits), w + ': paso 1 sin cortes');
      await shot(b, `cop-bienvenida-${w}`);
      // combinada: Gemini y Copilot a la vez
      await b.ev("document.querySelector('#wlGem').click()");
      assert.ok(await b.ev(`${text('#mbody')}.includes('Solo uso Gemini y Copilot')`), 'las dos juntas');
      await b.ev("document.querySelector('#wlGem').click()");
      await b.ev("document.querySelector('#wlCopConn').focus()");
      assert.ok(await b.click('#wlCopConn', `${text('#wlCopSt')}.includes('Conectada')`), 'conectar desde la bienvenida');
      assert.ok(await b.until("document.activeElement.id==='wlCop'"), 'el foco se queda junto a Copilot');
      assert.ok(cop.isConnected(home), 'archivo de hooks de Copilot creado en el HOME temporal');
      assert.ok(await b.click('#wlGo', `${text('#mbody')}.includes('Paso 2 de 2')`), 'paso 2');
      let s = await st();
      assert.ok(s.provider === 'none' && s.copilot && !s.gemini, 'solo Copilot: none + copilot ' + JSON.stringify(s));
      assert.ok(await b.ev(`${text('#mbody')}.includes('Copilot solo se observa') && !${text('#mbody')}.includes('Aún no conectaste') && !${text('#mbody')}.includes('Gemini')`), 'paso 2 honesto');
      assert.ok(await b.click('#setupDev', `${text('#mbody')}.includes('quedó anotado')`), 'equipo anotado');
      assert.ok(await b.ev(`${text('#mbody')}.includes('Con Copilot Agent Office solo observa') && !${text('#mbody')}.includes('Gemini') && !${text('#mbody')}.includes('no conectaste') && ${clean}`), 'texto del equipo');
      await b.ev("document.querySelector('#okClose').click()");
      // sin agentes: la lista vacía habla de Copilot
      await b.ev("document.querySelector('[data-tab=agents]').click()");
      // ---- Ajustes
      await b.ev("document.querySelector('[data-tab=config]').click()");
      assert.ok(await b.until(`!!document.querySelector('#cplChk') && document.querySelector('#cplChk').checked && ${text('#cplStatus')}.includes('Conectada')`), 'panel conectado');
      const honest = text('#copilotBox');
      assert.ok(await b.ev(`${honest}.includes('Cmd+Q') && ${honest}.includes('nube de GitHub') && ${honest}.includes('plan gratis') && ${honest}.includes('vista previa') && ${honest}.includes('solo observa') && ${honest}.includes('Todavía no se ha recibido')`), 'textos honestos de Ajustes');
      assert.ok(await b.ev(`${text('#providerBox')}.includes('Ni Claude Code ni Codex') && ${text('#providerBox')}.includes('solo observará a Copilot') && !${text('#providerBox')}.includes('Sin una IA conectada')`), 'Tu IA habla de Copilot');
      assert.ok(await b.ev(fits), w + ': Ajustes sin cortes');
      await b.ev("document.querySelector('#copilotBox').scrollIntoView()");
      await shot(b, `cop-ajustes-${w}`);
      // Gemini y Copilot juntas
      assert.ok(await b.click('#gmChk', "document.querySelector('#gmChk').checked"), 'marcar Gemini además');
      assert.ok(await b.until(`${text('#providerBox')}.includes('solo observará a Gemini y Copilot')`), 'las dos juntas en Tu IA');
      assert.ok(await b.click('#gmChk', "!document.querySelector('#gmChk').checked"), 'desmarcar Gemini');
      // quitar y volver a conectar, con el foco en su sitio
      await b.ev("document.querySelector('#cplRemove').focus()");
      assert.ok(await b.click('#cplRemove', `${text('#cplMsg')}.includes('ya no está conectado') && document.querySelector('#cplRemove').hidden`), 'quitar: ya no se ofrece Quitar');
      assert.ok(!cop.isConnected(home) && (await st()).copilot, 'quitar deja la casilla marcada');
      assert.ok(await b.ev("document.activeElement.id==='cplStatusP'"), 'el foco pasa al estado (no se pierde)');
      // error con «qué hacer»
      fs.mkdirSync(path.dirname(cop.hooksFile(home)), { recursive: true });
      fs.writeFileSync(cop.hooksFile(home), '{ roto');
      assert.ok(await b.click('#cplConn', `${text('#cplMsg')}.includes('Qué hacer')`), 'error con qué hacer');
      assert.ok(await b.ev(fits), w + ': error sin cortes');
      assert.ok(await b.until("document.querySelector('#cplConn').hidden && !document.querySelector('#cplRetry').hidden"), 'archivo roto: solo Reintentar, sin Conectar');
      fs.unlinkSync(cop.hooksFile(home));
      assert.ok(await b.click('#cplRetry', "!document.querySelector('#cplConn').hidden"), 'Reintentar vuelve a leer y ofrece Conectar');
      assert.ok(await b.click('#cplConn', `${text('#cplStatus')}.includes('Conectada') && ${text('#cplMsg')}.includes('Cmd+Q')`), 'volver a conectar');
      // un agente de Copilot: insignia, etiqueta y «solo observa»
      const hk = (ev, extra) => J('POST', '/api/copilot/hook', { sessionId: 'cs1', folder: 'app-gh', project: 'p1', event: ev, ...extra });
      await hk('SessionStart'); await hk('PostToolUse', { tool: 'Read' });
      await b.ev("document.querySelector('[data-tab=agents]').click()");
      assert.ok(await b.until(`${text('#agentList')}.includes('app-gh(copilot)')`), 'un agente de Copilot');
      assert.ok(await b.ev(`${text('#agentList')}.includes('app-gh(copilot)') && !!document.querySelector('#agentList .cp-badge') && ${clean}`), 'etiqueta e insignia');
      await b.ev("[...document.querySelectorAll('#agentList li.agent')].find(x=>x.innerText.includes('app-gh')).click()");
      assert.ok(await b.until("!!document.querySelector('#copyPrompt')"));
      assert.ok(await b.ev(`${text('#agentList')}.includes('solo observa a este agente de Copilot') && ${text('#agentList')}.includes('chat de Copilot') && !document.querySelector('#taskForm') && ${clean}`), 'ficha: solo observa');
      assert.ok(await b.ev(fits), w + ': ficha sin cortes');
      // desmarcar quita la conexión
      await b.ev("document.querySelector('[data-tab=config]').click()");
      assert.ok(await b.click('#cplChk', `!document.querySelector('#cplChk').checked && document.querySelector('#cplPanel').hidden && ${text('#cplOut')}.includes('ya no está conectado')`), 'desmarcar');
      s = await st();
      assert.ok(!s.copilot && !cop.isConnected(home), 'sin Copilot');
      assert.ok(await b.until(`${text('#providerBox')}.includes('Aún no tengo ninguna')`), 'vuelve el texto normal');
      assert.deepStrictEqual(b.errors(), [], w + ': sin errores de JavaScript');
      await b.close(); await stop(o);
    }

    // ============================================================ PARTE 2: etiqueta «nombre(ia)»
    for (const w of [360, 725]) {
      const o = await boot(++port, { seed: false }), b = await browser(o.url, w);
      const J = async (m, p, body) => (await fetch(o.url + p.replace(/^\//, ''), { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
      const work = path.join(o.home, 'work'), mkd = (n) => { const d = path.join(work, n); fs.mkdirSync(d, { recursive: true }); return d; };
      const LONG = 'un-proyecto-con-un-nombre-extremadamente-largo-para-probar-el-desborde-visual';
      await J('POST', '/api/provider', { provider: 'both' });
      await J('POST', '/api/gemini/connect', {}); await J('POST', '/api/copilot/connect', {});
      const claude = (sid, dir, extra) => J('POST', '/api/hook', { hook_event_name: 'SessionStart', session_id: sid, cwd: dir, ...extra });
      await claude('c1', mkd('agent-office')); await claude('c2', mkd('agent-office')); await claude('c3', mkd('otra-carpeta')); await claude('c4', mkd(LONG));
      await J('POST', '/api/hook', { hook_event_name: 'SessionStart', session_id: 'x1', cwd: mkd('con-codex'), agent_office_source: 'codex' });
      await J('POST', '/api/copilot/hook', { sessionId: 'g1', folder: 'agent-office', project: 'pp', event: 'SessionStart' });
      await J('POST', '/api/antigravity/hook', { conversationId: 'a1', folder: 'con-gemini', event: 'SessionStart' });
      await J('POST', '/api/registry', { name: 'Ayudante Registrado', kind: 'main', role: 'dev' });
      await J('POST', '/api/demo', {}); // agentes «(demo)»: nunca llevan etiqueta
      const state = async () => await J('GET', '/api/state');
      assert.ok(await b.until("S.agents.length>=8"), w + ': agentes cargados');
      const before = (await state()).agents.map((a) => [a.id, a.name, a.alias || '']);
      const names = await b.ev("JSON.stringify(S.agents.filter(a=>a.kind==='main'&&!a.placeholder).map(a=>[a.id,a.source,visName(a)]))");
      const vis = Object.fromEntries(JSON.parse(names).map(([id, src, v]) => [id, v]));
      const idOf = (src, n) => JSON.parse(names).find(([id, s, v]) => s === src && v.startsWith(n))[0];
      // reglas del texto visible
      const claudes = JSON.parse(names).filter(([id, s]) => s === 'claude-code').map((x) => x[2]).sort();
      assert.ok(claudes.includes('agent-office(claude)') && claudes.includes('agent-office(claude) #2'), 'dos chats de la misma IA y nombre: #2 · ' + claudes);
      assert.ok(claudes.includes('otra-carpeta(claude)') && claudes.some((n) => n.startsWith(LONG) && n.endsWith('(claude)')));
      assert.ok(Object.values(vis).includes('agent-office(copilot)') && Object.values(vis).includes('con-codex(codex)') && Object.values(vis).includes('con-gemini(gemini)'), 'cada IA con su paréntesis: ' + JSON.stringify(vis));
      assert.ok(await b.ev("S.agents.filter(a=>a.placeholder||a.source==='demo'||a.source==='registro'||a.source==='api'||a.kind==='sub').every(a=>visName(a)===(a.alias||a.name)&&!/\\(/.test(visName(a).replace(a.name,'')))"), 'registro, demo, api y subagentes sin paréntesis');
      assert.ok(await b.ev("visName({kind:'main',source:'claude-code',name:'x',id:'1'}).endsWith('(claude)') && visName({kind:'main',source:'nuevo-origen',name:'x',id:'2'})==='x' && visName({kind:'main',name:'x',id:'3'})==='x'"), 'sin origen o desconocido: sin paréntesis, nunca vacío');
      assert.ok(await b.ev("shortName({kind:'main',source:'copilot',name:'"+LONG+"',id:'9'}).endsWith('(copilot)') && shortName({kind:'main',source:'copilot',name:'"+LONG+"',id:'9'}).length<=27 && shortName({kind:'main',source:'claude-code',clone:true,name:'proyecto-largo-largo-largo Clon 2',id:'8'}).endsWith('(claude) Clon 2')"), '2D/3D: recorta el nombre y conserva el paréntesis');
      // lista y ficha
      await b.ev("document.querySelector('[data-tab=agents]').click()");
      assert.ok(await b.until(`${text('#agentList')}.includes('agent-office(claude) #2')`), 'lista con #2');
      assert.ok(await b.ev(`${text('#agentList')}.includes('agent-office(copilot)') && ${text('#agentList')}.includes('con-codex(codex)') && ${text('#agentList')}.includes('con-gemini(gemini)') && ${clean}`), 'lista con las cuatro IA');
      assert.ok(await b.ev("[...document.querySelectorAll('#agentList .vn')].every(x=>x.getAttribute('aria-label')&&x.title&&/, (Claude|Copilot|Codex|Gemini)( \\d+)?$/.test(x.getAttribute('aria-label')))"), 'etiqueta accesible «nombre, IA» y tooltip con el nombre completo');
      assert.ok(await b.ev("document.querySelector('#agentList .vn[aria-label=\"agent-office, Copilot\"]')!==null"), 'aria-label «agent-office, Copilot»');
      assert.ok(await b.ev(fits), w + ': lista sin desbordes con nombre largo');
      await shot(b, `et-lista-${w}`);
      const cid = idOf('claude-code', 'otra-carpeta');
      await b.ev(`document.querySelector('#agentList li.agent[data-id="${cid}"]').click()`);
      assert.ok(await b.until("!!document.querySelector('.dwho')"), 'ficha');
      assert.ok(await b.ev(`${text('.dwho')}.includes('otra-carpeta(claude)') && ${text('.dwho')}.includes('chat de Claude')`), 'ficha con etiqueta');
      assert.ok(await b.ev(fits), w + ': ficha sin desbordes');
      // 2D (canvas): se dibuja sin errores; 3D: AO.shortName conserva el paréntesis
      assert.ok(await b.ev("typeof AO.shortName==='function' && S.agents.filter(a=>a.kind==='main'&&!a.placeholder&&a.source!=='demo').every(a=>/\\)( #\\d+)?( Clon( \\d+)?)?$/.test(AO.shortName(a))||iaOf(a)==='')"), 'AO.shortName con paréntesis');
      // nada del servidor cambió (solo se muestra)
      const after = (await state()).agents.map((a) => [a.id, a.name, a.alias || '']);
      assert.deepStrictEqual(after.filter((x) => before.some((y) => y[0] === x[0])), before.filter((x) => after.some((y) => y[0] === x[0])), 'name y alias no cambian');
      assert.ok(!after.some(([, n, al]) => /\((claude|copilot|codex|gemini)\)/.test(n + al)), 'ningún nombre guardado lleva paréntesis');
      // ---- tareas: asignar por nombre, dueño, filtro y búsqueda
      const t1 = (await J('POST', '/api/tasks', { title: 'Tarea suelta de prueba' })).task || {};
      await b.ev("document.querySelector('[data-tab=board]').click()");
      assert.ok(await b.until("!!document.querySelector('[data-asg]')"), 'tarjeta con «Asignar a…»');
      const opts = await b.ev("[...document.querySelector('[data-asg]').options].map(o=>o.textContent).join('|')");
      assert.ok(opts.includes('agent-office(claude)') && opts.includes('otra-carpeta(claude)') && !opts.includes('(copilot)') && opts.includes('(codex)'), '«Asignar a…» muestra la IA; Codex recibe tareas, Copilot solo se observa: ' + opts);
      const val = await b.ev("[...document.querySelector('[data-asg]').options].find(o=>o.textContent.includes('otra-carpeta(claude)')).value");
      await b.ev(`(()=>{const s=document.querySelector('[data-asg]');s.value=${JSON.stringify(val)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      assert.ok(await b.until(`${text('#taskBoard')}.includes('otra-carpeta(claude)')`), 'el dueño sale con etiqueta');
      const tasks = (await state()).tasks;
      assert.ok(tasks.some((t) => t.title === 'Tarea suelta de prueba' && t.key === 'otra-carpeta'), 'asignar por nombre sigue funcionando: la clave es el nombre, sin paréntesis ' + JSON.stringify(tasks.map((t) => t.key)));
      // la tarea queda por clave; filtro por clave y búsqueda por el texto visible
      await J('POST', '/api/tasks', { title: 'Otra para agent-office', agent: idOf('claude-code', 'agent-office(claude)') });
      assert.ok(await b.until(`${text('#taskBoard')}.includes('Otra para agent-office')`));
      assert.ok(await b.ev("[...document.querySelector('#bFilter').options].some(o=>o.textContent.startsWith('agent-office(claude)')&&o.value==='agent-office')"), 'el filtro muestra la etiqueta pero su valor es la clave');
      await b.ev("(()=>{const f=document.querySelector('#bFilter');f.value='otra-carpeta';f.dispatchEvent(new Event('change',{bubbles:true}))})()");
      assert.ok(await b.until(`${text('#taskBoard')}.includes('Tarea suelta de prueba') && !${text('#taskBoard')}.includes('Otra para agent-office')`), 'filtro por clave');
      await b.ev("(()=>{const f=document.querySelector('#bFilter');f.value='*';f.dispatchEvent(new Event('change',{bubbles:true}))})()");
      const find = async (q) => { await b.ev(`(()=>{const i=document.querySelector('#bFind');i.value=${JSON.stringify(q)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`); };
      await find('copilot');
      assert.ok(await b.until(`!${text('#taskBoard')}.includes('Otra para agent-office') && !${text('#taskBoard')}.includes('Tarea suelta de prueba')`), '«copilot» NO encuentra una tarea cuyo dueño visible es claude (aunque Copilot tenga la misma clave)');
      await find('agent-office(claude)');
      assert.ok(await b.until(`${text('#taskBoard')}.includes('Otra para agent-office')`), 'texto visible completo');
      await find('OTRA-CARPETA');
      assert.ok(await b.until(`${text('#taskBoard')}.includes('Tarea suelta de prueba') && !${text('#taskBoard')}.includes('Otra para agent-office')`), 'sin distinguir mayúsculas');
      await find('zzz-no-existe');
      assert.ok(await b.until(`!${text('#taskBoard')}.includes('Tarea suelta de prueba') && !${text('#taskBoard')}.includes('Otra para agent-office')`), 'sin resultados');
      await find('');
      assert.ok(await b.until(`${text('#taskBoard')}.includes('Tarea suelta de prueba') && ${text('#taskBoard')}.includes('Otra para agent-office')`), 'limpiar la búsqueda');
      assert.ok(await b.ev(fits), w + ': tablero sin desbordes');
      await shot(b, `et-tablero-${w}`);
      // asignar con la lista «Nueva tarea» (por nombre) y desasignar
      await b.ev("document.querySelector('#btnNewTask').click()");
      assert.ok(await b.until("!!document.querySelector('#ntDirect select[name=agent]')"));
      assert.ok(await b.ev("[...document.querySelector('#ntDirect select[name=agent]').options].some(o=>o.textContent.includes('agent-office(claude)'))"), 'Nueva tarea: etiqueta en «Asignar a»');
      await b.ev("document.querySelector('#okClose')&&document.querySelector('#okClose').click(); closeModal && closeModal()");
      // ---- reuniones: la tabla muestra la etiqueta
      await b.ev("document.querySelector('[data-tab=meetings]').click()");
      assert.ok(await b.until(`${text('#tab-meetings')}.length > 20`) && await b.ev(clean), 'reuniones');
      assert.ok(await b.ev("(()=>{M.rows=[{name:'agent-office',kind:'main',team:'general',role:'',actions:1,live:true,done:[],results:[],files:[],doing:[],todo:[],blocked:false,waits:0,report:null},{name:'qa-tester',kind:'sub',team:'general',role:'',actions:0,done:[],results:[],files:[],doing:[],todo:[],blocked:false,waits:0,report:null}];const h=rowsTable();return h.includes('agent-office</span>')===false&&h.includes('agent-office')&&h.includes('(claude)')&&h.includes('qa-tester</b>')})()"), 'reuniones: la tabla muestra la etiqueta y los subagentes no');
      assert.deepStrictEqual(b.errors(), [], w + ': sin errores de JavaScript');
      await b.close(); await stop(o);
    }
    ok = true;
  } finally {
    const problems = await cleanup();
    if (ok) assert.deepStrictEqual(problems, [], 'limpieza: ' + problems.join('; '));
    else if (problems.length) console.error('  (limpieza tras fallo) ' + problems.join('; '));
  }
};
