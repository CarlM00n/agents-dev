// Vista 3D de Agent Office (Three.js, incluido en ./vendor: funciona sin internet).
// Lee el estado desde window.AO (lo define app.js) y dibuja la misma oficina en 3D.
// Unidades: 1 casilla = 1 unidad. x/z del mundo = x/y de la cuadrícula del editor.
// Cada equipo tiene su estilo (personajes, escritorios, monitores, suelo, decoración) y
// cada puesto puede dar un accesorio al personaje (gafas, corbata, boina, auricular).
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

const AO = window.AO;
const canvas = document.getElementById('cv3');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) {
  AO.view3d = null;
  AO.view3dError = String((e && e.message) || e);
  window.dispatchEvent(new Event('ao-3d-failed'));
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;

const FLOOR = 0.12; // altura del suelo de las salas
const GRAY = new THREE.Color('#64748b');
const COL = (hex) => new THREE.Color(/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#94a3b8');
const BUBBLE_FG = { working: '#065f46', thinking: '#1e40af', waiting: '#92400e', done: '#5b21b6', idle: '#334155' };
const SKINS = ['#f1c9a5', '#e0ac82', '#c68863', '#8d5a3b', '#5e3b27', '#f6d7bf'];
const DESKS = { wood: [0x8b6b4a, 0x7a5b3d], white: [0xe5e7eb, 0xb8c2d0], dark: [0x2f3646, 0x1f2533] };
const DEFAULT_STYLE = { hair: 'short', accessory: 'none', desk: 'wood', monitor: 'single', floor: 'tiles', decor: [] };
const styleOf = (teamId) => ({ ...DEFAULT_STYLE, ...(AO.teamOf(teamId).style || {}) });
const hash = (str) => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
const put = (g, mesh, x, y, z, shadow = true) => { mesh.position.set(x, y, z); mesh.castShadow = shadow; mesh.receiveShadow = true; g.add(mesh); return mesh; };

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
camera.position.set(14, 16, 18);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.maxPolarAngle = Math.PI / 2 - 0.06;
controls.minDistance = 4;
controls.maxDistance = 120;

// ---- luces y suelo
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1b2133, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.05);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.position.set(30, -0.002, 30);
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(200, 200, 0x1d2742, 0x141c31);
grid.position.set(30, 0.001, 30);
scene.add(grid);

// ---- etiquetas (texturas de canvas)
const texCache = new Map();
function pillTexture(text, bg, fg) {
  const key = bg + '|' + fg + '|' + text;
  let e = texCache.get(key);
  if (e) return e;
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  const font = '600 34px system-ui, "Segoe UI", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  x.font = font;
  const w = Math.ceil(x.measureText(text).width) + 36, h = 56;
  c.width = w; c.height = h;
  x.font = font;
  x.fillStyle = bg;
  x.beginPath(); x.roundRect(0, 0, w, h, h / 2); x.fill();
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  e = { tex, aspect: w / h };
  texCache.set(key, e);
  if (texCache.size > 300) { const k = texCache.keys().next().value; texCache.get(k).tex.dispose(); texCache.delete(k); }
  return e;
}
function makeSprite() {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
  sp.renderOrder = 10;
  return sp;
}
function setSprite(sp, e, h) {
  if (sp.userData.tex !== e.tex) { sp.material.map = e.tex; sp.material.needsUpdate = true; sp.userData.tex = e.tex; }
  sp.scale.set(e.aspect * h, h, 1);
}

// libera geometrías, materiales y las texturas propias (las marcadas userData.owned)
const disposeGroup = (g) => g.traverse((o) => {
  if (o.geometry) o.geometry.dispose();
  if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map && m.map.userData.owned) m.map.dispose(); m.dispose(); });
});

// ============================================================ suelos
const floorCanvas = new Map();
function floorTexture(kind, colHex, w, h) {
  const key = kind + colHex;
  let c = floorCanvas.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), team = COL(colHex);
    const tone = (f) => team.clone().multiplyScalar(f).getStyle();
    if (kind === 'wood') {
      const wood = new THREE.Color('#6b4a2f').lerp(team, 0.12);
      for (let i = 0; i < 4; i++) {
        x.fillStyle = wood.clone().multiplyScalar(i % 2 ? 0.8 : 0.95).getStyle(); x.fillRect(0, i * 32, 128, 32);
        x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 2; x.strokeRect(0, i * 32, 128, 32);
        x.strokeStyle = 'rgba(255,255,255,.07)'; x.lineWidth = 1;
        for (let k = 0; k < 4; k++) { x.beginPath(); x.moveTo(0, i * 32 + 6 + k * 6); x.lineTo(128, i * 32 + 8 + k * 6); x.stroke(); }
      }
    } else if (kind === 'carpet') {
      x.fillStyle = tone(0.24); x.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 700; i++) { x.fillStyle = tone(0.18 + ((i * 37) % 17) / 100); x.fillRect((i * 53) % 128, (i * 97) % 128, 2, 2); }
    } else { // baldosas
      x.fillStyle = tone(0.3); x.fillRect(0, 0, 128, 128);
      x.fillStyle = tone(0.38); x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64);
      x.strokeStyle = tone(0.16); x.lineWidth = 2; x.strokeRect(0, 0, 128, 128);
      x.beginPath(); x.moveTo(64, 0); x.lineTo(64, 128); x.moveTo(0, 64); x.lineTo(128, 64); x.stroke();
    }
    floorCanvas.set(key, c);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(w / 2, h / 2);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.userData.owned = true;
  return t;
}

