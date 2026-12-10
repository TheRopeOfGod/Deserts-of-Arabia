// DIAGNOSTIC MANNEQUIN — a neutral jointed stand-in, deliberately NOT Sami.
// No garments, face, beard or gear: his approved design is not approximated or replaced.
// Joint positions are computed procedurally from motor telemetry (speed, grounded, action,
// hand anchors) and rendered as capsules between joints. Legs use 2-bone IK with the knee
// always bending forward (stable forward knee pole). Replaced by Sami's rig + clips at A1.
import * as THREE from 'three';
import type { MotorTelemetry } from '../motor/motor';

const THIGH = 0.44,
  SHIN = 0.44,
  FOOT_H = 0.07,
  UPPER = 0.3,
  FORE = 0.28,
  HIP_W = 0.1,
  SHOULDER_W = 0.19,
  PELVIS_H = THIGH + SHIN + FOOT_H; // 0.95
const TORSO = 0.52,
  NECK = 0.08,
  HEAD_R = 0.11; // crown at 0.95 + 0.52 + 0.08 + 0.22 - 0.05 ≈ 1.72

type V = THREE.Vector3;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Two-bone IK: returns the middle joint. pole gives the bend direction. */
function twoBone(root: V, target: V, a: number, b: number, pole: V): { mid: V; end: V } {
  const d = target.clone().sub(root);
  let len = d.length();
  const maxL = (a + b) * 0.999;
  const end = len > maxL ? root.clone().add(d.multiplyScalar(maxL / len)) : target.clone();
  len = Math.min(len, maxL);
  const dir = end.clone().sub(root).normalize();
  const cosA = Math.min(1, Math.max(-1, (a * a + len * len - b * b) / (2 * a * len)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const bend = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const mid = root.clone().add(dir.multiplyScalar(a * cosA)).add(bend.multiplyScalar(a * sinA));
  return { mid, end };
}

export class Mannequin {
  group = new THREE.Group();
  private segs: { mesh: THREE.Mesh; a: string; b: string; r: number }[] = [];
  private joints = new Map<string, V>();
  private balls: { mesh: THREE.Mesh; j: string }[] = [];
  private head: THREE.Mesh;
  private chest: THREE.Mesh;
  private pelvisBox: THREE.Mesh;
  phase = 0;
  /** world-space planted foot positions (for drift diagnostics) */
  private plant: (V | null)[] = [null, null];
  footDrift = 0; // max drift of a planted foot during its current stance (m)
  tag!: THREE.Sprite;

  constructor(tagSprite: THREE.Sprite) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x9d968a, roughness: 0.75 });
    const jointMat = new THREE.MeshStandardMaterial({ color: 0x5b554c, roughness: 0.7 });
    const seg = (a: string, b: string, r: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.85, 1, 10), mat);
      m.castShadow = true;
      this.segs.push({ mesh: m, a, b, r });
      this.group.add(m);
    };
    for (const s of ['L', 'R']) {
      seg(`hip${s}`, `knee${s}`, 0.065);
      seg(`knee${s}`, `ankle${s}`, 0.05);
      seg(`ankle${s}`, `toe${s}`, 0.04);
      seg(`shoulder${s}`, `elbow${s}`, 0.045);
      seg(`elbow${s}`, `wrist${s}`, 0.038);
      for (const j of [`knee${s}`, `elbow${s}`]) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), jointMat);
        this.balls.push({ mesh: b, j });
        this.group.add(b);
      }
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), jointMat);
      this.balls.push({ mesh: hand, j: `wrist${s}` });
      this.group.add(hand);
    }
    seg('neckBase', 'headBase', 0.045);
    this.chest = new THREE.Mesh(new THREE.BoxGeometry(0.36, TORSO * 0.62, 0.2), mat);
    this.pelvisBox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.18), mat);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R, 16, 12), mat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.07, 8), jointMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0, HEAD_R);
    this.head.add(nose);
    for (const m of [this.chest, this.pelvisBox, this.head]) {
      m.castShadow = true;
      this.group.add(m);
    }
    this.tag = tagSprite;
    this.group.add(tagSprite);
  }

  /**
   * Pose for this frame. sole/yaw are the interpolated render pose; t is the latest tick telemetry.
   * dist is the horizontal distance travelled since the previous frame (drives gait phase).
   */
  update(sole: V, yaw: number, t: MotorTelemetry, dist: number) {
    const J = this.joints;
    const toWorld = (p: V) => p.clone().applyAxisAngle(V3(0, 1, 0), yaw).add(sole);
    const toLocal = (w: V) => w.clone().sub(sole).applyAxisAngle(V3(0, 1, 0), -yaw);
    const speed = t.actualSpeed;
    const crouch = t.crouched;
    const state = t.state;
    const climbing = state === 'hang' || state === 'reach' || state === 'mantle' || state === 'ladder' || state === 'vault' || state === 'wallclimb';

    // ── pelvis and torso ──
    const cycle = Math.min(3.2, Math.max(1.2, 0.9 + 0.42 * speed)); // stride per full cycle (m)
    if (state === 'ground') this.phase = (this.phase + (2 * Math.PI * dist) / cycle) % (2 * Math.PI);
    const moving = state === 'ground' && speed > 0.15;
    let pelvisY = crouch ? 0.6 : PELVIS_H - 0.02 - (moving ? 0.03 + 0.012 * speed : 0);
    if (moving) pelvisY -= Math.abs(Math.sin(this.phase)) * 0.025 * Math.min(1, speed / 2);
    let lean = (crouch ? 0.35 : 0.03) + (moving ? Math.min(0.25, 0.04 * speed) : 0);
    if (state === 'hang' || state === 'reach') {
      pelvisY = PELVIS_H - 0.02;
      lean = -0.05;
    }
    if (state === 'mantle') {
      pelvisY = 0.62;
      lean = 0.5;
    }
    if (state === 'vault') {
      pelvisY = 0.6;
      lean = 0.4;
    }
    if (state === 'ladder' || state === 'wallclimb') {
      pelvisY = PELVIS_H - 0.05;
      lean = 0.05;
    }
    const pelvis = V3(0, pelvisY, 0);
    const up = V3(0, Math.cos(lean), Math.sin(lean));
    const chestTop = pelvis.clone().add(up.clone().multiplyScalar(TORSO));
    J.set('pelvis', pelvis);
    J.set('neckBase', chestTop.clone());
    J.set('headBase', chestTop.clone().add(up.clone().multiplyScalar(NECK)));

    // ── legs ──
    for (const [i, s] of (['L', 'R'] as const).entries()) {
      const side = s === 'L' ? 1 : -1;
      const hip = V3(side * HIP_W, pelvisY, 0);
      let foot: V;
      if (state === 'ground') {
        const ph = (this.phase + i * Math.PI) % (2 * Math.PI);
        const half = cycle / 4;
        if (!moving) foot = V3(side * (crouch ? 0.16 : 0.11), FOOT_H, crouch ? 0.05 : 0);
        else if (ph < Math.PI) foot = V3(side * 0.11, FOOT_H, half - (2 * half * ph) / Math.PI); // stance: planted, slides back in body space
        else {
          const u = (ph - Math.PI) / Math.PI;
          foot = V3(side * 0.11, FOOT_H + Math.sin(u * Math.PI) * (0.08 + 0.035 * speed), -half + 2 * half * u);
        }
        // planted-foot drift diagnostics (world space)
        const w = toWorld(foot);
        const planted = !moving || ((this.phase + i * Math.PI) % (2 * Math.PI)) < Math.PI;
        if (planted) {
          if (!this.plant[i]) this.plant[i] = w.clone();
          else this.footDrift = Math.max(this.footDrift * 0.995, Math.hypot(w.x - this.plant[i]!.x, w.z - this.plant[i]!.z));
        } else this.plant[i] = null;
      } else if (state === 'hang' || state === 'reach') foot = V3(side * 0.12, 0.08, 0.12);
      else if (state === 'mantle') foot = V3(side * 0.14, 0.32, 0.18 * (1 - t.actionT));
      else if (state === 'vault') foot = V3(side * 0.25, 0.3, 0.1);
      else if (state === 'wallclimb') foot = V3(side * 0.13, 0.12 + (i ? 0.18 : 0) * (0.5 + 0.5 * Math.sin(sole.y * 10)), 0.12);
      else if (state === 'ladder') {
        const rungY = 0.3;
        const local = Math.ceil(sole.y / rungY) * rungY - sole.y;
        foot = V3(side * 0.12, FOOT_H + local + (i ? rungY : 0) * ((Math.floor(sole.y / rungY) % 2) ? 1 : 0), 0.16);
      } else foot = V3(side * 0.12, t.vel[1] > 0 ? 0.3 : 0.12, t.vel[1] > 0 ? 0.12 : 0.04);
      const ik = twoBone(hip, foot, THIGH, SHIN, V3(0, 0, 1)); // knee pole: forward
      J.set(`hip${s}`, hip);
      J.set(`knee${s}`, ik.mid);
      J.set(`ankle${s}`, ik.end);
      J.set(`toe${s}`, ik.end.clone().add(V3(0, -FOOT_H + 0.03, 0.16)));
    }
    if (state !== 'ground') {
      this.plant = [null, null];
      this.footDrift *= 0.98;
    }

    // ── arms ──
    const right = V3(1, 0, 0);
    for (const [i, s] of (['L', 'R'] as const).entries()) {
      const side = s === 'L' ? 1 : -1;
      const shoulder = chestTop.clone().add(right.clone().multiplyScalar(side * SHOULDER_W)).add(up.clone().multiplyScalar(-0.06));
      let hand: V;
      let pole = V3(side * 0.3, -0.3, -1);
      const anchored = t.hands && (state === 'hang' || state === 'reach' || state === 'ladder' || state === 'wallclimb' || (state === 'mantle' && t.actionT < 0.75));
      if (anchored) {
        // Hands locked to the anchor/rung points in world space (L takes the anchor end on its side).
        const h0 = toLocal(V3(...t.hands![0])),
          h1 = toLocal(V3(...t.hands![1]));
        hand = (side > 0 ? (h0.x > h1.x ? h0 : h1) : h0.x > h1.x ? h1 : h0).clone();
        pole = V3(side, -0.4, -0.6);
      } else if (state === 'vault') hand = V3(side * 0.2, Math.max(0.2, t.sole[1] < 0 ? 0.6 : 0.55), 0.25);
      else if (state === 'air') hand = shoulder.clone().add(V3(side * 0.18, -0.3, 0.15));
      else {
        const swing = moving ? Math.sin(this.phase + i * Math.PI) * Math.min(0.32, 0.08 + 0.06 * speed) : 0;
        hand = shoulder.clone().add(V3(side * 0.06, -(UPPER + FORE) * 0.93, -swing + (crouch ? 0.15 : 0.03)));
        pole = V3(side * 0.2, 0, -1);
      }
      const ik = twoBone(shoulder, hand, UPPER, FORE, pole);
      J.set(`shoulder${s}`, shoulder);
      J.set(`elbow${s}`, ik.mid);
      J.set(`wrist${s}`, ik.end);
    }

    // ── place meshes in world space ──
    const W = new Map<string, V>();
    for (const [k, p] of J) W.set(k, toWorld(p));
    const yAxis = V3(0, 1, 0);
    for (const sg of this.segs) {
      const a = W.get(sg.a)!,
        b = W.get(sg.b)!;
      const d = b.clone().sub(a);
      const L = Math.max(0.001, d.length());
      sg.mesh.position.copy(a).add(b).multiplyScalar(0.5);
      sg.mesh.quaternion.setFromUnitVectors(yAxis, d.normalize());
      sg.mesh.scale.set(1, L, 1);
    }
    for (const b of this.balls) b.mesh.position.copy(W.get(b.j)!);
    const torsoQ = new THREE.Quaternion().setFromUnitVectors(yAxis, up.clone().applyAxisAngle(yAxis, yaw));
    const yawQ = new THREE.Quaternion().setFromAxisAngle(yAxis, yaw);
    this.chest.position.copy(toWorld(pelvis.clone().add(up.clone().multiplyScalar(TORSO * 0.62))));
    this.chest.quaternion.copy(torsoQ).multiply(yawQ);
    this.pelvisBox.position.copy(W.get('pelvis')!);
    this.pelvisBox.quaternion.copy(yawQ);
    this.head.position.copy(W.get('headBase')!).add(up.clone().applyAxisAngle(yAxis, yaw).multiplyScalar(HEAD_R * 0.9));
    this.head.quaternion.copy(yawQ);
    this.tag.position.copy(sole).add(V3(0, (crouch || climbing ? 1.2 : 1.72) + 0.3, 0));
  }
}
