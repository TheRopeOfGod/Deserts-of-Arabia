// PROVISIONAL traversal for the diagnostic capsule/mannequin.
// The spec drives mantle and vault along baked pelvis curves from authored clips and locks
// hand bones to anchors. Those clips do not exist yet, so the curves below are simple
// staged stand-ins. Every one is still a continuous swept capsule, checked every tick,
// so the collision behaviour (clearance, blocking, abort to hang or a safe fall) is real
// and testable. Replace PATHS with clip metadata at A3. Nothing here is a visual acceptance.
import type RAPIER from '@dimforge/rapier3d-compat';
import { CAPSULE, DT } from '../config/movement';
import type { Intent } from '../input/intent';
import type { Motor, MotorTelemetry, MotorState } from '../motor/motor';
import { ladders, ledges, type LadderAnchor, type LedgeAnchor, type Vec3 } from '../simulation/course';
import { QUERY_WORLD, type YardWorld } from '../simulation/world';
import { queryLedge } from './ledgeQuery';

/** Provisional timings and offsets, recorded so they can be swapped for clip data. */
export const PATHS = {
  reachS: 0.18,
  hangDrop: 1.95, // sole below lip while hanging (hands at lip, arms overhead)
  hangGap: 0.02, // capsule-to-face gap while hanging
  magnetMax: 0.12, // spec: magnet correction ≤ 0.12 m, otherwise miss
  mantleHighS: 0.9,
  mantleLowS: 0.9,
  mantleInto: 0.3, // standing spot beyond the lip (plus radius)
  dropLockoutS: 0.35,
  ladderSpeed: 1.2, // two rungs (0.30 m) per hand cycle of 0.5 s
  ladderAttachS: 0.2,
  ladderReach: 0.6,
  vaultS: 0.55,
  vaultMin: 0.6,
  vaultMax: 0.9,
  vaultMaxDepth: 0.6,
};

type Pt = { x: number; y: number; z: number };
const v = (a: Vec3 | Pt): Pt => (Array.isArray(a) ? { x: a[0], y: a[1], z: a[2] } : { ...a });
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const smooth = (t: number) => t * t * (3 - 2 * t);
const arr = (p: Pt): Vec3 => [p.x, p.y, p.z];

interface Action {
  kind: 'reach' | 'hang' | 'mantle' | 'ladder-attach' | 'ladder' | 'vault' | 'return';
  t: number;
  dur: number;
  path: Pt[]; // staged points, traversed with equal time per segment weight
  weights: number[];
  anchorId: string | null;
  lipY: number;
  n: { x: number; z: number }; // wall normal (toward the player)
  hands: [Vec3, Vec3] | null;
  hangSole: Pt | null;
  ladder?: LadderAnchor;
  label: string;
  forwardHeld?: number;
  endCrouch?: boolean;
}

export class Traversal {
  action: Action | null = null;
  lockout = new Map<string, number>();
  prevJump = false;
  prevCrouch = false;
  prevInteract = false;
  lastEvent = '';
  private yaw0 = 0;

  constructor(private y: YardWorld, private m: Motor) {}

  get active() {
    return this.action !== null;
  }

