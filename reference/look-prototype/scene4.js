import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { loadUnit } from '/page/unit.js';

const PH = '/dl/ph/models/';
const FILES = Object.fromEntries((await (await fetch('/page/units.json')).json()).map(u => [u.id, u]));

// ---------- unit definitions (sample) ----------  h: height in tiles, cap: max footprint, fly: lift, ring: ground ring radius
const UNITS = {
  dwarf:     { id: 'dwarf-blacksmith', h: 1.0, cap: 1.25 },
  monowheel: { id: 'monowheel-bot', h: 1.05 },
  turret:    { id: 'roboturret', h: 0.8, cap: 1.5, ring: 0.5 },
  brassbot:  { id: 'humanoid-robot-steampunky', h: 1.2 },
  steambot:  { id: 'steambot-stylized-steampunk-robot', h: 0.62, cap: 1.25, fly: 0.5, tint: 0xcdb891 },
  destroyer: { id: 'destroyer', h: 1.45, ring: 0.5 },
  primo:     { id: 'primo', h: 1.12 },
  calibur:   { id: 'calibur', h: 1.2, cap: 1.5 },
  crooked:   { id: 'crooked', h: 1.25, ring: 0.5 },
  lurker:    { id: 'lurker', h: 1.2 },
  guard:     { id: 'royalguard-handpainted-pbr', h: 1.2 },
  swordman:  { id: 'the-swordman', h: 1.15 },
  viking:    { id: 'stylized-viking', h: 1.15 },
  mage:      { id: 'stylized-old-mage-animated-character', h: 1.12 },
  lich:      { id: 'lich', h: 1.3 },
  cherub:    { id: 'red-cherub', h: 1.5, cap: 1.5, ring: 0.52 },
  werewolf:  { id: 'werewolf-stylized-animated', h: 1.25, cap: 1.35, ring: 0.5 },
  owlbear:   { id: 'owlbear', h: 1.35, ring: 0.5 },
  bull:      { id: 'bull-knight', h: 1.3, cap: 1.5, ring: 0.52 },
  orc:       { id: 'orc-berserk', h: 1.2, cap: 1.6 },
  goblin:    { id: 'goblin', h: 0.85 },
  plague:    { id: 'plague-doctor', h: 1.2 },
  maw:       { id: 'flint-maw', h: 1.1, cap: 1.5, fly: 0.35 },
  forester:  { id: 'forester', h: 1.2, cap: 1.4 },
};

// col 0..7 (left→right), row 0..7 (my side 0 → their side 7)
const BOARD = [
  { u: 'destroyer', c: 5, r: 3, a: 'Attack1', t: 0.3, hp: .93, mp: .3,  star: 1, face: [5, 4] },
  { u: 'guard',     c: 3, r: 3,               t: 0,   hp: .72, mp: .55, star: 2, face: [3, 4] },
  { u: 'swordman',  c: 4, r: 3,               t: 1.2, hp: .48, mp: .9,  star: 2, face: [4, 4] },
  { u: 'monowheel', c: 2, r: 3, a: 'Attack2', t: 0.5, hp: 1,   mp: .15, star: 1, face: [2, 4] },
  { u: 'brassbot',  c: 6, r: 2,               t: 1.0, hp: 1,   mp: .62, star: 1, face: [6, 4] },
  { u: 'dwarf',     c: 4, r: 1,               t: 0,   hp: .85, mp: .6,  star: 2, face: [3, 4] },
  { u: 'turret',    c: 1, r: 1,               t: 1.2, hp: 1,   mp: .4,  star: 1, face: [2, 5] },
  { u: 'steambot',  c: 6, r: 0,               t: 2.0, hp: 1,   mp: .8,  star: 1, face: [5, 5] },
  { u: 'bull',      c: 5, r: 4, foe: 1,               t: 1.0, hp: .66, mp: .4,  star: 2, face: [5, 3] },
  { u: 'werewolf',  c: 3, r: 4, foe: 1, a: 'Attack',  t: 0.7, hp: .35, mp: .7,  star: 2, face: [3, 3] },
  { u: 'orc',       c: 4, r: 4, foe: 1,               t: 0.5, hp: .2,  mp: .5,  star: 1, face: [4, 3] },
  { u: 'owlbear',   c: 2, r: 4, foe: 1,               t: 0.8, hp: .9,  mp: .2,  star: 1, face: [2, 3] },
  { u: 'goblin',    c: 6, r: 4, foe: 1, a: 'Attack One Handed', t: 0.35, hp: 1, mp: .1, star: 1, face: [6, 2] },
  { u: 'lich',      c: 3, r: 6, foe: 1,               t: 1.5, hp: .58, mp: .95, star: 2, face: [3, 3] },
  { u: 'plague',    c: 5, r: 6, foe: 1,               t: 1.0, hp: 1,   mp: .45, star: 1, face: [5, 3] },
  { u: 'cherub',    c: 1, r: 5, foe: 1,               t: 2.0, hp: .8,  mp: .5,  star: 1, face: [1, 2] },
];
const BENCH = [
  { u: 'calibur', s: 0, star: 1 }, { u: 'crooked', s: 1, star: 1 }, { u: 'lurker', s: 2, star: 1 }, { u: 'primo', s: 4, star: 1 }, { u: 'mage', s: 5, star: 1 }, { u: 'viking', s: 6, star: 2 },
];
const TEAM = { me: 0x2bb8a0, foe: 0xd8483e };

