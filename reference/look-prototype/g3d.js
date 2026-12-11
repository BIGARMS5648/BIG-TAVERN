// G3D v4 (vertex-animated mesh) loader for three.js — spike quality.
import * as THREE from 'three';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';

let manifest = null; // lower-case path -> real path (the data set was authored on case-insensitive file systems)
export async function useManifest(url) { manifest = await (await fetch(url)).json(); }
const real = p => (manifest && manifest[p.toLowerCase()]) || p;

const texCache = new Map();
function loadTex(url) {
  url = real(url);
  if (!texCache.has(url)) {
    const L = /\.tga$/i.test(url) ? new TGALoader() : new THREE.TextureLoader();
    const t = L.load(url); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = true; t.anisotropy = 8;
    texCache.set(url, t);
  }
  return texCache.get(url);
}

const fileCache = new Map();
async function parse(url) {
  url = real(url);
  if (fileCache.has(url)) return fileCache.get(url);
  const p = (async () => {
    const res = await fetch(url); if (!res.ok) throw new Error('404 ' + url);
    const buf = await res.arrayBuffer(), dv = new DataView(buf); let o = 4;
    const dir = url.slice(0, url.lastIndexOf('/') + 1);
    const meshCount = dv.getUint16(o, true); o += 3;
    const str = off => { let s = ''; for (let i = 0; i < 64; i++) { const c = dv.getUint8(off + i); if (!c) break; s += String.fromCharCode(c); } return s; };
    const meshes = [];
    for (let m = 0; m < meshCount; m++) {
      const name = str(o); o += 64;
      const fc = dv.getUint32(o, true), vc = dv.getUint32(o + 4, true), ic = dv.getUint32(o + 8, true); o += 12;
      const diffuse = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 24; o += 4;
      const opacity = dv.getFloat32(o, true); o += 4;
      const props = dv.getUint32(o, true), texs = dv.getUint32(o + 4, true); o += 8;
      const names = []; for (let b = 0; b < 3; b++) if (texs & (1 << b)) { names.push(str(o)); o += 64; }
      const pos = new Float32Array(buf.slice(o, o + fc * vc * 12)); o += fc * vc * 12;
      const nor = new Float32Array(buf.slice(o, o + fc * vc * 12)); o += fc * vc * 12;
      let uv = null; if (texs) { uv = new Float32Array(buf.slice(o, o + vc * 8)); o += vc * 8; }
      const idx = new Uint32Array(buf.slice(o, o + ic * 4)); o += ic * 4;
      meshes.push({ name, fc, vc, ic, diffuse, opacity, props, tex: names[0] ? dir + names[0].split(/[\\/]/).pop() : null, pos, nor, uv, idx });
    }
    return meshes;
  })();
  fileCache.set(url, p); return p;
}

function material(m, team) {
  const custom = !!(m.props & 1) && m.tex;
  const mat = new THREE.MeshStandardMaterial({
    color: m.tex ? 0xffffff : new THREE.Color(...m.diffuse), roughness: 0.78, metalness: 0.0,
    side: (m.props & 2) ? THREE.DoubleSide : THREE.FrontSide, alphaTest: custom ? 0 : 0.5,
  });
  if (m.tex) mat.map = loadTex(m.tex);
  if (custom) {
    const c = new THREE.Color(team ?? 0x808080);
    mat.onBeforeCompile = sh => {
      sh.uniforms.teamColor = { value: c };
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'uniform vec3 teamColor;\nvoid main() {')
        .replace('#include <map_fragment>', `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          sampledDiffuseColor.rgb = mix( teamColor, sampledDiffuseColor.rgb, sampledDiffuseColor.a ); sampledDiffuseColor.a = 1.0;
          diffuseColor *= sampledDiffuseColor;
        #endif`);
    };
    mat.customProgramCacheKey = () => 'g3dteam';
  }
  return mat;
}

/** Returns a Group. group.userData = { frames, tris, setFrame(t01) } */
export async function loadG3D(url, { frame = 0, team } = {}) {
  const meshes = await parse(url);
  const group = new THREE.Group(); let tris = 0, frames = 1; const parts = [];
  for (const m of meshes) {
    const g = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(new Float32Array(m.vc * 3), 3), na = new THREE.BufferAttribute(new Float32Array(m.vc * 3), 3);
    g.setAttribute('position', pa); g.setAttribute('normal', na);
    if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
    g.setIndex(new THREE.BufferAttribute(m.idx, 1));
    const mesh = new THREE.Mesh(g, material(m, team)); mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh);
    parts.push({ m, pa, na, g }); tris += m.ic / 3; frames = Math.max(frames, m.fc);
  }
  const setFrame = t => {
    for (const { m, pa, na, g } of parts) {
      const f = Math.min(Math.max(t, 0), 0.9999) * (m.fc - 1), a = Math.floor(f), b = Math.min(a + 1, m.fc - 1), k = f - a, n = m.vc * 3;
      const A = a * n, B = b * n, P = pa.array, N = na.array;
      for (let i = 0; i < n; i++) { P[i] = m.pos[A + i] + (m.pos[B + i] - m.pos[A + i]) * k; N[i] = m.nor[A + i] + (m.nor[B + i] - m.nor[A + i]) * k; }
      pa.needsUpdate = na.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere();
    }
  };
  setFrame(frame);
  group.userData = { frames, tris, setFrame };
  return group;
}
