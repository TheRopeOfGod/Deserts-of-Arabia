import { ASSUMPTIONS, BOAT, CAPSULE, DT, MAX_CATCHUP_TICKS, RESUME_DISCARD_S } from '../config/movement';
import { neutralIntent, type Intent } from '../input/intent';
import { Motor, type MotorTelemetry } from '../motor/motor';
import { SPAWN, type Vec3 } from './course';
import { buildYard, QUERY_WORLD, stepDoors, type YardWorld } from './world';
import { Traversal } from '../traversal/traversal';

/** Fixed-step accumulator: 1/60 s ticks, ≤4 catch-up ticks per frame, backlog discarded on resume. */
export class FixedStepper {
  acc = 0;
  discarded = 0; // seconds of backlog thrown away (diagnostic)
  lastTicks = 0;
  advance(frameDt: number): number {
    if (!(frameDt > 0)) return (this.lastTicks = 0);
    if (frameDt > RESUME_DISCARD_S) {
      this.discarded += frameDt - DT;
      frameDt = DT;
    }
    this.acc += frameDt;
    let n = Math.floor(this.acc / DT + 1e-9);
    if (n > MAX_CATCHUP_TICKS) {
      this.discarded += (n - MAX_CATCHUP_TICKS) * DT;
      n = MAX_CATCHUP_TICKS;
      this.acc = 0;
    } else this.acc -= n * DT;
    return (this.lastTicks = n);
  }
  get alpha() {
    return Math.min(1, this.acc / DT);
  }
}

export class YardSim {
  yard: YardWorld;
  motor: Motor;
  traversal: Traversal;
  stepper = new FixedStepper();
  paused = false;
  private prevInteract = false;
  events: string[] = [];

  constructor(start: Vec3 = SPAWN.pos, yaw = SPAWN.yaw) {
    this.yard = buildYard();
    this.motor = new Motor(this.yard, start, yaw);
    this.traversal = new Traversal(this.yard, this.motor);
    this.yard.world.step();
  }

  get t(): MotorTelemetry {
    return this.motor.t;
  }

  /** One fixed tick. */
  tick(it: Intent): MotorTelemetry {
    if (this.inputLocked) it = { ...neutralIntent(it.camYaw, it.camPitch), slideSeq: it.slideSeq, dodgeSeq: it.dodgeSeq, parrySeq: it.parrySeq };
    if (it.interact && !this.prevInteract) this.interact();
    this.prevInteract = it.interact;
    stepDoors(this.yard, this.motor.collider);
    let t = this.motor.boat || this.motor.ride ? null : this.traversal.pre(it);
    if (!t) {
      t = this.motor.step(it);
      this.traversal.post(t);
    }
    this.yard.world.step();
    this.afterTick?.(t);
    if (t.sole[1] < -10) {
      // Safety net: anything below the world respawns at the spawn point.
      this.events.push(`respawn:fell@${this.motor.tick}`);
      this.teleport(SPAWN.pos, SPAWN.yaw);
      this.yard.world.step();
    }
    return t;
  }

  /** Feed one display frame: returns number of ticks run. */
  frame(frameDt: number, it: Intent, onTick?: (t: MotorTelemetry) => void): number {
    if (this.paused) return 0;
    const n = this.stepper.advance(frameDt);
    for (let i = 0; i < n; i++) {
      const t = this.tick(it);
      onTick?.(t);
    }
    return n;
  }

  /** Reposition (respawn / replay cut): cancels any traversal action. */
  teleport(p: Vec3, yaw: number) {
    this.traversal.action = null;
    this.motor.setCrouched(false);
    this.motor.teleport(p, yaw);
  }

  /** Pointer unlock / tab blur: clear held actions and pause. */
  suspend(reason: string) {
    this.paused = true;
    this.motor.halt();
    this.motor.prevJumpHeld = false;
    this.prevInteract = false;
    this.events.push(`suspend:${reason}@${this.motor.tick}`);
  }
  resume() {
    this.paused = false;
    this.stepper.acc = 0;
    this.events.push(`resume@${this.motor.tick}`);
  }

  /** E: toggle the nearest door within 1.6 m that the body faces. */
  /** Boats taken from their owners (reputation and witnesses arrive in later phases). */
  thefts: { boat: string; owner: string; tick: number }[] = [];

  /** Nearest boat within reach of the body, or null. */
  boatInReach() {
    const s = this.motor.sole;
    let best: (typeof this.yard.boats)[number] | null = null,
      bd = BOAT.boardReach;
    for (const b of this.yard.boats) {
      const d = Math.hypot(s.x - b.x, s.z - b.z);
      if (d < bd) (bd = d), (best = b);
    }
    return best;
  }