// ---------- 렌더러 ----------
const canvas = document.getElementById('gl');
const R = new THREE.WebGLRenderer({ canvas, antialias: true });
R.setPixelRatio(window.devicePixelRatio); R.setSize(innerWidth, innerHeight);
R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x070504); scene.fog = new THREE.Fog(0x070504, 22, 50);
const cam = new THREE.PerspectiveCamera(33, innerWidth / innerHeight, 0.1, 200);
const Q = new URLSearchParams(location.search);
if (Q.get('cam') === 'close') { cam.fov = 26; cam.position.set(6.4, 3.6, 5.6); cam.lookAt(0.4, 0.75, -0.6); cam.updateProjectionMatrix(); }
else if (Q.get('cam') === 'left') { cam.fov = 26; cam.position.set(-7.2, 3.4, 4.6); cam.lookAt(0.6, 0.7, 0.9); cam.updateProjectionMatrix(); }
else if (Q.get('cam') === 'wide') { cam.fov = 50; cam.position.set(0, 26, 22); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix(); }
else { cam.fov = +(Q.get('fov') || 30); cam.position.set(0, +(Q.get('cy') || 15.6), +(Q.get('cz') || 16.2)); cam.lookAt(0, 0, +(Q.get('lz') || 2.2)); cam.updateProjectionMatrix(); }
if (Q.get('hud') === '0') document.body.classList.add('nohud');

scene.add(new THREE.HemisphereLight(0xffe2bd, 0x20140c, 0.3));
new HDRLoader().load('/page/tex/env/drachenfels_cellar_1k.hdr', t => { t.mapping = THREE.EquirectangularReflectionMapping; scene.environment = t; scene.environmentIntensity = 0.55; });
const key = new THREE.SpotLight(0xffe4c4, 1150, 70, 0.78, 0.9, 1.5); key.position.set(-7, 17, 9); key.target.position.set(0, 0, 0.6); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; key.shadow.camera.near = 4; key.shadow.camera.far = 40; scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x7d9fd6, 1.25); rim.position.set(9, 7, -11); scene.add(rim);
const fill = new THREE.DirectionalLight(0xffc48a, 0.35); fill.position.set(6, 5, 12); scene.add(fill);

const TL = new THREE.TextureLoader();
function pbr(id, rx = 1, ry = 1, extra = {}) {
  const t = (f, srgb) => { const x = TL.load(`/page/tex/${id}/${f}.jpg`); if (srgb) x.colorSpace = THREE.SRGBColorSpace; x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rx, ry); x.anisotropy = 8; return x; };
  const arm = t('arm');
  return new THREE.MeshStandardMaterial({ map: t('diff', true), normalMap: t('nor'), roughnessMap: arm, metalnessMap: arm, aoMap: arm, roughness: 1, metalness: 1, ...extra });
}

// ---------- 탁자와 말판 ----------
const TABLE_Y = -0.42;
const table = new THREE.Mesh(new THREE.PlaneGeometry(96, 64), pbr('wood_table_large', 4.5, 3, { color: 0x6e6460 }));
table.rotation.x = -Math.PI / 2; table.position.y = TABLE_Y; table.receiveShadow = true; scene.add(table);

