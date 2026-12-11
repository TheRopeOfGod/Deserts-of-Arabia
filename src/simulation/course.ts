// Metric movement yard (ticket A0). Test-only scene. 1 unit = 1 m, Y up.
// Fixtures follow the course list in Controller_and_Climbing.md.
// Layout: spawn near the origin; fixtures run along +X in lanes separated in Z.

export type Vec3 = [number, number, number];

export interface BoxFixture {
  kind: 'box';
  id: string;
  center: Vec3;
  half: Vec3;
  rotY?: number;
  tag?: 'rock' | 'wall' | 'roof' | 'step' | 'ceiling' | 'rail' | 'ladder' | 'blocker' | 'ground' | 'boundary';
  color?: number;
}
export interface HullFixture {
  kind: 'hull';
  id: string;
  points: Vec3[];
  tag?: 'ramp';
  color?: number;
}
export interface WaterFixture {
  kind: 'water';
  id: string;
  center: Vec3;
  half: Vec3; // sensor volume; surface at center.y + half.y
}
/** Terrain heightfield: nx × nz cells of `step` metres centred on `center`; heights column-major (x columns, z rows). */
export interface HeightfieldFixture {
  kind: 'heightfield';
  id: string;
  center: Vec3;
  nx: number;
  nz: number;
  step: number;
  heights: Float32Array;
}
export type Fixture = BoxFixture | HullFixture | WaterFixture | HeightfieldFixture;

export interface Label {
  text: string;
  sub?: string;
  at: Vec3;
}

/** Authored ledge anchor (static). Endpoints a→b along the lip. */
export interface LedgeAnchor {
  id: string;
  a: Vec3;
  b: Vec3;
  topNormal: Vec3;
  owner: string; // fixture id that owns the collision
  handSeparation: number;
}

export interface LadderAnchor {
  id: string;
  bottom: Vec3;
  top: Vec3;
  rungSpacing: number;
  faceNormal: Vec3; // points away from the wall, toward the climber
  owner: string;
}

export interface RockHoldChain {
  id: string;
  owner: string;
  holds: Vec3[];
}

export interface DoorDef {
  id: string;
  hinge: Vec3; // world position of hinge axis at floor
  width: number;
  height: number;
  thickness: number;
  closedYaw: number; // rotation about hinge when closed (leaf extends along +Z rotated by yaw)
  openYaw: number;
}

const PLASTER = 0xd8cdb8;
const PLASTER_DARK = 0xb9ab92;
const ROCK = 0x8d7f6c;
const deg = (d: number) => (d * Math.PI) / 180;

export const fixtures: Fixture[] = [];
export const labels: Label[] = [];
export const ledges: LedgeAnchor[] = [];
export const ladders: LadderAnchor[] = [];
export const rockChains: RockHoldChain[] = [];
export const doors: DoorDef[] = [];
/** Boats moored on the map (owner request 2026-12-11): historically grounded Mesopotamian river craft. */
export interface BoatDef {
  id: string;
  kind: 'mashoof' | 'quffa';
  owner: string; // villager who owns it; taking it is theft (reputation arrives in phase 6)
  pos: [number, number]; // x, z on the water
  yaw: number;
}
export const boats: BoatDef[] = [];

export const box = (id: string, center: Vec3, half: Vec3, tag?: BoxFixture['tag'], color = PLASTER, rotY?: number) =>
  fixtures.push({ kind: 'box', id, center, half, tag, color, rotY });
export const label = (text: string, at: Vec3, sub?: string) => labels.push({ text, at, sub });

// Ground: top surface at y = 0.
box('ground', [10, -0.5, 0], [45, 0.5, 45], 'ground', 0xcbb994);

// World boundary: invisible walls at the ground edge (not climbable).
for (const [id, c, h] of [
  ['boundary_e', [55.5, 3, 0], [0.5, 3, 46]],
  ['boundary_w', [-35.5, 3, 0], [0.5, 3, 46]],
  ['boundary_n', [10, 3, 45.5], [46, 3, 0.5]],
  ['boundary_s', [10, 3, -45.5], [46, 3, 0.5]],
] as [string, Vec3, Vec3][])
  fixtures.push({ kind: 'box', id, center: c, half: h, tag: 'boundary' as BoxFixture['tag'] });

