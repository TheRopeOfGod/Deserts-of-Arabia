import { ALLEY, CLIMB_X, CORNER_BLOCK, CRAWL_GAP, POOL, LIPS, NARROW_STAIR, RAMP_RISE, RAMP_X0, RAMPS, STEPS, TUNNEL } from './course';
import type { Replay } from './replay';
import villageRoute from './village_route.json';

const E = Math.PI / 2; // facing / camera yaw toward +X
const W = -Math.PI / 2;
const deg = (d: number) => (d * Math.PI) / 180;
const rampRun = (a: number) => RAMP_RISE / Math.tan(deg(a));

const fwd = (dur: number, gait: 'walk' | 'jog' | 'sprint' = 'jog', extra: Partial<Replay['segs'][0]> = {}) => ({ dur, move: [0, 1] as [number, number], gait, ...extra });
const idle = (dur: number, extra: Partial<Replay['segs'][0]> = {}) => ({ dur, ...extra });

export const REPLAYS: Replay[] = [];

/** Stick input that travels along world heading h while the camera looks along camYaw c. */
const toward = (h: number, c: number): [number, number] => [Math.sin(c - h), Math.cos(c - h)];

// M01: fixed-input 10 m runs on the level strip. Hold durations reach ~10 m before release.
REPLAYS.push(
  { id: 'm01_walk', title: 'M01 walk 10 m', start: { pos: [0, 0, 0], yaw: E }, camYaw: E, segs: [fwd(6.98, 'walk'), idle(1.0)] },
  { id: 'm01_jog', title: 'M01 jog 10 m', start: { pos: [0, 0, 0], yaw: E }, camYaw: E, segs: [fwd(3.4, 'jog'), idle(1.0)] },
  { id: 'm01_sprint', title: 'M01 sprint 10 m', start: { pos: [0, 0, 0], yaw: E }, camYaw: E, segs: [fwd(2.21, 'sprint'), idle(1.2)] },
);

// M03: steps at three headings (0°, ±30°), up then reverse back down.
for (const s of STEPS) {
  for (const h of [0, 30, -30]) {
    REPLAYS.push({
      id: `m03_${s.id}_h${h}`,
      title: `M03 ${s.id} heading ${h}°`,
      start: { pos: [1.8, 0, s.z], yaw: E - deg(h) },
      camYaw: E - deg(h),
      segs: [fwd(1.8, 'walk'), idle(0.3), { dur: 1.8, move: [0, -1], gait: 'walk' }, idle(0.4)],
    });
  }
}
REPLAYS.push({
  id: 'm03_stair_narrow',
  title: 'M03 marked stair 0.28 / tread 0.20 ×4',
  start: { pos: [1.8, 0, NARROW_STAIR.z], yaw: E },
  camYaw: E,
  segs: [fwd(2.6, 'walk'), idle(0.3), { dur: 2.6, move: [0, -1], gait: 'walk' }, idle(0.4)],
});

// M03: ramps. Approach from flat; and stand mid-slope.
for (const r of RAMPS) {
  REPLAYS.push({ id: `m03_${r.id}_climb`, title: `M03 climb ${r.deg}°`, start: { pos: [1.5, 0, r.z], yaw: E }, camYaw: E, segs: [fwd(3.0, 'jog'), idle(0.5)] });
  const run = rampRun(r.deg);
  REPLAYS.push({
    id: `m03_${r.id}_stand`,
    title: `M03 stand on ${r.deg}°`,
    start: { pos: [RAMP_X0 + run / 2, RAMP_RISE / 2 + 0.03, r.z], yaw: E },
    camYaw: E,
    segs: [idle(2.5)],
  });
}

// M03: press into wall for 3 s, head-on and at 30°.
REPLAYS.push(
  { id: 'm03_wall_press', title: 'M03 press into wall 3 s', start: { pos: [15.5, 0, -1], yaw: E }, camYaw: E, segs: [fwd(4.0, 'jog')] },
  { id: 'm03_wall_press_30', title: 'M03 press into wall at 30°', start: { pos: [15.5, 0, -1.5], yaw: E - deg(30) }, camYaw: E - deg(30), segs: [fwd(4.0, 'jog')] },
);

