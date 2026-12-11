// Reedbank boats (owner request 2026-12-11: "historically accurate boats I can steal and row across the map").
//   • mashoof — the everyday canoe of the southern Iraqi marshes: long, narrow, flat-bottomed, planked and
//     coated in black bitumen (qir) inside and out, ends sweeping up into points; paddled kneeling with a
//     short single paddle (mijdaf) or punted with a pole (murdi). Reed mats line the floor.
//   • quffa — the round river coracle of Mesopotamia (shown in Assyrian reliefs, used on the Tigris and
//     Euphrates into the 20th century): a woven reed/willow basket sealed outside with bitumen, paddled
//     from inside and prone to turning in circles.
// Visual only: the motor treats every boat as a floating ball collider (see motor.boatStep).
import * as THREE from 'three';
import { bone, twoBone } from './climbRig';

const bitumen = new THREE.MeshStandardMaterial({ color: 0x17120d, roughness: 0.38, metalness: 0, side: THREE.DoubleSide });
const bitumenWorn = new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
const reedFallback = new THREE.MeshStandardMaterial({ color: 0xb89a62, roughness: 1 });
const woodFallback = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.85 });

export interface BoatMats {
  reed?: THREE.Material;
  wood?: THREE.Material;
}

/** Hull surface sampled over (s along the length, u around the section) → indexed, smooth-shaded mesh. */
function hullGeometry(L: number, beam: number, NS = 56, NU = 18) {
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= NS; i++) {
    const s = -1 + (2 * i) / NS;
    const a = Math.abs(s);
    const w = (beam / 2) * Math.pow(Math.max(0, 1 - Math.pow(a, 2.4)), 0.62) + 0.008;
    const sheer = 0.2 + 0.62 * Math.pow(a, 3.2); // upswept, pointed ends
    const keel = -0.17 * (1 - a * a) + 0.06 * Math.pow(a, 4);
    for (let j = 0; j <= NU; j++) {
      const u = -1 + (2 * j) / NU;
      const th = (u * Math.PI) / 2;
      const sn = Math.sin(th);
      const x = w * Math.sign(sn) * Math.pow(Math.abs(sn), 0.55); // flat-ish bottom, near-vertical sides
      const y = keel + (sheer - keel) * (1 - Math.cos(th));
      pos.push(x, y, (s * L) / 2);
      uv.push(u * 0.5 + 0.5, s * 2);
    }
  }
  for (let i = 0; i < NS; i++)
    for (let j = 0; j < NU; j++) {
      const a = i * (NU + 1) + j,
        b = a + NU + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Dry-hull cap: an invisible lid at the waterline that writes depth only. It draws after the hull and the
 * rower (renderOrder 10) and before the river (renderOrder 20), so the river fails the depth test inside the
 * hull: no water on the floor of the boat, while the floor and Sami's legs stay visible.
 */
const capMat = new THREE.MeshBasicMaterial({ colorWrite: false });
function dryCap(shape: THREE.Shape, y: number) {
  const g = new THREE.ShapeGeometry(shape, 24);
  g.rotateX(Math.PI / 2); // shape x,y → world x,z (lid faces up after the flip below)
  g.scale(1, 1, -1);
  const m = new THREE.Mesh(g, capMat);
  m.position.y = y;
  m.renderOrder = 10;
  m.name = 'dry_cap';
  m.material.side = THREE.DoubleSide;
  return m;
}

function shadowed<T extends THREE.Object3D>(o: T) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.name !== 'dry_cap') (m.castShadow = true), (m.receiveShadow = true);
  });
  return o;
}

export function buildMashoof(mats: BoatMats = {}) {
  const g = new THREE.Group();
  const L = 5.4,
    beam = 0.86;
  g.add(new THREE.Mesh(hullGeometry(L, beam), bitumen));
  // gunwale rub-strips (worn bitumen over the plank edges)
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const s = -0.92 + (1.84 * i) / 40;
      const a = Math.abs(s);
      const w = (beam / 2) * Math.pow(Math.max(0, 1 - Math.pow(a, 2.4)), 0.62) + 0.008;
      pts.push(new THREE.Vector3(side * w, 0.2 + 0.62 * Math.pow(a, 3.2), (s * L) / 2));
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.022, 6), bitumenWorn));
  }
  // dry cap: hull plan at the waterline, a touch inside the planking, over the part of the hull that sits in the water
  {
    const sh = new THREE.Shape();
    const N = 40;
    const half = (s: number) => 0.96 * ((beam / 2) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 2.4)), 0.62));
    for (let i = 0; i <= N; i++) {
      const s = -0.92 + (1.84 * i) / N;
      (i ? sh.lineTo : sh.moveTo).call(sh, half(s), (s * L) / 2);
    }
    for (let i = N; i >= 0; i--) {
      const s = -0.92 + (1.84 * i) / N;
      sh.lineTo(-half(s), (s * L) / 2);
    }
    g.add(dryCap(sh, 0.05));
  }
  // reed mats on the floor and two thwarts
  const reed = mats.reed ?? reedFallback,
    wood = mats.wood ?? woodFallback;
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 3.2), reed);
  mat.rotation.x = -Math.PI / 2;
  mat.position.y = -0.13;
  g.add(mat);
  for (const z of [-1.25, 1.35]) {
    const th = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.035, 0.14), wood);
    th.position.set(0, 0.15, z);
    g.add(th);
  }
  // a punting pole (murdi) laid along the floor
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 4.2, 8), wood);
  pole.rotation.x = Math.PI / 2;
  pole.position.set(0.18, -0.09, 0.2);
  g.add(pole);
  return shadowed(g);
}