export const SPAWN: { pos: Vec3; yaw: number } = { pos: [-4, 0, 0], yaw: Math.PI / 2 };

// ── Lane z=0: 10 m level strip, then wall and corner ────────────────────────
export const STRIP = { start: [0, 0, 0] as Vec3, end: [10, 0, 0] as Vec3 };
label('LEVEL STRIP 10 m', [5, 0.05, -1.4], 'start x=0 · end x=10 (M01)');
box('wall_press', [18.2, 1.5, 0], [0.2, 1.5, 2.5], 'wall');
box('wall_corner', [16.2, 1.5, 2.3], [2.2, 1.5, 0.2], 'wall');
label('WALL / CORNER', [17, 3.3, 0], 'press 3 s · camera corner (M03, M04)');

// ── Steps: single riser onto a 4 m platform ─────────────────────────────────
export const STEPS: { id: string; z: number; h: number; expect: 'pass' | 'reject' }[] = [
  { id: 'step_018', z: 5, h: 0.18, expect: 'pass' },
  { id: 'step_028', z: 8, h: 0.28, expect: 'pass' },
  { id: 'step_036', z: 11, h: 0.36, expect: 'reject' },
];
export const STEP_X0 = 3;
for (const s of STEPS) {
  box(s.id, [STEP_X0 + 2, s.h / 2, s.z], [2, s.h / 2, 1.2], 'step', PLASTER_DARK);
  label(`STEP ${s.h.toFixed(2)} m`, [STEP_X0 + 0.2, s.h + 0.6, s.z], s.expect === 'pass' ? 'should step up' : 'should be REJECTED');
}
// Marked stair: four 0.28 m risers with the minimum 0.20 m usable tread.
export const NARROW_STAIR = { z: 14, riser: 0.28, tread: 0.2, steps: 4 };
for (let i = 0; i < NARROW_STAIR.steps; i++) {
  const x0 = STEP_X0 + i * NARROW_STAIR.tread;
  const top = (i + 1) * NARROW_STAIR.riser;
  const x1 = STEP_X0 + 4;
  box(`stair_marked_${i + 1}`, [(x0 + x1) / 2, top / 2, 14], [(x1 - x0) / 2, top / 2, 1.2], 'step', i % 2 ? PLASTER : PLASTER_DARK);
}
label('MARKED STAIR 0.28 / tread 0.20', [STEP_X0 + 0.2, 1.7, 14], '4 risers: should climb');

// ── Ramps: rise 2 m then a 2 m platform ─────────────────────────────────────
export const RAMPS: { id: string; z: number; deg: number; expect: 'stable' | 'blocked' | 'slide' }[] = [
  { id: 'ramp_30', z: -5, deg: 30, expect: 'stable' },
  { id: 'ramp_44', z: -8, deg: 44, expect: 'blocked' },
  { id: 'ramp_52', z: -11, deg: 52, expect: 'slide' },
];
export const RAMP_X0 = 3;
export const RAMP_RISE = 2;
for (const r of RAMPS) {
  const run = RAMP_RISE / Math.tan(deg(r.deg));
  const z0 = r.z - 1.2,
    z1 = r.z + 1.2;
  const x0 = RAMP_X0,
    x1 = RAMP_X0 + run;
  fixtures.push({
    kind: 'hull',
    id: r.id,
    tag: 'ramp',
    color: PLASTER_DARK,
    points: [
      [x0, 0, z0],
      [x0, 0, z1],
      [x1, 0, z0],
      [x1, 0, z1],
      [x1, RAMP_RISE, z0],
      [x1, RAMP_RISE, z1],
    ],
  });
  box(`${r.id}_top`, [x1 + 1, RAMP_RISE / 2, r.z], [1, RAMP_RISE / 2, 1.2], 'step', PLASTER);
  const sub = r.expect === 'stable' ? 'walkable, stable' : r.expect === 'blocked' ? 'above 43° climb limit' : 'above 48°: SLIDES';
  label(`RAMP ${r.deg}°`, [x0 - 0.3, 0.8, r.z], sub);
}