// M02: crouch through the low ceiling, release inside (stand must be refused), exit, stand.
REPLAYS.push({
  id: 'm02_crouch_tunnel',
  title: 'M02 crouch under 1.40 m ceiling',
  start: { pos: [TUNNEL.x0 - 1.4, 0, TUNNEL.z], yaw: E },
  camYaw: E,
  segs: [
    { dur: 0.4, crouch: true },
    { dur: 2.6, move: [0, 1], gait: 'walk', crouch: true, note: 'enter' },
    { dur: 1.0, note: 'release C inside: stand refused' },
    { dur: 2.6, move: [0, 1], gait: 'walk', note: 'exit; stands once clear' },
    idle(0.6),
  ],
});

// M02: jump spam — only one jump per ground contact; then jump & reverse.
REPLAYS.push({
  id: 'm02_jump_spam',
  title: 'M02 jump spam, no double jump',
  start: { pos: [-4, 0, -2], yaw: E },
  camYaw: E,
  segs: [
    idle(0.2),
    { dur: 0.05, jump: true },
    idle(0.1),
    { dur: 0.05, jump: true, note: 'in air: ignored' },
    idle(0.1),
    { dur: 0.05, jump: true, note: 'in air: ignored' },
    idle(0.8),
    { dur: 0.6, move: [0, 1], gait: 'jog' },
    { dur: 0.05, move: [0, 1], gait: 'jog', jump: true },
    { dur: 0.3, move: [0, -1], gait: 'jog', note: 'reverse in air (25% steer)' },
    idle(1.2),
  ],
});

// M02: precision-mode back and strafe speeds.
REPLAYS.push({
  id: 'm02_precision',
  title: 'M02 precision back / strafe / turn 180',
  start: { pos: [-6, 0, 6], yaw: E },
  camYaw: E,
  segs: [
    { dur: 1.5, move: [0, -1], precision: true, note: 'back' },
    { dur: 1.5, move: [1, 0], precision: true, note: 'strafe R' },
    { dur: 1.5, move: [-1, 0], precision: true, note: 'strafe L' },
    { dur: 1.2, move: [0, -1], gait: 'jog', note: 'free: turn 180' },
    idle(0.6),
  ],
});

// Door: open with E, walk through; jump under the 1.95 m lintel.
REPLAYS.push({
  id: 'm02_door_lintel',
  title: 'Door open + jump under lintel',
  start: { pos: [3.6, 0, -19], yaw: E },
  camYaw: E,
  segs: [{ dur: 0.1, interact: true }, idle(1.0), { dur: 1.0, move: [0, 1], gait: 'walk' }, idle(0.4, { note: 'under lintel' }), { dur: 0.05, jump: true, note: 'jump: head meets lintel' }, idle(1.0), { dur: 1.4, move: [0, 1], gait: 'walk' }, idle(0.4)],
});

// Showcase for capture: cuts between fixtures (teleports only at segment starts).
REPLAYS.push({
  id: 'showcase',
  title: 'Yard showcase (capsule diagnostics)',
  start: { pos: [-1, 0, 0], yaw: E },
  camYaw: E + deg(25),
  camPitch: 0.3,
  segs: [
    { dur: 3.6, move: toward(E, E + deg(25)), gait: 'jog', note: 'strip' },
    idle(0.4),
    { dur: 0.1, teleport: { pos: [1.4, 0, 8], yaw: E }, camYaw: E + deg(30) },
    { dur: 2.2, move: toward(E, E + deg(30)), gait: 'walk', note: 'step 0.28 passes' },
    { dur: 0.1, teleport: { pos: [1.4, 0, 11], yaw: E }, camYaw: E + deg(30) },
    { dur: 2.0, move: toward(E, E + deg(30)), gait: 'walk', note: 'step 0.36 rejected' },
    { dur: 0.1, teleport: { pos: [1.0, 0, -5], yaw: E }, camYaw: E - deg(35) },
    { dur: 2.6, move: toward(E, E - deg(35)), gait: 'jog', note: 'ramp 30 climbs' },
    { dur: 0.1, teleport: { pos: [RAMP_X0 + rampRun(52) * 0.75, RAMP_RISE * 0.75 + 0.03, -11], yaw: W }, camYaw: E - deg(40) },
    idle(1.6, { note: 'ramp 52 slides' }),
    { dur: 0.1, teleport: { pos: [1.2, 0, TUNNEL.z], yaw: E }, camYaw: E + deg(30) },
    { dur: 0.3, crouch: true },
    { dur: 2.6, move: toward(E, E + deg(30)), gait: 'walk', crouch: true, note: 'crouch tunnel' },
    { dur: 0.6, note: 'stand refused' },
    { dur: 2.8, move: toward(E, E + deg(30)), gait: 'walk' },
    { dur: 0.1, teleport: { pos: [3.6, 0, -19], yaw: E }, camYaw: E + deg(30) },
    { dur: 0.1, interact: true },
    idle(0.9),
    { dur: 1.0, move: toward(E, E + deg(30)), gait: 'walk' },
    idle(0.3),
    { dur: 0.05, jump: true, note: 'head meets lintel' },
    idle(0.9),
    { dur: 1.3, move: toward(E, E + deg(30)), gait: 'walk' },
    { dur: 0.1, teleport: { pos: [CLIMB_X - 1.6, 0, LIPS.roof.z], yaw: E }, camYaw: E + deg(40) },
    { dur: 0.9, move: toward(E, E + deg(40)), gait: 'walk' },
    { dur: 0.05, jump: true, note: 'ledge query on jump' },
    idle(1.2),
    { dur: 0.1, teleport: { pos: [CLIMB_X - 1.6, 0, LIPS.over.z], yaw: E }, camYaw: E + deg(40) },
    { dur: 0.9, move: toward(E, E + deg(40)), gait: 'walk' },
    { dur: 0.05, jump: true, note: 'overreach refused' },
    idle(1.2),
    { dur: 0.1, teleport: { pos: [15.6, 0, -0.6], yaw: E }, camYaw: E + deg(20) },
    { dur: 2.0, move: toward(E, E + deg(20)), gait: 'jog', note: 'wall press' },
    idle(0.4),
  ],
});