  // ── collision helpers ─────────────────────────────────────────
  private shape(crouch: boolean, shrink = 0.004): RAPIER.Shape {
    const R = this.y.R;
    return crouch ? new R.Capsule(CAPSULE.crouchHalfSegment, CAPSULE.radius - shrink) : new R.Capsule(CAPSULE.halfSegment, CAPSULE.radius - shrink);
  }
  private center(p: Pt, crouch: boolean): Pt {
    return { x: p.x, y: p.y + (crouch ? CAPSULE.crouchCenterAboveSole : CAPSULE.centerAboveSole), z: p.z };
  }
  overlaps(p: Pt, crouch: boolean): string | null {
    let hit: string | null = null;
    this.y.world.intersectionsWithShape(this.center(p, crouch), { x: 0, y: 0, z: 0, w: 1 }, this.shape(crouch), (c) => {
      hit = this.y.owners.get(c.handle) ?? 'unknown';
      return false;
    }, this.y.R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
    return hit;
  }
  /** Continuous capsule sweep from a to b. Returns the blocking owner or null. */
  sweep(a: Pt, b: Pt, crouch: boolean): string | null {
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    if (Math.hypot(d.x, d.y, d.z) < 1e-6) return this.overlaps(b, crouch);
    const hit = this.y.world.castShape(this.center(a, crouch), { x: 0, y: 0, z: 0, w: 1 }, d, this.shape(crouch), 0, 1, true, this.y.R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
    return hit ? this.y.owners.get(hit.collider.handle) ?? 'unknown' : null;
  }

  private anchorFrame(a: LedgeAnchor, sole: Pt) {
    const ab = { x: a.b[0] - a.a[0], z: a.b[2] - a.a[2] };
    const L = Math.hypot(ab.x, ab.z);
    const tan = { x: ab.x / L, z: ab.z / L };
    let n = { x: -tan.z, z: tan.x };
    if ((sole.x - a.a[0]) * n.x + (sole.z - a.a[2]) * n.z < 0) n = { x: -n.x, z: -n.z };
    // closest point along the lip, kept so both hands stay on the anchor
    const hs = a.handSeparation / 2;
    let s = (sole.x - a.a[0]) * tan.x + (sole.z - a.a[2]) * tan.z;
    s = Math.max(hs, Math.min(L - hs, s));
    const lip = { x: a.a[0] + tan.x * s, y: a.a[1], z: a.a[2] + tan.z * s };
    const hands: [Vec3, Vec3] = [
      [lip.x - tan.x * hs, lip.y, lip.z - tan.z * hs],
      [lip.x + tan.x * hs, lip.y, lip.z + tan.z * hs],
    ];
    return { lip, n, tan, hands };
  }

  // ── action builders ───────────────────────────────────────────
  private start(a: Omit<Action, 't'>) {
    this.action = { ...a, t: 0 };
    this.yaw0 = this.m.yaw;
    this.lastEvent = `${a.kind}:${a.label}`;
  }

  /** Mantle path from the current sole onto the lip top; null if the end volume is blocked. */
  private mantlePlan(from: Pt, lipY: number, lip: Pt, n: { x: number; z: number }) {
    const up: Pt = { x: from.x, y: lipY + CAPSULE.skin + 0.03, z: from.z };
    const end: Pt = { x: lip.x - n.x * (CAPSULE.radius + PATHS.mantleInto), y: lipY + CAPSULE.skin, z: lip.z - n.z * (CAPSULE.radius + PATHS.mantleInto) };
    if (!this.overlaps(end, false)) return { path: [from, up, end], endCrouch: false };
    if (!this.overlaps(end, true)) return { path: [from, up, end], endCrouch: true };
    return null;
  }

  tryCatch(t: MotorTelemetry): boolean {
    const q = queryLedge(this.y, t.sole, t.yaw, this.m.collider);
    if (!q.ok || !q.anchorId) return false;
    if ((this.lockout.get(q.anchorId) ?? 0) > 0) return false;
    const a = ledges.find((l) => l.id === q.anchorId)!;
    const sole = v(t.sole);
    const { lip, n, hands } = this.anchorFrame(a, sole);
    const gap = (sole.x - lip.x) * n.x + (sole.z - lip.z) * n.z - CAPSULE.radius - CAPSULE.skin;
    if (gap - PATHS.hangGap > PATHS.magnetMax) return false; // too far: no magnet beyond 0.12 m, keep falling
    const hangSole: Pt = { x: lip.x + n.x * (CAPSULE.radius + CAPSULE.skin + PATHS.hangGap), y: lip.y - PATHS.hangDrop, z: lip.z + n.z * (CAPSULE.radius + CAPSULE.skin + PATHS.hangGap) };
    if (this.m.crouched) this.m.setCrouched(false);
    if (this.overlaps(hangSole, false) || this.sweep(sole, hangSole, false)) return false;
    this.start({ kind: 'reach', dur: PATHS.reachS, path: [sole, hangSole], weights: [1], anchorId: a.id, lipY: lip.y, n, hands, hangSole, label: a.id });
    return true;
  }

  private tryGroundContext(t: MotorTelemetry, it: Intent): boolean {
    const sole = v(t.sole);
    // 1) ladder
    for (const l of ladders) {
      const fn = { x: l.faceNormal[0], z: l.faceNormal[2] };
      const spot: Pt = { x: l.bottom[0] + fn.x * (CAPSULE.radius + CAPSULE.skin + 0.08), y: Math.max(l.bottom[1] + CAPSULE.skin, sole.y), z: l.bottom[2] + fn.z * (CAPSULE.radius + CAPSULE.skin + 0.08) };
      const d = Math.hypot(sole.x - spot.x, sole.z - spot.z);
      const facing = -(Math.sin(t.yaw) * fn.x + Math.cos(t.yaw) * fn.z);
      if (d <= PATHS.ladderReach && facing >= Math.cos((35 * Math.PI) / 180) && !this.sweep(sole, spot, false)) {
        this.start({ kind: 'ladder-attach', dur: PATHS.ladderAttachS, path: [sole, spot], weights: [1], anchorId: l.id, lipY: l.top[1], n: fn, hands: null, hangSole: null, ladder: l, label: l.id });
        return true;
      }
    }
    // 2) low vault
    if (this.tryVault(t)) return true;
    // 3) contextual climb onto a lip within standing reach (mantle_low)
    const q = queryLedge(this.y, t.sole, t.yaw, this.m.collider);
    if (q.ok && q.anchorId) {
      const a = ledges.find((l) => l.id === q.anchorId)!;
      const { lip, n, hands } = this.anchorFrame(a, sole);
      const gap = (sole.x - lip.x) * n.x + (sole.z - lip.z) * n.z - CAPSULE.radius - CAPSULE.skin;
      if (gap <= PATHS.magnetMax + 0.05) {
        const plan = this.mantlePlan(sole, lip.y, lip, n);
        if (plan) {
          this.m.setCrouched(true);
          this.start({ kind: 'mantle', dur: PATHS.mantleLowS, path: plan.path, weights: [0.55, 0.45], anchorId: a.id, lipY: lip.y, n, hands, hangSole: null, label: 'mantle_low', endCrouch: plan.endCrouch });
          return true;
        }
      }
    }
    void it;
    return false;
  }

  private tryVault(t: MotorTelemetry): boolean {
    const R = this.y.R;
    if (Math.hypot(t.vel[0], t.vel[2]) < 1.0) return false;
    const f = { x: Math.sin(t.yaw), y: 0, z: Math.cos(t.yaw) };
    const knee = { x: t.sole[0], y: t.sole[1] + 0.45, z: t.sole[2] };
    const hit = this.y.world.castShape(knee, { x: 0, y: 0, z: 0, w: 1 }, f, new R.Ball(0.1), 0, CAPSULE.radius + 0.6, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
    if (!hit) return false;
    const n = { x: hit.normal1.x, z: hit.normal1.z };
    const nl = Math.hypot(n.x, n.z);
    if (nl < 0.7) return false;
    n.x /= nl;
    n.z /= nl;
    if (-(n.x * f.x + n.z * f.z) < Math.cos((35 * Math.PI) / 180)) return false;
    const face = { x: hit.witness1.x, z: hit.witness1.z };
    const down = (d: number) => {
      const o = { x: face.x - n.x * d, y: t.sole[1] + 1.3, z: face.z - n.z * d };
      const h = this.y.world.castRay(new R.Ray(o, { x: 0, y: -1, z: 0 }), 2.5, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
      return h ? o.y - h.timeOfImpact : -Infinity;
    };
    const top = down(0.06);
    const h = top - t.sole[1];
    if (h < PATHS.vaultMin || h > PATHS.vaultMax) return false;
    let depth = 0;
    for (let d = 0.06; d <= PATHS.vaultMaxDepth + 0.1; d += 0.04) {
      if (down(d) < t.sole[1] + 0.3) {
        depth = d;
        break;
      }
    }
    if (!depth || depth > PATHS.vaultMaxDepth + 0.04) return false;
    const land: Pt = { x: face.x - n.x * (depth + CAPSULE.radius + 0.25), y: 0, z: face.z - n.z * (depth + CAPSULE.radius + 0.25) };
    const g = down(depth + CAPSULE.radius + 0.25);
    if (Math.abs(g - t.sole[1]) > 0.3) return false;
    land.y = g + CAPSULE.skin;
    const sole = v(t.sole);
    const over = top + CAPSULE.skin + 0.05;
    const a1: Pt = { x: sole.x, y: over, z: sole.z };
    const a2: Pt = { x: land.x, y: over, z: land.z };
    this.m.setCrouched(true);
    const path = [sole, a1, a2, land];
    for (let i = 0; i < 3; i++)
      if (this.sweep(path[i], path[i + 1], true)) {
        this.m.setCrouched(false);
        return false; // no clear takeoff, top or landing
      }
    this.start({ kind: 'vault', dur: PATHS.vaultS, path, weights: [0.3, 0.4, 0.3], anchorId: this.y.owners.get(hit.collider.handle) ?? null, lipY: top, n, hands: null, hangSole: null, label: 'vault', endCrouch: false });
    return true;
  }

  // ── per tick ──────────────────────────────────────────────────
  /** Called before locomotion. Returns telemetry when traversal owns this tick. */
  pre(it: Intent): MotorTelemetry | null {
    for (const [k, n] of this.lockout) n <= 1 ? this.lockout.delete(k) : this.lockout.set(k, n - 1);
    const jumpEdge = it.jump && !this.prevJump;
    const crouchChanged = it.crouch !== this.prevCrouch;
    this.prevJump = it.jump;
    this.prevCrouch = it.crouch;
    if (!this.action) {
      const t = this.m.t;
      if (t && jumpEdge && (t.state === 'ground') && this.tryGroundContext(t, it)) return this.advance(it, false, false);
      return null;
    }
    return this.advance(it, jumpEdge, crouchChanged);
  }

  /** Called after a locomotion tick: airborne catch. */
  post(t: MotorTelemetry) {
    if (!this.action && t.state === 'air') this.tryCatch(t);
  }

  private pathPoint(a: Action, u: number): Pt {
    let acc = 0;
    for (let i = 0; i < a.weights.length; i++) {
      const w = a.weights[i];
      if (u <= acc + w || i === a.weights.length - 1) return lerp(a.path[i], a.path[i + 1], smooth(Math.min(1, Math.max(0, (u - acc) / w))));
      acc += w;
    }
    return a.path[a.path.length - 1];
  }

  private faceYaw(a: Action) {
    return Math.atan2(-a.n.x, -a.n.z);
  }

  private emit(state: MotorState, next: Pt, a: Action | null, label: string) {
    return this.m.traverseTo(next, state, { action: label, actionT: a ? a.t / Math.max(a.dur, 1e-6) : 0, anchorId: a?.anchorId ?? null, hands: a?.hands ?? null, wallNormal: a ? [a.n.x, 0, a.n.z] : null }, a && a.kind !== 'vault' ? this.faceYaw(a) : undefined);
  }

  private fall(label: string): MotorTelemetry {
    this.action = null;
    this.lastEvent = label;
    this.m.endTraversal(false);
    return this.emit('air', v(this.m.t.sole), null, label);
  }

  private advance(it: Intent, jumpEdge: boolean, crouchChanged: boolean): MotorTelemetry {
    const a = this.action!;
    const cur = v(this.m.sole);
    const crouchShape = this.m.crouched;

    if (a.kind === 'hang') {
      if (crouchChanged) {
        // drop with same-anchor lockout
        if (a.anchorId) this.lockout.set(a.anchorId, Math.round(PATHS.dropLockoutS / DT));
        return this.fall('drop');
      }
      const fwd = it.moveZ > 0.5;
      a.forwardHeld = fwd ? (a.forwardHeld ?? 0) + DT : 0;
      if (jumpEdge || (a.forwardHeld ?? 0) >= 0.15) {
        const lip = { x: cur.x - a.n.x * (CAPSULE.radius + CAPSULE.skin + PATHS.hangGap), y: a.lipY, z: cur.z - a.n.z * (CAPSULE.radius + CAPSULE.skin + PATHS.hangGap) };
        const plan = this.mantlePlan(cur, a.lipY, lip, a.n);
        if (plan) {
          this.m.setCrouched(true);
          this.start({ kind: 'mantle', dur: PATHS.mantleHighS, path: plan.path, weights: [0.6, 0.4], anchorId: a.anchorId, lipY: a.lipY, n: a.n, hands: a.hands, hangSole: a.hangSole, label: 'mantle_high', endCrouch: plan.endCrouch });
          return this.advance(it, false, false);
        }
        this.lastEvent = 'mantle refused: no standing or crouch volume on top';
      }
      return this.emit('hang', cur, a, 'hang');
    }

    if (a.kind === 'ladder') {
      const l = a.ladder!;
      if (crouchChanged) return this.fall('ladder drop');
      const dir = Math.sign(it.moveZ);
      const next = { ...cur, y: cur.y + dir * PATHS.ladderSpeed * DT };
      if (dir < 0 && next.y <= l.bottom[1] + CAPSULE.skin) {
        this.action = null;
        this.m.endTraversal(true);
        return this.emit('ground', { ...cur, y: l.bottom[1] + CAPSULE.skin }, null, 'ladder off (bottom)');
      }
      if (dir > 0 && next.y + 1.45 >= l.top[1]) {
        const lip = { x: l.top[0], y: l.top[1], z: l.top[2] };
        const plan = this.mantlePlan(cur, l.top[1], lip, a.n);
        if (plan) {
          this.m.setCrouched(true);
          this.start({ kind: 'mantle', dur: PATHS.mantleHighS * 0.8, path: plan.path, weights: [0.55, 0.45], anchorId: l.id, lipY: l.top[1], n: a.n, hands: null, hangSole: null, label: 'ladder → top', endCrouch: plan.endCrouch });
          return this.advance(it, false, false);
        }
        return this.emit('ladder', cur, a, 'ladder (top blocked)');
      }
      if (dir !== 0 && this.sweep(cur, next, crouchShape)) return this.emit('ladder', cur, a, 'ladder (blocked)');
      // hands on the two rungs at/above head height, alternating with climb phase
      const rung = Math.floor((next.y + 1.55) / l.rungSpacing) * l.rungSpacing;
      const off = { x: l.bottom[0], z: l.bottom[2] };
      a.hands = [
        [off.x, rung, off.z - 0.18],
        [off.x, rung + (Math.floor(next.y / l.rungSpacing) % 2 ? l.rungSpacing : 0), off.z + 0.18],
      ];
      return this.emit('ladder', dir ? next : cur, a, dir > 0 ? 'ladder up' : dir < 0 ? 'ladder down' : 'ladder');
    }

    // timed path actions: reach, mantle, vault, ladder-attach, return
    a.t = Math.min(a.dur, a.t + DT);
    const u = a.t / a.dur;
    const next = this.pathPoint(a, u);
    const blocker = this.sweep(cur, next, crouchShape);
    if (blocker) {
      // Blocked mid-action: back to a valid hang if one exists, otherwise a safe fall.
      if ((a.kind === 'mantle' || a.kind === 'return') && a.hangSole && !this.sweep(cur, a.hangSole, crouchShape)) {
        this.m.setCrouched(false);
        if (!this.overlaps(cur, false)) {
          this.start({ kind: 'return', dur: 0.2, path: [cur, a.hangSole], weights: [1], anchorId: a.anchorId, lipY: a.lipY, n: a.n, hands: a.hands, hangSole: a.hangSole, label: `blocked by ${blocker}: back to hang` });
          return this.emit('hang', cur, this.action, `blocked by ${blocker}`);
        }
        this.m.setCrouched(true);
      }
      return this.fall(`${a.label} blocked by ${blocker}: safe fall`);
    }
    const state: MotorState = a.kind === 'reach' || a.kind === 'return' ? 'reach' : a.kind === 'ladder-attach' ? 'ladder' : (a.kind as MotorState);
    const tel = this.emit(state, next, a, a.label);
    if (u >= 1) {
      if (a.kind === 'reach' || a.kind === 'return') this.action = { ...a, kind: 'hang', t: 0, dur: 0, forwardHeld: 0 };
      else if (a.kind === 'ladder-attach') this.action = { ...a, kind: 'ladder', t: 0, dur: 0 };
      else {
        // mantle / vault complete: stand if the volume clears, else stay crouched
        this.action = null;
        if (!a.endCrouch && !this.overlaps(next, false)) this.m.setCrouched(false);
        this.m.endTraversal(true);
        this.lastEvent = `${a.label} complete`;
      }
    }
    void this.yaw0;
    return tel;
  }

  /** Debug/test: total penetration check of the live capsule. */
  penetrating(): string | null {
    return this.overlaps(v(this.m.sole), this.m.crouched);
  }
}

export { arr as toVec3 };
