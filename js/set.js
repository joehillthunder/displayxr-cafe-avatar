// The café behind the glass: a warm, dark booth in the spirit of the reference kiosk's 3D screen
// (glossy beans and golden smoke on near-black), kept shallow for comfort. The back wall sits about
// 0.55 m behind the glass, past the display's rear comfort budget only where it is dark and soft;
// Ella stands at -0.26 m and the lesson props float on a glowing coaster just behind the glass.
//
// Everything here is original: a copper pipe rail, round bokeh lights, a hand-lettered neon sign
// ("Coffee School") and a slatted wood wall.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RIG } from './stage.js';
import { rng } from './util.js';

export const WALL_Z = -0.54;
/** The room environment is a bright studio: every material's reflections are scaled by this. */
export const ENV = 0.4;
/** The lesson spot: where the cup / pitcher / hero bean sit, stage left of Ella. */
export const SPOT = new THREE.Vector3(-0.16, 1.385, -0.01);

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildSet(stage, quality = 'high') {
  const scene = stage.scene;
  const R = rng(7);
  scene.background = new THREE.Color(0x0b0705);
  const pm = new THREE.PMREMGenerator(stage.renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;

  // ── lights: warm key from the upper left, amber rim from behind, cool low fill ──
  scene.add(new THREE.HemisphereLight(0xffe2c4, 0x1a0e08, 0.35));
  const key = new THREE.DirectionalLight(0xffe0bd, 2.2);
  key.position.set(-0.7, 2.3, 1.2); key.target.position.set(0, 1.4, -0.15);
  key.castShadow = true;
  key.shadow.mapSize.set(quality === 'low' ? 1024 : 2048, quality === 'low' ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -0.7, right: 0.7, top: 0.6, bottom: -0.6, near: 0.5, far: 4 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
  scene.add(key, key.target);
  const rim = new THREE.SpotLight(0xff9a4a, 6, 3, 0.6, 0.7, 1.2);
  rim.position.set(0.7, 1.95, -0.9); rim.target.position.set(0.17, 1.5, -0.36);
  scene.add(rim, rim.target);
  const rimL = new THREE.SpotLight(0xff7ab0, 2.5, 3, 0.5, 0.8, 1.2);
  rimL.position.set(-0.6, 1.8, -0.9); rimL.target.position.set(0.12, 1.55, -0.36);
  scene.add(rimL, rimL.target);
  const fill = new THREE.PointLight(0x9ab8ff, 0.5, 2, 1.5);
  fill.position.set(0.1, 1.1, 0.5);
  scene.add(fill);
  // a soft warm pool on the lesson spot
  const spotL = new THREE.SpotLight(0xffd2a0, 3.2, 1.6, 0.42, 0.8, 1.4);
  spotL.position.set(-0.25, 1.95, 0.35); spotL.target.position.copy(SPOT);
  scene.add(spotL, spotL.target);

  // ── back wall: vertical walnut slats fading into the dark ──
  const wallTex = canvasTex(1024, 512, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#120a06'); grd.addColorStop(0.45, '#2a170d'); grd.addColorStop(1, '#0c0705');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      g.fillStyle = `rgba(0,0,0,${0.35 + R() * 0.2})`; g.fillRect(x, 0, 3, h);
      g.fillStyle = `rgba(255,190,130,${0.02 + R() * 0.03})`; g.fillRect(x + 4, 0, 2, h);
      for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,200,150'},0.04)`; g.fillRect(x + 6 + R() * 24, R() * h, 1, 20 + R() * 80); }
    }
  });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85, metalness: 0 }));
  wall.position.set(RIG.x, RIG.y, WALL_Z);
  wall.receiveShadow = true;
  scene.add(wall);

  // ── copper pipe rail with brackets and valves (the kiosk's copper plumbing, reimagined) ──
  const copper = new THREE.MeshStandardMaterial({ color: 0xc8804f, metalness: 1, roughness: 0.28 });
  const railY = RIG.y + 0.27;
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.4, 20).rotateZ(Math.PI / 2), copper);
  pipe.position.set(RIG.x, railY, WALL_Z + 0.05);
  scene.add(pipe);
  for (let x = -1.0; x <= 1.0; x += 0.28) {
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 10).rotateX(Math.PI / 2), copper);
    br.position.set(x, railY, WALL_Z + 0.025); scene.add(br);
    const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 12), copper);
    drop.position.set(x + 0.14, railY - 0.08, WALL_Z + 0.05); scene.add(drop);
    const tap = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 10), copper);
    tap.position.set(x + 0.14, railY - 0.165, WALL_Z + 0.05); scene.add(tap);
  }
  // a big elbow pipe curving down behind Ella's left shoulder
  const elbow = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 16, 40, Math.PI / 2), copper);
  elbow.position.set(0.48, railY + 0.12 - 0.12, WALL_Z + 0.08); elbow.rotation.z = Math.PI;
  scene.add(elbow);

  // ── neon sign: "Coffee School" in hand script, top left ──
  const signTex = canvasTex(1024, 300, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'italic 700 150px "Segoe Script", "Brush Script MT", cursive';
    g.lineWidth = 16; g.strokeStyle = 'rgba(255,120,170,0.35)'; g.strokeText('Coffee School', w / 2, h / 2);
    g.lineWidth = 6; g.strokeStyle = '#ffd1e4'; g.strokeText('Coffee School', w / 2, h / 2);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.088), new THREE.MeshBasicMaterial({ map: signTex, transparent: true, color: new THREE.Color(1.05, 0.6, 0.78), toneMapped: false, depthWrite: false }));
  sign.position.set(-0.33, RIG.y + 0.19, WALL_Z + 0.02);
  scene.add(sign);

  // ── bokeh: round out-of-focus lights on the wall ──
  const bokTex = canvasTex(128, 128, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.7, 'rgba(255,255,255,0.75)'); r.addColorStop(0.86, 'rgba(255,255,255,0.95)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); g.fill();
  });
  const bokeh = [];
  for (let i = 0; i < (quality === 'low' ? 10 : 22); i++) {
    const c = new THREE.Color().setHSL(0.06 + R() * 0.05, 0.85, 0.55);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: bokTex, color: c.multiplyScalar(0.55), transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const s = 0.03 + R() * 0.06;
    m.scale.set(s, s, 1);
    m.position.set(RIG.x + (R() - 0.5) * 1.3, RIG.y + (R() - 0.3) * 0.55, WALL_Z + 0.06 + R() * 0.04);
    m.userData = { ph: R() * 6.28, sp: 0.3 + R() * 0.6, base: 0.12 + R() * 0.2 };
    bokeh.push(m); scene.add(m);
  }

  // ── the lesson coaster: a smoked-glass disc floating on an amber ring of light ──
  const coaster = new THREE.Group();
  coaster.position.copy(SPOT);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.008, 48), new THREE.MeshPhysicalMaterial({ color: 0x1a120d, roughness: 0.15, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }));
  disc.position.y = -0.004; disc.receiveShadow = true;
  const ringMat = new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffa040, emissiveIntensity: 2.4 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.0022, 8, 64).rotateX(Math.PI / 2), ringMat);
  ring.position.y = -0.004;
  const glowTex = canvasTex(256, 256, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, w * 0.25, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(255,160,64,0)'); r.addColorStop(0.55, 'rgba(255,160,64,0.55)'); r.addColorStop(1, 'rgba(255,160,64,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  halo.position.y = -0.009;
  coaster.add(disc, ring, halo);
  scene.add(coaster);

  let cs = 1, ns = 1;
  const signCol = sign.material.color.clone();
  return {
    wall, bokeh, coaster, ringMat, key,
    coasterOn: true, // the lessons without a cup or jug fold the coaster away
    signOn: true, // dimmed while a 3D card sits in front of it (the barista game's order card)
    update(t, dt = 1 / 60) {
      cs += ((this.coasterOn ? 1 : 0) - cs) * (1 - Math.exp(-4 * dt));
      coaster.visible = cs > 0.02;
      ns += ((this.signOn ? 1 : 0.12) - ns) * (1 - Math.exp(-3 * dt));
      sign.material.color.copy(signCol).multiplyScalar(ns);
      coaster.scale.setScalar(Math.max(0.001, cs));
      for (const b of bokeh) b.material.opacity = b.userData.base + Math.sin(t * b.userData.sp + b.userData.ph) * 0.08;
      coaster.position.y = SPOT.y + Math.sin(t * 1.2) * 0.002;
      ringMat.emissiveIntensity = 2.2 + Math.sin(t * 2) * 0.4;
    },
  };
}