// ============================================================ decoración
const noteColors = ['#fde047', '#86efac', '#f9a8d4', '#93c5fd'];
const BUILD = {
  plant(g, room, pz) {
    const x = room.f > 0 ? 0.5 : room.w - 0.5;
    put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.24, 12), mat(0x9a5b3a)), x, FLOOR + 0.12, pz);
    put(g, new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), mat(0x2f9e5b)), x, FLOOR + 0.5, pz);
    put(g, new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), mat(0x3fbf73)), x + 0.1, FLOOR + 0.74, pz - 0.05);
  },
  lamp(g, room, pz) {
    const x = room.f > 0 ? 0.5 : room.w - 0.5;
    put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.04, 14), mat(0x1f2533)), x, FLOOR + 0.02, pz);
    put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.15, 8), mat(0x1f2533)), x, FLOOR + 0.6, pz);
    put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.2, 0.24, 14, 1, true), mat(0xfde68a, { emissive: 0xfbbf24, emissiveIntensity: 0.8, side: THREE.DoubleSide })), x, FLOOR + 1.22, pz, false);
  },
  whiteboard(g, room, pz) {
    const f = room.f, cx = f > 0 ? 0.35 : room.w - 0.35;
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.62, 0.98), mat(0xcbd5e1)), cx, FLOOR + 1.0, pz);
    for (const dz of [-0.42, 0.42]) put(g, new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.9, 0.04), mat(0x64748b)), cx, FLOOR + 0.45, pz + dz);
    const c = document.createElement('canvas'); c.width = 256; c.height = 160;
    const x = c.getContext('2d');
    x.fillStyle = '#f8fafc'; x.fillRect(0, 0, 256, 160);
    for (let i = 0; i < 6; i++) { x.fillStyle = noteColors[i % 4]; x.fillRect(14 + (i % 3) * 80, 14 + Math.floor(i / 3) * 62, 64, 50); x.fillStyle = 'rgba(0,0,0,.35)'; for (let k = 0; k < 3; k++) x.fillRect(20 + (i % 3) * 80, 24 + Math.floor(i / 3) * 62 + k * 11, 40 - k * 6, 3); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.userData.owned = true;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.57), new THREE.MeshBasicMaterial({ map: tex }));
    face.rotation.y = f > 0 ? Math.PI / 2 : -Math.PI / 2;
    face.position.set(cx + f * 0.025, FLOOR + 1.0, pz);
    g.add(face);
  },
  bookshelf(g, room, pz) {
    const f = room.f, cx = f > 0 ? 0.18 : room.w - 0.18;
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.3, 0.92), mat(0x5b4030)), cx, FLOOR + 0.65, pz);
    const colors = [0xef4444, 0x3b82f6, 0xf59e0b, 0x22c55e, 0xa855f7, 0xe5e7eb];
    for (let row = 0; row < 3; row++) for (let j = 0; j < 7; j++) {
      const hgt = 0.22 + ((j * 7 + row * 3) % 5) * 0.025;
      put(g, new THREE.Mesh(new THREE.BoxGeometry(0.2, hgt, 0.095), mat(colors[(j + row * 2) % colors.length])), cx + f * 0.1, FLOOR + 0.12 + row * 0.4 + hgt / 2, pz - 0.39 + j * 0.13, false);
    }
  },
  server(g, room, pz) {
    const f = room.f, cx = f > 0 ? 0.32 : room.w - 0.32;
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.35, 0.62), mat(0x1b2230, { roughness: 0.5 })), cx, FLOOR + 0.675, pz);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: i % 3 === 0 ? 0xf59e0b : 0x22c55e, emissiveIntensity: 1 });
      put(g, new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.28), m), cx + f * 0.285, FLOOR + 0.2 + i * 0.15, pz - 0.12 + (i % 2) * 0.18, false);
      room.blink.push(m);
    }
  },
  coffee(g, room, pz) {
    const f = room.f, cx = f > 0 ? 0.35 : room.w - 0.35;
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.5), mat(0x8b6b4a)), cx, FLOOR + 0.275, pz);
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.26), mat(0x1f2533, { roughness: 0.4 })), cx, FLOOR + 0.73, pz);
    put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.08, 10), mat(0xf8fafc)), cx + f * 0.15, FLOOR + 0.59, pz + 0.12, false);
  },
};
const DECOR_SPOT = { plant: ['left', 2], whiteboard: ['left', 0], bookshelf: ['left', 1], lamp: ['right', 2], server: ['right', 0], coffee: ['right', 1] };

function placeDecor(g, r, st, room, col) {
  const cols = Math.max(1, Math.floor((r.w - 1) / 2));
  const rightFree = r.w - (1.2 + (cols - 1) * 2 + 1.1) >= 1.0; // ¿cabe una franja a la derecha?
  const zs = [0.9, r.h / 2, r.h - 0.8];
  const free = { left: [true, true, true], right: rightFree ? [true, true, true] : [false, false, false] };
  for (const d of st.decor) {
    if (d === 'rug') {
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(2, r.w - 1.4), Math.max(2, r.h - 1.2)), new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.7), transparent: true, opacity: 0.55, roughness: 1 }));
      rug.rotation.x = -Math.PI / 2; rug.position.set(r.w / 2, FLOOR + 0.006, r.h / 2); rug.receiveShadow = true; g.add(rug);
      continue;
    }
    const [side, idx] = DECOR_SPOT[d] || ['left', 0];
    const other = side === 'left' ? 'right' : 'left';
    const order = [[side, idx], ...[0, 1, 2].filter((i) => i !== idx).map((i) => [side, i]), ...[0, 1, 2].map((i) => [other, i])];
    const slot = order.find(([sd, i]) => free[sd][i]);
    if (!slot) continue;
    free[slot[0]][slot[1]] = false;
    room.f = slot[0] === 'left' ? 1 : -1;
    BUILD[d](g, room, zs[slot[1]]);
  }
}

