// Shared unit treatment: every external model goes through this so a mixed roster reads as one set.
//  - one lighting model (soft toon ramp), source colour maps kept
//  - one rim light, one ink outline (inverted hull, works on skinned meshes and alpha-cut cards)
//  - normalised height / footing / facing, per-unit clean-up (hide display bases etc.)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

// 4-step ramp, linear-filtered: painterly falloff instead of hard cel bands
function ramp() {
  const px = new Uint8Array([132, 132, 132, 255, 176, 176, 176, 255, 230, 230, 230, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(px, 4, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
const RAMP = ramp();

export const LOOK = {
  rim: new THREE.Color(0xffd9a0), rimPower: 2.6, rimStrength: 0.5,
  ink: new THREE.Color(0x0d0a0c), inkWidth: 0.016, // world units at unit height 1.6
  sat: 1.06, lift: 0.16, gain: 0.88,
};

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// three r147+ dropped KHR_materials_pbrSpecularGlossiness; many Sketchfab exports still use it.
// The colour map then only exists inside the extension block, so pull it out by hand.
async function restoreSpecGloss(gltf) {
  const defs = gltf.parser.json.materials || [];
  const jobs = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.userData.__sg) continue; m.userData.__sg = true;
      const idx = gltf.parser.associations.get(m)?.materials;
      const sg = defs[idx]?.extensions?.KHR_materials_pbrSpecularGlossiness;
      if (!sg) continue;
      if (sg.diffuseFactor) { m.color.setRGB(sg.diffuseFactor[0], sg.diffuseFactor[1], sg.diffuseFactor[2], THREE.LinearSRGBColorSpace); m.opacity = sg.diffuseFactor[3] ?? 1; }
      if (sg.diffuseTexture) jobs.push(gltf.parser.getDependency('texture', sg.diffuseTexture.index).then((t) => { t.colorSpace = THREE.SRGBColorSpace; m.map = t; m.needsUpdate = true; }));
      if (sg.specularGlossinessTexture) jobs.push(gltf.parser.getDependency('texture', sg.specularGlossinessTexture.index).then((t) => { t.colorSpace = THREE.SRGBColorSpace; m.userData.specMap = t; }));
      m.metalness = 0; m.roughness = 1;
    }
  });
  await Promise.all(jobs);
}

function treatMaterial(src) {
  // Sketchfab exports flag BLEND on almost anything with an alpha channel; cut-out is what these models want
  const cut = src.alphaTest || (src.transparent ? 0.5 : 0);
  const m = new THREE.MeshToonMaterial({
    map: src.map || null,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    gradientMap: RAMP,
    normalMap: src.normalMap || null,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0),
    emissiveMap: src.emissiveMap || null,
    emissiveIntensity: Math.min(src.emissiveIntensity ?? 1, 1.2),
    alphaTest: cut,
    transparent: false,
    side: src.side ?? THREE.FrontSide,
    vertexColors: !!src.vertexColors,
  });
  const unlit = !!src.isMeshBasicMaterial; // authored as fully painted light
  m.name = src.name;
  // metal: one shared painted-metal response for every source workflow
  const specMap = src.userData?.specMap || null, metalMap = src.metalnessMap || null;
  const metal = specMap ? 1 : (src.metalness ?? 0) * (src.isMeshStandardMaterial ? 1 : 0);
  const useMetal = !!m.map && (specMap || metal > 0.05);
  if (useMetal) m.defines = { ...(m.defines || {}), UNIT_METAL: '', ...(specMap ? { UNIT_SPECMAP: '' } : {}), ...(metalMap ? { UNIT_METALMAP: '' } : {}) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = { value: LOOK.rim };
    sh.uniforms.uRimP = { value: LOOK.rimPower };
    sh.uniforms.uRimS = { value: LOOK.rimStrength };
    sh.uniforms.uSat = { value: LOOK.sat }; sh.uniforms.uGain = { value: LOOK.gain };
    sh.uniforms.uLift = { value: LOOK.lift + (unlit ? 0.22 : 0) };
    sh.uniforms.uMetal = { value: metal }; sh.uniforms.uSpecMap = { value: specMap }; sh.uniforms.uMetalMap = { value: metalMap };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim; uniform float uRimP; uniform float uRimS; uniform float uSat; uniform float uLift; uniform float uGain; uniform float uMetal; uniform sampler2D uSpecMap; uniform sampler2D uMetalMap;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float metalMask = 0.0;
        #ifdef UNIT_METAL
          metalMask = uMetal;
          #ifdef UNIT_METALMAP
            metalMask *= texture2D(uMetalMap, vMapUv).b;
          #endif
          #ifdef UNIT_SPECMAP
            vec3 sp = texture2D(uSpecMap, vMapUv).rgb;
            metalMask = smoothstep(0.03, 0.16, max(sp.r, max(sp.g, sp.b))) * (1.0 - smoothstep(0.06, 0.28, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))));
            diffuseColor.rgb = mix(diffuseColor.rgb, min(sp * 2.1, vec3(1.0)), metalMask);
          #endif
        #endif`)
      .replace('#include <opaque_fragment>', `
        {
          outgoingLight += diffuseColor.rgb * uLift;
          #ifdef UNIT_METAL
          {
            vec3 n = normalize(normal);
            float sky = smoothstep(-0.35, 0.9, n.y);
            float band = smoothstep(0.52, 0.6, sky) * 0.3;
            float hot = pow(saturate(dot(n, normalize(vec3(-0.35, 0.75, 0.55)))), 20.0);
            vec3 deep = diffuseColor.rgb * diffuseColor.rgb; // metals read richer and darker than their albedo
            vec3 mt = mix(deep, diffuseColor.rgb, sky) * (0.22 + 0.86 * sky + band) + vec3(1.0, 0.95, 0.85) * hot * 0.5;
            outgoingLight = mix(outgoingLight, mt, metalMask * 0.9);
          }
          #endif
          float f = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), uRimP);
          float up = saturate(normal.y * 0.6 + 0.55);
          outgoingLight += uRim * f * up * uRimS * (0.35 + diffuseColor.rgb);
          float l = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
          outgoingLight = mix(vec3(l), outgoingLight, uSat) * uGain;
          outgoingLight = outgoingLight / (1.0 + max(outgoingLight - 0.6, 0.0) * 0.7); // soft shoulder: white armour keeps its paint
        }
        #include <opaque_fragment>`);
  };
  return m;
}

