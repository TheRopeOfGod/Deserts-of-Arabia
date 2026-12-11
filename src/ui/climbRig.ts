// Procedural free-climb layer for Sami (owner request 2026-12-11: "climb like a real wall/rock, not an
// invisible ladder"). There is no free wall-climb capture, so the body pose comes from the CMU hang clip
// (arms overhead, legs free) and this module places the hands and feet on the real collision surface:
//   • each limb grips a point found by a ray-cast against the world (walls, rock), and stays planted there;
//   • limbs move in diagonal pairs (left hand + right foot, then right hand + left foot), one pair at a time;
//   • a swinging limb arcs away from the surface and lands on the next grip ahead of the climb direction;
//   • two-bone IK (shoulder→elbow→wrist, hip→knee→ankle) with elbow/knee pole hints.
import * as THREE from 'three';

export type SurfaceProbe = (origin: THREE.Vector3, dir: THREE.Vector3, max: number) => THREE.Vector3 | null;

type LimbId = 'lh' | 'rh' | 'lf' | 'rf';
interface Limb {
  id: LimbId;
  hand: boolean;
  side: number; // +1 right, −1 left
  upper: THREE.Bone;
  mid: THREE.Bone;
  end: THREE.Bone;
  plant: THREE.Vector3 | null;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number; // 0..1 while swinging
  moving: boolean;
  delay: number;
}

const REST = {
  hand: { up: 1.78, side: 0.24, off: 0.03 },
  foot: { up: 0.42, side: 0.16, off: 0.09 },
};
const STEP = { trigger: 0.2, look: 0.32, dur: 0.3, lift: 0.09 };
const UP = new THREE.Vector3(0, 1, 0);

export function bone(root: THREE.Object3D, name: string): THREE.Bone {
  const b = (root.getObjectByName(name) ?? root.getObjectByName(name.replace(/\./g, ''))) as THREE.Bone | undefined;
  if (!b) throw new Error(`climbRig: bone ${name} missing`);
  return b;
}

const _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _wq = new THREE.Quaternion(),
  _pq = new THREE.Quaternion();

/** Rotate `b` (in world space, about its own head) so the point `fromW` swings onto the direction of `toW`. */
function aim(b: THREE.Bone, pivotW: THREE.Vector3, fromW: THREE.Vector3, toW: THREE.Vector3) {
  _a.subVectors(fromW, pivotW).normalize();
  _b.subVectors(toW, pivotW).normalize();
  if (_a.lengthSq() < 1e-8 || _b.lengthSq() < 1e-8) return;
  _q.setFromUnitVectors(_a, _b);
  b.getWorldQuaternion(_wq);
  (b.parent as THREE.Object3D).getWorldQuaternion(_pq);
  b.quaternion.copy(_pq.invert().multiply(_q.multiply(_wq)));
  b.updateMatrixWorld(true);
}

const wp = (o: THREE.Object3D, out = new THREE.Vector3()) => o.getWorldPosition(out);