// ── Low ceiling tunnel (underside 1.40 m: crouch 1.16 fits, stand 1.72 does not) ─
export const TUNNEL = { x0: 3, x1: 8, z: -15, underside: 1.4, halfWidth: 0.8 };
box('tunnel_roof', [5.5, TUNNEL.underside + 0.15, -15], [2.5, 0.15, 1.1], 'ceiling');
box('tunnel_wall_n', [5.5, 0.85, -15 + 1.0], [2.5, 0.85, 0.2], 'wall');
box('tunnel_wall_s', [5.5, 0.85, -15 - 1.0], [2.5, 0.85, 0.2], 'wall');
label('LOW CEILING 1.40 m', [3, 2.1, -15], 'tap Ctrl to crouch · stand must be refused inside');

// ── Crawl gap (underside 0.85 m: prone 0.57 / slide fit, crouch 1.16 does not) ─
export const CRAWL_GAP = { x0: 3, x1: 8, z: -25, underside: 0.85, halfWidth: 0.8 };
box('crawl_roof', [5.5, CRAWL_GAP.underside + 0.15, -25], [2.5, 0.15, 1.1], 'ceiling');
box('crawl_wall_n', [5.5, 0.5, -25 + 1.0], [2.5, 0.5, 0.2], 'wall');
box('crawl_wall_s', [5.5, 0.5, -25 - 1.0], [2.5, 0.5, 0.2], 'wall');
label('CRAWL GAP 0.85 m', [3, 1.6, -25], 'hold Ctrl: prone · or slide in (Shift+W, Ctrl)');

// ── Door in a wall, lintel 1.95 m, hinged leaf ──────────────────────────────
export const DOOR_WALL_X = 5;
box('doorwall_n', [DOOR_WALL_X, 1.5, -19 + 0.5 + 1.25], [0.15, 1.5, 1.25], 'wall');
box('doorwall_s', [DOOR_WALL_X, 1.5, -19 - 0.5 - 1.25], [0.15, 1.5, 1.25], 'wall');
box('door_lintel', [DOOR_WALL_X, 1.95 + 0.525, -19], [0.15, 0.525, 0.5], 'wall');
doors.push({ id: 'door_yard', hinge: [DOOR_WALL_X, 0, -19.5], width: 1.0, height: 1.9, thickness: 0.06, closedYaw: 0, openYaw: deg(100) });
label('DOOR · lintel 1.95 m', [DOOR_WALL_X - 0.5, 3.3, -19], 'E toggles · leaf waits if blocked');

// ── Shallow water (sensor, surface 0.45 m) ──────────────────────────────────
fixtures.push({ kind: 'water', id: 'water_shallow', center: [5, 0.225, 19], half: [3, 0.225, 2] });
label('SHALLOW WATER 0.45 m', [2, 1.0, 19], 'wade only · the deep pool is west');

// ── Deep pool (swim / dive), raised basin: walls 2.6 m, water 2.4 m deep ──────
export const POOL = { x0: -12, x1: -4, z0: 14, z1: 24, wall: 0.25, h: 2.6, surface: 2.4 };
{
  const { x0, x1, z0, z1, wall: w, h } = POOL;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  box('pool_wall_w', [x0 + w / 2, h / 2, cz], [w / 2, h / 2, (z1 - z0) / 2], 'wall');
  box('pool_wall_e', [x1 - w / 2, h / 2, cz], [w / 2, h / 2, (z1 - z0) / 2], 'wall');
  box('pool_wall_s', [cx, h / 2, z0 + w / 2], [(x1 - x0) / 2 - w, h / 2, w / 2], 'wall');
  box('pool_wall_n', [cx, h / 2, z1 - w / 2], [(x1 - x0) / 2 - w, h / 2, w / 2], 'wall');
  fixtures.push({ kind: 'water', id: 'water_deep', center: [cx, POOL.surface / 2, cz], half: [(x1 - x0) / 2 - w, POOL.surface / 2, (z1 - z0) / 2 - w] });
  // steps up the east side to the rim (0.24 m risers, 0.4 m treads)
  for (let i = 0; i < 11; i++) {
    const top = (h * (i + 1)) / 12; // 0.217 m risers up to the landing
    box(`pool_step_${i}`, [x1 + 5.0 - 0.4 * i, top / 2, cz], [0.2, top / 2, 1.0], 'step');
  }
  box('pool_landing', [x1 + 0.4, h / 2, cz], [0.4, h / 2, 1.0], 'step'); // 0.8 m landing at rim height
  // diving tower at the north end: 4.5 m deck with a ladder on its north face and a board over the water
  box('dive_tower', [cx, 2.25, z1 + 0.7], [0.8, 2.25, 0.45], 'wall');
  box('dive_board', [cx, 4.55, z1 - 0.6], [0.3, 0.05, 1.05], 'roof', 0x8a6a48);
  box('dive_ladder', [cx, 2.25, z1 + 1.2], [0.3, 2.25, 0.05], 'ladder', 0x6b4f35);
  ladders.push({ id: 'dive_ladder', bottom: [cx, 0, z1 + 1.32], top: [cx, 4.5, z1 + 1.32], rungSpacing: 0.3, faceNormal: [0, 0, 1], owner: 'dive_ladder' });
  label('DEEP POOL 2.4 m', [x1 + 1.5, 3.6, z0 + 1], 'swim · tap Ctrl: dive · W follows the camera · Space up');
  label('DIVING TOWER 4.5 m', [cx, 5.6, z1 + 1.5], 'ladder · run off the board');
}