const oak = pbr('dark_wooden_planks', 1.6, 0.3, { color: 0x6a5a4c });
const iron = pbr('rust_coarse_01', 1, 1, { color: 0x4a4038, metalness: 1, roughness: 0.9 });
const ironPlain = new THREE.MeshStandardMaterial({ color: 0x2a2623, metalness: 0.85, roughness: 0.5 });
const frame = new THREE.Mesh(new RoundedBoxGeometry(9.9, 0.56, 9.9, 3, 0.05), pbr('dark_wooden_planks', 1.2, 1.2, { color: 0x6a5a4c }));
frame.position.y = TABLE_Y + 0.28; frame.castShadow = frame.receiveShadow = true; scene.add(frame);
const TOP = TABLE_Y + 0.56; // 틀 윗면
// 쇠 테두리
for (const [w, d, x, z] of [[8.5, 0.16, 0, -4.17], [8.5, 0.16, 0, 4.17], [0.16, 8.5, -4.17, 0], [0.16, 8.5, 4.17, 0]]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), iron); m.position.set(x, TOP + 0.03, z); m.castShadow = m.receiveShadow = true; scene.add(m); }
// 모서리 쇠 꺾쇠와 징
const rivetG = new THREE.SphereGeometry(0.055, 12, 8);
for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
  for (const [w, d, ox, oz] of [[1.5, 0.34, -0.58, 0], [0.34, 1.5, 0, -0.58]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), iron); m.position.set(sx * (4.75 + ox), TOP + 0.02, sz * (4.75 + oz)); m.castShadow = m.receiveShadow = true; scene.add(m);
    for (const k of [-0.36, 0, 0.36]) { const rv = new THREE.Mesh(rivetG, ironPlain); rv.scale.y = 0.6; rv.position.set(m.position.x + (w > d ? k * w : 0), TOP + 0.05, m.position.z + (w > d ? 0 : k * d)); scene.add(rv); }
  }
}
// 돌 타일
const tilePos = (c, r) => new THREE.Vector3(c - 3.5, TOP + 0.06, 3.5 - r);
const TILE_Y = TOP + 0.06;
const stoneDark = pbr('granite_tile', 1, 1, { color: 0x5e5f66 }), stoneLight = pbr('granite_tile', 1, 1, { color: 0x9a9388 });
const tileBase = new RoundedBoxGeometry(0.965, 0.16, 0.965, 2, 0.025);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
  const light = (r + c) % 2 === 1, g = tileBase.clone(), uv = g.attributes.uv;
  const sc = 0.17, ou = 0.02 + rnd() * 0.8, ov = 0.02 + rnd() * 0.8;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ou + uv.getX(i) * sc, ov + uv.getY(i) * sc);
  const m = new THREE.Mesh(g, light ? stoneLight : stoneDark); m.position.set(c - 3.5, TILE_Y - 0.08 - rnd() * 0.012, 3.5 - r); m.receiveShadow = true; scene.add(m);
}
// 진영 경계: 판 가운데 박아 넣은 쇠띠
const mid = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.02, 0.05), new THREE.MeshStandardMaterial({ color: 0x9c7a34, metalness: 0.9, roughness: 0.4 })); mid.position.set(0, TILE_Y + 0.004, 0); scene.add(mid);

// 대기석: 가죽을 댄 쇠테 선반
const rail = new THREE.Mesh(new RoundedBoxGeometry(9.9, 0.34, 1.42, 3, 0.05), oak); rail.position.set(0, TABLE_Y + 0.17, 5.72); rail.castShadow = rail.receiveShadow = true; scene.add(rail);
const BENCH_Y = TABLE_Y + 0.34;
const pad = new THREE.Mesh(new THREE.BoxGeometry(9.3, 0.03, 1.0), pbr('brown_leather', 5, 0.6, { color: 0x6e5a48 })); pad.position.set(0, BENCH_Y + 0.012, 5.72); pad.receiveShadow = true; scene.add(pad);
const benchPos = s => new THREE.Vector3(s * 1.13 - 3.955, BENCH_Y + 0.03, 5.72);
for (let s = 0; s < 8; s++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.022, 8, 44), ironPlain); ring.rotation.x = Math.PI / 2; ring.position.copy(benchPos(s)); scene.add(ring); }