function inkMaterial(width, src) {
  const m = new THREE.MeshBasicMaterial({ color: LOOK.ink, side: THREE.BackSide, map: src.alphaTest ? src.map : null, alphaTest: src.alphaTest || 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uW = { value: width };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uW;')
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normalize(normal) * uW;');
  };
  return m;
}

// opts: height (world), face (extra yaw, radians), ink, treat, clip (name|index), t (pose time used for fitting),
//       hide (substrings matched against object and material names), inkScale, fit ('y' | 'max')
export async function loadUnit(url, opts = {}) {
  const { height = 1.6, face = 0, ink = true, treat = true, clip = 0, t = 0, hide = [], inkScale = 1, fit = 'y', tint = null } = opts;
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;
  await restoreSpecGloss(gltf);
  const root = new THREE.Group();
  root.add(model);

  const H = hide.map(norm);
  const meshes = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    const names = [o.name, o.userData.name, ...(Array.isArray(o.material) ? o.material : [o.material]).map((m) => m.name)].map(norm);
    if (H.some((h) => names.some((n) => n.includes(h)))) { o.visible = false; return; }
    meshes.push(o);
  });

  let mixer = null, action = null;
  if (gltf.animations.length && clip !== -1) {
    mixer = new THREE.AnimationMixer(model);
    const c = typeof clip === 'string' ? (gltf.animations.find((a) => norm(a.name).includes(norm(clip))) || gltf.animations[0]) : gltf.animations[Math.min(clip, gltf.animations.length - 1)];
    action = mixer.clipAction(c); action.play(); mixer.setTime(t);
  }

  // fit on the posed, visible meshes only
  model.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const o of meshes) { if (o.isSkinnedMesh) o.skeleton.update(); box.expandByObject(o, true); }
  const size = box.getSize(new THREE.Vector3());
  const k = height / ((fit === 'max' ? Math.max(size.x, size.y, size.z) : size.y) || 1);
  model.scale.multiplyScalar(k);
  model.position.x -= (box.min.x + box.max.x) / 2 * k;
  model.position.z -= (box.min.z + box.max.z) / 2 * k;
  model.position.y -= box.min.y * k;
  root.rotation.y = face;
  root.updateMatrixWorld(true);

  let tris = 0;
  for (const o of meshes) {
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    o.castShadow = true; o.receiveShadow = !treat; // painted units take no hard self-shadow
    o.frustumCulled = false;
    const src0 = Array.isArray(o.material) ? o.material[0] : o.material;
    const glass = !src0.map && ((src0.opacity ?? 1) < 0.6 || (src0.transmission ?? 0) > 0.3);
    if (glass) { o.material = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }); o.castShadow = false; o.renderOrder = 2; continue; }
    if (treat) o.material = Array.isArray(o.material) ? o.material.map((m) => treatMaterial(m)) : treatMaterial(o.material);
    if (treat && tint !== null) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.color.multiply(new THREE.Color(tint));
    if (ink && treat && g.attributes.normal && !Array.isArray(o.material)) {
      // width is given in world units; convert to this mesh's local units.
      // skinned verts live in bind space, whose scale comes from the bones, not from the mesh node
      const ws = new THREE.Vector3();
      if (o.isSkinnedMesh && o.skeleton.bones[0]) { const m4 = new THREE.Matrix4().multiplyMatrices(o.skeleton.bones[0].matrixWorld, o.skeleton.boneInverses[0]).multiply(o.bindMatrix); ws.setFromMatrixScale(m4); }
      else o.getWorldScale(ws);
      const mat = inkMaterial(LOOK.inkWidth * inkScale * (height / 1.6) / (ws.x || 1), o.material);
      let shell;
      if (o.isSkinnedMesh) { shell = new THREE.SkinnedMesh(g, mat); shell.bind(o.skeleton, o.bindMatrix); }
      else shell = new THREE.Mesh(g, mat);
      shell.position.copy(o.position); shell.quaternion.copy(o.quaternion); shell.scale.copy(o.scale);
      shell.frustumCulled = false; shell.userData.ink = true;
      o.parent.add(shell);
    }
  }

  root.userData = { tris: Math.round(tris), clips: gltf.animations.map((a) => a.name), mixer, action, size: size.multiplyScalar(k), box: new THREE.Box3(new THREE.Vector3(-size.x / 2, 0, -size.z / 2), new THREE.Vector3(size.x / 2, size.y, size.z / 2)) };
  return root;
}