export function buildQuffa(mats: BoatMats = {}) {
  const g = new THREE.Group();
  const prof = [
    [0.0, -0.24],
    [0.55, -0.24],
    [0.82, -0.15],
    [0.96, 0.02],
    [0.97, 0.2],
    [0.9, 0.36],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const outer = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), new THREE.MeshStandardMaterial({ color: 0x17120d, roughness: 0.4, side: THREE.FrontSide }));
  g.add(outer);
  const inner = new THREE.Mesh(new THREE.LatheGeometry(prof.map((v) => new THREE.Vector2(v.x * 0.955, v.y + 0.02)), 40), mats.reed ?? reedFallback);
  (inner.material as THREE.Material).side = THREE.DoubleSide;
  g.add(inner);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.045, 8, 48), mats.reed ?? reedFallback);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.37;
  g.add(rim);
  const disc = new THREE.Shape();
  disc.absarc(0, 0, 0.93, 0, Math.PI * 2, false);
  g.add(dryCap(disc, 0.05));
  return shadowed(g);
}

/** Single-blade paddle (mijdaf): shaft along local +y from the top grip, blade at the far end. */
export function buildPaddle(mats: BoatMats = {}) {
  const wood = mats.wood ?? woodFallback;
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 1.2, 8), wood);
  shaft.position.y = -0.6;
  g.add(shaft);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.03), wood);
  g.add(grip);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.42, 0.018), wood);
  blade.position.y = -PADDLE_LEN;
  g.add(blade);
  return shadowed(g);
}

const UP = new THREE.Vector3(0, 1, 0);
const PADDLE_LEN = 1.38; // grip to blade centre (buildPaddle)

/** Hull the paddle must clear, in the rower's local frame (origin at his soles; +z forward, −x his right).
 *  mashoof: he kneels on the centre line, gunwale 0.44 m out and ~0.34 m up.
 *  quffa: he sits against the right-hand rim (the avatar shifts him there), rim 0.53 m out, ~0.57 m up. */
export const PADDLE_HULL = {
  mashoof: { wall: 0.44, rim: 0.34, out: 0.16, depth: -0.4, reachZ: 0.4, endZ: -0.3 },
  quffa: { wall: 0.53, rim: 0.57, out: 0.1, depth: -0.28, reachZ: 0.35, endZ: -0.25 },
};

/** Grip and blade-centre positions for one moment of the stroke (pure: unit-tested in tests/village.ts). */
export function paddlePose(kind: 'mashoof' | 'quffa', phase: number, sideNow: number, rest: boolean, back: boolean) {
  const H = PADDLE_HULL[kind];
  const crossing = Math.abs(sideNow) < 0.999;
  const ph = back ? 1 - phase : phase;
  const pull = ph < 0.55;
  const k = pull ? ph / 0.55 : (ph - 0.55) / 0.45;
  const e = k * k * (3 - 2 * k);
  const sx = -sideNow; // local x of the working side
  let blade: THREE.Vector3, top: THREE.Vector3;
  if (rest || crossing) {
    // level across the boat at rest; while changing sides it swings round along the boat (blade aft), above the gunwales
    const lift = crossing ? 0.25 : 0;
    const across = Math.abs(sx);
    top = new THREE.Vector3(-sx * 0.35, H.rim + 0.2 + lift, 0.3 + (1 - across) * 0.35);
    blade = top.clone().addScaledVector(new THREE.Vector3(sx, -0.05, -(1 - across) * 1.2 - 0.04).normalize(), PADDLE_LEN);
  } else {
    // catch ahead, pull back past the hip in the water, lift out and carry forward outside the hull
    const bz = pull ? THREE.MathUtils.lerp(H.reachZ, H.endZ, e) : THREE.MathUtils.lerp(H.endZ, H.reachZ, e);
    const by = pull ? H.depth : H.depth + Math.sin(Math.PI * Math.min(1, k * 1.3)) * 0.75;
    blade = new THREE.Vector3(sx * (H.wall + H.out), Math.min(by, H.rim - 0.05), bz);
    // the shaft lies on the line from the blade over the gunwale (plus a margin): it can never cut the hull
    const g = new THREE.Vector3(sx * H.wall, H.rim + 0.06, bz + 0.05);
    top = blade.clone().addScaledVector(g.clone().sub(blade).normalize(), PADDLE_LEN);
  }
  return { top, blade, rim: H.rim };
}