// ---------- units ----------
const US = +(Q.get('us') || 0.96); // global unit scale against the 1.0 tile
async function spawn(key, { a, t = 0, scale = 1 } = {}) {
  const def = UNITS[key], f = FILES[def.id];
  const obj = await loadUnit(f.url, { height: def.h * scale * US, clip: a ?? f.clip ?? 0, t, hide: f.hide || [], face: f.face || 0, tint: def.tint ?? null });
  const sz = obj.userData.size, wide = Math.max(sz.x, sz.z);
  if (def.cap && wide > def.cap * scale * US) obj.scale.setScalar(def.cap * scale * US / wide);
  const holder = new THREE.Group(); holder.add(obj); if (def.fly) obj.position.y = def.fly * scale;
  holder.userData = { def, h: sz.y * obj.scale.y + (def.fly || 0) * scale, obj };
  return holder;
}
const starScale = s => 1 + (s - 1) * 0.12;
// team marker: a flat glowing ring on the tile, no physical base
function addRing(holder, team, r = 0.42) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.86, r, 48), new THREE.MeshBasicMaterial({ color: TEAM[team], transparent: true, opacity: 0.85, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.012; holder.add(m);
  const g = new THREE.Mesh(new THREE.CircleGeometry(r * 0.86, 40), new THREE.MeshBasicMaterial({ color: TEAM[team], transparent: true, opacity: 0.12, depthWrite: false }));
  g.rotation.x = -Math.PI / 2; g.position.y = 0.01; holder.add(g);
}

// ---------- 소품 (실제 치수 비율을 유지: 1m = PS) ----------
const PS = 13, gl = new GLTFLoader(), cache = new Map();
const loadGL = url => { if (!cache.has(url)) cache.set(url, new Promise((ok, no) => gl.load(url, ok, undefined, no))); return cache.get(url); };
async function prop(id, { pos, ry = 0, s = 1, pick, rz = 0, rx = 0, lift = 0 }) {
  const src = (await loadGL(`${PH}${id}/${id}.gltf`)).scene; let g = src.clone(true);
  if (pick !== undefined) { const one = g.getObjectByName(pick) || g.children[0]; one.position.set(0, 0, 0); g = new THREE.Group(); g.add(one); }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const wrap = new THREE.Group(); wrap.add(g); g.updateMatrixWorld(true);
  let b = new THREE.Box3().setFromObject(g); const c = b.getCenter(new THREE.Vector3()); g.position.x -= c.x; g.position.z -= c.z; g.position.y -= b.min.y;
  wrap.scale.setScalar(PS * s); wrap.rotation.set(rx, ry, rz); wrap.position.set(pos[0], TABLE_Y + lift, pos[1]); scene.add(wrap);
  wrap.userData.h = (b.max.y - b.min.y) * PS * s; return wrap;
}
function glowTex(rgb, core = 0.18) { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(core, `rgba(${rgb},0.85)`); g.addColorStop(0.5, `rgba(${rgb},0.2)`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const sprite = (map, x, y, z, s, op = 1, add = true) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false, transparent: true, opacity: op })); sp.position.set(x, y, z); sp.scale.set(s, s, 1); scene.add(sp); return sp; };
const flameT = glowTex('255,170,70');
// 촛대의 초 끝 위치 찾기: 높은 정점부터 훑어 서로 떨어진 봉우리를 고른다
function tips(wrap) { wrap.updateMatrixWorld(true); const pts = []; const v = new THREE.Vector3();
  wrap.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i += 3) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pts.push(v.clone()); } });
  pts.sort((a, b) => b.y - a.y); const top = pts[0].y, floor = TABLE_Y + (top - TABLE_Y) * 0.6, out = [];
  for (const p of pts) { if (p.y < floor) break; if (out.every(q => Math.hypot(q.x - p.x, q.z - p.z) > 0.42)) out.push(p); if (out.length >= 9) break; }
  return out; }
function flame(x, y, z, power = 60, size = 1.6) { const p = new THREE.PointLight(0xff9a45, power, 30, 1.8); p.position.set(x, y, z); scene.add(p); sprite(flameT, x, y, z, size, 0.95); sprite(flameT, x, y, z, size * 3.2, 0.22); }


