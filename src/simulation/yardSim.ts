import { DT, MAX_CATCHUP_TICKS, RESUME_DISCARD_S } from '../config/movement';
import { neutralIntent, type Intent } from '../input/intent';
import { Motor, type MotorTelemetry } from '../motor/motor';
import { SPAWN, type Vec3 } from './course';
import { buildYard, stepDoors, type YardWorld } from './world';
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
    if (it.interact && !this.prevInteract) this.interact();
    this.prevInteract = it.interact;
    stepDoors(this.yard, this.motor.collider);
    let t = this.traversal.pre(it);
    if (!t) {
      t = this.motor.step(it);
      this.traversal.post(t);
    }
    this.yard.world.step();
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
  interact() {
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
      d.target = Math.abs(d.target - d.def.openYaw) < 1e-6 ? d.def.closedYaw : d.def.openYaw;
      this.events.push(`door:${d.def.id}:${d.target === d.def.openYaw ? 'open' : 'close'}@${this.motor.tick}`);
      return;
    }
  }
}

export { neutralIntent };
