// Tripo-generated models (text → 3D), prepared by tools/blender/prep_prop.py into small Draco GLBs
// with WebP textures under assets/models/. Each one is swapped in over its procedural stand-in once
// it has loaded; if a file is missing or fails, the procedural prop simply stays. ?noassets skips them.
//
// prep_prop.py leaves every model with its base on y = 0, centred on the vertical axis, so placing
// one is: scale it uniformly to the stand-in's size, turn it, and put its base where the stand-in was.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const draco = new DRACOLoader();
draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/libs/draco/gltf/');
const loader = new GLTFLoader();
loader.setDRACOLoader(draco);

/** Load assets/models/<name>.glb; resolves to a Group, or null if it is not there. */
export function loadModel(name) {
  return new Promise((res) => {
    loader.load(new URL(`../assets/models/${name}.glb`, import.meta.url).href, (g) => res(g.scene), undefined, (e) => { console.warn(`[ella] model ${name} not loaded`, e?.message || e); res(null); });
  });
}

/**
 * Scale `obj` uniformly so its bounding box matches one dimension of `size` ({ w } width along x,
 * { h } height, { d } depth along z, or { max } the largest side), then report the box it fills.
 */
export function fit(obj, size) {
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj), s = b.getSize(new THREE.Vector3());
  const k = size.h ? size.h / s.y : size.w ? size.w / s.x : size.d ? size.d / s.z : size.max / Math.max(s.x, s.y, s.z);
  obj.scale.multiplyScalar(k);
  return s.multiplyScalar(k);
}

/** Shadows on, and reflections scaled like the rest of the scene. */
export function dress(obj, envIntensity = 1) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    for (const m of [].concat(o.material)) {
      m.envMapIntensity = (m.envMapIntensity ?? 1) * envIntensity;
      for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = 8;
    }
  });
  return obj;
}
