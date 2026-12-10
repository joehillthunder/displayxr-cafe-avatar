// Ella's Tripo body: a rigged GLB (Tripo biped skeleton) driven by the same targets as the
// procedural avatar. Nothing is keyframed: every frame the spine takes Ella's lean, the head bone
// takes the look-at yaw/pitch, and each arm's upper-arm / forearm / hand bones are aimed along the
// two-bone IK solution (shoulder → elbow → wrist) that ella.js already computes.
//
// Aiming a bone: at load, in the model's rest pose, each driven bone remembers its rest world
// rotation and the rest direction toward its child joint. To point it along a new direction d, the
// world rotation becomes (rest dir → d) · rest rotation, converted to the bone's local frame
// through its parent. The minimal-arc rotation from the T-pose gives a natural arm twist.
//
// The live face screen (eyes and mouth) is a curved patch parented to the head bone, laid over
// the model's black visor.

import * as THREE from 'three';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const _hn = new THREE.Vector3(), _fd = new THREE.Vector3(), _fh = new THREE.Vector3(), _fx = new THREE.Vector3(), _fx2 = new THREE.Vector3();
const _mA = new THREE.Matrix4(), _mB = new THREE.Matrix4();

function findBone(bones, ...res) {
  for (const re of res) { const b = bones.find((x) => re.test(x.name)); if (b) return b; }
  return null;
}

