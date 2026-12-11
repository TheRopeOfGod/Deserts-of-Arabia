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
  /**
   * FREE CLIMB — owner-requested design change (2026-12-10): hold Shift+W into any static wall to
   * climb it. The production brief specified authored anchors/holds only; set false to restore that.
   */
  freeClimb: true,
  wallUp: 0.9, // m/s
  wallSide: 0.8,
  wallGap: 0.03,
  wallLeap: 0.9, // Space on the wall: leap this far up
  wallLeapS: 0.3,
  wallFacingMaxDeg: 40,
};

type Pt = { x: number; y: number; z: number };
const v = (a: Vec3 | Pt): Pt => (Array.isArray(a) ? { x: a[0], y: a[1], z: a[2] } : { ...a });
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const smooth = (t: number) => t * t * (3 - 2 * t);
const arr = (p: Pt): Vec3 => [p.x, p.y, p.z];

interface Action {
  kind: 'reach' | 'hang' | 'mantle' | 'ladder-attach' | 'ladder' | 'vault' | 'return' | 'wall';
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
  leapt?: boolean;
  endAir?: boolean;
}

export class Traversal {
  action: Action | null = null;
  lockout = new Map<string, number>();
  prevJump = false;
  prevCrouch = false;
  prevInteract = false;
  lastEvent = '';
  wallLockout = 0;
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
  private mantlePlan(from: Pt, lipY: number, lip: Pt, n: { x: number; z: number }): { path: Pt[]; endCrouch: boolean; endAir?: boolean } | null {
    const up: Pt = { x: from.x, y: lipY + CAPSULE.skin + 0.03, z: from.z };
    // The rise must be clear for the tucked body (no pulling up through an overhang).
    if (this.sweep(from, up, true)) return null;
    const R = this.y.R;
    const supportAt = (p: Pt) => {
      const h = this.y.world.castRay(new R.Ray({ x: p.x, y: lipY + 0.3, z: p.z }, { x: 0, y: -1, z: 0 }), 0.45, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
      return !!h && Math.abs(lipY + 0.3 - h.timeOfImpact - lipY) < 0.12;
    };
    // Standing spot beyond the lip: default, then closer for narrow shelves (rock steps).
    for (const into of [PATHS.mantleInto, 0.18, 0.08]) {
      const end: Pt = { x: lip.x - n.x * (CAPSULE.radius + into), y: lipY + CAPSULE.skin, z: lip.z - n.z * (CAPSULE.radius + into) };
      // need ground under the body's footprint (centre, front and back), not just a corner (thin walls)
      const foot = CAPSULE.radius * 0.6;
      const fr = { x: end.x - n.x * foot, y: end.y, z: end.z - n.z * foot };
      const bk = { x: end.x + n.x * foot, y: end.y, z: end.z + n.z * foot };
      if (!supportAt(end) || !supportAt(fr) || !supportAt(bk)) continue;
      if (this.sweep(up, end, true)) continue;
      if (!this.overlaps(end, false)) return { path: [from, up, end], endCrouch: false };
      if (!this.overlaps(end, true)) return { path: [from, up, end], endCrouch: true };
    }
    // Thin wall: no room to stand on top → climb over and drop on the far side.
    let far = -1;
    for (let d = 0.05; d <= 1.2; d += 0.05) {
      if (!supportAt({ x: lip.x - n.x * d, y: lipY, z: lip.z - n.z * d })) {
        far = d;
        break;
      }
    }
    if (far < 0) return null;
    const over: Pt = { x: lip.x - n.x * (far + CAPSULE.radius + 0.08), y: lipY + CAPSULE.skin + 0.03, z: lip.z - n.z * (far + CAPSULE.radius + 0.08) };
    if (this.sweep(up, over, true)) return null;
    return { path: [from, up, over], endCrouch: true, endAir: true };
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
    if (this.m.crouched && this.overlaps(sole, false)) return false; // no headroom to straighten up
    if (this.overlaps(hangSole, false) || this.sweep(sole, hangSole, false)) return false;
    if (this.m.crouched) this.m.setCrouched(false);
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
      // from the top: standing on the roof by the ladder, facing out over the edge → swing onto it
      const inner = { x: l.top[0] - fn.x * 0.7, z: l.top[2] - fn.z * 0.7 };
      const dTop = Math.hypot(sole.x - inner.x, sole.z - inner.z);
      const facingOut = Math.sin(t.yaw) * fn.x + Math.cos(t.yaw) * fn.z;
      if (Math.abs(sole.y - l.top[1]) < 0.3 && dTop < 0.9 && facingOut >= Math.cos((40 * Math.PI) / 180)) {
        const off = CAPSULE.radius + CAPSULE.skin + 0.08;
        const edge: Pt = { x: l.top[0] + fn.x * off, y: l.top[1] + CAPSULE.skin + 0.02, z: l.top[2] + fn.z * off };
        const spotTop: Pt = { x: edge.x, y: l.top[1] - 1.6, z: edge.z };
        if (!this.sweep(sole, edge, false) && !this.sweep(edge, spotTop, false)) {
          this.start({ kind: 'ladder-attach', dur: 0.7, path: [sole, edge, spotTop], weights: [0.45, 0.55], anchorId: l.id, lipY: l.top[1], n: fn, hands: null, hangSole: null, ladder: l, label: `${l.id} (from top)` });
          return true;
        }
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
    // 4) step-up onto a waist-high obstacle (0.3–1.3 m): above autostep, below ledge reach
    if (this.tryStepUp(t)) return true;
    void it;
    return false;
  }

  private tryStepUp(t: MotorTelemetry): boolean {
    const R = this.y.R;
    const sole = v(t.sole);
    const f = { x: Math.sin(t.yaw), z: Math.cos(t.yaw) };
    const w = this.wallProbe(sole, f, 0.25, CAPSULE.radius + 0.35);
    if (!w || Math.abs(w.n.y) > 0.35 || !w.owner || w.owner.startsWith('door') || w.owner.startsWith('boundary')) return false;
    const nl = Math.hypot(w.n.x, w.n.z);
    const n = { x: w.n.x / nl, z: w.n.z / nl };
    if (-(n.x * f.x + n.z * f.z) < Math.cos((40 * Math.PI) / 180)) return false;
    const o = { x: w.p.x - n.x * 0.12, y: sole.y + 1.6, z: w.p.z - n.z * 0.12 };
    const h = this.y.world.castRay(new R.Ray(o, { x: 0, y: -1, z: 0 }), 1.6, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
    if (!h || h.timeOfImpact <= 0) return false;
    const topY = o.y - h.timeOfImpact;
    const rise = topY - sole.y;
    if (rise < 0.3 || rise > 1.3) return false;
    const lip = { x: w.p.x, y: topY, z: w.p.z };
    const from: Pt = { x: w.p.x + n.x * (CAPSULE.radius + CAPSULE.skin + 0.02), y: sole.y, z: w.p.z + n.z * (CAPSULE.radius + CAPSULE.skin + 0.02) };
    if (this.sweep(sole, from, false)) return false;
    this.m.setCrouched(true);
    const plan = this.mantlePlan(from, topY, lip, n);
    if (!plan) {
      this.m.setCrouched(false);
      return false;
    }
    const tan = { x: -n.z, z: n.x };
    const hands: [Vec3, Vec3] = [
      [lip.x + tan.x * 0.2, topY, lip.z + tan.z * 0.2],
      [lip.x - tan.x * 0.2, topY, lip.z - tan.z * 0.2],
    ];
    this.start({ kind: 'mantle', dur: 0.55, path: [sole, ...plan.path], weights: [0.15, 0.5, 0.35], anchorId: w.owner, lipY: topY, n, hands, hangSole: null, label: 'step-up', endCrouch: plan.endCrouch });
    return true;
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

  /** Probe a wall in front of the body at height h above the sole. */
  private wallProbe(sole: Pt, dir: { x: number; z: number }, h: number, reach: number) {
    const R = this.y.R;
    const o = { x: sole.x, y: sole.y + h, z: sole.z };
    const hit = this.y.world.castRayAndGetNormal(new R.Ray(o, { x: dir.x, y: 0, z: dir.z }), reach, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
    if (!hit) return null;
    const owner = this.y.owners.get(hit.collider.handle) ?? null;
    return { p: { x: o.x + dir.x * hit.timeOfImpact, y: o.y, z: o.z + dir.z * hit.timeOfImpact }, n: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z }, owner, dist: hit.timeOfImpact };
  }
  private climbableWall(w: ReturnType<Traversal['wallProbe']>) {
    if (!w) return false;
    if (Math.abs(w.n.y) > 0.35) return false; // not a wall (floor, ramp, ceiling)
    if (!w.owner || w.owner.startsWith('door') || w.owner.startsWith('boundary') || w.owner === 'ladder' || w.owner === 'water_shallow') return false;
    return true;
  }

  private tryWall(t: MotorTelemetry): boolean {
    const sole = v(t.sole);
    const f = { x: Math.sin(t.yaw), z: Math.cos(t.yaw) };
    const w = this.wallProbe(sole, f, 1.2, CAPSULE.radius + 0.25);
    if (!this.climbableWall(w)) return false;
    const nl = Math.hypot(w!.n.x, w!.n.z);
    const n = { x: w!.n.x / nl, z: w!.n.z / nl };
    if (-(n.x * f.x + n.z * f.z) < Math.cos((PATHS.wallFacingMaxDeg * Math.PI) / 180)) return false;
    const off = CAPSULE.radius + CAPSULE.skin + PATHS.wallGap;
    const target: Pt = { x: w!.p.x + n.x * off, y: sole.y + (t.state === 'ground' ? 0.12 : 0), z: w!.p.z + n.z * off };
    if (this.wallLockout > 0) return false;
    if (this.m.crouched && this.overlaps(sole, false)) return false; // no headroom to straighten up
    if (this.sweep(sole, target, false)) return false;
    if (this.m.crouched) this.m.setCrouched(false);
    this.start({ kind: 'reach', dur: 0.15, path: [sole, target], weights: [1], anchorId: w!.owner, lipY: 0, n, hands: null, hangSole: null, label: `grab wall ${w!.owner}` });
    this.action!.label = 'grab wall';
    (this.action as Action & { toWall?: boolean }).toWall = true;
    return true;
  }

  private wallHands(cur: Pt, n: { x: number; z: number }, climbed: number): [Vec3, Vec3] {
    const tan = { x: -n.z, z: n.x };
    const face = { x: cur.x - n.x * (CAPSULE.radius + CAPSULE.skin + PATHS.wallGap), z: cur.z - n.z * (CAPSULE.radius + CAPSULE.skin + PATHS.wallGap) };
    const alt = Math.sin(climbed * Math.PI * 2 / 0.6) * 0.12; // alternate hand heights as he climbs
    return [
      [face.x + tan.x * 0.2, cur.y + 1.75 + alt, face.z + tan.z * 0.2],
      [face.x - tan.x * 0.2, cur.y + 1.75 - alt, face.z - tan.z * 0.2],
    ];
  }

  // ── per tick ──────────────────────────────────────────────────
  /** Called before locomotion. Returns telemetry when traversal owns this tick. */
  pre(it: Intent): MotorTelemetry | null {
    for (const [k, n] of this.lockout) n <= 1 ? this.lockout.delete(k) : this.lockout.set(k, n - 1);
    if (this.wallLockout > 0) this.wallLockout--;
    const jumpEdge = it.jump && !this.prevJump;
    const crouchChanged = it.crouch !== this.prevCrouch;
    this.prevJump = it.jump;
    this.prevCrouch = it.crouch;
    if (!this.action) {
      const t = this.m.t;
      if (!t) return null;
      if (this.m.crawling) return null; // no climbing from a crawl
      // Climb assist: holding Shift+W (sprint forward) uses ladders, low edges and rails without Space,
      // and grabs any wall (free climb). Space keeps working as before.
      const assist = it.gait === 'sprint' && it.moveZ > 0.5 && !it.precision;
      if (t.state === 'ground' && (jumpEdge || assist) && this.tryGroundContext(t, it)) return this.advance(it, false, false);
      if ((t.state === 'swim' || t.state === 'underwater') && (it.moveZ > 0.3 || jumpEdge) && this.tryClimbOut(t)) return this.advance(it, false, false);
      if (assist && PATHS.freeClimb && (t.state === 'swim' || t.state === 'underwater') && this.tryWall(t)) return this.advance(it, false, false);
      if (assist && PATHS.freeClimb && (t.state === 'ground' || t.state === 'air') && this.tryWall(t)) return this.advance(it, false, false);
      return null;
    }
    return this.advance(it, jumpEdge, crouchChanged);
  }

  /**
   * From a wall: find an authored lip above and out from the wall (e.g. an eave edge) that the hands can
   * reach with one leap — lip 0.1 below to 1.3 m above the current hand height, at most 1.6 m out — with a
   * clear swept path (out from under the overhang first, then up). Hangs on the open side of the lip.
   */
  private leapToLip(cur: Pt, wallN: { x: number; z: number }) {
    const handY = cur.y + PATHS.hangDrop;
    let best: { a: LedgeAnchor; d: number } | null = null;
    for (const l of ledges) {
      if ((this.lockout.get(l.id) ?? 0) > 0) continue;
      const fr = this.anchorFrame(l, cur);
      const dy = fr.lip.y - handY;
      if (dy < -0.1 || dy > 1.3) continue;
      const out = (fr.lip.x - cur.x) * wallN.x + (fr.lip.z - cur.z) * wallN.z; // how far the lip is out from the climber
      const lat = Math.abs((fr.lip.x - cur.x) * -wallN.z + (fr.lip.z - cur.z) * wallN.x);
      if (out < -0.2 || out > 1.6 || lat > 0.6) continue;
      const d = Math.hypot(out, dy, lat);
      if (!best || d < best.d) best = { a: l, d };
    }
    if (!best) return null;
    const fr = this.anchorFrame(best.a, cur);
    // hang on the open side: the side the wall faces (out from under the overhang)
    const n = fr.n.x * wallN.x + fr.n.z * wallN.z >= 0 ? fr.n : { x: -fr.n.x, z: -fr.n.z };
    const off = CAPSULE.radius + CAPSULE.skin + PATHS.hangGap;
    const hangSole: Pt = { x: fr.lip.x + n.x * off, y: fr.lip.y - PATHS.hangDrop, z: fr.lip.z + n.z * off };
    const outPt: Pt = { x: hangSole.x, y: Math.min(cur.y + 0.15, hangSole.y), z: hangSole.z };
    if (this.overlaps(hangSole, false) || this.sweep(cur, outPt, false) || this.sweep(outPt, hangSole, false)) {
      this.lastEvent = `leap to ${best.a.id} refused: path blocked`;
      return null;
    }
    const tan = { x: -n.z, z: n.x };
    const hs = best.a.handSeparation / 2;
    const hands: [Vec3, Vec3] = [
      [fr.lip.x - tan.x * hs, fr.lip.y, fr.lip.z - tan.z * hs],
      [fr.lip.x + tan.x * hs, fr.lip.y, fr.lip.z + tan.z * hs],
    ];
    // facing the lip from the open side = facing back toward the wall (same as now)
    const nn = { x: -n.x, z: -n.z };
    return (it: Intent) => {
      this.start({ kind: 'reach', dur: 0.5, path: [cur, outPt, hangSole], weights: [0.45, 0.55], anchorId: best!.a.id, lipY: fr.lip.y, n: { x: -nn.x, z: -nn.z }, hands, hangSole, label: 'leap to lip' });
      return this.advance(it, false, false);
    };
  }

  /** Swimming into an edge whose top is within reach above the water: pull out (mantle), or over a thin rim. */
  private tryClimbOut(t: MotorTelemetry): boolean {
    const sole = v(t.sole);
    const fwd = { x: Math.sin(t.yaw), z: Math.cos(t.yaw) };
    const face = this.wallProbe(sole, fwd, 1.3, CAPSULE.radius + 0.3);
    if (!face || Math.abs(face.n.y) > 0.35) return false;
    const n = this.horiz(face.n);
    const R = this.y.R;
    const px = face.p.x - n.x * 0.12,
      pz = face.p.z - n.z * 0.12;
    const h = this.y.world.castRay(new R.Ray({ x: px, y: sole.y + 3.0, z: pz }, { x: 0, y: -1, z: 0 }), 3.0, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
    if (!h || h.timeOfImpact <= 0) return false;
    const topY = sole.y + 3.0 - h.timeOfImpact;
    const above = topY - (t.waterSurface ?? sole.y + 1.38);
    if (above < -0.3 || above > 0.9) return false;
    const lip = { x: face.p.x, y: topY, z: face.p.z };
    const plan = this.mantlePlan(sole, topY, lip, n);
    if (!plan) return false;
    this.m.setCrouched(true);
    const tan = { x: -n.z, z: n.x };
    const hands: [Vec3, Vec3] = [
      [lip.x - tan.x * 0.2, topY, lip.z - tan.z * 0.2],
      [lip.x + tan.x * 0.2, topY, lip.z + tan.z * 0.2],
    ];
    this.start({ kind: 'mantle', dur: PATHS.mantleHighS, path: plan.path, weights: [0.55, 0.45], anchorId: face.owner, lipY: topY, n, hands, hangSole: null, label: plan.endAir ? 'climb out (over)' : 'climb out', endCrouch: plan.endCrouch, endAir: plan.endAir });
    return true;
  }

  private horiz(n: { x: number; z: number }) {
    const l = Math.hypot(n.x, n.z) || 1;
    return { x: n.x / l, z: n.z / l };
  }

  /** Start a short move onto a (possibly different) wall face, ending in the wall-climb state facing it. */
  private toFace(cur: Pt, path: Pt[], n: { x: number; z: number }, owner: string | null, dur: number, label: string) {
    for (let i = 1; i < path.length; i++) if (this.sweep(path[i - 1], path[i], false)) return null;
    if (this.overlaps(path[path.length - 1], false)) return null;
    const weights = path.slice(1).map(() => 1 / (path.length - 1));
    return (it: Intent) => {
      this.start({ kind: 'reach', dur, path, weights, anchorId: owner, lipY: 0, n, hands: null, hangSole: null, label });
      (this.action as Action & { toWall?: boolean }).toWall = true;
      return this.advance(it, false, false);
    };
  }

  /**
   * Climbing sideways into a corner. Inside corner: a wall ahead in the travel direction → step onto it.
   * Outside corner: this face ends → swing around the edge onto the side face.
   */
  private wallCorner(cur: Pt, n: { x: number; z: number }, sd: { x: number; z: number }) {
    const off = CAPSULE.radius + CAPSULE.skin + PATHS.wallGap;
    const inner = this.wallProbe(cur, sd, 1.2, CAPSULE.radius + 0.1);
    if (this.climbableWall(inner)) {
      const n2 = this.horiz(inner!.n);
      if (n2.x * n.x + n2.z * n.z < 0.5) {
        const pos = { x: cur.x + sd.x * (inner!.dist - off), y: cur.y, z: cur.z + sd.z * (inner!.dist - off) };
        return this.toFace(cur, [cur, pos], n2, inner!.owner, 0.28, 'inside corner');
      }
    }
    const ahead = this.wallProbe({ x: cur.x + sd.x * 0.3, y: cur.y, z: cur.z + sd.z * 0.3 }, { x: -n.x, z: -n.z }, 1.2, CAPSULE.radius + 0.4);
    if (this.climbableWall(ahead)) return null; // the face continues
    // look back at the side face from beyond the edge, behind the old face plane
    const o = { x: cur.x + sd.x * (CAPSULE.radius + 0.5) - n.x * (off + 0.3), y: cur.y, z: cur.z + sd.z * (CAPSULE.radius + 0.5) - n.z * (off + 0.3) };
    const side = this.wallProbe(o, { x: -sd.x, z: -sd.z }, 1.2, 1.2);
    if (!this.climbableWall(side)) return null;
    const n2 = this.horiz(side!.n);
    if (n2.x * sd.x + n2.z * sd.z < 0.5) return null;
    const pos = { x: side!.p.x + n2.x * off, y: cur.y, z: side!.p.z + n2.z * off };
    const mid = { x: cur.x + sd.x * (CAPSULE.radius + 0.4), y: cur.y, z: cur.z + sd.z * (CAPSULE.radius + 0.4) };
    return this.toFace(cur, [cur, mid, pos], n2, side!.owner, 0.4, 'outside corner');
  }

  /** Leap from the wall: sideways to another wall or further along this one, or back across to a wall behind. */
  private wallJump(cur: Pt, n: { x: number; z: number }, mode: 'left' | 'right' | 'back') {
    const off = CAPSULE.radius + CAPSULE.skin + PATHS.wallGap;
    const right = { x: n.z, z: -n.x }; // character's right when facing the wall
    const d = mode === 'back' ? n : mode === 'right' ? right : { x: -right.x, z: -right.z };
    const hit = this.wallProbe(cur, d, 1.2, 3.2);
    if (this.climbableWall(hit)) {
      const n2 = this.horiz(hit!.n);
      if (n2.x * d.x + n2.z * d.z < -0.5 && hit!.dist > off + 0.25) {
        const pos = { x: hit!.p.x + n2.x * off, y: cur.y + 0.15, z: hit!.p.z + n2.z * off };
        const mid = { x: (cur.x + pos.x) / 2, y: cur.y + 0.4, z: (cur.z + pos.z) / 2 };
        const j = this.toFace(cur, [cur, mid, pos], n2, hit!.owner, mode === 'back' ? 0.5 : 0.4, mode === 'back' ? 'wall jump back' : 'wall jump');
        if (j) return j;
      }
    }
    if (mode === 'back') return null;
    // nothing to the side: hop further along this same face
    for (const dist of [1.1, 0.8]) {
      const tgt = { x: cur.x + d.x * dist, y: cur.y + 0.1, z: cur.z + d.z * dist };
      const face = this.wallProbe(tgt, { x: -n.x, z: -n.z }, 1.2, CAPSULE.radius + 0.4);
      if (!this.climbableWall(face)) continue;
      const pos = { x: face!.p.x + n.x * off, y: tgt.y, z: face!.p.z + n.z * off };
      const mid = { x: (cur.x + pos.x) / 2 + n.x * 0.05, y: cur.y + 0.3, z: (cur.z + pos.z) / 2 + n.z * 0.05 };
      const j = this.toFace(cur, [cur, mid, pos], n, face!.owner, 0.35, 'side leap');
      if (j) return j;
    }
    return null;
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
    this.wallLockout = Math.round(0.5 / DT); // no instant wall re-grab after letting go or a failed action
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

    if (a.kind === 'wall') {
      if (crouchChanged) return this.fall('let go of wall');
      const climbed = (a as Action & { climbed?: number }).climbed ?? 0;
      const off = CAPSULE.radius + CAPSULE.skin + PATHS.wallGap;
      const tryTop = (): MotorTelemetry | null => {
        const R = this.y.R;
        const fx = cur.x - a.n.x * (off + 0.12),
          fz = cur.z - a.n.z * (off + 0.12);
        const h = this.y.world.castRay(new R.Ray({ x: fx, y: cur.y + 2.6, z: fz }, { x: 0, y: -1, z: 0 }), 2.6, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
        if (!h || h.timeOfImpact <= 0) return null;
        const topY = cur.y + 2.6 - h.timeOfImpact;
        if (topY - cur.y < 0.3) return null;
        const lip = { x: cur.x - a.n.x * off, y: topY, z: cur.z - a.n.z * off };
        const plan = this.mantlePlan(cur, topY, lip, a.n);
        if (!plan) return null;
        this.m.setCrouched(true);
        const hands = this.wallHands(cur, a.n, climbed).map((p) => [p[0], topY, p[2]]) as [Vec3, Vec3];
        this.start({ kind: 'mantle', dur: PATHS.mantleLowS, path: plan.path, weights: [0.55, 0.45], anchorId: a.anchorId, lipY: topY, n: a.n, hands, hangSole: null, label: plan.endAir ? 'climb over' : 'wall → top', endCrouch: plan.endCrouch, endAir: plan.endAir });
        return this.advance(it, false, false);
      };
      // keep following the wall surface (angled faces, rock) — probe at chest height
      const face = this.wallProbe(cur, { x: -a.n.x, z: -a.n.z }, 1.2, CAPSULE.radius + 0.4);
      if (!this.climbableWall(face)) {
        // chest-height face stepped back (ledge on rock / short wall): climb onto it if possible
        const top = tryTop();
        if (top) return top;
        return this.fall('wall ended');
      }
      const nl = Math.hypot(face!.n.x, face!.n.z);
      a.n = { x: face!.n.x / nl, z: face!.n.z / nl };
      const anchor = { x: face!.p.x + a.n.x * off, z: face!.p.z + a.n.z * off };
      const tan = { x: -a.n.z, z: a.n.x }; // character's right when facing the wall
      const up = it.moveZ * PATHS.wallUp * DT;
      const side = -it.moveX * PATHS.wallSide * DT;
      // Space on the wall: pull up if at the top, otherwise leap up the wall.
      const headNow = this.wallProbe(cur, { x: -a.n.x, z: -a.n.z }, 1.95, CAPSULE.radius + 0.45);
      const atTop = !headNow || !this.climbableWall(headNow);
      // Space under an overhang (eave, roof edge): leap up and out to catch a lip behind/above, then hang.
      if (jumpEdge && (Math.abs(it.moveX) > 0.5 || it.moveZ < -0.5)) {
        // Space + A/D: leap sideways (to the next wall, or further along this one) · Space + S: leap back to a wall behind
        const wj = this.wallJump(cur, a.n, it.moveZ < -0.5 ? 'back' : it.moveX > 0 ? 'right' : 'left');
        if (wj) return wj(it);
      }
      if (jumpEdge) {
        const leap = this.leapToLip(cur, a.n);
        if (leap) return leap(it);
      }
      if (jumpEdge && !atTop) {
        let up = PATHS.wallLeap;
        // never leap past the top: hands (sole + 1.95) stop at the wall's top edge, then the pull-up takes over
        {
          const R = this.y.R;
          const fx = cur.x - a.n.x * (off + 0.12),
            fz = cur.z - a.n.z * (off + 0.12);
          const probeTop = cur.y + 1.95 + PATHS.wallLeap + 0.3;
          const h = this.y.world.castRay(new R.Ray({ x: fx, y: probeTop, z: fz }, { x: 0, y: -1, z: 0 }), PATHS.wallLeap + 0.3, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
          if (h && h.timeOfImpact > 0) up = Math.min(up, Math.max(0, probeTop - h.timeOfImpact - 1.95 - cur.y + 0.05));
        }
        let tgt: Pt = { x: cur.x, y: cur.y + up, z: cur.z };
        while (up > 0.1 && this.sweep(cur, tgt, false)) {
          up -= 0.15;
          tgt = { x: cur.x, y: cur.y + up, z: cur.z };
        }
        if (up > 0.1) {
          this.start({ kind: 'reach', dur: PATHS.wallLeapS * (up / PATHS.wallLeap), path: [cur, tgt], weights: [1], anchorId: a.anchorId, lipY: 0, n: a.n, hands: a.hands, hangSole: null, label: 'climb leap' });
          (this.action as Action & { toWall?: boolean }).toWall = true;
          (this.action as Action).leapt = true;
          return this.advance(it, false, false);
        }
      }
      // Top: nothing at hand height while climbing up (or Space / right after a leap) → mantle onto it
      if (it.moveZ > 0 || (jumpEdge && atTop) || a.leapt) {
        a.leapt = false;
        const head = this.wallProbe(cur, { x: -a.n.x, z: -a.n.z }, 1.95, CAPSULE.radius + 0.45);
        if (!head || !this.climbableWall(head)) {
          const top = tryTop();
          if (top) return top;
          if (!this.lastEvent.startsWith('no way up')) this.lastEvent = 'no way up here (overhang or no room on top): move sideways or C to let go';
        }
      }
      if (Math.abs(side) > 1e-6 && !jumpEdge) {
        const corner = this.wallCorner(cur, a.n, { x: tan.x * Math.sign(side), z: tan.z * Math.sign(side) });
        if (corner) return corner(it);
      }
      let next: Pt = { x: anchor.x + tan.x * side, y: cur.y + up, z: anchor.z + tan.z * side };
      if (it.moveZ < 0 && next.y <= this.groundBelow(cur) + CAPSULE.skin) {
        this.action = null;
        this.m.endTraversal(true);
        return this.emit('ground', { ...cur, y: this.groundBelow(cur) + CAPSULE.skin }, null, 'off wall (bottom)');
      }
      if (this.sweep(cur, next, false)) {
        // try the vertical and sideways parts separately so he can slide along obstacles
        const vOnly: Pt = { x: anchor.x, y: cur.y + up, z: anchor.z };
        next = !this.sweep(cur, vOnly, false) ? vOnly : cur;
      }
      (a as Action & { climbed?: number }).climbed = climbed + Math.abs(next.y - cur.y) + Math.hypot(next.x - cur.x, next.z - cur.z);
      a.hands = this.wallHands(next, a.n, (a as Action & { climbed?: number }).climbed!);
      return this.emit('wallclimb', next, a, it.moveZ > 0 ? 'climbing up' : it.moveZ < 0 ? 'climbing down' : it.moveX ? 'climbing sideways' : 'on wall');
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
      if ((a as Action & { toWall?: boolean }).toWall) this.action = { ...a, kind: 'wall', t: 0, dur: 0, leapt: a.leapt };
      else if (a.kind === 'reach' || a.kind === 'return') this.action = { ...a, kind: 'hang', t: 0, dur: 0, forwardHeld: 0 };
      else if (a.kind === 'ladder-attach') this.action = { ...a, kind: 'ladder', t: 0, dur: 0 };
      else {
        // mantle / vault complete: stand if the volume clears, else stay crouched
        this.action = null;
        if (a.endAir) {
          // climbed over a thin wall: release on the far side and fall
          if (!this.overlaps(next, false)) this.m.setCrouched(false);
          this.m.endTraversal(false);
          this.wallLockout = Math.round(0.5 / DT);
          this.lastEvent = 'climbed over';
          return tel;
        }
        if (!a.endCrouch && !this.overlaps(next, false)) this.m.setCrouched(false);
        this.m.endTraversal(true);
        this.lastEvent = `${a.label} complete`;
      }
    }
    void this.yaw0;
    return tel;
  }

  private groundBelow(p: Pt): number {
    const R = this.y.R;
    const h = this.y.world.castRay(new R.Ray({ x: p.x, y: p.y + 0.3, z: p.z }, { x: 0, y: -1, z: 0 }), 50, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
    return h ? p.y + 0.3 - h.timeOfImpact : -Infinity;
  }

  /** Debug/test: total penetration check of the live capsule. */
  penetrating(): string | null {
    if (this.m.crawling) {
      let hit: string | null = null;
      const p = this.m.sole;
      this.y.world.intersectionsWithShape({ x: p.x, y: p.y + CAPSULE.crawlCenterAboveSole, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, new this.y.R.Capsule(CAPSULE.crawlHalfSegment, CAPSULE.radius - 0.004), (c) => {
        hit = this.y.owners.get(c.handle) ?? 'unknown';
        return false;
      }, this.y.R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.m.collider);
      return hit;
    }
    return this.overlaps(v(this.m.sole), this.m.crouched);
  }
}

export { arr as toVec3 };