/** Analytic two-bone IK toward `target`, bending in the plane that contains `pole`. */
export function twoBone(upper: THREE.Bone, mid: THREE.Bone, end: THREE.Bone, target: THREE.Vector3, pole: THREE.Vector3) {
  const S = wp(upper),
    E = wp(mid),
    W = wp(end);
  const a = S.distanceTo(E),
    b = E.distanceTo(W);
  const dir = new THREE.Vector3().subVectors(target, S);
  let d = dir.length();
  if (d < 1e-5) return;
  dir.divideScalar(d);
  d = THREE.MathUtils.clamp(d, Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const u = new THREE.Vector3().subVectors(pole, S);
  u.addScaledVector(dir, -u.dot(dir));
  if (u.lengthSq() < 1e-8) u.set(0, 1, 0).addScaledVector(dir, -dir.y);
  u.normalize();
  const cosA = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const E2 = S.clone().addScaledVector(dir, a * cosA).addScaledVector(u, a * sinA);
  aim(upper, S, E, E2);
  const W2 = wp(end);
  const E3 = wp(mid);
  const T = S.clone().addScaledVector(dir, d);
  aim(mid, E3, W2, T);
}

export class ClimbRig {
  private limbs: Limb[];
  private hips: THREE.Bone;
  private weight = 0;
  private group: 'A' | 'B' | null = null; // A = lh + rf, B = rh + lf
  private lastGroup: 'A' | 'B' = 'B';
  active = false;

  constructor(
    private root: THREE.Object3D,
    private probe: SurfaceProbe | null,
  ) {
    const mk = (id: LimbId, hand: boolean, side: number, u: string, m: string, e: string): Limb => ({
      id,
      hand,
      side,
      upper: bone(root, u),
      mid: bone(root, m),
      end: bone(root, e),
      plant: null,
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      t: 0,
      moving: false,
      delay: 0,
    });
    this.limbs = [
      mk('lh', true, -1, 'upperarm01.L', 'lowerarm01.L', 'wrist.L'),
      mk('rh', true, 1, 'upperarm01.R', 'lowerarm01.R', 'wrist.R'),
      mk('lf', false, -1, 'upperleg01.L', 'lowerleg01.L', 'foot.L'),
      mk('rf', false, 1, 'upperleg01.R', 'lowerleg01.R', 'foot.R'),
    ];
    this.hips = bone(root, 'root');
  }

  setProbe(p: SurfaceProbe) {
    this.probe = p;
  }

  /** Grip point for a limb at its rest spot (plus look-ahead), found on the real surface. */
  private grip(l: Limb, sole: THREE.Vector3, n: THREE.Vector3, right: THREE.Vector3, ahead: THREE.Vector3): THREE.Vector3 {
    const r = l.hand ? REST.hand : REST.foot;
    const base = sole.clone().addScaledVector(UP, r.up).addScaledVector(right, r.side * l.side).add(ahead);
    const flat = base.clone().addScaledVector(n, -(0.325 - r.off)); // flat-wall fallback: capsule gap 0.325 m
    if (!this.probe) return flat;
    const o = base.clone().addScaledVector(n, 0.15);
    const hit = this.probe(o, n.clone().negate(), 0.9);
    if (hit) return hit.addScaledVector(n, r.off);
    if (l.hand) {
      // above the top edge: grip the top, just behind the edge
      const top = this.probe(base.clone().addScaledVector(n, -0.45).addScaledVector(UP, 0.35), UP.clone().negate(), 0.7);
      if (top) return top.addScaledVector(n, 0.05).addScaledVector(UP, 0.02);
    }
    return flat;
  }

  /**
   * Apply after the mixer has posed the base clip. `on` blends the layer in/out (0.18 s).
   * sole/vel are world-space (interpolated), n is the wall normal pointing toward the climber.
   */
  apply(dt: number, on: boolean, sole: THREE.Vector3, n3: [number, number, number] | null, vel: THREE.Vector3) {
    this.weight = THREE.MathUtils.clamp(this.weight + (on ? dt : -dt) / 0.18, 0, 1);
    this.active = this.weight > 0;
    if (!this.active || !n3) {
      if (!on) for (const l of this.limbs) (l.plant = null), (l.moving = false);
      if (!on) this.group = null;
      return;
    }
    this.root.updateMatrixWorld(true);
    const n = new THREE.Vector3(n3[0], 0, n3[2]).normalize();
    const fwd = n.clone().negate();
    const right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    // move in the wall plane only; look ahead along it
    const planeVel = vel.clone().addScaledVector(n, -vel.dot(n));
    const ahead = planeVel.clone().multiplyScalar(STEP.look / Math.max(0.25, planeVel.length() + 0.25));
    const speed = planeVel.length();

    // ── stepping: one diagonal pair at a time ──
    for (const l of this.limbs) {
      const want = this.grip(l, sole, n, right, ahead);
      if (!l.plant) {
        l.plant = this.grip(l, sole, n, right, new THREE.Vector3());
        continue;
      }
      if (l.moving) {
        if (l.delay > 0) {
          l.delay -= dt;
          continue;
        }
        l.t = Math.min(1, l.t + dt / (STEP.dur / THREE.MathUtils.clamp(speed / 0.9, 0.7, 1.6)));
        l.to.copy(want);
        const e = l.t * l.t * (3 - 2 * l.t);
        l.plant.lerpVectors(l.from, l.to, e).addScaledVector(n, Math.sin(Math.PI * l.t) * STEP.lift);
        if (l.t >= 1) {
          l.moving = false;
          l.plant.copy(want);
        }
      }
    }
    if (this.group && this.limbs.every((l) => !l.moving)) this.group = null;
    if (!this.group) {
      const err = (l: Limb) => l.plant!.distanceTo(this.grip(l, sole, n, right, ahead));
      const A = ['lh', 'rf'],
        B = ['rh', 'lf'];
      const eA = Math.max(...this.limbs.filter((l) => A.includes(l.id)).map(err));
      const eB = Math.max(...this.limbs.filter((l) => B.includes(l.id)).map(err));
      let g: 'A' | 'B' | null = null;
      if (eA > STEP.trigger || eB > STEP.trigger) g = eA > STEP.trigger && eB > STEP.trigger ? (this.lastGroup === 'A' ? 'B' : 'A') : eA > eB ? 'A' : 'B';
      if (g) {
        this.group = this.lastGroup = g;
        for (const l of this.limbs)
          if ((g === 'A' ? A : B).includes(l.id)) {
            l.moving = true;
            l.t = 0;
            l.from.copy(l.plant!);
            l.delay = l.hand ? 0 : 0.07; // the hand reaches first, the foot follows
          }
      }
    }

    // ── body: shift toward the planted hand, settle slightly as the pair swings ──
    const pre = this.limbs.map((l) => [l.upper.quaternion.clone(), l.mid.quaternion.clone()] as const);
    const hipPre = this.hips.position.clone();
    const sway = this.group === 'A' ? 1 : this.group === 'B' ? -1 : 0;
    const local = this.hips.parent!.worldToLocal(this.hips.getWorldPosition(new THREE.Vector3()).addScaledVector(right, 0.035 * sway).addScaledVector(n, -0.04));
    this.hips.position.lerp(local, this.weight);
    this.hips.updateMatrixWorld(true);

    // ── IK ──
    for (const l of this.limbs) {
      const S = wp(l.upper);
      let target: THREE.Vector3, pole: THREE.Vector3;
      if (l.hand) {
        target = l.plant!.clone().addScaledVector(UP, -0.07); // wrist sits under the fingers
        pole = S.clone().addScaledVector(right, l.side * 0.45).addScaledVector(UP, -0.45).addScaledVector(n, 0.25);
      } else {
        target = l.plant!.clone().addScaledVector(UP, 0.08).addScaledVector(n, 0.04); // ankle above the toe hold
        pole = S.clone().addScaledVector(right, l.side * 0.35).addScaledVector(fwd, 0.45).addScaledVector(UP, 0.15);
      }
      twoBone(l.upper, l.mid, l.end, target, pole);
    }
    if (this.weight < 1) {
      this.limbs.forEach((l, i) => {
        l.upper.quaternion.slerpQuaternions(pre[i][0], l.upper.quaternion.clone(), this.weight);
        l.mid.quaternion.slerpQuaternions(pre[i][1], l.mid.quaternion.clone(), this.weight);
      });
      this.hips.position.lerpVectors(hipPre, this.hips.position.clone(), this.weight);
    }
  }

  /** Planted/swinging grip points (world), for tests and the debug overlay. */
  grips() {
    return this.limbs.map((l) => ({ id: l.id, p: l.plant?.toArray() ?? null, moving: l.moving }));
  }
}
