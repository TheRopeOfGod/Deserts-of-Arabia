// Movement tuning. Every value below is copied from
// production/08_Animation/Controller_and_Climbing.md ("initial tuning") unless
// it is listed in ASSUMPTIONS, which records values the spec does not give.

const deg = (d: number) => (d * Math.PI) / 180;

export const PHYSICS_HZ = 60;
export const DT = 1 / PHYSICS_HZ;
export const MAX_CATCHUP_TICKS = 4;
/** A frame longer than this is treated as a tab resume and its backlog dropped. */
export const RESUME_DISCARD_S = 0.25;

export const CAPSULE = {
  height: 1.72,
  radius: 0.28,
  halfSegment: 0.58, // Rapier capsule half-height of the cylinder part
  centerAboveSole: 0.86,
  skin: 0.015,
  crouchHeight: 1.16,
  get crouchHalfSegment() {
    return (this.crouchHeight - 2 * this.radius) / 2; // 0.30
  },
  get crouchCenterAboveSole() {
    return this.crouchHeight / 2; // 0.58
  },
  /** Crawl (hands and knees): body ~0.6 m tall at the shoulders; upright capsule stand-in for the low body. */
  crawlHeight: 0.72,
  get crawlHalfSegment() {
    return (this.crawlHeight - 2 * this.radius) / 2; // 0.08
  },
  get crawlCenterAboveSole() {
    return this.crawlHeight / 2; // 0.36
  },
};

export const SPEED = {
  walk: 1.45,
  jog: 3.1,
  sprint: 5.2,
  reverse: 1.1,
  strafe: 1.35,
};

export const MOTOR = {
  accel: 9,
  brake: 13,
  turnCapRad: deg(480),
  airSteer: 0.25,
  gravity: -17,
  jumpImpulse: 5.4,
  jumpBufferS: 0.1,
  coyoteS: 0.08,
  maxSlopeClimb: deg(43),
  minSlopeSlide: deg(48),
  stepMaxHeight: 0.28,
  stepMinTread: 0.2,
};

export const CAMERA = {
  pivotHeight: 1.45,
  armLength: 3.1,
  vfovDeg: 55,
  castRadius: 0.16,
  easeBackS: 0.22,
};

export const LEDGE = {
  sweepBeyondCapsule: 0.5,
  reachMin: 1.25,
  reachMax: 2.05,
  facingMax: deg(35),
  anchorMatchTol: 0.03,
};

/**
 * Values the spec leaves open. Each is a test-yard assumption to be confirmed
 * by design review; none of them is presented as an authored number.
 */
export const ASSUMPTIONS = {
  crouchMoveSpeed: SPEED.walk, // spec names crouch_walk clip but no speed
  crawlPivotHeight: 0.55, // camera pivot while crawling (below the 0.85 m crawl gap)
  crawlMoveSpeed: 0.6, // hands-and-knees crawl (owner request 2026-12-11); not in the spec
  crouchPivotHeight: 0.95, // camera pivot while crouched (spec: "near 1.45" standing)
  pivotEaseS: 0.15,
  groundProbeKeep: 0.08, // hysteresis: stay grounded while floor is within this
  snapToGround: 0.3,
  chestHeight: 1.3, // "chest-height forward sweep"
  handSeparation: 0.4,
  /**
   * Rapier's autostep min_width is the forward free advance its capsule test needs on top of a riser,
   * not tread depth. Measured in tests/exp3.ts: 0.10 realises the spec's "≥0.20 m usable tread"
   * (0.20–0.35 m treads climb; at 0.20 a 0.24 m tread leaves the capsule perched on the nosing).
   */
  rapierStepMinWidth: 0.1,
  wadeEnterDepth: 0.4, // "lower legs submerge"
  wadeExitDepth: 0.32,
  pivotTurnAlign: deg(100), // above this heading error free movement slows to pivot
};