// ── Eave: building with roof slab overhanging 1.0 m toward −X ───────────────
box('eave_house', [6.5, 1.15, 26], [1.5, 1.15, 2], 'wall');
box('eave_roof', [6.0, 2.4, 26], [2.0, 0.1, 2.3], 'roof', PLASTER_DARK);
label('EAVE 2.30 m', [4, 3.1, 26], 'camera under eave (M04)');
// The eave's outer edge is a real lip: climb the house wall, Space leaps up and out to catch it, W pulls onto the roof.
ledges.push({ id: 'eave_lip', a: [4.0, 2.5, 23.9], b: [4.0, 2.5, 28.1], topNormal: [0, 1, 0], owner: 'eave_roof', handSeparation: 0.4 });

// ── Climbing fixtures at x = 26..30 (A3 queries only; no climb actions) ─────
export const CLIMB_X = 26; // wall face toward −X at this x
function lipFixture(id: string, z: number, h: number, depth = 3, halfW = 1.2, text = '', sub = '') {
  box(id, [CLIMB_X + depth / 2, h / 2, z], [depth / 2, h / 2, halfW], 'roof');
  ledges.push({
    id: `${id}_lip`,
    a: [CLIMB_X, h, z - halfW + 0.05],
    b: [CLIMB_X, h, z + halfW - 0.05],
    topNormal: [0, 1, 0],
    owner: id,
    handSeparation: 0.4,
  });
  label(text, [CLIMB_X - 0.3, h + 0.5, z], sub);
}
export const LIPS = {
  low: { id: 'lip_wall_180', z: -4, h: 1.8 },
  roof: { id: 'roof_open_260', z: 0, h: 2.6 },
  blocked: { id: 'roof_blocked_260', z: 4, h: 2.6 },
  over: { id: 'lip_over_340', z: 8, h: 3.4 },
};
lipFixture(LIPS.low.id, LIPS.low.z, LIPS.low.h, 3, 1.2, 'LIP 1.80 m', 'Space at the wall: climb up');
lipFixture(LIPS.roof.id, LIPS.roof.z, LIPS.roof.h, 3, 1.2, 'OPEN ROOF 2.60 m', 'jump to catch · Space/W up · C drop');
lipFixture(LIPS.blocked.id, LIPS.blocked.z, LIPS.blocked.h, 3, 1.2, 'BLOCKED ROOF 2.60 m', 'no clearance behind lip');
box('roof_blocker', [CLIMB_X + 0.35, LIPS.blocked.h + 0.6, LIPS.blocked.z], [0.15, 0.6, 1.2], 'blocker', 0x6e5d4b);
lipFixture(LIPS.over.id, LIPS.over.z, LIPS.over.h, 3, 1.2, 'OVERREACH 3.40 m', 'too high to catch · Shift+W climbs it');