  /** Step ashore: nearest dry spot within 3 m where he can stand; otherwise slip over the side into the water. */
  disembark() {
    const m = this.motor,
      b = m.boat!;
    const R = this.yard.R;
    const surf = m.sole.y;
    let best: { x: number; y: number; z: number } | null = null,
      bd = 1e9;
    for (const r of [1.3, 1.8, 2.4, 3.0])
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = b.x + Math.cos(a) * r,
          z = b.z + Math.sin(a) * r;
        const hit = this.yard.world.castRay(new R.Ray({ x, y: surf + 3, z }, { x: 0, y: -1, z: 0 }), 4, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, m.collider);
        if (!hit) continue;
        const gy = surf + 3 - hit.timeOfImpact;
        const p = { x, y: gy + CAPSULE.skin, z };
        if (gy < surf + 0.1 || !m.canStandAt(p)) continue;
        // solid footing under the whole footprint, not just the centre (bank edges slope away)
        let firm = true;
        for (let j = 0; j < 4 && firm; j++) {
          const fx = x + Math.cos(j * Math.PI / 2) * 0.3,
            fz = z + Math.sin(j * Math.PI / 2) * 0.3;
          const h2 = this.yard.world.castRay(new R.Ray({ x: fx, y: surf + 3, z: fz }, { x: 0, y: -1, z: 0 }), 4, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, m.collider);
          firm = !!h2 && Math.abs(surf + 3 - h2.timeOfImpact - gy) < 0.08;
        }
        if (!firm) continue;
        const score = r - (gy > surf + 0.25 ? 10 : 0); // dry ground first, shallows only if nothing else
        if (score < bd) (bd = score), (best = p);
      }
    if (best) {
      m.exitBoat(best);
      this.events.push(`boat:${b.def.id}:ashore@${m.tick}`);
    } else {
      const side = { x: Math.cos(m.yaw), z: -Math.sin(m.yaw) };
      m.exitBoat({ x: b.x + side.x * 1.3, y: surf - ASSUMPTIONS.swimFloatDepth, z: b.z + side.z * 1.3 });
      this.events.push(`boat:${b.def.id}:over-the-side@${m.tick}`);
    }
  }

  /** Game layer: handle E first (talk, knock, refill …); return true when it consumed the press. */
  interactHook?: () => boolean;
  /** Game layer: may a door be opened by the player right now? 'knock' = barred for the night. */
  doorGate?: (doorId: string, opening: boolean) => 'ok' | 'knock';
  /** Game layer: called when the player knocks on a barred door. */
  onKnock?: (doorId: string) => void;
  /** Game layer: runs after every fixed tick (NPCs, animals, needs, clock). */
  afterTick?: (t: MotorTelemetry) => void;
  /** Game layer: freeze the player (dialogue, trade, menus). */
  inputLocked = false;

  interact() {
    if (this.interactHook?.()) return;
    if (this.motor.boat) return this.disembark();
    const boat = this.boatInReach();
    if (boat && (this.motor.t?.state === 'ground' || this.motor.t?.state === 'swim')) {
      const surf = this.motor.waterSurface({ x: boat.x, y: -0.5, z: boat.z }) ?? -0.3;
      this.motor.enterBoat(boat, surf);
      if (boat.def.owner !== 'you') {
        this.thefts.push({ boat: boat.def.id, owner: boat.def.owner, tick: this.motor.tick });
        this.events.push(`theft:${boat.def.id}:from ${boat.def.owner}@${this.motor.tick}`);
      }
      return;
    }
    const s = this.motor.sole;
    const f = { x: Math.sin(this.motor.yaw), z: Math.cos(this.motor.yaw) };
    for (const d of this.yard.doors) {
      // leaf centre when closed: the leaf runs from the hinge along (sin closedYaw, cos closedYaw)
      const cx = d.def.hinge[0] + Math.sin(d.def.closedYaw) * (d.def.width / 2),
        cz = d.def.hinge[2] + Math.cos(d.def.closedYaw) * (d.def.width / 2);
      const dx = cx - s.x,
        dz = cz - s.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.6) continue;
      if ((dx * f.x + dz * f.z) / dist < 0.3) continue;
      const opening = !(Math.abs(d.target - d.def.openYaw) < 1e-6);
      if (this.doorGate && this.doorGate(d.def.id, opening) === 'knock') {
        this.events.push(`door:${d.def.id}:knock@${this.motor.tick}`);
        this.onKnock?.(d.def.id);
        return;
      }
      d.target = opening ? d.def.openYaw : d.def.closedYaw;
      this.events.push(`door:${d.def.id}:${d.target === d.def.openYaw ? 'open' : 'close'}@${this.motor.tick}`);
      return;
    }
  }
}

export { neutralIntent };