// ============================================================ sala de descanso (ambiente de fiesta)
function buildBreak(g, r, spin) {
  let dj = null;
  const B = (w, h, d, c, o = {}) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c, o));
  const add = (m, x, y, z) => { m.castShadow = true; put(g, m, x, y, z); return m; };
  const zs = Math.min(r.h - 0.9, 4.4);
  // sofá a la izquierda, mirando a la sala
  add(B(0.8, 0.28, zs - 1.0, 0x7c3aed), 0.6, FLOOR + 0.14 + 0.0, 0.9 + (zs - 1.0) / 2);
  add(B(0.18, 0.62, zs - 1.0, 0x6d28d9), 0.2, FLOOR + 0.5, 0.9 + (zs - 1.0) / 2);
  for (const z of [0.9, zs - 0.1]) add(B(0.8, 0.46, 0.14, 0x5b21b6), 0.6, FLOOR + 0.3, z);
  add(B(0.78, 0.1, zs - 1.2, 0xa78bfa), 0.62, FLOOR + 0.33, 0.9 + (zs - 1.0) / 2);
  // mesita con tazas
  const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 20), mat(0xf5d0a9)); add(tbl, 1.75, FLOOR + 0.28, 0.9 + (zs - 1.0) / 2);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.28, 8), mat(0x6b4a2b)), 1.75, FLOOR + 0.14, 0.9 + (zs - 1.0) / 2);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.08, 10), mat(0xffffff)), 1.68, FLOOR + 0.34, 0.9 + (zs - 1.0) / 2);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.08, 10), mat(0xf472b6)), 1.84, FLOOR + 0.34, 0.8 + (zs - 1.0) / 2);
  // pista de baile con baldosas de colores
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d');
  const pal = ['#f472b6', '#60a5fa', '#fbbf24', '#34d399', '#a78bfa'];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { cx.fillStyle = pal[(i * 2 + j * 3) % 5]; cx.fillRect(i * 64, j * 64, 64, 64); cx.strokeStyle = 'rgba(255,255,255,.35)'; cx.strokeRect(i * 64 + 1, j * 64 + 1, 62, 62); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const dw = Math.max(2, r.w - 3.2), dh = Math.max(2, r.h - 1.6);
  const dance = new THREE.Mesh(new THREE.PlaneGeometry(dw, dh), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, emissive: 0x222233, emissiveMap: tex, emissiveIntensity: 0.35 }));
  dance.rotation.x = -Math.PI / 2; dance.position.set(2.6 + dw / 2, FLOOR + 0.008, 1.2 + dh / 2); dance.receiveShadow = true; g.add(dance);
  // bola de disco
  const ballX = 2.6 + dw / 2, ballZ = 1.2 + dh / 2;
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.9, roughness: 0.15, flatShading: true, emissive: 0x6b7280, emissiveIntensity: 0.5 }));
  put(g, ball, ballX, 2.2, ballZ); spin.push(ball);
  put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.6, 4), mat(0x9ca3af)), ballX, 2.6, ballZ);
  // barra con bebidas y cafetera, al fondo
  const bx = 2.6 + (r.w - 3.2) / 2;
  add(B(r.w - 3.2, 0.55, 0.45, 0x1f2937), bx, FLOOR + 0.275, 0.38);
  add(B(r.w - 3.2, 0.05, 0.5, 0xf5d0a9), bx, FLOOR + 0.58, 0.38);
  const dcol = [0xf472b6, 0xfbbf24, 0x34d399, 0x60a5fa, 0xa78bfa, 0xef4444];
  for (let i = 0; i < 6; i++) add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22 + (i % 2) * 0.1, 10), mat(dcol[i], { roughness: 0.3 })), 2.9 + i * Math.max(0.4, (r.w - 4.2) / 6), FLOOR + 0.72, 0.38);
  add(B(0.28, 0.34, 0.26, 0x374151), r.w - 1.0, FLOOR + 0.78, 0.36);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), mat(0xef4444, { emissive: 0xef4444, emissiveIntensity: 1 })), r.w - 1.0, FLOOR + 0.9, 0.5);
  // altavoces
  for (const x of [2.2, r.w - 0.4]) { add(B(0.36, 0.8, 0.36, 0x111827), x, FLOOR + 0.4, r.h - 0.45); add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 16).rotateX(Math.PI / 2), mat(0x9ca3af)), x, FLOOR + 0.5, r.h - 0.26); }
  // globos y guirnalda
  [[0.4, 0.4, 0xf472b6], [0.55, r.h - 0.5, 0x60a5fa], [r.w - 0.3, 1.5, 0xfbbf24], [r.w - 0.35, r.h - 1.2, 0x34d399], [r.w / 2, r.h - 0.4, 0xa78bfa]].forEach(([x, z, c], i) => {
    put(g, new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), mat(c, { roughness: 0.25 })), x, 1.35 + (i % 2) * 0.25, z);
    put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.2, 4), mat(0xffffff)), x, 0.7, z);
  });
  const n = Math.max(6, Math.round(r.w * 1.5));
  for (let i = 0; i < n; i++) { const x = 0.3 + (r.w - 0.6) * i / (n - 1); const f = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 4), mat(pal[i % 5], { roughness: 0.5 })); f.rotation.x = Math.PI; put(g, f, x, 1.25 - Math.sin(Math.PI * i / (n - 1)) * 0.18, 0.06); }
  // cabina de DJ con tornamesas, en la pared derecha, y el DJ detrás
  { const bx2 = r.w - 0.95, bz = Math.min(2.9, r.h / 2);
    add(B(0.5, 0.55, 1.5, 0x111827), bx2, FLOOR + 0.275, bz);
    add(B(0.52, 0.04, 1.52, 0x1f2937), bx2, FLOOR + 0.57, bz);
    for (const dz of [-0.42, 0.42]) {
      add(B(0.4, 0.04, 0.44, 0x374151), bx2, FLOOR + 0.61, bz + dz);
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 24), mat(0x0b0f19, { roughness: 0.3 })); put(g, pl, bx2, FLOOR + 0.645, bz + dz);
      const lb = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.005, 12), mat(0xf472b6, { emissive: 0xf472b6, emissiveIntensity: 0.6 })); lb.position.set(0, 0.012, 0); pl.add(lb); spin.push(pl);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6), mat(0xd1d5db)), bx2 - 0.14, FLOOR + 0.68, bz + dz + 0.14);
    }
    add(B(0.2, 0.05, 0.3, 0x111827), bx2, FLOOR + 0.62, bz);
    for (let k = 0; k < 4; k++) put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 6), mat(k % 2 ? 0x34d399 : 0xfbbf24)), bx2 - 0.05 + (k % 2) * 0.1, FLOOR + 0.655, bz - 0.09 + Math.floor(k / 2) * 0.12);
    dj = buildAgent({ hair: 'cap', accessory: 'headset', skin: '#c68863', outfit: 'hoodie', hairCol: '#141414', pants: '#1f2937' });
    dj.m.body.color.set(0x7c3aed); if (dj.m.pocket) dj.m.pocket.color.set(0x5b21b6);
    dj.nameSp.visible = dj.roleSp.visible = dj.bubSp.visible = false;
    dj.group.position.set(r.w - 0.4, FLOOR, bz); dj.group.rotation.y = -Math.PI / 2; g.add(dj.group);
    const sp = makeSprite(); setSprite(sp, pillTexture('🎧 DJ', 'rgba(8,12,22,.88)', '#ffffff'), 0.3); sp.position.set(r.w - 0.7, 1.95, bz); g.add(sp);
  }
  // planta
  put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.24, 10), mat(0xb45309)), 0.4, FLOOR + 0.12, r.h - 0.4);
  put(g, new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), mat(0x16a34a)), 0.4, FLOOR + 0.42, r.h - 0.4);
  return dj;
}

