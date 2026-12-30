'use strict';
// Interfaz «Tu IA» (public/ui-provider.js): textos honestos, tres opciones, marca Codex y nombres globales sin repetir.
// NO prueba: el navegador real (eso se mira a mano con capturas) ni el servidor de Codex (lo cubre el archivo 21).
module.exports = async (T) => {
  const { assert, fs, path } = T;
  const pub = path.join(T.scriptsDir, '..', 'public');
  const rd = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
  const pv = rd('ui-provider.js'), html = rd('index.html'), css = rd('style.css'), app = rd('app.js');
  for (const t of ['Experimental', 'aún no llegó ningún mensaje de Codex', 'Claude Code', 'Codex (ChatGPT)', 'Las dos', 'Conectar Codex', 'Quitar de Codex',
    'Crear también mis agentes en Codex', 'No es un enlace de cuenta', 'solo observa', '/hooks', 'reinicia Codex', 'No encontré Codex en este equipo'])
    assert.ok(pv.includes(t), 'falta el texto: ' + t);
  for (const v of ["'claude'", "'codex'", "'both'"]) assert.ok(pv.includes(v), 'falta la opción ' + v);
  assert.ok(/checked/.test(pv) && pv.includes('id="pvAgents" ${keepAg ? \'checked\''), 'la casilla de agentes va marcada por defecto');
  assert.ok(pv.includes('/api/codex/status') && pv.includes("'/api/codex/' + kind") && pv.includes("provider: v"), 'usa los endpoints de Codex y guarda el proveedor');
  assert.ok(pv.includes('<legend>') && pv.includes('aria-live') && pv.includes('type="radio"'), 'accesible: fieldset, radios y aviso en vivo');
  assert.ok(/focus-visible/.test(css) && css.includes('.pv-opt') && css.includes('.cx-badge'), 'estilos de foco y marca');
  assert.ok(html.includes('id="providerBox"'), 'index.html tiene el lugar del bloque');
  assert.ok(html.indexOf('ui-provider.js') > html.indexOf('ui-meetings.js') && html.indexOf('ui-provider.js') < html.indexOf('ui-extra.js'), 'ui-provider.js va antes de ui-extra.js');
  assert.ok(rd('ui-extra.js').includes('pvOnState()'), 'ui-extra avisa al bloque');
  assert.ok(/source === 'codex'[^`]*Codex<\/span>/.test(app), 'marca Codex solo para source codex');
  // sin repetir nombres globales entre archivos de public/ (scripts clásicos con ámbito compartido)
  const seen = new Map();
  for (const f of fs.readdirSync(pub).filter((x) => /\.js$/.test(x) && x !== 'view3d.js')) {
    const names = new Set();
    for (const m of rd(f).matchAll(/^ {0,2}(?:async\s+)?function\s+(\w+)|^ {0,2}(?:const|let|var)\s+(\w+)/gm)) names.add(m[1] || m[2]);
    for (const n of names) { assert.ok(!seen.has(n), `el nombre global «${n}» está en ${seen.get(n)} y en ${f}`); seen.set(n, f); }
  }
};