// Provisional climbing tour (diagnostic paths until authored clips exist).
{
  const c1 = E + deg(35);
  REPLAYS.push({
    id: 'climb_showcase',
    title: 'Climbing (provisional): lip, roof hang/mantle, drop, ladder, vault, refusals',
    start: { pos: [CLIMB_X - 1.2, 0, LIPS.low.z], yaw: E },
    camYaw: c1,
    camPitch: 0.28,
    segs: [
      { dur: 0.67, move: toward(E, c1), gait: 'walk', note: '1.80 m lip: Space climbs' },
      idle(0.15),
      { dur: 0.05, jump: true },
      idle(1.6),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 1.6, 0, LIPS.roof.z], yaw: E }, camYaw: c1 },
      { dur: 0.75, move: toward(E, c1), gait: 'walk', note: '2.60 m roof: jump to catch' },
      { dur: 0.05, move: toward(E, c1), gait: 'walk', jump: true },
      idle(1.2, { note: 'hang' }),
      { dur: 0.05, jump: true, note: 'Space: mantle' },
      idle(1.5),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 1.6, 0, LIPS.roof.z], yaw: E }, camYaw: E + deg(60) },
      { dur: 0.75, move: toward(E, E + deg(60)), gait: 'walk', note: 'catch, then C to let go' },
      { dur: 0.05, move: toward(E, E + deg(60)), gait: 'walk', jump: true },
      idle(1.0),
      { dur: 0.1, crouch: true, note: 'C: drop (anchor lockout)' },
      idle(1.0),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 1.6, 0, LIPS.blocked.z], yaw: E }, camYaw: c1 },
      { dur: 0.75, move: toward(E, c1), gait: 'walk', note: 'blocked roof: catch refused' },
      { dur: 0.05, move: toward(E, c1), gait: 'walk', jump: true },
      idle(1.2),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 1.2, 0, -12], yaw: E }, camYaw: E + deg(40) },
      { dur: 0.42, move: toward(E, E + deg(40)), gait: 'walk', note: 'ladder: Space, then W' },
      { dur: 0.05, jump: true },
      { dur: 3.4, move: [0, 1] },
      idle(1.0),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 2.6, 0, -8], yaw: E }, camYaw: E + deg(55) },
      { dur: 0.75, move: toward(E, E + deg(55)), gait: 'jog', note: 'rail 0.75 m: Space while running' },
      { dur: 0.05, move: toward(E, E + deg(55)), gait: 'jog', jump: true },
      { dur: 0.7, move: toward(E, E + deg(55)), gait: 'jog' },
      idle(0.8),
    ],
  });
}