// ============================================================ salas
const roomObjs = new Map();

function buildRoom(r) {
  const g = new THREE.Group();
  const col = COL(AO.teamColor(r.team));
  const st = styleOf(r.team);
  const room = { w: r.w, h: r.h, f: 1, blink: [] };

  const floor = new THREE.Mesh(new THREE.BoxGeometry(r.w, FLOOR, r.h), mat(col.clone().multiplyScalar(0.14)));
  floor.position.set(r.w / 2, FLOOR / 2, r.h / 2);
  floor.receiveShadow = true;
  floor.userData.roomId = r.id;
  g.add(floor);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.h), new THREE.MeshStandardMaterial({ map: floorTexture(st.floor, AO.teamColor(r.team), r.w, r.h), roughness: 0.85 }));
  top.rotation.x = -Math.PI / 2; top.position.set(r.w / 2, FLOOR + 0.002, r.h / 2); top.receiveShadow = true;
  g.add(top);

  // muros bajos con el color del equipo
  const wallH = 0.6, t = 0.1, wm = mat(col, { transparent: true, opacity: 0.5, roughness: 0.5 });
  for (const [x, z, w, d] of [[r.w / 2, 0, r.w, t], [r.w / 2, r.h, r.w, t], [0, r.h / 2, t, r.h], [r.w, r.h / 2, t, r.h]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), wm);
    m.position.set(x, FLOOR + wallH / 2, z);
    m.castShadow = true;
    g.add(m);
  }

  // escritorios, monitores y sillas según el estilo del equipo
  const [deskTop, deskLeg] = DESKS[st.desk] || DESKS.wood;
  const wood = mat(deskTop, { roughness: 0.55 }), legMat = mat(deskLeg), dark = mat(0x111827, { roughness: 0.4 }), chairM = mat(0x2b3550);
  const screens = [];
  roomSlotsLocal(r).forEach((s) => {
    const topY = FLOOR + 0.52;
    put(g, new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.7), wood), s.x + 0.55, topY, s.z + 0.35);
    const legG = new THREE.BoxGeometry(0.06, 0.5, 0.64);
    put(g, new THREE.Mesh(legG, legMat), s.x + 0.08, FLOOR + 0.25, s.z + 0.35);
    put(g, new THREE.Mesh(legG, legMat), s.x + 1.02, FLOOR + 0.25, s.z + 0.35);
    const scrM = new THREE.MeshStandardMaterial({ color: 0x0b1220, emissive: 0x000000, roughness: 0.3 });
    if (st.monitor === 'laptop') {
      put(g, new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.34), dark), s.x + 0.55, topY + 0.045, s.z + 0.4);
      const hinge = new THREE.Group(); hinge.position.set(s.x + 0.55, topY + 0.058, s.z + 0.24); hinge.rotation.x = -0.3; g.add(hinge);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.02), scrM); lid.position.y = 0.16; lid.castShadow = true; hinge.add(lid);
    } else {
      const widths = st.monitor === 'dual' ? [[-0.27, 0.3], [0.27, -0.3]] : [[0, 0]];
      put(g, new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.06), dark), s.x + 0.55, topY + 0.11, s.z + 0.16);
      for (const [dx, rot] of widths) {
        const w = st.monitor === 'dual' ? 0.5 : 0.62;
        const scr = new THREE.Mesh(new THREE.BoxGeometry(w, 0.38, 0.04), scrM);
        scr.position.set(s.x + 0.55 + dx, topY + 0.38, s.z + 0.16 + Math.abs(dx) * 0.2); scr.rotation.y = rot; scr.castShadow = true; g.add(scr);
      }
    }
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.07, 0.42), chairM), s.x + 0.55, FLOOR + 0.4, s.z + 1.2);
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.4, 0.06), chairM), s.x + 0.55, FLOOR + 0.62, s.z + 1.43);
    put(g, new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.06), dark), s.x + 0.55, FLOOR + 0.2, s.z + 1.2);
    screens.push(scrM);
  });

  const spin = [];
  let dj = null;
  if (r.team === 'break') dj = buildBreak(g, r, spin); else placeDecor(g, r, st, room, col);

  // nombre del equipo flotando sobre el muro de atrás
  const label = makeSprite();
  setSprite(label, pillTexture(AO.teamOf(r.team).name, 'rgba(8,12,22,.88)', '#ffffff'), 0.42);
  label.position.set(r.w / 2, 1.5, 0);
  g.add(label);

  // contorno que se ve al editar
  const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(r.w, 0.9, r.h)), new THREE.LineBasicMaterial({ color: 0xffffff }));
  outline.position.set(r.w / 2, 0.45, r.h / 2);
  outline.visible = false;
  g.add(outline);

  scene.add(g);
  return { group: g, floor, screens, outline, blink: room.blink, spin, dj };
}
// posiciones de escritorios relativas a la sala (reutiliza la regla de app.js)
function roomSlotsLocal(r) { return AO.roomSlots(r).map((s) => ({ x: s.dx - r.x, z: s.dy - r.y })); }

let lightKey = '';
function syncRooms(S, t) {
  const rooms = S.layout.rooms, ids = new Set(rooms.map((r) => r.id));
  for (const [id, o] of roomObjs) if (!ids.has(id)) { scene.remove(o.group); disposeGroup(o.group); roomObjs.delete(id); }
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const r of rooms) {
    const tm = AO.teamOf(r.team);
    const key = JSON.stringify([r.w, r.h, r.team, tm.color, tm.name, tm.style]);
    let o = roomObjs.get(r.id);
    if (!o || o.key !== key) {
      if (o) { scene.remove(o.group); disposeGroup(o.group); }
      o = buildRoom(r); o.key = key; roomObjs.set(r.id, o);
    }
    o.group.position.set(r.x, 0, r.y);
    o.outline.visible = AO.editMode && r.id === AO.selRoom;
    (r._slots || []).forEach((s, i) => {
      const sm = o.screens[i]; if (!sm) return;
      const st = s.agent && s.agent.status;
      const c = st === 'working' ? 0x34d399 : st === 'thinking' ? 0x60a5fa : st === 'waiting' ? 0xfbbf24 : 0x000000;
      sm.emissive.setHex(c); sm.emissiveIntensity = st ? 0.9 : 0;
    });
    o.spin.forEach((m) => { m.rotation.y = t * 1.2; });
    if (o.dj) { const d = o.dj; d.armL.rotation.set(-1.25 + Math.sin(t * 5) * 0.18, 0, 0); d.armR.rotation.set(-1.25 + Math.cos(t * 4) * 0.22, 0, 0); d.headG.rotation.set(0, 0, Math.sin(t * 4) * 0.12); d.rig.position.y = Math.abs(Math.sin(t * 4)) * 0.03; }
    o.blink.forEach((m, i) => { m.emissiveIntensity = Math.sin(t * 4 + i * 1.7) > 0.15 ? 1.2 : 0.12; });
    x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + r.w); z0 = Math.min(z0, r.y); z1 = Math.max(z1, r.y + r.h);
  }
  const lk = [x0, x1, z0, z1].join();
  if (rooms.length && lk !== lightKey) { // la luz y su sombra siguen al conjunto de salas
    lightKey = lk;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rad = Math.hypot(x1 - x0, z1 - z0) / 2 + 4;
    sun.position.set(cx + 12, 26, cz + 9); sun.target.position.set(cx, 0, cz);
    const sc = sun.shadow.camera; sc.left = -rad; sc.right = rad; sc.top = rad; sc.bottom = -rad; sc.near = 1; sc.far = 90;
    sc.updateProjectionMatrix();
  }
}