/**
 * Kneeling paddler. The body holds the crouch pose; this layer swings the paddle through catch → pull →
 * release → recovery and puts both hands on the shaft with two-bone IK. Strokes come faster with speed,
 * switch sides every few strokes, and favour the side that turns the boat the way it is turning.
 */
export class PaddleRig {
  paddle: THREE.Group;
  private arms: { upper: THREE.Bone; mid: THREE.Bone; end: THREE.Bone }[];
  private phase = 0;
  private side = 1; // +1 right, −1 left
  private sideNow = 1;
  private strokes = 0;
  private weight = 0;
  constructor(root: THREE.Object3D, private group: THREE.Object3D, mats: BoatMats = {}) {
    this.arms = [
      { upper: bone(root, 'upperarm01.L'), mid: bone(root, 'lowerarm01.L'), end: bone(root, 'wrist.L') },
      { upper: bone(root, 'upperarm01.R'), mid: bone(root, 'lowerarm01.R'), end: bone(root, 'wrist.R') },
    ];
    this.paddle = buildPaddle(mats);
    this.paddle.visible = false;
    group.add(this.paddle);
  }
  /** speed: signed forward speed (m/s); turn: yaw rate (rad/s, + = left); kind picks the hull the shaft must clear. */
  apply(dt: number, on: boolean, speed: number, turn: number, hard: boolean, kind: 'mashoof' | 'quffa' = 'mashoof') {
    this.weight = THREE.MathUtils.clamp(this.weight + (on ? dt : -dt) / 0.25, 0, 1);
    this.paddle.visible = this.weight > 0;
    if (!this.weight) return;
    const effort = Math.min(1, Math.abs(speed) / 4 + Math.abs(turn) * 0.8);
    const rest = effort < 0.05;
    const rate = rest ? 0 : (hard ? 0.95 : 0.65) + effort * 0.35; // strokes per second
    const prev = this.phase;
    this.phase = (this.phase + dt * rate) % 1;
    if (this.phase < prev && kind === 'mashoof') {
      // a stroke finished: pick the side for the next one (the quffa paddler stays on his rim)
      this.strokes++;
      if (Math.abs(turn) > 0.15) this.side = turn > 0 ? 1 : -1; // paddle right to swing left, and vice versa
      else if (this.strokes % 3 === 0) this.side = -this.side;
    }
    if (kind === 'quffa') this.side = 1;
    // the paddle crosses over the boat when changing sides: sideNow runs −1 … +1 through a high carry
    this.sideNow += THREE.MathUtils.clamp(this.side - this.sideNow, -dt / 0.22, dt / 0.22);
    const { top, blade, rim } = paddlePose(kind, this.phase, this.sideNow, rest, speed < -0.2);
    const dir = blade.clone().sub(top).normalize();
    const lower = top.clone().addScaledVector(dir, Math.min(0.55, Math.max(0.3, (top.y - (rim + 0.12)) / Math.max(0.2, -dir.y))));
    // paddle mesh: +y points from blade to grip; the blade end sits 1.38 m down the shaft
    this.paddle.position.copy(top);
    this.paddle.quaternion.setFromUnitVectors(UP, dir.clone().negate());
    const topArm = this.arms[this.side > 0 ? 0 : 1],
      lowArm = this.arms[this.side > 0 ? 1 : 0];
    const pre = this.arms.map((a) => [a.upper.quaternion.clone(), a.mid.quaternion.clone()] as const);
    const grip = (arm: (typeof this.arms)[0], localTarget: THREE.Vector3, sideSign: number) => {
      const target = this.group.localToWorld(localTarget.clone());
      const S = arm.upper.getWorldPosition(new THREE.Vector3());
      const out = this.group.localToWorld(new THREE.Vector3(sideSign * 0.6, -0.5, -0.3)).sub(this.group.getWorldPosition(new THREE.Vector3()));
      twoBone(arm.upper, arm.mid, arm.end, target, S.add(out));
    };
    grip(topArm, top.clone().add(new THREE.Vector3(0, -0.02, 0)), this.side > 0 ? 1 : -1);
    grip(lowArm, lower, this.side > 0 ? -1 : 1);
    if (this.weight < 1)
      this.arms.forEach((a, i) => {
        a.upper.quaternion.slerpQuaternions(pre[i][0], a.upper.quaternion.clone(), this.weight);
        a.mid.quaternion.slerpQuaternions(pre[i][1], a.mid.quaternion.clone(), this.weight);
      });
  }
}
