import type RAPIER from '@dimforge/rapier3d-compat';
import { ASSUMPTIONS, BOAT, CAPSULE, DT, HORSE, MOTOR, SPEED } from '../config/movement';
const THREE_DEG = Math.PI / 180;
import type { Intent } from '../input/intent';
import type { Vec3 } from '../simulation/course';
import { MOVE_WORLD, PLAYER_GROUPS, QUERY_WORLD, type YardWorld } from '../simulation/world';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export type MotorState = 'ground' | 'air' | 'slide' | 'reach' | 'hang' | 'mantle' | 'ladder' | 'vault' | 'wallclimb' | 'swim' | 'underwater' | 'boat' | 'ride';

export interface MotorTelemetry {
  /** riding */
  horseGait?: string;
  horseStamina?: number;
  tick: number;
  sole: Vec3;
  yaw: number;
  vel: Vec3;
  actualSpeed: number; // horizontal, from corrected (resolved) travel
  commandedSpeed: number;
  state: MotorState;
  grounded: boolean;
  groundAngleDeg: number | null;
  groundNormal: Vec3 | null;
  groundOwner: string | null;
  crouched: boolean;
  crawling?: boolean;
  sliding?: boolean;
  dodging?: boolean;
  parry?: 'active' | 'recover' | null;
  strike?: 'windup' | 'active' | 'recover' | null;
  breath?: number; // 0..1 while swimming
  boat?: string | null; // id of the boat being rowed
  waterSurface?: number | null;
  standBlocked: boolean;
  wadeDepth: number;
  wading: boolean;
  jumps: number;
  jumpedThisTick: boolean;
  landedThisTick: boolean;
  landingSpeed: number;
  ceilingHit: boolean;
  collisions: string[];
  /** Provisional traversal (diagnostic until authored clips exist). */
  action: string | null;
  actionT: number;
  anchorId: string | null;
  hands: [Vec3, Vec3] | null;
  wallNormal: Vec3 | null;
}

/**
 * Fixed-step kinematic capsule motor. The gameplay pose comes solely from here:
 * it computes a desired displacement and Rapier returns the corrected translation.
 * Body origin = sole point; the collider is offset upward so resizing keeps soles in place.
 */
export class Motor {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  ctrl: RAPIER.KinematicCharacterController;

  sole = { x: 0, y: 0, z: 0 };
  prevSole = { x: 0, y: 0, z: 0 };
  yaw = 0;
  prevYaw = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  crouched = false;
  crawling = false;
  slideT = 0;
  swimming = false;
  /** the boat being rowed (live record in yard.boats; its position follows the body) */
  boat: { def: { id: string; kind: 'mashoof' | 'quffa'; owner: string }; x: number; z: number; yaw: number } | null = null;
  boatSpeed = 0;
  /** riding: the horse's state (owned by the game; the motor moves it) */
  ride: { stamina: number; gait: 'still' | 'walk' | 'trot' | 'canter' | 'gallop' | 'back'; speed: number; sprintHeld: number } | null = null;
  private surfacing = false;
  underwater = false;
  breath = 1;
  private prevSwimCrouch = false;
  private underT = 0;
  dodgeT = 0;
  parryT = 0;
  strikeT = 0;
  private slideRun = 0;
  private slideV0 = 0;
  private dodgeRun = 0;
  private moveDir = { x: 0, z: 1 };
  private lockYaw = 0;
  private prevSeq = { slide: 0, dodge: 0, parry: 0, strike: 0 };
  private jumpTick = -999;
  grounded = false;
  stable = false;
  coyote = 0;
  jumpBuffer = 0;
  jumpConsumed = false;
  prevJumpHeld = false;
  wading = false;
  tick = 0;
  jumps = 0;
  t!: MotorTelemetry;