// ============================================================ agentes
const geo = {
  leg: new THREE.BoxGeometry(0.16, 0.5, 0.18).translate(0, -0.25, 0),
  torso: new THREE.CapsuleGeometry(0.22, 0.3, 4, 10),
  head: new THREE.SphereGeometry(0.2, 20, 14),
  hair: new THREE.SphereGeometry(0.215, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
  longHair: new THREE.CapsuleGeometry(0.17, 0.26, 4, 10),
  brim: new THREE.BoxGeometry(0.28, 0.025, 0.17),
  beret: new THREE.SphereGeometry(0.2, 16, 10),
  arm: new THREE.CapsuleGeometry(0.065, 0.3, 3, 8).translate(0, -0.2, 0),
  eye: new THREE.BoxGeometry(0.045, 0.05, 0.02),
  shoe: new THREE.BoxGeometry(0.17, 0.09, 0.27),
  hand: new THREE.SphereGeometry(0.065, 10, 8),
  cup: new THREE.CylinderGeometry(0.045, 0.04, 0.09, 10),
  ear: new THREE.SphereGeometry(0.04, 8, 6),
  nose: new THREE.SphereGeometry(0.03, 8, 6),
  brow: new THREE.BoxGeometry(0.07, 0.016, 0.02),
  mouth: new THREE.BoxGeometry(0.08, 0.014, 0.02),
  hat: new THREE.ConeGeometry(0.1, 0.24, 10),
  book: new THREE.BoxGeometry(0.26, 0.03, 0.18),
  neck: new THREE.CylinderGeometry(0.06, 0.07, 0.12, 10),
  hood: new THREE.SphereGeometry(0.17, 12, 8),
  pocket: new THREE.BoxGeometry(0.26, 0.1, 0.02),
  panel: new THREE.BoxGeometry(0.16, 0.34, 0.02),
  collar: new THREE.BoxGeometry(0.1, 0.05, 0.02),
  lanyard: new THREE.BoxGeometry(0.03, 0.3, 0.015),
  badge: new THREE.BoxGeometry(0.09, 0.12, 0.015),
  roll: new THREE.TorusGeometry(0.1, 0.035, 8, 14).rotateX(Math.PI / 2),
  lens: new THREE.TorusGeometry(0.05, 0.009, 8, 16),
  bridge: new THREE.BoxGeometry(0.05, 0.01, 0.01),
  band: new THREE.TorusGeometry(0.218, 0.014, 8, 24, Math.PI),
  pad: new THREE.CylinderGeometry(0.06, 0.06, 0.045, 12).rotateZ(Math.PI / 2),
  mic: new THREE.BoxGeometry(0.012, 0.012, 0.14),
  tie: new THREE.BoxGeometry(0.07, 0.22, 0.02),
  knot: new THREE.BoxGeometry(0.085, 0.05, 0.03),
  ring: new THREE.RingGeometry(0.5, 0.6, 40).rotateX(-Math.PI / 2),
};
const eyeM = new THREE.MeshBasicMaterial({ color: 0x1f2937 });
const blackM = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4 });
const agentObjs = new Map();
const lineObjs = new Map();

// aspecto de un agente: depende del estilo de su equipo, del accesorio de su puesto y de su tono de piel
// ropa según el puesto: sudadera, camisa con credencial, saco con corbata, suéter, chaleco…
const HAIRS = ['#2b1b12', '#4a2c17', '#7a4a22', '#c9a46b', '#141414', '#6b7280', '#9a3412'];
const PANTS = ['#334e7a', '#1f2937', '#6b5b45', '#3f3f46'];
const OUTFITS = { dev: 'hoodie', devops: 'hoodie', qa: 'shirt', reviewer: 'shirt', scrum: 'blazer', po: 'blazer', design: 'sweater', writer: 'sweater', analyst: 'cardigan', arch: 'vest' };
const TOPS = { shirt: '#bfdbfe', blazer: '#1e293b', sweater: '#d97706', cardigan: '#0f766e', vest: '#475569' };
function lookOf(a) {
  const st = styleOf(a.team), role = AO.roleOf(a), h = hash(a.name);
  const outfit = (role && OUTFITS[role.id]) || (a.kind === 'sub' ? 'hoodie' : 'tee');
  return { hair: st.hair, accessory: (role && role.accessory) || st.accessory, skin: SKINS[h % SKINS.length], outfit, hairCol: HAIRS[Math.floor(h / 8) % HAIRS.length], pants: PANTS[Math.floor(h / 32) % PANTS.length] };
}