// ---------- assemble ----------
const bars = document.getElementById('bars'); const tracked = []; const NOUNITS = Q.get('units') === '0';
async function build() {
  const jobs = [];
  if (!NOUNITS) for (const b of BOARD) jobs.push(spawn(b.u, { a: b.a, t: b.t, scale: starScale(b.star) }).then(h => {
    h.position.copy(tilePos(b.c, b.r)); const tgt = tilePos(b.face[0], b.face[1]); h.rotation.y = Math.atan2(tgt.x - h.position.x, tgt.z - h.position.z);
    addRing(h, b.foe ? 'foe' : 'me', h.userData.def.ring || 0.42); scene.add(h); tracked.push({ h, b }); }));
  if (!NOUNITS) for (const b of BENCH) jobs.push(spawn(b.u, { t: 0.2, scale: 0.92 * starScale(b.star) }).then(h => { h.position.copy(benchPos(b.s)); h.rotation.y = 0.12; scene.add(h); tracked.push({ h, b: { ...b, bench: 1 } }); }));

  const P = [];
  P.push(prop('brass_candleholders', { pos: [-9.6, -3.0], ry: 0.5, s: 0.62, pick: 'brass_candleholder_03' }));
  P.push(prop('brass_candleholders', { pos: [-8.5, 4.9], ry: 0.2, s: 0.5, pick: 'brass_candleholder_01' }));
  P.push(prop('brass_goblets', { pos: [8.9, 5.7], ry: -0.5, s: 0.95 }));
  P.push(prop('treasure_chest', { pos: [10.8, -6.4], ry: -0.55, s: 0.5 }));
  P.push(prop('ornate_medieval_dagger', { pos: [7.4, 8.6], ry: 0.5, rz: Math.PI / 2, s: 1.1, lift: 0.14 }));
  P.push(prop('vintage_pocket_watch', { pos: [-6.9, 7.9], ry: -0.4, rx: -Math.PI / 2, s: 1.5, lift: 0.1 }));
  P.push(prop('wine_barrel_01', { pos: [-6.5, -17], ry: 0.4, s: 1.0 }));
  P.push(prop('seadogs_compass', { pos: [6.6, -7.6], ry: 0.9, s: 1.6 }));
  const props = await Promise.all(P.map(p => p.catch(e => { console.error('PROP', e.message); return null; })));
  const done = await Promise.allSettled(jobs); for (const d of done) if (d.status === 'rejected') console.error('UNIT', String(d.reason).slice(0, 200));
  window.__info = { units: tracked.map(({ h, b }) => [b.u, +h.userData.h.toFixed(2)]) };
  if (props[0]) for (const tip of tips(props[0])) flame(tip.x, tip.y + 0.22, tip.z, 14, 0.75);
  if (props[1]) for (const tip of tips(props[1])) flame(tip.x, tip.y + 0.2, tip.z, 40, 0.8);

  await new Promise(r => setTimeout(r, 1500)); // texture decode
  R.render(scene, cam);
  for (const { h, b } of tracked) { if (b.bench) continue; const p = h.position.clone(); p.y += h.userData.h + 0.2; p.project(cam);
    const el = document.createElement('div'); el.className = 'bar' + (b.foe ? ' foe' : ''); el.style.left = ((p.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - p.y) / 2 * innerHeight) + 'px';
    el.innerHTML = `<div class="stars">${'★'.repeat(b.star)}</div><div class="hp"><i style="width:${b.hp * 100}%"></i></div><div class="mp"><i style="width:${b.mp * 100}%"></i></div>`; bars.appendChild(el); }
  if (window.__hud) await window.__hud({ portrait, NOUNITS });
  await new Promise(r => setTimeout(r, 400)); R.render(scene, cam);
  window.__done = true;
}

// ---------- shop portraits ----------
async function portrait(key) {
  const pr = portrait.r || (portrait.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })); pr.setSize(360, 300); pr.outputColorSpace = THREE.SRGBColorSpace; pr.toneMapping = THREE.ACESFilmicToneMapping;
  const s = new THREE.Scene(); s.add(new THREE.HemisphereLight(0xffe9cf, 0x40332a, 1.1)); const d = new THREE.DirectionalLight(0xffe6c0, 2.6); d.position.set(-3, 4, 4); s.add(d); const r2 = new THREE.DirectionalLight(0x86a8dd, 1.2); r2.position.set(4, 3, -4); s.add(r2);
  const h = await spawn(key, { t: 0.3 }); h.rotation.y = 0.5; s.add(h);
  const H = h.userData.h, c = new THREE.PerspectiveCamera(22, 1.2, 0.1, 50); c.position.set(0.1, H * 0.72, H * 2.1 + 0.5); c.lookAt(0, H * 0.62, 0); pr.render(s, c); return pr.domElement.toDataURL();
}
build().catch(e => { console.error('BUILD FAIL', e); window.__done = true; });
