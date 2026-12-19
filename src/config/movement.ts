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
  /** Prone (flat on the stomach) and slide: low body ~0.45 m; a 0.57 m capsule (near-sphere) stands in for it. */
  crawlHeight: 0.57,
  get crawlHalfSegment() {
    return Math.max(0.005, (this.crawlHeight - 2 * this.radius) / 2);
  },
  get crawlCenterAboveSole() {
    return this.crawlHeight / 2;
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
  crawlPivotHeight: 0.45, // camera pivot while prone (below the 0.85 m crawl gap)
  crawlMoveSpeed: 0.95, // prone crawl on the stomach (owner 2026-12-11: flat, a bit quicker)
  // Owner requests 2026-12-11 (not in the spec; tuning values):
  slideMinSpeed: 2.6, // sprint/jog + stance key starts a slide above this speed
  slideSpeed: 5.6, // entry speed floor
  slideDecel: 5.0, // m/s²
  slideS: 0.9, // max slide time
  dodgeSpeed: 6.2, // double-tap Space + direction: roll burst
  dodgeEndSpeed: 2.2,
  dodgeS: 0.55,
  dodgeAfterJumpTicks: 18, // the first tap of a double-tap starts a jump; the second converts it within 0.3 s
  // Swimming / diving (owner request 2026-12-11)
  swimEnterDepth: 1.3, // water this deep over the soles: swim
  swimExitDepth: 1.15, // shallower than this with the floor under him: walk out
  swimFloatDepth: 1.38, // soles this far below the surface while floating (head and shoulders out)
  swimSpeed: 1.3,
  swimSprint: 2.1,
  diveSpeed: 1.6,
  diveSprint: 2.4,
  breathS: 25, // seconds underwater before he is forced up
  diveEntrySpeed: 4.5, // landing in deep water faster than this goes under (a dive)
  parryS: 0.45, // left click: parry stance (enemies arrive with combat, ticket later)
  parryActive: [0.04, 0.24] as [number, number], // seconds into the parry when a hit would be parried
  strikeS: 0.55, // F: staff strike (combat, 2026-12-19)
  strikeActive: [0.18, 0.32] as [number, number], // seconds into the strike when it connects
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

/** Rowing (owner request 2026-12-11). Mashoof: slender bitumen-coated marsh canoe; quffa: round reed coracle. */
export const BOAT = {
  hullRadius: 0.75, // waterline collision ball (banks, other hulls)
  speed: 4.2, // m/s cruising strokes (vs jog 3.1, swim 1.3)
  sprint: 6.5, // Shift: hard strokes
  accel: 1.2, // m/s²
  accelSprint: 1.9,
  brake: 2.5,
  drag: 0.35, // glide when not paddling (fraction per second)
  turnMin: 28, // deg/s when nearly still
  turnPerSpeed: 26, // extra deg/s once under way
  quffaSpeed: 1.6,
  quffaSprint: 2.3,
  quffaTurn: 75, // spins easily
  minDepth: 0.45, // bed must be at least this far below the surface
  boardReach: 2.6,
};

/** Riding Ash (phase 5). Speeds per gait (m/s), horse stamina use per second, turn rates. */
export const HORSE = {
  gaits: { walk: 1.7, trot: 3.8, canter: 6.6, gallop: 11.0, back: 0.8 },
  accel: 2.6,
  brake: 4.0,
  /** seconds of held Shift before the canter becomes a gallop */
  gallopAfter: 1.2,
  staminaUse: { canter: 2.2, gallop: 7.5 },
  staminaRecover: { walk: 6, trot: 2.5, still: 9 },
  turnDegAtRest: 110,
  turnDegAtGallop: 38,
  bodyRadius: 0.62,
  bodyCentre: 1.0, // ball held 0.38 m above the hoof plane: walls, fences and rocks stop it; the ground is followed by a probe
  maxDrop: 1.6, // refuses steeper drops (cliff edges, the river bank)
  maxSlope: (35 * Math.PI) / 180,
  maxWade: 0.95,
};