function buildAgent(look) {
  const group = new THREE.Group();
  const rig = new THREE.Group(); group.add(rig);
  const m = {
    body: new THREE.MeshStandardMaterial({ roughness: 0.55 }),
    legs: new THREE.MeshStandardMaterial({ color: look.pants, roughness: 0.7 }),
    hair: new THREE.MeshStandardMaterial({ color: look.hairCol, roughness: 0.8 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 }),
    shoe: new THREE.MeshStandardMaterial({ color: look.outfit === 'hoodie' || look.outfit === 'tee' ? 0xf1f5f9 : 0x1f2937, roughness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.6 }),
    skin: new THREE.MeshStandardMaterial({ color: look.skin, roughness: 0.7 }),
    acc: new THREE.MeshStandardMaterial({ color: look.accessory === 'tie' ? 0xb91c1c : 0xbe185d, roughness: 0.6 }),
  };
  const mk = (g, mt) => { const x = new THREE.Mesh(g, mt); x.castShadow = true; return x; };
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.1, 0.5, 0); legR.position.set(0.1, 0.5, 0);
  legL.add(mk(geo.leg, m.legs)); legR.add(mk(geo.leg, m.legs));
  for (const l of [legL, legR]) { const sh = mk(geo.shoe, m.shoe); sh.position.set(0, -0.47, 0.04); l.add(sh); }
  const torso = mk(geo.torso, m.body); torso.position.y = 0.82; torso.scale.set(1, 1, 0.75);
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-0.3, 1.08, 0); armR.position.set(0.3, 1.08, 0);
  armL.add(mk(geo.arm, m.body)); armR.add(mk(geo.arm, m.body));
  for (const ar of [armL, armR]) { const hd = mk(geo.hand, m.skin); hd.position.set(0, -0.43, 0); ar.add(hd); }
  const book = mk(geo.book, mat(0x2563eb)); book.position.set(0, 0.98, 0.3); book.rotation.x = -0.5; book.visible = false; rig.add(book);
  const cup = mk(geo.cup, m.white); cup.position.set(0, -0.45, 0.09); cup.visible = false; armR.add(cup);
  const headG = new THREE.Group(); headG.position.y = 1.38;
  headG.add(mk(geo.head, m.skin));
  for (const x of [-0.2, 0.2]) { const ear = new THREE.Mesh(geo.ear, m.skin); ear.position.set(x, 0, 0); headG.add(ear); }
  const nose = new THREE.Mesh(geo.nose, m.skin); nose.position.set(0, -0.01, 0.2); headG.add(nose);
  for (const x of [-0.07, 0.07]) { const br = new THREE.Mesh(geo.brow, m.hair); br.position.set(x, 0.095, 0.185); headG.add(br); }
  const mouth = new THREE.Mesh(geo.mouth, m.dark); mouth.position.set(0, -0.085, 0.188); headG.add(mouth);
  const hat = new THREE.Mesh(geo.hat, new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.4 })); hat.position.set(0.03, 0.27, 0); hat.rotation.z = -0.15; hat.visible = false; headG.add(hat);
  for (const x of [-0.07, 0.07]) { const e = new THREE.Mesh(geo.eye, eyeM); e.position.set(x, 0.03, 0.19); headG.add(e); }

  // pelo / gorra
  if (look.hair !== 'bald') {
    const hair = mk(geo.hair, m.hair); hair.position.y = 0.02; headG.add(hair);
    if (look.hair === 'long') { const back = mk(geo.longHair, m.hair); back.position.set(0, -0.1, -0.1); back.scale.set(1, 1, 0.7); headG.add(back); }
    if (look.hair === 'cap') { const brim = mk(geo.brim, m.hair); brim.position.set(0, 0.04, 0.2); headG.add(brim); }
  }
  // accesorio (lo da el puesto o, si no, el estilo del equipo)
  if (look.accessory === 'glasses') {
    for (const x of [-0.07, 0.07]) { const l = new THREE.Mesh(geo.lens, blackM); l.position.set(x, 0.03, 0.2); headG.add(l); }
    const br = new THREE.Mesh(geo.bridge, blackM); br.position.set(0, 0.04, 0.2); headG.add(br);
  } else if (look.accessory === 'headset') {
    const band = new THREE.Mesh(geo.band, blackM); headG.add(band);
    for (const x of [-0.215, 0.215]) { const p = new THREE.Mesh(geo.pad, m.body); p.position.set(x, 0, 0); headG.add(p); }
    const mic = new THREE.Mesh(geo.mic, blackM); mic.position.set(-0.2, -0.07, 0.1); headG.add(mic);
  } else if (look.accessory === 'beret') {
    const b = mk(geo.beret, m.acc); b.scale.set(1.15, 0.36, 1.15); b.position.set(0.02, 0.17, 0); b.rotation.z = -0.2; headG.add(b);
  }
  rig.add(legL, legR, torso, armL, armR, headG);
  const neck = new THREE.Mesh(geo.neck, m.skin); neck.position.y = 1.2; rig.add(neck);
  const o2 = look.outfit;
  if (o2 === 'hoodie') {
    const hood = mk(geo.hood, m.body); hood.position.set(0, 1.2, -0.1); hood.scale.set(1.2, 0.8, 0.8); rig.add(hood);
    const pk = new THREE.Mesh(geo.pocket, m.legs); pk.position.set(0, 0.7, 0.17); pk.material = m.pocket = new THREE.MeshStandardMaterial({ roughness: 0.6 }); rig.add(pk);
  } else if (o2 === 'shirt' || o2 === 'blazer' || o2 === 'cardigan' || o2 === 'vest') {
    const panel = new THREE.Mesh(geo.panel, m.white); panel.position.set(0, 0.95, 0.165); rig.add(panel);
    for (const x of [-0.07, 0.07]) { const c = new THREE.Mesh(geo.collar, m.white); c.position.set(x, 1.15, 0.12); c.rotation.z = x < 0 ? 0.5 : -0.5; rig.add(c); }
  }
  if (o2 === 'shirt') { // credencial colgada del cuello
    const lan = new THREE.Mesh(geo.lanyard, m.acc); lan.position.set(0, 1.0, 0.18); rig.add(lan);
    const badge = new THREE.Mesh(geo.badge, m.white); badge.position.set(0, 0.82, 0.185); rig.add(badge);
  }
  if (o2 === 'sweater') { const roll = new THREE.Mesh(geo.roll, m.body); roll.position.set(0, 1.2, 0); rig.add(roll); }
  rig.userData = { cup, hat };
  if (look.accessory === 'tie') {
    const tie = new THREE.Mesh(geo.tie, m.acc); tie.position.set(0, 0.92, 0.172); rig.add(tie);
    const knot = new THREE.Mesh(geo.knot, m.acc); knot.position.set(0, 1.04, 0.168); rig.add(knot);
  }

  const ring = new THREE.Mesh(geo.ring, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
  ring.position.y = 0.02; ring.visible = false; group.add(ring);
  const nameSp = makeSprite(), roleSp = makeSprite(), bubSp = makeSprite();
  nameSp.position.y = 1.8; roleSp.position.y = 2.06; bubSp.position.y = 2.4;
  group.add(nameSp, roleSp, bubSp);
  return { group, rig, cup, hat, book, legL, legR, armL, armR, headG, ring, nameSp, roleSp, bubSp, m, phase: Math.random() * 6, seat: 0, ang: Math.PI, px: 0, pz: 0, colKey: '' };
}
function disposeAgent(o) {
  Object.values(o.m).forEach((x) => x.dispose());
  o.ring.material.dispose(); o.nameSp.material.dispose(); o.roleSp.material.dispose(); o.bubSp.material.dispose();
}