  constructor(private y: YardWorld, start: Vec3, yaw: number) {
    const R = y.R;
    this.body = y.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(...start));
    this.collider = y.world.createCollider(
      R.ColliderDesc.capsule(CAPSULE.halfSegment, CAPSULE.radius)
        .setTranslation(0, CAPSULE.centerAboveSole, 0)
        .setCollisionGroups(PLAYER_GROUPS),
      this.body,
    );
    this.ctrl = y.world.createCharacterController(CAPSULE.skin);
    this.ctrl.setUp({ x: 0, y: 1, z: 0 });
    this.ctrl.setMaxSlopeClimbAngle(MOTOR.maxSlopeClimb);
    this.ctrl.setMinSlopeSlideAngle(MOTOR.minSlopeSlide);
    this.ctrl.enableAutostep(MOTOR.stepMaxHeight, ASSUMPTIONS.rapierStepMinWidth, false); // no autostep on dynamic props
    this.ctrl.enableSnapToGround(ASSUMPTIONS.snapToGround);
    this.ctrl.setApplyImpulsesToDynamicBodies(false);
    this.ctrl.setSlideEnabled(true);
    this.teleport(start, yaw);
  }

  teleport(p: Vec3, yaw: number) {
    this.sole = { x: p[0], y: p[1] + CAPSULE.skin, z: p[2] }; // rest height is one skin offset above the floor
    this.prevSole = { ...this.sole };
    this.yaw = this.prevYaw = yaw;
    this.vx = this.vy = this.vz = 0;
    this.body.setTranslation(this.sole, true);
    this.body.setNextKinematicTranslation(this.sole);
    this.jumpBuffer = this.coyote = 0;
    this.grounded = this.stable = false;
    this.jumpConsumed = false;
  }

  /**
   * Move the body along a traversal path chosen by src/traversal (already swept there).
   * Keeps the fixed-step bookkeeping and telemetry identical to locomotion ticks.
   */
  traverseTo(next: { x: number; y: number; z: number }, state: MotorState, extra: { action: string; actionT: number; anchorId: string | null; hands: [Vec3, Vec3] | null; wallNormal: Vec3 | null }, faceYaw?: number) {
    this.tick++;
    this.prevSole = { ...this.sole };
    this.prevYaw = this.yaw;
    if (faceYaw !== undefined) {
      const d = wrap(faceYaw - this.yaw);
      const cap = MOTOR.turnCapRad * DT;
      this.yaw = wrap(this.yaw + Math.max(-cap, Math.min(cap, d)));
    }
    this.swimming = this.underwater = false; // traversal (climbing out, ladders) owns the body
    const dx = next.x - this.sole.x,
      dy = next.y - this.sole.y,
      dz = next.z - this.sole.z;
    this.sole = { ...next };
    this.body.setNextKinematicTranslation(this.sole);
    this.vx = dx / DT;
    this.vy = dy / DT;
    this.vz = dz / DT;
    this.stable = false;
    this.grounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.t = {
      ...this.t,
      tick: this.tick,
      sole: [this.sole.x, this.sole.y, this.sole.z],
      yaw: this.yaw,
      vel: [this.vx, this.vy, this.vz],
      actualSpeed: Math.hypot(dx, dz) / DT,
      commandedSpeed: 0,
      state,
      grounded: false,
      groundAngleDeg: null,
      groundNormal: null,
      groundOwner: null,
      crouched: this.crouched,
      crawling: this.crawling,
      sliding: this.slideT > 0,
      waterSurface: this.waterSurface(),
      dodging: this.dodgeT > 0,
      parry: this.parryT > 0 ? (ASSUMPTIONS.parryS - this.parryT >= ASSUMPTIONS.parryActive[0] && ASSUMPTIONS.parryS - this.parryT <= ASSUMPTIONS.parryActive[1] ? 'active' : 'recover') : null,
      strike: this.strikeT > 0 ? (ASSUMPTIONS.strikeS - this.strikeT < ASSUMPTIONS.strikeActive[0] ? 'windup' : ASSUMPTIONS.strikeS - this.strikeT <= ASSUMPTIONS.strikeActive[1] ? 'active' : 'recover') : null,
      standBlocked: false,
      jumpedThisTick: false,
      landedThisTick: false,
      landingSpeed: 0,
      ceilingHit: false,
      collisions: [],
      ...extra,
    };
    return this.t;
  }

  /** Hand control back to locomotion after a traversal action. */
  endTraversal(landed: boolean) {
    this.vx = this.vy = this.vz = 0;
    this.stable = landed;
    this.grounded = landed;
    this.jumpConsumed = !landed;
    this.prevJumpHeld = true; // the button that ended the action must be released before it can jump
  }

  setCrouched(on: boolean) {
    if (on !== this.crouched) this.setCrouch(on);
  }

  /** Clear any velocity (used when input is cleared on blur/suspend). */
  halt() {
    this.vx = this.vz = 0;
    this.jumpBuffer = 0;
  }

  /** Crawl (hands and knees). Crawling implies crouched; leaving a crawl rises to a crouch. */
  setCrawl(on: boolean) {
    const R = this.y.R;
    this.crawling = on;
    if (on) {
      this.crouched = true;
      this.collider.setShape(new R.Capsule(CAPSULE.crawlHalfSegment, CAPSULE.radius));
      this.collider.setTranslationWrtParent({ x: 0, y: CAPSULE.crawlCenterAboveSole, z: 0 });
    } else {
      this.setCrouch(true);
    }
  }

  /** Would the crouch capsule fit at the current sole position? */
  canCrouch(): boolean {
    let blocked = false;
    const R = this.y.R;
    this.y.world.intersectionsWithShape(
      { x: this.sole.x, y: this.sole.y + CAPSULE.crouchCenterAboveSole, z: this.sole.z },
      { x: 0, y: 0, z: 0, w: 1 },
      new R.Capsule(CAPSULE.crouchHalfSegment, CAPSULE.radius - 0.002),
      () => {
        blocked = true;
        return false;
      },
      R.QueryFilterFlags.EXCLUDE_SENSORS,
      QUERY_WORLD,
      this.collider,
    );
    return !blocked;
  }

  setCrouch(on: boolean) {
    const R = this.y.R;
    if (!on) this.crawling = false;
    if (on) {
      this.collider.setShape(new R.Capsule(CAPSULE.crouchHalfSegment, CAPSULE.radius));
      this.collider.setTranslationWrtParent({ x: 0, y: CAPSULE.crouchCenterAboveSole, z: 0 });
    } else {
      this.collider.setShape(new R.Capsule(CAPSULE.halfSegment, CAPSULE.radius));
      this.collider.setTranslationWrtParent({ x: 0, y: CAPSULE.centerAboveSole, z: 0 });
    }
    this.crouched = on;
  }

  /** Would the standing capsule fit at the current sole position? */
  canStand(): boolean {
    let blocked = false;
    const R = this.y.R;
    this.y.world.intersectionsWithShape(
      { x: this.sole.x, y: this.sole.y + CAPSULE.centerAboveSole, z: this.sole.z },
      { x: 0, y: 0, z: 0, w: 1 },
      new R.Capsule(CAPSULE.halfSegment, CAPSULE.radius - 0.002),
      () => {
        blocked = true;
        return false;
      },
      R.QueryFilterFlags.EXCLUDE_SENSORS,
      QUERY_WORLD,
      this.collider,
    );
    return !blocked;
  }

  private probeGround(): { dist: number; normal: Vec3; owner: string | null } | null {
    const R = this.y.R;
    const ray = new R.Ray({ x: this.sole.x, y: this.sole.y + 0.3, z: this.sole.z }, { x: 0, y: -1, z: 0 });
    const hit = this.y.world.castRayAndGetNormal(ray, 0.3 + ASSUMPTIONS.snapToGround, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.collider);
    if (!hit) return null;
    return { dist: hit.timeOfImpact - 0.3, normal: [hit.normal.x, hit.normal.y, hit.normal.z], owner: this.y.owners.get(hit.collider.handle) ?? null };
  }

  private waterDepth(): number {
    let d = 0;
    for (const w of this.y.water) {
      const s = this.sole;
      if (s.x >= w.min[0] && s.x <= w.max[0] && s.z >= w.min[2] && s.z <= w.max[2] && s.y < w.max[1]) d = Math.max(d, w.max[1] - Math.max(s.y, w.min[1]));
    }
    return d;
  }

  /**
   * One swimming tick. Surface: float with head and shoulders out, camera-relative paddling.
   * Tap the stance key (Ctrl) to dive; underwater W follows the camera pitch, Space rises, breath runs down.
   * Returns false when he walks out (shallow, floor underfoot) so the normal step runs instead.
   */
  private swimStep(it: Intent, surf: number | null): boolean {
    const R = this.y.R;
    const exitDepth = surf === null ? 0 : surf - this.sole.y;
    if (surf === null || (!this.underwater && exitDepth < ASSUMPTIONS.swimExitDepth)) {
      const g = this.probeGround();
      if (surf === null || (g && g.dist < 0.25)) {
        this.swimming = this.underwater = false;
        this.breath = 1;
        return false;
      }
    }
    this.tick++;
    this.prevSole = { ...this.sole };
    this.prevYaw = this.yaw;
    const jumpEdge = it.jump && !this.prevJumpHeld;
    this.prevJumpHeld = it.jump;
    const crouchEdge = it.crouch !== this.prevSwimCrouch;
    this.prevSwimCrouch = it.crouch;
    if (crouchEdge && !this.underwater) {
      this.underwater = true; // tap Ctrl: dive
      this.underT = 0;
      this.vy = Math.min(this.vy, -1.4); // duck-dive push
    } else if (crouchEdge && this.underwater) this.surfacing = true; // tap again: head for the surface
    if (this.underwater) this.underT += DT;
    const cy = it.camYaw,
      fx = Math.sin(cy),
      fz = Math.cos(cy),
      rx = -fz,
      rz = fx;
    let mx = it.moveX,
      mz = it.moveZ;
    const mag = Math.hypot(mx, mz);
    if (mag > 1) (mx /= mag), (mz /= mag);
    const inMag = Math.min(1, mag);
    const fast = it.gait === 'sprint';
    const sp = this.underwater ? (fast ? ASSUMPTIONS.diveSprint : ASSUMPTIONS.diveSpeed) : fast ? ASSUMPTIONS.swimSprint : ASSUMPTIONS.swimSpeed;
    let dx = fx * mz + rx * mx,
      dz = fz * mz + rz * mx;
    const dl = Math.hypot(dx, dz);
    if (dl > 1e-6) (dx /= dl), (dz /= dl);
    let tvx = dx * sp * inMag,
      tvz = dz * sp * inMag,
      tvy = 0;
    const floatY = surf! - ASSUMPTIONS.swimFloatDepth;
    if (this.underwater) {
      // forward follows where the camera looks: look down to swim down
      const pitch = Math.max(-1.1, Math.min(1.1, (it.camPitch - 0.2) * 1.6));
      if (mz > 0.1) {
        tvy -= Math.sin(pitch) * sp * mz;
        const c = Math.cos(pitch);
        tvx = dx * sp * inMag * (mz > 0.1 ? c : 1);
        tvz = dz * sp * inMag * (mz > 0.1 ? c : 1);
      }
      if (it.jump || this.surfacing) tvy += 1.5;
      else if (inMag < 1e-3) tvy += 0.55; // floats up when still
      this.breath = Math.max(0, this.breath - DT / ASSUMPTIONS.breathS);
      if (this.breath <= 0) tvy = 1.8; // out of air: forced up
      if (this.underT > 0.4 && this.sole.y >= floatY - 0.02 && this.vy > 0.05) {
        this.underwater = false;
        this.surfacing = false;
      }
    } else {
      tvy = Math.max(-1.5, Math.min(1.5, (floatY - this.sole.y) * 5));
      this.breath = Math.min(1, this.breath + DT / 3);
      void jumpEdge;
    }
    // water drag: approach the target velocity smoothly
    const kh = Math.min(1, 4 * DT),
      kv = Math.min(1, 3 * DT);
    this.vx += (tvx - this.vx) * kh;
    this.vz += (tvz - this.vz) * kh;
    this.vy += (tvy - this.vy) * (this.underwater ? kv : Math.min(1, 6 * DT));
    if (inMag > 1e-3) {
      const target = Math.atan2(dx, dz);
      const d = wrap(target - this.yaw);
      const cap = MOTOR.turnCapRad * 0.6 * DT;
      this.yaw = wrap(this.yaw + Math.max(-cap, Math.min(cap, d)));
    }
    const desired = { x: this.vx * DT, y: this.vy * DT, z: this.vz * DT };
    this.ctrl.disableSnapToGround();
    this.ctrl.computeColliderMovement(this.collider, desired, R.QueryFilterFlags.EXCLUDE_SENSORS, MOVE_WORLD);
    const mv = this.ctrl.computedMovement();
    const collisions: string[] = [];
    for (let i = 0; i < this.ctrl.numComputedCollisions(); i++) {
      const c = this.ctrl.computedCollision(i);
      const o = c?.collider ? this.y.owners.get(c.collider.handle) : undefined;
      if (o && !collisions.includes(o)) collisions.push(o);
    }
    this.sole.x += mv.x;
    this.sole.y += mv.y;
    this.sole.z += mv.z;
    this.body.setNextKinematicTranslation(this.sole);
    if (Math.abs(mv.y - desired.y) > 1e-4) this.vy = mv.y / DT;
    const prev = this.t!;
    this.t = {
      ...prev,
      tick: this.tick,
      sole: [this.sole.x, this.sole.y, this.sole.z],
      yaw: this.yaw,
      vel: [this.vx, this.vy, this.vz],
      actualSpeed: Math.hypot(mv.x, mv.z) / DT,
      commandedSpeed: Math.hypot(tvx, tvz),
      state: this.underwater ? 'underwater' : 'swim',
      grounded: false,
      groundAngleDeg: null,
      groundNormal: null,
      groundOwner: null,
      crouched: false,
      crawling: false,
      sliding: false,
      dodging: false,
      parry: null,
      standBlocked: false,
      wadeDepth: surf! - this.sole.y,
      wading: true,
      jumpedThisTick: false,
      landedThisTick: false,
      landingSpeed: 0,
      ceilingHit: false,
      collisions,
      action: null,
      actionT: 0,
      anchorId: null,
      hands: null,
      wallNormal: null,
      breath: this.breath,
      waterSurface: surf,
    };
    this.stable = this.grounded = false;
    return true;
  }

  /** Surface height of the water volume containing the body column, or null. */
  waterSurface(p = this.sole): number | null {
    let s: number | null = null;
    for (const w of this.y.water) {
      if (p.x >= w.min[0] && p.x <= w.max[0] && p.z >= w.min[2] && p.z <= w.max[2] && p.y < w.max[1] + 0.05 && p.y > w.min[1] - 2.0) s = Math.max(s ?? -1e9, w.max[1]);
    }
    return s;
  }

  /** Board a boat: the body becomes the boat's hull collider (a ball at the waterline). */
  enterBoat(b: NonNullable<Motor['boat']>, surface: number) {
    const R = this.y.R;
    this.boat = b;
    this.boatSpeed = 0;
    this.swimming = this.underwater = false;
    this.crouched = this.crawling = false;
    this.slideT = this.dodgeT = 0;
    this.collider.setShape(new R.Ball(BOAT.hullRadius));
    this.collider.setTranslationWrtParent({ x: 0, y: 0.05, z: 0 });
    this.sole = { x: b.x, y: surface, z: b.z };
    this.yaw = b.yaw;
    this.vx = this.vy = this.vz = 0;
    this.body.setNextKinematicTranslation(this.sole);
    this.body.setTranslation(this.sole, true);
  }
  /** Step out of the boat at a landing point (the boat stays moored where it is). */
  exitBoat(at: { x: number; y: number; z: number }) {
    this.boat = null;
    this.boatSpeed = 0;
    this.setCrouch(false);
    // step out a hair above the footing and already settling, so the controller lands cleanly
    this.sole = { ...at, y: at.y + 0.04 };
    this.vx = this.vz = 0;
    this.vy = -1;
    this.stable = this.grounded = false;
    this.body.setNextKinematicTranslation(this.sole);
    this.body.setTranslation(this.sole, true);
  }
  /** Would the standing capsule fit with its soles at p? */
  canStandAt(p: { x: number; y: number; z: number }): boolean {
    let blocked = false;
    const R = this.y.R;
    this.y.world.intersectionsWithShape({ x: p.x, y: p.y + CAPSULE.centerAboveSole, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Capsule(CAPSULE.halfSegment, CAPSULE.radius - 0.002), () => ((blocked = true), false), R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.collider);
    return !blocked;
  }

  /** Rowing: W/S stroke forward/back, A/D turn (boat-relative), Shift hard strokes. Never leaves deep water. */
  /** Mount: the rider's collision becomes the horse's body (a ball around the chest and legs). */
  enterRide(at: { x: number; y: number; z: number }, yaw: number, stamina: number) {
    const R = this.y.R;
    this.ride = { stamina, gait: 'still', speed: 0, sprintHeld: 0 };
    this.swimming = this.underwater = false;
    this.crouched = this.crawling = false;
    this.slideT = this.dodgeT = 0;
    this.collider.setShape(new R.Ball(HORSE.bodyRadius));
    this.collider.setTranslationWrtParent({ x: 0, y: HORSE.bodyCentre, z: 0 });
    this.ctrl.setMaxSlopeClimbAngle(HORSE.maxSlope);
    this.sole = { ...at };
    this.yaw = yaw;
    this.vx = this.vy = this.vz = 0;
    this.body.setNextKinematicTranslation(this.sole);
    this.body.setTranslation(this.sole, true);
  }
  exitRide(at: { x: number; y: number; z: number }) {
    this.ride = null;
    this.ctrl.setMaxSlopeClimbAngle(MOTOR.maxSlopeClimb);
    this.exitBoat(at); // same landing: restores the standing capsule and settles onto the ground
  }
  private rideStep(it: Intent): MotorTelemetry {
    const R = this.y.R;
    const r = this.ride!;
    this.tick++;
    this.prevSole = { ...this.sole };
    this.prevYaw = this.yaw;
    // gait from input: Q walk · default trot · Shift canter → held longer: gallop (needs stamina) · S back up
    const fwd = it.moveZ;
    r.sprintHeld = it.gait === 'sprint' && fwd > 0.1 ? r.sprintHeld + DT : 0;
    let gait: NonNullable<Motor['ride']>['gait'] = 'still';
    if (fwd > 0.1) gait = it.gait === 'walk' ? 'walk' : it.gait === 'sprint' ? (r.sprintHeld > HORSE.gallopAfter && r.stamina > 15 ? 'gallop' : r.stamina > 3 ? 'canter' : 'trot') : 'trot';
    else if (fwd < -0.1) gait = 'back';
    const target = gait === 'still' ? 0 : gait === 'back' ? -HORSE.gaits.back : HORSE.gaits[gait];
    const dv = target - r.speed;
    r.speed += Math.sign(dv) * Math.min(Math.abs(dv), (dv > 0 ? HORSE.accel : HORSE.brake) * DT);
    // stamina
    if (gait === 'canter') r.stamina = Math.max(0, r.stamina - HORSE.staminaUse.canter * DT);
    else if (gait === 'gallop') r.stamina = Math.max(0, r.stamina - HORSE.staminaUse.gallop * DT);
    else r.stamina = Math.min(100, r.stamina + (gait === 'still' ? HORSE.staminaRecover.still : gait === 'walk' ? HORSE.staminaRecover.walk : HORSE.staminaRecover.trot) * DT);
    // the gait the legs show follows actual speed
    const sp = Math.abs(r.speed);
    r.gait = r.speed < -0.05 ? 'back' : sp < 0.1 ? 'still' : sp < 2.6 ? 'walk' : sp < 5.2 ? 'trot' : sp < 8.8 ? 'canter' : 'gallop';
    const turnDeg = HORSE.turnDegAtRest + (HORSE.turnDegAtGallop - HORSE.turnDegAtRest) * Math.min(1, sp / HORSE.gaits.gallop);
    this.yaw = wrap(this.yaw - it.moveX * THREE_DEG * turnDeg * DT);
    const fx = Math.sin(this.yaw),
      fz = Math.cos(this.yaw);
    // horizontal sweep of the raised body ball; the hooves follow the ground by a probe
    const desired = { x: fx * r.speed * DT, y: 0, z: fz * r.speed * DT };
    this.ctrl.disableSnapToGround();
    this.ctrl.computeColliderMovement(this.collider, desired, R.QueryFilterFlags.EXCLUDE_SENSORS, MOVE_WORLD);
    const mv = this.ctrl.computedMovement();
    const probe = (x: number, z: number) => {
      const h = this.y.world.castRay(new R.Ray({ x, y: this.sole.y + 1.5, z }, { x: 0, y: -1, z: 0 }), 1.5 + HORSE.maxDrop + 0.5, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.collider);
      return h ? this.sole.y + 1.5 - h.timeOfImpact : null;
    };
    {
      const step = Math.hypot(mv.x, mv.z);
      const gy = probe(this.sole.x + mv.x, this.sole.z + mv.z);
      const tooSteep = gy !== null && step > 1e-4 && gy - this.sole.y > Math.tan(HORSE.maxSlope) * step + 0.06;
      const drop = gy === null || this.sole.y - gy > HORSE.maxDrop;
      if (tooSteep || drop) {
        mv.x = mv.z = 0;
        r.speed *= 0.3;
        this.grounded = true;
      } else {
        mv.y = gy! - this.sole.y;
        this.grounded = true;
      }
    }
    const collisions: string[] = [];
    for (let i = 0; i < this.ctrl.numComputedCollisions(); i++) {
      const c = this.ctrl.computedCollision(i);
      const o = c?.collider ? this.y.owners.get(c.collider.handle) : undefined;
      if (o && !collisions.includes(o)) collisions.push(o);
    }
    // refuses deep water: no step where the surface stands more than maxWade above the bed
    const nx = this.sole.x + mv.x,
      nz = this.sole.z + mv.z;
    const surf = this.waterSurface({ x: nx, y: this.sole.y + 0.2, z: nz });
    if (surf !== null) {
      const hit = this.y.world.castRay(new R.Ray({ x: nx, y: surf + 0.5, z: nz }, { x: 0, y: -1, z: 0 }), 4, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.collider);
      const bed = hit ? surf + 0.5 - hit.timeOfImpact : -99;
      if (surf - bed > HORSE.maxWade) {
        mv.x = mv.z = 0;
        r.speed = 0;
        collisions.push('deep water');
      }
    }
    const dh = Math.hypot(desired.x, desired.z);
    if (dh > 1e-5 && Math.hypot(mv.x, mv.z) < dh * 0.4) r.speed *= 0.5; // pulled up by an obstacle
    this.sole.x += mv.x;
    this.sole.y += mv.y;
    this.sole.z += mv.z;
    this.vy = 0;
    this.body.setNextKinematicTranslation(this.sole);
    this.vx = fx * r.speed;
    this.vz = fz * r.speed;
    const prev = this.t!;
    this.t = {
      ...prev,
      tick: this.tick,
      sole: [this.sole.x, this.sole.y, this.sole.z],
      yaw: this.yaw,
      vel: [this.vx, this.vy, this.vz],
      actualSpeed: Math.hypot(mv.x, mv.z) / DT,
      commandedSpeed: Math.abs(target),
      state: 'ride',
      grounded: this.grounded,
      crouched: false,
      crawling: false,
      sliding: false,
      dodging: false,
      parry: null,
      jumpedThisTick: false,
      landedThisTick: false,
      collisions,
      action: null,
      actionT: 0,
      hands: null,
      wallNormal: null,
      boat: null,
      horseGait: r.gait,
      horseStamina: r.stamina,
    };
    return this.t;
  }

  private boatStep(it: Intent): MotorTelemetry {
    const R = this.y.R;
    const b = this.boat!;
    this.tick++;
    this.prevSole = { ...this.sole };
    this.prevYaw = this.yaw;
    const surf = this.waterSurface({ ...this.sole, y: this.sole.y - 0.1 }) ?? this.sole.y;
    const q = b.def.kind === 'quffa';
    const fast = it.gait === 'sprint';
    const vmax = q ? (fast ? BOAT.quffaSprint : BOAT.quffaSpeed) : fast ? BOAT.sprint : BOAT.speed;
    const thrust = Math.max(-1, Math.min(1, it.moveZ));
    const target = thrust >= 0 ? thrust * vmax : thrust * vmax * 0.35;
    const up = (fast ? BOAT.accelSprint : BOAT.accel) * DT;
    if (Math.abs(thrust) > 0.05) this.boatSpeed += Math.max(-BOAT.brake * DT, Math.min(up, target - this.boatSpeed));
    else this.boatSpeed *= 1 - BOAT.drag * DT; // glides on
    const turnDeg = q ? BOAT.quffaTurn : BOAT.turnMin + BOAT.turnPerSpeed * Math.min(1, Math.abs(this.boatSpeed) / 3);
    this.yaw = wrap(this.yaw - it.moveX * THREE_DEG * turnDeg * DT + (q ? Math.sin(this.tick * 0.02) * 0.002 * Math.abs(this.boatSpeed) : 0));
    const fx = Math.sin(this.yaw),
      fz = Math.cos(this.yaw);
    const desired = { x: fx * this.boatSpeed * DT, y: surf - this.sole.y, z: fz * this.boatSpeed * DT };
    this.ctrl.disableSnapToGround();
    this.ctrl.computeColliderMovement(this.collider, desired, R.QueryFilterFlags.EXCLUDE_SENSORS, MOVE_WORLD);
    const mv = this.ctrl.computedMovement();
    // keep to water deep enough to float: the bed under the new spot must be well below the surface
    const nx = this.sole.x + mv.x,
      nz = this.sole.z + mv.z;
    const hit = this.y.world.castRay(new R.Ray({ x: nx, y: surf + 0.4, z: nz }, { x: 0, y: -1, z: 0 }), 3.0, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, this.collider);
    const bed = hit ? surf + 0.4 - hit.timeOfImpact : -99;
    const collisions: string[] = [];
    for (let i = 0; i < this.ctrl.numComputedCollisions(); i++) {
      const c = this.ctrl.computedCollision(i);
      const o = c?.collider ? this.y.owners.get(c.collider.handle) : undefined;
      if (o && !collisions.includes(o)) collisions.push(o);
    }
    const dh = Math.hypot(desired.x, desired.z);
    if (bed > surf - BOAT.minDepth) {
      mv.x = mv.z = 0; // would run aground
      this.boatSpeed *= -0.15;
      collisions.push('shallows');
    } else if (dh > 1e-5 && Math.hypot(mv.x, mv.z) < dh * 0.6) this.boatSpeed *= 0.6; // bumped a bank
    this.sole.x += mv.x;
    this.sole.z += mv.z;
    this.sole.y = surf;
    this.body.setNextKinematicTranslation(this.sole);
    b.x = this.sole.x;
    b.z = this.sole.z;
    b.yaw = this.yaw;
    this.vx = fx * this.boatSpeed;
    this.vz = fz * this.boatSpeed;
    this.vy = 0;
    const prev = this.t!;
    this.t = {
      ...prev,
      tick: this.tick,
      sole: [this.sole.x, this.sole.y, this.sole.z],
      yaw: this.yaw,
      vel: [this.vx, 0, this.vz],
      actualSpeed: Math.hypot(mv.x, mv.z) / DT,
      commandedSpeed: Math.abs(target),
      state: 'boat',
      grounded: false,
      crouched: false,
      crawling: false,
      sliding: false,
      dodging: false,
      parry: null,
      jumpedThisTick: false,
      landedThisTick: false,
      collisions,
      action: null,
      actionT: 0,
      hands: null,
      wallNormal: null,
      waterSurface: surf,
      boat: b.def.id,
    };
    return this.t;
  }

  step(it: Intent) {
    if (this.boat) return this.boatStep(it);
    if (this.ride) return this.rideStep(it);
    // ── swimming takes over in deep water ──
    const surf = this.waterSurface();
    if (!this.swimming && surf !== null && surf - this.sole.y >= ASSUMPTIONS.swimEnterDepth) {
      this.swimming = true;
      this.underwater = this.vy < -ASSUMPTIONS.diveEntrySpeed; // fell or dived in fast: goes under first
      this.underT = 0;
      this.surfacing = false;
      this.vy *= 0.3;
      this.slideT = this.dodgeT = 0;
      if (this.crouched) this.setCrouch(false);
      this.prevSwimCrouch = it.crouch;
    }
    if (this.swimming) {
      if (this.swimStep(it, surf)) return this.t!;
    }
    this.tick++;
    this.prevSole = { ...this.sole };
    this.prevYaw = this.yaw;
    const R = this.y.R;

    // ── crouch resize (soles stay put; stand only if the target shape clears) ──
    let standBlocked = false;
    const busy = this.slideT > 0 || this.dodgeT > 0;
    if (busy) {
      // slide/roll own the body shape until they end
    } else if (it.crawl && !this.crawling) this.setCrawl(true);
    else if (!it.crawl && this.crawling) {
      if (this.canCrouch()) this.setCrawl(false);
      else standBlocked = true;
    }
    if (this.crawling || busy) {
      // stays down until there is room to rise
    } else if (it.crouch && !this.crouched) this.setCrouch(true);
    else if (!it.crouch && this.crouched) {
      if (this.canStand()) this.setCrouch(false);
      else standBlocked = true;
    }

    // ── jump edge, buffer, coyote ──
    const jumpEdge = it.jump && !this.prevJumpHeld;
    this.prevJumpHeld = it.jump;
    if (jumpEdge) this.jumpBuffer = MOTOR.jumpBufferS;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - DT);
    if (!this.stable) this.coyote = Math.max(0, this.coyote - DT);

    // ── desired planar velocity ──
    const cy = it.camYaw;
    const fx = Math.sin(cy),
      fz = Math.cos(cy);
    const rx = -fz,
      rz = fx; // right = forward × up
    let mx = it.moveX,
      mz = it.moveZ;
    const mag = Math.hypot(mx, mz);
    if (mag > 1) {
      mx /= mag;
      mz /= mag;
    }
    const inMag = Math.min(1, mag);
    let gaitSpeed = it.gait === 'sprint' ? SPEED.sprint : it.gait === 'walk' ? SPEED.walk : SPEED.jog;
    if (this.crouched) gaitSpeed = Math.min(gaitSpeed, ASSUMPTIONS.crouchMoveSpeed);
    if (this.crawling) gaitSpeed = Math.min(gaitSpeed, ASSUMPTIONS.crawlMoveSpeed);

    let tvx = 0,
      tvz = 0,
      targetYaw = this.yaw;
    if (it.precision) {
      targetYaw = cy;
      const fwd = mz > 0 ? mz * gaitSpeed : mz * SPEED.reverse;
      const side = mx * Math.min(SPEED.strafe, gaitSpeed);
      tvx = fx * fwd + rx * side;
      tvz = fz * fwd + rz * side;
    } else if (inMag > 1e-3) {
      const dx = fx * mz + rx * mx,
        dz = fz * mz + rz * mx;
      const dl = Math.hypot(dx, dz);
      targetYaw = Math.atan2(dx, dz);
      const err = Math.abs(wrap(targetYaw - this.yaw));
      // Pivot: when heading error is large, speed drops so the body turns before travelling.
      const align = err > ASSUMPTIONS.pivotTurnAlign ? 0.2 : Math.max(0.2, Math.cos(Math.min(err, Math.PI / 2)) ** 0.5);
      const sp = gaitSpeed * inMag * (this.stable ? align : 1);
      tvx = (dx / dl) * sp;
      tvz = (dz / dl) * sp;
    }

    // ── turn (cap 480°/s) ──
    if (it.precision || inMag > 1e-3) {
      const d = wrap(targetYaw - this.yaw);
      const cap = MOTOR.turnCapRad * DT * (this.stable ? 1 : MOTOR.airSteer);
      this.yaw = wrap(this.yaw + Math.max(-cap, Math.min(cap, d)));
    }

    // ── accelerate / brake ──
    const air = this.stable ? 1 : MOTOR.airSteer;
    const curSp = Math.hypot(this.vx, this.vz);
    const tgtSp = Math.hypot(tvx, tvz);
    const dvx = tvx - this.vx,
      dvz = tvz - this.vz;
    const dvl = Math.hypot(dvx, dvz);
    const speeding = tgtSp >= curSp - 1e-6 && this.vx * tvx + this.vz * tvz >= 0;
    const maxDv = (speeding ? MOTOR.accel : MOTOR.brake) * air * DT;
    if (dvl > maxDv) {
      this.vx += (dvx / dvl) * maxDv;
      this.vz += (dvz / dvl) * maxDv;
    } else {
      this.vx = tvx;
      this.vz = tvz;
    }

    // ── slide / dodge roll / parry (owner requests 2026-12-11) ──
    const edge = (k: 'slide' | 'dodge' | 'parry' | 'strike', v: number | undefined) => {
      const n = v ?? 0;
      const e = n !== this.prevSeq[k] && n !== 0;
      this.prevSeq[k] = n;
      return e;
    };
    const slideEdge = edge('slide', it.slideSeq),
      dodgeEdge = edge('dodge', it.dodgeSeq),
      parryEdge = edge('parry', it.parrySeq),
      strikeEdge = edge('strike', it.strikeSeq);
    const planar = Math.hypot(this.vx, this.vz);
    if (slideEdge && this.stable && !busy && !this.crawling && planar > ASSUMPTIONS.slideMinSpeed) {
      this.slideV0 = Math.max(planar * 1.1, ASSUMPTIONS.slideSpeed);
      this.moveDir = { x: this.vx / planar, z: this.vz / planar };
      this.lockYaw = Math.atan2(this.moveDir.x, this.moveDir.z);
      this.slideT = ASSUMPTIONS.slideS;
      this.slideRun = 0;
      this.setCrawl(true); // low body: a slide passes under the crawl gap
    }
    const sinceJump = this.tick - this.jumpTick;
    if (dodgeEdge && !busy && !this.crawling && inMag > 1e-3 && (this.stable || sinceJump <= ASSUMPTIONS.dodgeAfterJumpTicks)) {
      const dx = fx * mz + rx * mx,
        dz = fz * mz + rz * mx;
      const dl = Math.hypot(dx, dz) || 1;
      this.moveDir = { x: dx / dl, z: dz / dl };
      this.lockYaw = Math.atan2(this.moveDir.x, this.moveDir.z);
      this.dodgeT = ASSUMPTIONS.dodgeS;
      this.dodgeRun = 0;
      this.vy = Math.min(this.vy, 0); // a double-tap converts the first tap's hop into the roll
      this.jumpBuffer = 0;
      this.setCrouch(true);
    }
    if (parryEdge && this.parryT <= 0 && this.strikeT <= 0 && !busy && !this.crawling) this.parryT = ASSUMPTIONS.parryS;
    // a strike may cut short a parry's recovery (parry, then answer at once)
    const parryRecovering = this.parryT > 0 && ASSUMPTIONS.parryS - this.parryT > ASSUMPTIONS.parryActive[1];
    if (strikeEdge && this.strikeT <= 0 && (this.parryT <= 0 || parryRecovering) && !busy && !this.crawling) {
      this.parryT = 0;
      this.strikeT = ASSUMPTIONS.strikeS;
    }
    if (this.strikeT > 0) {
      this.strikeT = Math.max(0, this.strikeT - DT);
      this.vx *= 0.9;
      this.vz *= 0.9; // a committed swing: you slow while it lands
    }
    if (this.parryT > 0) {
      this.parryT = Math.max(0, this.parryT - DT);
      this.vx *= 0.85;
      this.vz *= 0.85; // planted for the parry
    }
    if (this.slideT > 0) {
      this.slideRun += DT;
      this.slideT -= DT;
      const sp = Math.max(0, this.slideV0 - ASSUMPTIONS.slideDecel * this.slideRun);
      this.vx = this.moveDir.x * sp;
      this.vz = this.moveDir.z * sp;
      this.yaw = this.lockYaw;
      this.jumpBuffer = 0;
      if (sp < 1.0) this.slideT = 0; // ends: the stance key decides prone (held) or crouch (released)
    }
    if (this.dodgeT > 0) {
      this.dodgeRun += DT;
      this.dodgeT -= DT;
      const u = Math.min(1, this.dodgeRun / ASSUMPTIONS.dodgeS);
      const sp = ASSUMPTIONS.dodgeSpeed + (ASSUMPTIONS.dodgeEndSpeed - ASSUMPTIONS.dodgeSpeed) * u * u;
      this.vx = this.moveDir.x * sp;
      this.vz = this.moveDir.z * sp;
      this.yaw = this.lockYaw;
      this.jumpBuffer = 0;
      if (this.dodgeT <= 0) {
        this.dodgeT = 0;
        if (!it.crouch && this.canStand()) this.setCrouch(false);
      }
    }

    // ── jump ──
    let jumped = false;
    const canJump = (this.stable || this.coyote > 0) && !this.jumpConsumed;
    if (this.jumpBuffer > 0 && canJump) {
      if (this.crouched && !this.crawling && this.canStand()) this.setCrouch(false);
      if (!this.crouched) {
        this.vy = MOTOR.jumpImpulse;
        this.jumpBuffer = 0;
        this.coyote = 0;
        this.jumpConsumed = true;
        this.stable = false;
        this.grounded = false;
        jumped = true;
        this.jumpTick = this.tick;
        this.jumps++;
      }
    }

    // ── gravity (exact constant-acceleration step, so the apex matches v²/2g) ──
    let dy = 0;
    if (!this.stable || this.vy > 0) {
      dy = this.vy * DT + 0.5 * MOTOR.gravity * DT * DT;
      this.vy += MOTOR.gravity * DT;
    } else this.vy = 0;
    // Grounded: zero vertical intent; snap-to-ground keeps contact (a small downward push stalls Rapier's KCC on flat ground).
    const desired = { x: this.vx * DT, y: dy, z: this.vz * DT };

    // Skip snap while rising.
    if (this.vy > 0) this.ctrl.disableSnapToGround();
    else this.ctrl.enableSnapToGround(ASSUMPTIONS.snapToGround);

    this.ctrl.computeColliderMovement(this.collider, desired, R.QueryFilterFlags.EXCLUDE_SENSORS, MOVE_WORLD);
    const mv = this.ctrl.computedMovement();
    // Autostep may only lift while the character is trying to travel horizontally.
    // (Rapier can report a step-up with zero planar intent, e.g. on a stance change beside a wall.)
    if (Math.hypot(desired.x, desired.z) < 1e-5 && desired.y <= 0 && mv.y > 1e-3) mv.y = 0;
    const collisions: string[] = [];
    const wallNormals: { x: number; z: number }[] = [];
    const climbCos = Math.cos(MOTOR.maxSlopeClimb);
    for (let i = 0; i < this.ctrl.numComputedCollisions(); i++) {
      const c = this.ctrl.computedCollision(i);
      if (!c) continue;
      const o = c.collider ? this.y.owners.get(c.collider.handle) : undefined;
      if (o && !collisions.includes(o)) collisions.push(o);
      const n = c.normal1;
      // Contacts at or below step height on grounded travel are left to autostep (risers are not walls).
      const contactH = c.witness1.y - this.sole.y;
      const riser = this.stable && contactH <= MOTOR.stepMaxHeight + CAPSULE.skin + 0.02;
      if (n.y < climbCos && !riser) {
        const l = Math.hypot(n.x, n.z);
        if (l > 1e-3) wallNormals.push({ x: n.x / l, z: n.z / l });
      }
    }

    this.sole.x += mv.x;
    this.sole.y += mv.y;
    this.sole.z += mv.z;
    this.body.setNextKinematicTranslation(this.sole);

    // ── resolve velocity against what actually blocked travel (prevents wall-running) ──
    // Only when horizontal travel was really cut short (a successful autostep is not a block):
    // remove the velocity component into each wall-like / too-steep contact normal.
    const dh = Math.hypot(desired.x, desired.z);
    const mh = Math.hypot(mv.x, mv.z);
    if (dh > 1e-6 && mh < dh * 0.98) {
      for (const n of wallNormals) {
        const into = this.vx * n.x + this.vz * n.z;
        if (into < 0) {
          this.vx -= n.x * into;
          this.vz -= n.z * into;
        }
      }
      // never carry more speed than the travel the solver allowed (corner wedges)
      const vh = Math.hypot(this.vx, this.vz);
      const cap = mh / DT + MOTOR.accel * DT;
      if (vh > cap && wallNormals.length > 1) {
        this.vx *= cap / vh;
        this.vz *= cap / vh;
      }
    }
    let ceilingHit = false;
    if (this.vy > 0 && mv.y < desired.y - 1e-4) {
      this.vy = 0;
      ceilingHit = true;
    } else if (this.vy < 0 && mv.y > desired.y + 1e-4) {
      this.vy = mv.y / DT; // falling motion was resisted (slope/ledge): keep only the real fall rate
    }

    // ── ground with hysteresis ──
    const probe = this.probeGround();
    const wasStable = this.stable;
    const ctrlGrounded = this.ctrl.computedGrounded();
    const nearFloor = probe !== null && probe.dist <= ASSUMPTIONS.groundProbeKeep;
    this.grounded = this.vy <= 0 && (ctrlGrounded || (wasStable && nearFloor));
    const angle = probe ? Math.acos(Math.min(1, Math.max(-1, probe.normal[1]))) : null;
    const steep = angle !== null && angle > MOTOR.minSlopeSlide;
    this.stable = this.grounded && !steep;
    if (this.grounded && steep) {
      // Sliding: carry the solver's actual travel along the slope so the slide accelerates under gravity.
      this.vx = mv.x / DT;
      this.vy = Math.min(0, mv.y / DT);
      this.vz = mv.z / DT;
    }
    let landed = false;
    let landingSpeed = 0;
    if (this.stable) {
      if (!wasStable) {
        landed = true;
        landingSpeed = -this.vy;
      }
      this.coyote = MOTOR.coyoteS;
      this.jumpConsumed = false; // reset on confirmed ground
      if (this.vy < 0) this.vy = 0;
    } else if (wasStable && !jumped) {
      // walked off: coyote window already primed
    }

    // ── water ──
    const wd = this.waterDepth();
    if (!this.wading && wd >= ASSUMPTIONS.wadeEnterDepth) this.wading = true;
    else if (this.wading && wd < ASSUMPTIONS.wadeExitDepth) this.wading = false;

    const state: MotorState = this.stable ? 'ground' : this.grounded && steep ? 'slide' : 'air';
    this.t = {
      tick: this.tick,
      sole: [this.sole.x, this.sole.y, this.sole.z],
      yaw: this.yaw,
      vel: [this.vx, this.vy, this.vz],
      actualSpeed: Math.hypot(mv.x, mv.z) / DT,
      commandedSpeed: tgtSp,
      state,
      grounded: this.grounded,
      groundAngleDeg: angle === null ? null : (angle * 180) / Math.PI,
      groundNormal: probe?.normal ?? null,
      groundOwner: probe?.owner ?? null,
      crouched: this.crouched,
      crawling: this.crawling,
      sliding: this.slideT > 0,
      waterSurface: this.waterSurface(),
      dodging: this.dodgeT > 0,
      parry: this.parryT > 0 ? (ASSUMPTIONS.parryS - this.parryT >= ASSUMPTIONS.parryActive[0] && ASSUMPTIONS.parryS - this.parryT <= ASSUMPTIONS.parryActive[1] ? 'active' : 'recover') : null,
      strike: this.strikeT > 0 ? (ASSUMPTIONS.strikeS - this.strikeT < ASSUMPTIONS.strikeActive[0] ? 'windup' : ASSUMPTIONS.strikeS - this.strikeT <= ASSUMPTIONS.strikeActive[1] ? 'active' : 'recover') : null,
      standBlocked,
      wadeDepth: wd,
      wading: this.wading,
      jumps: this.jumps,
      jumpedThisTick: jumped,
      landedThisTick: landed,
      landingSpeed,
      ceilingHit,
      collisions,
      action: null,
      actionT: 0,
      anchorId: null,
      hands: null,
      wallNormal: null,
    };
    return this.t;
  }
}