export class EllaSkin {
  /** `scene` is the loaded GLB scene; `ella` the Ella instance whose root it joins. */
  constructor(ella, scene, { shoulderY = 1.43 } = {}) {
    this.ella = ella;
    this.k = shoulderY / 1.43; // body scale vs the full-size barista (distance thresholds scale with it)
    this.model = scene;
    const bones = [];
    scene.traverse((o) => { if (o.isBone) bones.push(o); if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    const side = (s) => (s < 0 ? /(^|[_\s.:])(l|left)([_\s.:]|$)|left|_l$|^l_/i : /(^|[_\s.:])(r|right)([_\s.:]|$)|right|_r$|^r_/i);
    const sideBone = (s, part) => bones.find((b) => side(s).test(b.name) && part.test(b.name));
    this.b = {
      hips: findBone(bones, /hip|pelvis/i),
      spine: findBone(bones, /spine1|spine_01|spine$/i, /spine/i),
      neck: findBone(bones, /neck/i),
      head: findBone(bones, /^head$|head(?!.*end|top)/i),
    };
    for (const s of [-1, 1]) {
      const k = s < 0 ? 'L' : 'R';
      this.b['up' + k] = sideBone(s, /upper.?arm/i) || sideBone(s, /shoulder/i);
      this.b['fo' + k] = sideBone(s, /fore.?arm|lowerarm|elbow/i);
      this.b['ha' + k] = sideBone(s, /hand$|hand(?!.*(thumb|index|middle|ring|pinky|finger))/i);
    }
    const missing = Object.entries(this.b).filter(([, v]) => !v).map(([k]) => k);
    this.ok = !missing.length;
    this.names = bones.map((b) => b.name);
    if (!this.ok) { console.warn('[ella] skin bones missing', missing, this.names); return; }

    // scale so the shoulders sit at `shoulderY` (where the choreography expects them) with the feet
    // on the floor, centred on Ella's rail; prep_character.py already turned the model to face +z
    ella.root.add(scene);
    const floor = () => {
      scene.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(scene);
      scene.position.y -= b.min.y - ella.root.position.y;
      scene.updateMatrixWorld(true);
    };
    floor();
    const sy = this.b.upL.getWorldPosition(new THREE.Vector3()).y - ella.root.position.y;
    scene.scale.multiplyScalar(shoulderY / sy);
    floor();
    const hipW = this.b.hips.getWorldPosition(new THREE.Vector3());
    scene.position.x -= hipW.x - ella.root.position.x;
    scene.position.z -= hipW.z - ella.root.position.z;
    scene.updateMatrixWorld(true);

    // Ella's hand 'L' is the one on her -x side (s = -1). A rig names arms anatomically: the character's
    // left arm is on +x when she faces +z, so match the chains by where the shoulders are, not by name.
    {
      const inv0 = new THREE.Matrix4().copy(ella.root.matrixWorld).invert();
      const xL = this.b.upL.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv0).x;
      const xR = this.b.upR.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv0).x;
      if (xL > xR) for (const p of ['up', 'fo', 'ha']) [this.b[p + 'L'], this.b[p + 'R']] = [this.b[p + 'R'], this.b[p + 'L']];
    }

    // rest pose records (in Ella-root space, so gliding and turning do not matter)
    this.rest = new Map();
    for (const b of Object.values(this.b)) this.rest.set(b, b.quaternion.clone());
    const rootInv = new THREE.Matrix4().copy(ella.root.matrixWorld).invert();
    const rootQInv = new THREE.Quaternion().setFromRotationMatrix(ella.root.matrixWorld).invert();
    this.restW = new Map(); this.restDir = new Map();
    const wq = (b) => b.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQInv);
    const wp = (b) => b.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv);
    for (const s of ['L', 'R']) {
      for (const [a, c] of [['up', 'fo'], ['fo', 'ha']]) {
        const A = this.b[a + s], Cb = this.b[c + s];
        this.restW.set(A, wq(A));
        this.restDir.set(A, wp(Cb).sub(wp(A)).normalize());
      }
      const H = this.b['ha' + s];
      this.restW.set(H, wq(H));
      this.restDir.set(H, this.restDir.get(this.b['fo' + s]).clone());
    }
    for (const b of [this.b.spine, this.b.head, this.b.neck]) this.restW.set(b, wq(b));
    // arm geometry for the IK
    this.L1 = wp(this.b.upL).distanceTo(wp(this.b.foL));
    this.L2 = wp(this.b.foL).distanceTo(wp(this.b.haL));
    this.headY = wp(this.b.head).y;
    this.shoulderHalf = Math.abs(wp(this.b.upL).x - wp(this.b.upR).x) / 2;
    this.torso = this.torsoBounds(scene, rootInv, wp(this.b.hips).y, wp(this.b.upL).y);
    // the elbow's rest hinge: from the T-pose (palms down) the forearm folds forward (+z), so the hinge
    // axis is restDir × +z. Each frame the arm bones take the full frame (bone direction, hinge), not a
    // minimal-arc swing, so the upper arm, forearm and hand twist together like a real elbow and wrist.
    this.restHinge = new Map();
    for (const k of ['L', 'R']) for (const b of [this.b['up' + k], this.b['fo' + k]]) {
      this.restHinge.set(b, new THREE.Vector3().crossVectors(this.restDir.get(b), new THREE.Vector3(0, 0, 1)).normalize());
    }

    // face screen over the visor: a patch of a sphere around the head, parented to the head bone
    const hb = this.headBounds(scene, rootInv);
    const r = Math.max(hb.size.x, hb.size.z) * 0.5 * 0.92;
    const geo = new THREE.SphereGeometry(r, 40, 24, Math.PI / 2 - 0.66, 1.32, 1.1, 0.66); // kept inside the visor's rim
    this.face = new THREE.Mesh(geo, ella.faceMat);
    const centre = hb.centre.clone();
    centre.z = hb.max.z - r * 0.98; // front of the sphere at the visor
    const headInvW = new THREE.Matrix4().copy(this.b.head.matrixWorld).invert();
    const cw = centre.clone().applyMatrix4(ella.root.matrixWorld);
    this.b.head.add(this.face);
    this.face.position.copy(cw.applyMatrix4(headInvW));
    // keep the patch upright and facing +z in Ella space whatever the bone's rest axes are
    this.face.quaternion.copy(this.b.head.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(new THREE.Quaternion().setFromRotationMatrix(ella.root.matrixWorld));
    const hs = this.b.head.getWorldScale(new THREE.Vector3());
    this.face.scale.set(1 / hs.x, 1 / hs.y, 1 / hs.z);
    this.faceR = r;
  }

  /**
   * Box of the head's vertices in the rest pose (visor and headphones): above the neck joint and
   * within 20 cm of the head bone sideways, so the T-posed arms, level with the neck, stay out.
   */
  headBounds(scene, rootInv) {
    const neckY = this.b.neck.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv).y;
    const hp = this.b.head.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv);
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) {
        o.getVertexPosition(i, p);
        p.applyMatrix4(o.matrixWorld).applyMatrix4(rootInv);
        if (p.y > neckY + 0.01 * this.k && Math.hypot(p.x - hp.x, p.z - hp.z) < 0.2 * this.k) box.expandByPoint(p);
      }
    });
    return { min: box.min, max: box.max, size: box.getSize(new THREE.Vector3()), centre: box.getCenter(new THREE.Vector3()) };
  }

  /** Root-space box of the body between the hips and the shoulders, arms (|x| past the shoulders) left out. */
  torsoBounds(scene, rootInv, y0, y1) {
    const box = new THREE.Box3(), p = new THREE.Vector3(), lim = this.shoulderHalf * 0.62;
    scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 2) {
        o.getVertexPosition(i, p);
        p.applyMatrix4(o.matrixWorld).applyMatrix4(rootInv);
        if (p.y > y0 && p.y < y1 - 0.12 && Math.abs(p.x) < lim) box.expandByPoint(p);
      }
    });
    return box;
  }

  /** Put bone `b` at Ella-root-space world rotation `q` (via its parent). */
  setWorld(b, q) {
    const rootQ = this.ella.root.getWorldQuaternion(_q2);
    const pw = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.copy(pw.invert()).multiply(rootQ).multiply(q);
    b.updateMatrixWorld(true);
  }

  /** Rotate bone `b` from its rest so its rest direction points along `dirRoot` (Ella-root space). */
  aim(b, dirRoot) {
    _q.setFromUnitVectors(this.restDir.get(b), _v.copy(dirRoot).normalize());
    this.setWorld(b, _q.multiply(this.restW.get(b)));
  }

  /** Start of a frame: rest pose, then lean the spine and turn the head. */
  pose(lean, sway, headYaw, headPitch, headRoll) {
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.model.updateMatrixWorld(true);
    const e = new THREE.Euler(lean, 0, sway, 'YXZ');
    this.setWorld(this.b.spine, new THREE.Quaternion().setFromEuler(e).multiply(this.restW.get(this.b.spine)));
    const he = new THREE.Euler(headPitch, headYaw, headRoll, 'YXZ'); // pitch > 0 looks down, as ella.head.rotation.x
    this.setWorld(this.b.head, new THREE.Quaternion().setFromEuler(he).multiply(this.restW.get(this.b.head)));
  }

  shoulderWorld(s, out) { return this.b[s < 0 ? 'upL' : 'upR'].getWorldPosition(out); }

  /** Aim one arm along world points S (shoulder) → E (elbow) → W (wrist), elbow hinge axis `hinge` (world). */
  arm(s, E, W, S, hinge) {
    const k = s < 0 ? 'L' : 'R';
    const inv = new THREE.Quaternion().copy(this.ella.root.getWorldQuaternion(_q2)).invert();
    const h = _hn.copy(hinge).applyQuaternion(inv);
    const up = this.b['up' + k], fo = this.b['fo' + k], ha = this.b['ha' + k];
    this.setWorld(up, this.frameRot(up, _v2.subVectors(E, S).applyQuaternion(inv), h).multiply(this.restW.get(up)));
    const rf = this.frameRot(fo, _v2.subVectors(W, E).applyQuaternion(inv), h);
    this.setWorld(fo, _q3.copy(rf).multiply(this.restW.get(fo)));
    this.setWorld(ha, rf.multiply(this.restW.get(ha))); // straight wrist: the hand turns with the forearm
  }

  /** Rotation taking bone b's rest frame (rest direction, rest hinge) to (dir, hinge), root space. */
  frameRot(b, dir, hinge) {
    const d = _fd.copy(dir).normalize();
    const h = _fh.copy(hinge).addScaledVector(d, -hinge.dot(d)).normalize();
    const rd = this.restDir.get(b), rh = this.restHinge.get(b);
    _mA.makeBasis(d, h, _fx.crossVectors(d, h));
    _mB.makeBasis(rd, rh, _fx2.crossVectors(rd, rh)).transpose();
    return new THREE.Quaternion().setFromRotationMatrix(_mA.multiply(_mB));
  }
}