function syncAgents(S, t, dt) {
  const seen = new Set();
  for (const a of S.agents) {
    if (a._x === undefined) continue;
    seen.add(a.id);
    const look = lookOf(a), lk = [look.hair, look.accessory, look.skin, look.outfit, look.hairCol, look.pants].join('|');
    let o = agentObjs.get(a.id);
    if (o && o.lookKey !== lk) { // cambió su estilo o su puesto: se vuelve a armar el personaje
      scene.remove(o.group); disposeAgent(o); agentObjs.delete(a.id); o = null;
    }
    if (!o) {
      o = buildAgent(look); o.lookKey = lk; o.group.userData.agentId = a.id; o.px = a._x; o.pz = a._y;
      scene.add(o.group); agentObjs.set(a.id, o);
    }
    // color por equipo
    const off = a.status === 'offline';
    const col = off ? GRAY : look.outfit in TOPS ? COL(TOPS[look.outfit]) : COL(AO.teamColor(a.team)); // hoodie/camiseta: color del equipo
    const ck = col.getHexString();
    if (o.colKey !== ck) {
      o.colKey = ck; o.m.body.color.copy(col);
      if (o.m.pocket) o.m.pocket.color.copy(col).multiplyScalar(0.8);
    }
    o.group.scale.setScalar(a.kind === 'sub' ? 0.78 : 1);
    o.group.position.set(a._x, FLOOR, a._y);

    // hacia dónde mira: hacia donde camina; sentado, hacia su escritorio
    const dx = a._x - o.px, dz = a._y - o.pz; o.px = a._x; o.pz = a._y;
    const brk = a._break && !a._walking, mood = brk ? a._mood : '';
    const target = a._walking && dx * dx + dz * dz > 1e-8 ? Math.atan2(dx, dz) : brk && a._face !== undefined ? a._face : Math.PI;
    let d = target - o.ang; d = Math.atan2(Math.sin(d), Math.cos(d));
    o.ang += d * Math.min(1, dt * 12);
    o.group.rotation.y = o.ang;

    // pose y animación según el estado
    o.seat += ((a._walking ? 0 : (a._break && a._mood !== 'sit' && a._mood !== 'sitread') ? 0 : 1) - o.seat) * Math.min(1, dt * 8);
    const seat = o.seat, p = o.phase, st = a.status;
    const sw = Math.sin(t * 10 + p) * 0.7 * (1 - seat);
    o.legL.rotation.x = -seat * Math.PI / 2 + sw * 0.8;
    o.legR.rotation.x = -seat * Math.PI / 2 - sw * 0.8;
    let ax = -0.25 * seat, bx = ax, rz = 0, bob = 0, tilt = 0;
    if (a._walking) { ax = sw; bx = -sw; bob = Math.abs(Math.sin(t * 10 + p)) * 0.05; }
    else if (mood === 'dance') { ax = 0; bx = 0; o.armL.rotation.z = -(2.2 + Math.sin(t * 6 + p) * 0.5); rz = 2.2 + Math.cos(t * 6 + p) * 0.5; bob = Math.abs(Math.sin(t * 6 + p)) * 0.1; o.legL.rotation.x = Math.sin(t * 6 + p) * 0.35; o.legR.rotation.x = -Math.sin(t * 6 + p) * 0.35; tilt = Math.sin(t * 3 + p) * 0.2; }
    else if (mood === 'chat') { bx = -1.1; ax = -0.3 + Math.sin(t * 2 + p) * 0.4; tilt = Math.sin(t * 1.5 + p) * 0.15; }
    else if (mood === 'coffee') { bx = -1.2 - Math.max(0, Math.sin(t * 1.2 + p)) * 0.5; ax = -0.15; tilt = Math.sin(t * 1.2 + p) * 0.1; }
    else if (mood === 'read' || mood === 'sitread') { ax = bx = -1.15; tilt = 0.25 + Math.sin(t * 0.6 + p) * 0.05; }
    else if (mood === 'sit') { bx = -1.0 + Math.max(0, Math.sin(t * 0.8 + p)) * -0.3; ax = -0.3; tilt = Math.sin(t * 0.7 + p) * 0.08; }
    else if (st === 'working') { ax = -1.25 + Math.sin(t * 16 + p) * 0.25; bx = -1.25 + Math.cos(t * 16 + p) * 0.25; }
    else if (st === 'thinking') { ax = bx = -0.6; tilt = Math.sin(t * 2 + p) * 0.18; }
    else if (st === 'waiting') { rz = 2.7 + Math.sin(t * 9) * 0.3; bob = Math.abs(Math.sin(t * 6)) * 0.12; }
    else if (st === 'done') { rz = 2.6; }
    const zL = mood === 'dance' ? o.armL.rotation.z : 0;
    o.armL.rotation.set(ax, 0, zL); o.armR.rotation.set(bx, 0, rz);
    o.cup.visible = mood === 'chat' || mood === 'sit' || mood === 'coffee'; o.hat.visible = mood === 'dance'; o.book.visible = mood === 'read' || mood === 'sitread';
    if (st === 'done' && !a._walking) o.armL.rotation.z = -2.6;
    o.headG.rotation.set(0, 0, tilt);
    o.rig.position.y = -0.07 * seat + bob;
    o.rig.rotation.z = mood === 'dance' ? Math.sin(t * 3 + p) * 0.08 : 0;

    // anillo: blanco si está seleccionado, ámbar pulsando si te necesita
    const sel = a.id === AO.selAgent;
    o.ring.visible = sel || st === 'waiting';
    o.ring.material.color.set(sel ? 0xffffff : 0xfbbf24);
    o.ring.scale.setScalar(st === 'waiting' ? 1 + Math.sin(t * 6) * 0.12 : 1);

    // etiquetas: nombre, puesto y globo de estado
    setSprite(o.nameSp, pillTexture((a.alias || a.name).slice(0, 18), 'rgba(10,14,25,.86)', '#e6ebf5'), 0.27);
    const role = AO.roleOf(a);
    o.roleSp.visible = !!role;
    if (role) setSprite(o.roleSp, pillTexture(`${role.emoji ? role.emoji + ' ' : ''}${role.name}`, 'rgba(30,41,59,.85)', '#cbd5e1'), 0.21);
    const bt = AO.bubbleFor(a);
    o.bubSp.visible = !!bt;
    if (bt) setSprite(o.bubSp, pillTexture(bt, 'rgba(255,255,255,.96)', BUBBLE_FG[st] || '#334155'), 0.3);
  }
  for (const [id, o] of agentObjs) if (!seen.has(id)) { scene.remove(o.group); disposeAgent(o); agentObjs.delete(id); }

  // línea punteada de cada subagente hacia su agente principal
  const lineIds = new Set();
  for (const a of S.agents) {
    const child = agentObjs.get(a.id), par = a.parentId && agentObjs.get(a.parentId);
    if (!child || !par) continue;
    lineIds.add(a.id);
    let ln = lineObjs.get(a.id);
    if (!ln) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      ln = new THREE.Line(g, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.16, gapSize: 0.1 }));
      ln.frustumCulled = false; scene.add(ln); lineObjs.set(a.id, ln);
    }
    ln.material.color.copy(COL(AO.teamColor(a.team)));
    const pa = ln.geometry.attributes.position;
    pa.setXYZ(0, child.group.position.x, 1.2, child.group.position.z);
    pa.setXYZ(1, par.group.position.x, 1.2, par.group.position.z);
    pa.needsUpdate = true; ln.computeLineDistances();
  }
  for (const [id, ln] of lineObjs) if (!lineIds.has(id)) { scene.remove(ln); ln.geometry.dispose(); ln.material.dispose(); lineObjs.delete(id); }
}