// Angled edge: 2.0 m wall rotated 50° — approaching along +X exceeds the 35° facing limit.
export const ANGLED = { id: 'lip_angled_200', center: [CLIMB_X + 0.4, 1.0, 12] as Vec3, rotY: deg(50), h: 2.0 };
box(ANGLED.id, ANGLED.center, [0.4, 1.0, 1.4], 'roof', PLASTER, ANGLED.rotY);
{
  const c = Math.cos(ANGLED.rotY),
    s = Math.sin(ANGLED.rotY);
  // face at local x = -0.4; local z spans ±1.35
  const p = (lx: number, lz: number): Vec3 => [ANGLED.center[0] + lx * c + lz * s, ANGLED.h, ANGLED.center[2] - lx * s + lz * c];
  ledges.push({ id: `${ANGLED.id}_lip`, a: p(-0.4, -1.3), b: p(-0.4, 1.3), topNormal: [0, 1, 0], owner: ANGLED.id, handSeparation: 0.4 });
  label('ANGLED EDGE 2.00 m', [CLIMB_X - 0.5, 2.6, 12], '50° to approach: refused');
}

// ── Corner & wall-jump fixtures (owner request 2026-12-11) ─────────────────────
// Corner block 3 × 3 × 3.4 m: climb a face, keep going sideways and swing round the outside corners.
export const CORNER_BLOCK = { x: 40, z: -6, half: 1.5, h: 3.4 };
box('corner_block', [CORNER_BLOCK.x, CORNER_BLOCK.h / 2, CORNER_BLOCK.z], [CORNER_BLOCK.half, CORNER_BLOCK.h / 2, CORNER_BLOCK.half], 'wall');
label('CORNER BLOCK 3.4 m', [CORNER_BLOCK.x - 2.2, 4.0, CORNER_BLOCK.z], 'climb sideways round the corners');
// Alley: two 4 m walls 2.2 m apart, closed at the east end — Space+S jumps across, inside corners at the end.
export const ALLEY = { x0: 38, x1: 44, zA: 10.2, zB: 12.4, h: 4 };
box('alley_a', [41, 2, 10], [3, 2, 0.2], 'wall');
box('alley_b', [41, 2, 12.6], [3, 2, 0.2], 'wall');
box('alley_end', [44.2, 2, 11.3], [0.2, 2, 1.5], 'wall');
label('ALLEY 2.2 m', [37.5, 4.6, 11.3], 'Space+S: jump to the wall behind · A/D into the end wall: inside corner');

// Low vault rail (0.75 m) — vault action needs authored curve; fixture only.
box('rail_vault_075', [CLIMB_X + 0.125, 0.375, -8], [0.125, 0.375, 1.5], 'rail', 0x9c8c74);
label('RAIL 0.75 m', [CLIMB_X - 0.4, 1.3, -8], 'Space while running: vault (provisional)');

// Ladder on a 4 m wall.
box('ladder_wall', [CLIMB_X + 1.5, 2, -12], [1.5, 2, 1.2], 'wall');
box('ladder', [CLIMB_X - 0.06, 2.0, -12], [0.06, 2.0, 0.3], 'ladder', 0x6b4f35);
ladders.push({ id: 'ladder_main', bottom: [CLIMB_X - 0.12, 0, -12], top: [CLIMB_X - 0.12, 4, -12], rungSpacing: 0.3, faceNormal: [-1, 0, 0], owner: 'ladder' });
label('LADDER 4 m · rungs 0.30', [CLIMB_X - 0.4, 4.5, -12], 'Space to grab · W/S · Ctrl let go');

// Rough tagged rock with an authored hold chain.
box('rock_a', [CLIMB_X + 1.0, 1.0, -16], [1.0, 1.0, 1.3], 'rock', ROCK, deg(8));
box('rock_b', [CLIMB_X + 2.0, 2.2, -16.3], [0.9, 0.7, 1.0], 'rock', ROCK, deg(-12)); // shelf on rock_a ≥ 0.7 m so a body can stand
box('rock_c', [CLIMB_X + 3.0, 3.3, -15.7], [0.8, 0.5, 0.8], 'rock', ROCK, deg(20));
rockChains.push({
  id: 'rock_chain_1',
  owner: 'rock_a',
  holds: [
    [CLIMB_X - 0.02, 1.6, -16.2],
    [CLIMB_X + 0.85, 2.4, -15.9],
    [CLIMB_X + 1.0, 2.8, -16.2],
    [CLIMB_X + 2.0, 3.7, -15.9],
  ],
});
label('ROUGH ROCK', [CLIMB_X - 0.5, 4.4, -16], 'hold Shift+W to free-climb');

export function fixtureById(id: string): Fixture | undefined {
  return fixtures.find((f) => f.id === id);
}