// Free climb with Shift+W only (no Space): 3.40 m wall with a sideways traverse, then the rock.
{
  const c = E + deg(40);
  REPLAYS.push({
    id: 'freeclimb_showcase',
    title: 'Free climb: hold Shift+W (3.40 m wall, sideways, rock)',
    start: { pos: [CLIMB_X - 3, 0, LIPS.over.z - 0.4], yaw: E },
    camYaw: c,
    camPitch: 0.22,
    segs: [
      { dur: 1.6, move: toward(E, c), gait: 'sprint', note: 'Shift+W: run in, grab, climb' },
      { dur: 0.7, move: [0.95, 0], gait: 'sprint', note: 'D: sideways on the wall', camYaw: c },
      { dur: 2.1, move: [0, 1], gait: 'sprint', note: 'W: up and over the top' },
      idle(0.8),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 3, 0, -16], yaw: E }, camYaw: E + deg(35) },
      { dur: 4.6, move: toward(E, E + deg(35)), gait: 'sprint', note: 'rough rock: same keys' },
      idle(0.8),
    ],
  });
}

// Sami (accepted model, CMU-retargeted clips) — one tour of the moves.
{
  const c25 = E + deg(25), c35 = E + deg(35), c45 = E + deg(45);
  REPLAYS.push({
    id: 'sami_showcase',
    title: 'Sami: jog, crouch, jump, roof hang/pull-up, free climb, ladder, vault',
    start: { pos: [-1, 0, 0], yaw: E },
    camYaw: c25,
    camPitch: 0.24,
    segs: [
      { dur: 3.0, move: toward(E, c25), gait: 'jog', note: 'jog' },
      idle(0.7, { note: 'idle' }),
      { dur: 0.1, teleport: { pos: [1.2, 0, TUNNEL.z], yaw: E }, camYaw: E + deg(30) },
      { dur: 0.3, crouch: true, note: 'crouch' },
      { dur: 2.6, move: toward(E, E + deg(30)), gait: 'walk', crouch: true },
      { dur: 2.9, move: toward(E, E + deg(30)), gait: 'walk' },
      { dur: 0.1, teleport: { pos: [-4, 0, -2], yaw: E }, camYaw: c35 },
      { dur: 0.7, move: toward(E, c35), gait: 'jog', note: 'jump' },
      { dur: 0.05, move: toward(E, c35), gait: 'jog', jump: true },
      { dur: 0.9, move: toward(E, c35), gait: 'jog' },
      idle(0.6),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 1.6, 0, LIPS.roof.z], yaw: E }, camYaw: c35 },
      { dur: 0.75, move: toward(E, c35), gait: 'walk', note: 'jump, catch, hang' },
      { dur: 0.05, move: toward(E, c35), gait: 'walk', jump: true },
      idle(1.3),
      { dur: 0.05, jump: true, note: 'pull up' },
      idle(1.4),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 3, 0, LIPS.over.z - 0.4], yaw: E }, camYaw: c45 },
      { dur: 1.1, move: toward(E, c45), gait: 'sprint', note: 'Shift+W: grab the 3.40 m wall' },
      idle(0.3),
      { dur: 0.05, jump: true, note: 'Space: leap up' },
      idle(0.6),
      { dur: 0.05, jump: true, note: 'Space: leap up' },
      idle(0.6),
      { dur: 0.05, jump: true, note: 'Space: pull up' },
      idle(1.3),
      { dur: 0.1, teleport: { pos: [15.2, 0, -1], yaw: E }, camYaw: E + deg(55) },
      { dur: 4.4, move: toward(E, E + deg(55)), gait: 'sprint', note: 'Shift+W: up and over a thin wall' },
      idle(0.8),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 3, 0, -12], yaw: E }, camYaw: c45 },
      { dur: 4.0, move: toward(E, c45), gait: 'sprint', note: 'Shift+W: ladder' },
      idle(0.6),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 4.6, 0, -8], yaw: E }, camYaw: E + deg(60) },
      { dur: 1.7, move: toward(E, E + deg(60)), gait: 'sprint', note: 'Shift+W: vault' },
      idle(1.0),
    ],
  });
}

