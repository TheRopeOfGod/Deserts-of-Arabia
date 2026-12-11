// Army crawl (owner request 2026-12-11: "flat, on the stomach, a bit quicker"). No free prone-crawl
// capture exists, so the body lies in the 'prone' base pose and this layer moves the limbs:
// opposite elbow and knee pull forward together, the hand plants ahead of the head, the knee draws up
// to the side, and both find the real ground with a ray-cast.
import * as THREE from 'three';
import { bone, twoBone, type SurfaceProbe } from './climbRig';

type Id = 'lh' | 'rh' | 'lf' | 'rf';
interface Limb { id: Id; hand: boolean; side: number; upper: THREE.Bone; mid: THREE.Bone; end: THREE.Bone; plant: THREE.Vector3 | null; from: THREE.Vector3; t: number; moving: boolean }
const UP = new THREE.Vector3(0, 1, 0);
const REST = { hand: { fwd: 0.6, side: 0.3, h: 0.07 }, foot: { fwd: -0.98, side: 0.2, h: 0.07 } };
const STEP = { trigger: 0.17, look: 0.34, dur: 0.3, lift: 0.07 };

export class ProneRig {
  private limbs: Limb[];
  private hips: THREE.Bone;
  private weight = 0;
  private group: 'A' | 'B' | null = null;
  private lastGroup: 'A' | 'B' = 'B';
  constructor(root: THREE.Object3D, private probe: SurfaceProbe | null) {
    const mk = (id: Id, hand: boolean, side: number, u: string, m: string, e: string): Limb => ({ id, hand, side, upper: bone(root, u), mid: bone(root, m), end: bone(root, e), plant: null, from: new THREE.Vector3(), t: 0, moving: false });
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
  private grip(l: Limb, sole: THREE.Vector3, f: THREE.Vector3, r: THREE.Vector3, ahead: THREE.Vector3) {
    const k = l.hand ? REST.hand : REST.foot;
    const p = sole.clone().addScaledVector(f, k.fwd).addScaledVector(r, k.side * l.side).add(ahead);
    const g = this.probe?.(p.clone().addScaledVector(UP, 0.45), UP.clone().negate(), 1.0);
    return (g ?? p.setY(sole.y)).addScaledVector(UP, k.h);
  }
  apply(dt: number, on: boolean, sole: THREE.Vector3, yaw: number, vel: THREE.Vector3) {
    this.weight = THREE.MathUtils.clamp(this.weight + (on ? dt : -dt) / 0.2, 0, 1);
    if (!this.weight) {
      for (const l of this.limbs) (l.plant = null), (l.moving = false);
      this.group = null;
      return;
    }
    const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const pv = vel.clone().setY(0);
    const ahead = pv.clone().multiplyScalar(STEP.look / Math.max(0.3, pv.length() + 0.3));
    const sp = pv.length();
    for (const l of this.limbs) {
      if (!l.plant) l.plant = this.grip(l, sole, f, r, new THREE.Vector3());
      if (l.moving) {
        l.t = Math.min(1, l.t + dt / (STEP.dur / THREE.MathUtils.clamp(sp / 0.95, 0.7, 1.5)));
        const to = this.grip(l, sole, f, r, ahead);
        const e = l.t * l.t * (3 - 2 * l.t);
        l.plant.lerpVectors(l.from, to, e).addScaledVector(UP, Math.sin(Math.PI * l.t) * STEP.lift);
        if (l.t >= 1) (l.moving = false), l.plant.copy(to);
      }
    }
    if (this.group && this.limbs.every((l) => !l.moving)) this.group = null;
    if (!this.group) {
      const A = ['lh', 'rf'];
      const err = (l: Limb) => l.plant!.distanceTo(this.grip(l, sole, f, r, ahead));
      const eA = Math.max(...this.limbs.filter((l) => A.includes(l.id)).map(err));
      const eB = Math.max(...this.limbs.filter((l) => !A.includes(l.id)).map(err));
      if (eA > STEP.trigger || eB > STEP.trigger) {
        const g = eA > STEP.trigger && eB > STEP.trigger ? (this.lastGroup === 'A' ? 'B' : 'A') : eA > eB ? 'A' : 'B';
        this.group = this.lastGroup = g;
        for (const l of this.limbs) if ((g === 'A') === A.includes(l.id)) (l.moving = true), (l.t = 0), l.from.copy(l.plant!);
      }
    }
    const pre = this.limbs.map((l) => [l.upper.quaternion.clone(), l.mid.quaternion.clone()] as const);
    const hipPre = this.hips.position.clone();
    const sway = this.group === 'A' ? 1 : this.group === 'B' ? -1 : 0;
    const w = this.hips.getWorldPosition(new THREE.Vector3()).addScaledVector(r, 0.05 * sway);
    this.hips.position.copy(this.hips.parent!.worldToLocal(w));
    this.hips.updateMatrixWorld(true);
    for (const l of this.limbs) {
      const S = l.upper.getWorldPosition(new THREE.Vector3());
      // elbows out and down to the ground beside the head; knees out to the side and drawn up when stepping
      const pole = l.hand ? S.clone().addScaledVector(r, l.side * 0.6).addScaledVector(UP, -0.4) : S.clone().addScaledVector(r, l.side * 0.7).addScaledVector(f, 0.35).addScaledVector(UP, 0.1);
      twoBone(l.upper, l.mid, l.end, l.plant!, pole);
    }
    if (this.weight < 1) {
      this.limbs.forEach((l, i) => {
        l.upper.quaternion.slerpQuaternions(pre[i][0], l.upper.quaternion.clone(), this.weight);
        l.mid.quaternion.slerpQuaternions(pre[i][1], l.mid.quaternion.clone(), this.weight);
      });
      this.hips.position.lerpVectors(hipPre, this.hips.position.clone(), this.weight);
    }
  }
}
