import type RAPIER from '@dimforge/rapier3d-compat';
import { ASSUMPTIONS, CAMERA, CAPSULE } from '../config/movement';
import { QUERY_WORLD, type YardWorld } from '../simulation/world';

export interface CameraPose {
  pivot: [number, number, number];
  eye: [number, number, number];
  arm: number; // current spring length
  target: number; // unobstructed length this frame
  hit: string | null; // collision owner that shortened the arm
  pivotClamped: boolean;
}

/**
 * Third-person spring arm. Sphere cast (r = 0.16 m) from pivot to eye; retract
 * immediately on hit, ease back out over 0.22 s. Player and triggers are excluded.
 */
export class CameraRig {
  yaw = 0;
  pitch = 0.25; // radians, positive looks down at the pivot
  arm: number;
  pivotH: number = CAMERA.pivotHeight;
  pose!: CameraPose;
  private ball: RAPIER.Ball;

  constructor(private y: YardWorld, private exclude: RAPIER.Collider, public armLength: number = CAMERA.armLength) {
    this.ball = new y.R.Ball(CAMERA.castRadius);
    this.arm = armLength;
  }

  private cast(from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, len: number) {
    const R = this.y.R;
    const hit = this.y.world.castShape(from, { x: 0, y: 0, z: 0, w: 1 }, dir, this.ball, 0, len, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.exclude);
    return hit ? { toi: hit.time_of_impact, owner: this.y.owners.get(hit.collider.handle) ?? null } : null;
  }

  update(dt: number, sole: { x: number; y: number; z: number }, crouched: boolean, crawling = false): CameraPose {
    // Pivot height follows stance.
    const wantH = crawling ? ASSUMPTIONS.crawlPivotHeight : crouched ? ASSUMPTIONS.crouchPivotHeight : CAMERA.pivotHeight;
    const k = 1 - Math.exp((-dt * 4.6) / ASSUMPTIONS.pivotEaseS);
    this.pivotH += (wantH - this.pivotH) * k;

    // Clamp the pivot itself (e.g. hanging under an eave): cast from capsule core upward.
    const core = { x: sole.x, y: sole.y + CAPSULE.radius + 0.1, z: sole.z };
    const up = this.pivotH - (CAPSULE.radius + 0.1);
    const ph = this.cast(core, { x: 0, y: 1, z: 0 }, up);
    const pivotY = ph ? core.y + Math.max(0, ph.toi - 0.02) : sole.y + this.pivotH;
    const pivot = { x: sole.x, y: pivotY, z: sole.z };

    // Arm direction: behind the camera's forward, raised by pitch.
    const cp = Math.cos(this.pitch);
    const dir = { x: -Math.sin(this.yaw) * cp, y: Math.sin(this.pitch), z: -Math.cos(this.yaw) * cp };
    const hit = this.cast(pivot, dir, this.armLength);
    const target = hit ? Math.max(0.05, hit.toi - 0.02) : this.armLength;
    if (target < this.arm) this.arm = target; // retract immediately
    else this.arm += (target - this.arm) * (1 - Math.exp((-dt * 4.6) / CAMERA.easeBackS)); // ~99% in 0.22 s

    this.pose = {
      pivot: [pivot.x, pivot.y, pivot.z],
      eye: [pivot.x + dir.x * this.arm, pivot.y + dir.y * this.arm, pivot.z + dir.z * this.arm],
      arm: this.arm,
      target,
      hit: hit?.owner ?? null,
      pivotClamped: !!ph,
    };
    return this.pose;
  }
}