// Climbing & crawling tour (procedural hand/foot grips, eave leap, crawl gap).
{
  const side = E + deg(70);
  const W = (dur: number, note?: string) => ({ dur, move: [0, 1] as [number, number], gait: 'walk' as const, note });
  REPLAYS.push({
    id: 'grip_climb_showcase',
    title: 'Sami: free climb (hands & feet on the surface), sideways, rock, eave leap-to-lip, crawl',
    start: { pos: [CLIMB_X - 1.6, 0, LIPS.over.z], yaw: E },
    camYaw: E,
    camPitch: 0.18,
    segs: [
      { dur: 0.7, move: [0, 1], gait: 'sprint', note: 'Shift+W: grab the 3.40 m wall' },
      W(1.0, 'W: climb'),
      idle(0.4, { note: 'hold still: limbs stay planted' }),
      { dur: 1.1, move: [-1, 0], gait: 'walk', note: 'A: sideways' },
      { dur: 1.1, move: [1, 0], gait: 'walk', note: 'D: sideways' },
      W(2.2, 'W: up to the top and over'),
      idle(0.8),
      { dur: 0.1, teleport: { pos: [CLIMB_X - 1.6, 0, -16], yaw: E }, camYaw: E },
      { dur: 0.7, move: [0, 1], gait: 'sprint', note: 'Shift+W: grab the rock' },
      W(2.6, 'W: climb the rock'),
      idle(0.8),
      { dur: 0.1, teleport: { pos: [3.0, 0, 26], yaw: E }, camYaw: E, camPitch: 0.12 },
      { dur: 0.7, move: [0, 1], gait: 'sprint', note: 'Shift+W: grab the house wall' },
      W(1.2, 'W: climb under the eave'),
      idle(0.3),
      { dur: 0.05, jump: true, note: 'Space: leap out to the eave lip' },
      idle(1.1, { note: 'hang' }),
      W(1.4, 'W: pull up onto the roof'),
      idle(0.8),
      { dur: 0.1, teleport: { pos: [1.2, 0, CRAWL_GAP.z], yaw: E }, camYaw: E, camPitch: 0.2 },
      { dur: 0.6, crawl: true, note: 'Z: get down' },
      { dur: 11.5, move: [0, 1], gait: 'walk', crawl: true, note: 'crawl under the 0.85 m gap' },
      idle(1.0, { note: 'Z: rise' }),
    ],
  });
}

// Ctrl / Space×2 / LMB moves (owner requests 2026-12-11)
{
  const cam = E + deg(35);
  REPLAYS.push({
    id: 'moves_showcase',
    title: 'Sami: sprint-slide under the gap, prone army crawl, dodge rolls, parry',
    start: { pos: [-5, 0, CRAWL_GAP.z], yaw: E },
    camYaw: cam,
    camPitch: 0.15,
    segs: [
      { dur: 1.8, move: toward(E, cam), gait: 'sprint', note: 'sprint' },
      { dur: 0.35, move: toward(E, cam), gait: 'sprint', crouch: true, slide: true, note: 'Shift+W + Ctrl: slide' },
      { dur: 0.7, move: toward(E, cam), gait: 'sprint', crouch: true, crawl: true, note: 'keep holding Ctrl: flat on the stomach' },
      { dur: 5.5, move: toward(E, cam), gait: 'walk', crawl: true, note: 'W: army crawl out' },
      { dur: 0.8, crouch: true, note: 'tap Ctrl: up to a crouch' },
      idle(0.7, { note: 'tap Ctrl: stand' }),
      { dur: 0.1, teleport: { pos: [0, 0, 4], yaw: E }, camYaw: E },
      idle(0.6),
      { dur: 0.07, move: [1, 0], jump: true, note: 'Space×2 + D: dodge right' },
      { dur: 0.08, move: [1, 0] },
      { dur: 0.07, move: [1, 0], jump: true, dodge: true },
      idle(1.0),
      { dur: 0.07, move: [-1, 0], jump: true, note: 'Space×2 + A: dodge left' },
      { dur: 0.08, move: [-1, 0] },
      { dur: 0.07, move: [-1, 0], jump: true, dodge: true },
      idle(1.0),
      { dur: 0.05, parry: true, note: 'left click: parry' },
      idle(0.9),
      { dur: 0.05, parry: true, note: 'left click: parry' },
      idle(1.0),
    ],
  });
}

// Corners and wall jumps (owner request 2026-12-11)
{
  const N = Math.PI; // facing −Z
  REPLAYS.push({
    id: 'corner_jump_showcase',
    title: 'Sami: climb round outside corners, side leap, jump across an alley, inside corner',
    start: { pos: [CORNER_BLOCK.x - CORNER_BLOCK.half - 1.4, 0, CORNER_BLOCK.z], yaw: E },
    camYaw: E,
    camPitch: 0.2,
    segs: [
      { dur: 0.8, move: [0, 1], gait: 'sprint', note: 'Shift+W: grab the corner block' },
      { dur: 0.7, move: [0, 1], gait: 'walk', note: 'W: climb' },
      { dur: 2.6, move: [1, 0], gait: 'walk', note: 'D: sideways, round the outside corner' },
      { dur: 0.05, move: [1, 0], jump: true, note: 'Space+D: leap sideways' },
      idle(0.8),
      { dur: 0.1, teleport: { pos: [40, 0, (ALLEY.zA + ALLEY.zB) / 2], yaw: N }, camYaw: N },
      { dur: 0.7, move: [0, 1], gait: 'sprint', note: 'Shift+W: grab the alley wall' },
      { dur: 0.6, move: [0, 1], gait: 'walk', note: 'W: climb' },
      { dur: 0.08, move: [0, -1], jump: true, note: 'Space+S: jump to the wall behind' },
      idle(0.8, { camYaw: 0 + deg(-25), camPitch: 0.1 }),
      { dur: 4.6, move: [-1, 0], gait: 'walk', note: 'A: along to the end wall — inside corner', camYaw: -deg(60) },
      idle(1.0),
    ],
  });
}