// ============================================================ interacción
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR);
function aim(e) {
  const b = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}
function pickAgent(e) {
  aim(e);
  const hit = ray.intersectObjects([...agentObjs.values()].map((o) => o.group), true)[0];
  for (let o = hit && hit.object; o; o = o.parent) if (o.userData && o.userData.agentId) return o.userData.agentId;
  return null;
}
function pickRoom(e) {
  aim(e);
  const hit = ray.intersectObjects([...roomObjs.values()].map((o) => o.floor), false)[0];
  return hit ? hit.object.userData.roomId : null;
}
function groundPoint(e) { aim(e); const v = new THREE.Vector3(); return ray.ray.intersectPlane(dragPlane, v) ? v : null; }

let drag = null, down = null;
// "capture" para decidir antes que OrbitControls si arrastramos una sala o giramos la cámara
canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY };
  if (!AO.editMode || e.button !== 0) return;
  const id = pickRoom(e);
  AO.selectRoom(id);
  const r = id && AO.S.layout.rooms.find((x) => x.id === id), gp = id && groundPoint(e);
  if (r && gp) {
    drag = { id, ox: gp.x - r.x, oz: gp.z - r.y, moved: false };
    AO.dragging = true;
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
  }
}, true);
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const gp = groundPoint(e); if (!gp) return;
  if (AO.moveRoom(drag.id, Math.max(0, Math.round(gp.x - drag.ox)), Math.max(0, Math.round(gp.z - drag.oz)))) drag.moved = true;
});
const finish = (e) => {
  if (drag) { if (drag.moved) AO.commitRoom(); drag = null; AO.dragging = false; controls.enabled = true; }
  else if (!AO.editMode && down && e.type === 'pointerup' && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) AO.selectAgent(pickAgent(e));
  down = null;
};
canvas.addEventListener('pointerup', finish);
canvas.addEventListener('pointercancel', finish);
canvas.addEventListener('dblclick', () => fit());

// ============================================================ vista
function fit() {
  const rooms = AO.S.layout.rooms;
  if (!rooms.length) return;
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const r of rooms) { x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + r.w); z0 = Math.min(z0, r.y); z1 = Math.max(z1, r.y + r.h); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rad = Math.hypot(x1 - x0, z1 - z0) / 2;
  const dist = Math.max(9, (rad * 1.9) / Math.min(1, camera.aspect / 1.3));
  controls.target.set(cx, 0.3, cz);
  camera.position.set(cx + dist * 0.55, dist * 0.7, cz + dist * 0.75);
  controls.update();
}
function resize(w, h) {
  renderer.setSize(w, h, false);
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

let fitted = false, lastT = 0;
function render(t) {
  const S = AO.S, dt = Math.min(0.1, Math.max(0.001, t - lastT)); lastT = t;
  syncRooms(S, t);
  syncAgents(S, t, dt);
  if (!fitted && S.layout.rooms.length) { fitted = true; fit(); }
  controls.update();
  renderer.render(scene, camera);
}

// posición en pantalla de un agente o sala (la usan las pruebas automáticas)
const _v = new THREE.Vector3();
function screenOf(kind, id) {
  if (kind === 'agent') { const o = agentObjs.get(id); if (!o) return null; _v.copy(o.group.position); _v.y += 0.9; }
  else { const r = AO.S.layout.rooms.find((x) => x.id === id); if (!r) return null; _v.set(r.x + r.w / 2, FLOOR, r.y + r.h / 2 + 0.2); }
  _v.project(camera);
  const b = canvas.getBoundingClientRect();
  return { x: b.left + (_v.x * 0.5 + 0.5) * b.width, y: b.top + (-_v.y * 0.5 + 0.5) * b.height };
}

// acerca la cámara a un agente o a una sala
function focus(kind, id, dist = 7) {
  let c;
  if (kind === 'agent') { const o = agentObjs.get(id); if (!o) return; c = o.group.position.clone(); }
  else { const r = AO.S.layout.rooms.find((x) => x.id === id); if (!r) return; c = new THREE.Vector3(r.x + r.w / 2, 0, r.y + r.h / 2); }
  controls.target.set(c.x, 0.5, c.z);
  camera.position.set(c.x + dist * 0.45, dist * 0.8, c.z + dist * 0.85);
  controls.update();
}

AO.view3d = { render, resize, fit, screenOf, focus };
window.dispatchEvent(new Event('ao-3d-ready'));