// Swimming & diving (owner request 2026-12-11)
{
  const W = -E; // facing −X
  const cx = (POOL.x0 + POOL.x1) / 2, cz = (POOL.z0 + POOL.z1) / 2;
  REPLAYS.push({
    id: 'swim_showcase',
    title: 'Sami: up the steps, into the pool, swim, dive, rise, climb out; tower dive',
    start: { pos: [POOL.x1 + 6.4, 0, cz], yaw: W },
    camYaw: W,
    camPitch: 0.25,
    segs: [
      { dur: 6.6, move: [0, 1], gait: 'walk', note: 'up the steps and step off into the deep water' },
      idle(2.2, { note: 'plunge, come up' }),
      { dur: 1.0, move: [0, 1], gait: 'jog', note: 'swim' },
      { dur: 0.3, crouch: true, note: 'tap Ctrl: dive' },
      { dur: 1.5, move: [0, 1], crouch: true, camPitch: 1.0, note: 'look down + W: swim down' },
      { dur: 2.0, crouch: true, jump: true, camPitch: 0.3, note: 'Space: rise to the surface' },
      { dur: 1.2, crouch: true, camYaw: E, note: 'turn round' },
      { dur: 6.0, move: [0, 1], gait: 'sprint', crouch: true, camYaw: E, note: 'swim to the edge and climb out' },
      idle(1.0, { crouch: true, camYaw: E }),
      { dur: 0.1, teleport: { pos: [cx, 4.62, POOL.z1 - 0.15], yaw: Math.PI }, camYaw: Math.PI + deg(50), camPitch: 0.15 },
      { dur: 1.5, move: [0, 1], gait: 'walk', camYaw: Math.PI, note: 'off the diving board' },
      idle(3.0, { camYaw: Math.PI + deg(50), note: 'dive in, come up' }),
    ],
  });
}

// Reedbank route (recorded by tests/village.ts with waypoint steering; play with ?map=reedbank)
REPLAYS.push({
  id: 'village_route',
  map: 'reedbank',
  title: 'Reedbank: market lane → shop stair → shop roof → plank bridge → workshop roof → ladder → lane (67,59)',
  start: { pos: [16, 0, 72], yaw: Math.PI },
  camYaw: Math.PI,
  camPitch: 0.3,
  segs: (villageRoute as Replay['segs']).map((s) => ({ ...s, camPitch: 0.3 })),
});

// Reedbank boats: steal Fadil's mashoof, row hard downstream, swing to the bank and step ashore (?map=reedbank)
REPLAYS.push({
  id: 'boat_theft',
  map: 'reedbank',
  title: "Reedbank: steal Fadil's mashoof → row hard downstream → swing to the bank → step ashore",
  start: { pos: [30, 0, 5.5], yaw: Math.PI },
  camYaw: Math.PI,
  camPitch: 0.3,
  segs: [
    idle(0.8, { note: "Fadil's mashoof, moored" }),
    { dur: 1 / 60, interact: true, note: 'E: take it' },
    idle(0.8, { camYaw: Math.PI / 2 + 0.55, camPitch: 0.22 }),
    { dur: 4.0, move: [0, 1], gait: 'jog', note: 'rowing' },
    { dur: 5.0, move: [0, 1], gait: 'sprint', camYaw: Math.PI / 2 + 0.35, note: 'hard strokes (Shift)' },
    { dur: 2.0, move: [1, 1], gait: 'jog', camYaw: Math.PI / 2 + 0.9, note: 'swing toward the bank (D)' },
    { dur: 4.5, move: [0, 1], gait: 'jog', note: 'into the shallows: the hull stops short' },
    { dur: 1 / 60, interact: true, note: 'E: step ashore' },
    idle(1.6),
  ],
});

export const replayById = (id: string) => REPLAYS.find((r) => r.id === id);
