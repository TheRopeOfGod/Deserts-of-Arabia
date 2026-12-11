// Reedbank — first village (ticket B). Built from production/11_World_Design/Reedbank.json (authoritative
// metric plan: x east, z south, origin at the plan's north-west corner) and 03_Architecture/Building_Kit.md
// (walls 0.36 m, door clear 1.05 × 2.05 m, walkways ≥ 1.2 m). Whitebox shells with full interiors, walkable
// roofs with parapets, the shop stair, the plank bridge at z 55, the east ladder at (67,59), the river with
// a wading shelf at the ferry landing, and planted edges (fences, reeds, water) instead of invisible walls.
//
// Loaded with ?map=reedbank (browser) or DOA_MAP=reedbank (tests). Importing this module replaces the
// movement yard's fixture lists in place, so world, scene and traversal pick the village up unchanged.
import plan from '../../production/11_World_Design/Reedbank.json';
import { boats, box, doors, fixtures, labels, ladders, ledges, rockChains, SPAWN, type Vec3 } from './course';
import { buildWilderness, GATE } from './world2';

type Building = (typeof plan.buildings)[number];

function pickMap(): string {
  const g = globalThis as { location?: { search: string }; process?: { env?: Record<string, string | undefined> } };
  const fromUrl = g.location ? new URLSearchParams(g.location.search).get('map') : null;
  // the game opens in the village (phase 2); the movement test yard is ?map=yard. Headless tests default to the yard.
  return fromUrl ?? (g.location ? 'reedbank' : (g.process?.env?.DOA_MAP ?? 'yard'));
}
export const MAP: string = pickMap();

const MUD = 0xd6c3a0;
const MUD_DARK = 0xb8a17c;
const TIMBER = 0x7a5a3c;
const REED = 0xb9a76a;
const GROUND = 0xd2bf95;
const BED = 0x8c7a5a;
const deg = (d: number) => (d * Math.PI) / 180;

export const WALL = 0.36;
export const DOOR_W = 1.05;
export const DOOR_H = 2.05;
const SLAB = 0.2;
const PARAPET = 0.45;

/** Visual-only set dressing for the scene (no collision unless also added as a fixture). */
export interface Decor {
  kind: 'palm' | 'tree' | 'reeds' | 'jar' | 'bowl' | 'awning' | 'mat' | 'bundle' | 'pot' | 'raft';
  at: Vec3;
  rotY?: number;
  size?: Vec3;
  color?: number;
}
export const decor: Decor[] = [];
export const VILLAGE = { buildings: plan.buildings, routes: plan.routes_xz, landmarks: plan.landmarks_xz };

/** River edge (south bank) from the plan's SVG path: M0 0 H100 V8 Q75 16 48 8 T0 12 Z. */
export function riverEdgeZ(x: number): number {
  const q = (p0: number[], c: number[], p1: number[], t: number) => [
    (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * c[0] + t * t * p1[0],
    (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * c[1] + t * t * p1[1],
  ];
  const seg = x >= 48 ? ([[100, 8], [75, 16], [48, 8]] as const) : ([[48, 8], [21, 0], [0, 12]] as const);
  // solve for t with matching x (monotone in x on each piece)
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    const px = q(seg[0] as unknown as number[], seg[1] as unknown as number[], seg[2] as unknown as number[], m)[0];
    if (px > x) lo = m;
    else hi = m;
  }
  return q(seg[0] as unknown as number[], seg[1] as unknown as number[], seg[2] as unknown as number[], (lo + hi) / 2)[1];
}

export const RIVER = { surface: -0.3, bed: -2.0 };

/** Roof shade frame (pergola) on the inn, house and stable roofs. Shared by the collision here and the look. */
export function pergolaOf(b: { id: string; x: number; z: number; width: number; depth: number; roof_y: number }) {
  if (b.id !== 'inn' && b.id !== 'house' && b.id !== 'stable') return null;
  return { x: b.x + b.width * 0.62, z: b.z + b.depth * 0.45, w: 3.4, d: 2.6, h: 2.1, y: b.roof_y };
}

/**
 * The pergola is a real frame: four poles, and a slatted reed cover strong enough to stand on. Its four edges
 * are lips, so from the roof you jump, catch the edge and pull up on top, like the eave lip in the yard.
 */
function pergola(b: Building) {
  const p = pergolaOf(b);
  if (!p) return;
  const id = `${b.id}_pergola`;
  for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
    box(`${id}_pole_${ox}_${oz}`, [p.x + (ox * p.w) / 2, p.y + p.h / 2, p.z + (oz * p.d) / 2], [0.07, p.h / 2, 0.07], 'blocker', TIMBER);
  const hw = (p.w + 0.5) / 2,
    hd = (p.d + 0.4) / 2,
    top = p.y + p.h + 0.125;
  box(`${id}_cover`, [p.x, top - 0.06, p.z], [hw, 0.06, hd], 'roof', REED);
  const c = (sx: number, sz: number): Vec3 => [p.x + sx * hw, top, p.z + sz * hd];
  ledges.push({ id: `${id}_lip_n`, a: c(-1, -1), b: c(1, -1), topNormal: [0, 1, 0], owner: `${id}_cover`, handSeparation: 0.4 });
  ledges.push({ id: `${id}_lip_s`, a: c(-1, 1), b: c(1, 1), topNormal: [0, 1, 0], owner: `${id}_cover`, handSeparation: 0.4 });
  ledges.push({ id: `${id}_lip_w`, a: c(-1, -1), b: c(-1, 1), topNormal: [0, 1, 0], owner: `${id}_cover`, handSeparation: 0.4 });
  ledges.push({ id: `${id}_lip_e`, a: c(1, -1), b: c(1, 1), topNormal: [0, 1, 0], owner: `${id}_cover`, handSeparation: 0.4 });
}

function building(b: Building) {
  const { id, x, z, width: w, depth: d, roof_y: H } = b;
  const x1 = x + w,
    z1 = z + d;
  const wallH = H - SLAB;
  const t = WALL / 2;
  // north, west, east walls
  box(`${id}_wall_n`, [x + w / 2, wallH / 2, z + t], [w / 2, wallH / 2, t], 'wall', MUD);
  box(`${id}_wall_w`, [x + t, wallH / 2, z + d / 2], [t, wallH / 2, d / 2 - WALL], 'wall', MUD);
  box(`${id}_wall_e`, [x1 - t, wallH / 2, z + d / 2], [t, wallH / 2, d / 2 - WALL], 'wall', MUD);
  // south wall with the door opening (clear 1.05 × 2.05) and a timber lintel
  const dl = b.door_x - DOOR_W / 2,
    dr = b.door_x + DOOR_W / 2;
  box(`${id}_wall_sw`, [(x + dl) / 2, wallH / 2, z1 - t], [(dl - x) / 2, wallH / 2, t], 'wall', MUD);
  box(`${id}_wall_se`, [(dr + x1) / 2, wallH / 2, z1 - t], [(x1 - dr) / 2, wallH / 2, t], 'wall', MUD);
  box(`${id}_lintel`, [b.door_x, DOOR_H + (wallH - DOOR_H) / 2, z1 - t], [DOOR_W / 2, (wallH - DOOR_H) / 2, t], 'wall', MUD);
  box(`${id}_lintel_beam`, [b.door_x, DOOR_H + 0.06, z1 + 0.02], [DOOR_W / 2 + 0.25, 0.06, 0.05], 'wall', TIMBER);
  // roof slab: walkable top at roof_y
  box(`${id}_roof`, [x + w / 2, H - SLAB / 2, z + d / 2], [w / 2, SLAB / 2, d / 2], 'roof', MUD_DARK);
  // hinged door leaf, swinging inward; the public doorway never locks
  doors.push({ id: `door_${id}`, hinge: [dl, 0, z1 - t], width: DOOR_W - 0.03, height: DOOR_H - 0.03, thickness: 0.06, closedYaw: deg(90), openYaw: deg(190) });
  pergola(b);
  return { x, z, x1, z1, H };
}

/** Parapet along a roof edge, leaving gaps ([from, to] along the edge) for stairs and bridges. */
function parapet(id: string, a: [number, number], b: [number, number], y: number, h: number, gaps: [number, number][] = []) {
  const horiz = a[1] === b[1];
  const lo = horiz ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]);
  const hi = horiz ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
  const cuts = [...gaps].sort((p, q) => p[0] - q[0]);
  let s = lo;
  let n = 0;
  const seg = (s0: number, s1: number) => {
    if (s1 - s0 < 0.2) return;
    const c = (s0 + s1) / 2,
      half = (s1 - s0) / 2;
    if (horiz) box(`${id}_${n++}`, [c, y + h / 2, a[1]], [half, h / 2, 0.15], 'wall', MUD);
    else box(`${id}_${n++}`, [a[0], y + h / 2, c], [0.15, h / 2, half], 'wall', MUD);
  };
  for (const [g0, g1] of cuts) {
    seg(s, g0);
    s = Math.max(s, g1);
  }
  seg(s, hi);
}

export function buildReedbank() {
  fixtures.length = 0;
  ledges.length = 0;
  ladders.length = 0;
  labels.length = 0;
  doors.length = 0;
  rockChains.length = 0;
  decor.length = 0;

  // ── terrain: land south of the river in 2 m strips, river bed and water to the north ──
  for (let x = 0; x < 100; x += 2) {
    const e = Math.max(riverEdgeZ(x), riverEdgeZ(x + 2));
    box(`land_${x}`, [x + 1, -0.5, (e + 80) / 2], [1, 0.5, (80 - e) / 2], 'ground', GROUND);
  }
  // the river runs on beyond the village both ways (boats): south-bank land and a far bank to keep boats in it
  box('land_west', [-50, -0.5, (12 + 120) / 2], [50, 0.5, (120 - 12) / 2], 'ground', GROUND);
  // east of the village the wilderness heightfield is the ground (world2.ts)
  box('land_far_bank', [50, -0.5, -55], [150, 0.5, 28], 'ground', GROUND);
  box('river_bed', [50, RIVER.bed - 0.5, -6], [150, 0.5, 24], 'ground', BED);
  fixtures.push({ kind: 'water', id: 'river', center: [50, (RIVER.surface + RIVER.bed) / 2, -6], half: [150, (RIVER.surface - RIVER.bed) / 2, 24] });
  // wading shelf at the ferry landing: a gentle slope from the bank into the river
  {
    const x0 = 78,
      x1 = 88,
      ze = Math.max(riverEdgeZ(x0), riverEdgeZ(x1));
    const zt = ze,
      zb = ze - 7;
    fixtures.push({
      kind: 'hull',
      id: 'wading_shelf',
      tag: 'ramp',
      points: [
        [x0, 0, zt], [x1, 0, zt], [x0, -0.02, zt + 0.5], [x1, -0.02, zt + 0.5],
        [x0, -1.7, zb], [x1, -1.7, zb], [x0, -2.0, zt], [x1, -2.0, zt], [x0, -2.0, zb], [x1, -2.0, zb],
      ] as Vec3[],
      color: GROUND,
    });
  }

  // ── buildings ──
  const B = Object.fromEntries(plan.buildings.map((b) => [b.id, building(b)]));

  // Roof edges and parapets. Shop ↔ workshop share an aligned edge across a 1 m gap: plank bridge at z 55.
  const shop = B.shop,
    ws = B.workshop;
  const STAIR_X0 = 46.0,
    STAIR_X1 = 47.1; // 1.1 m landing, east of the shop door (door 43.97–45.03)
  parapet('shop_par_n', [shop.x, shop.z + 0.15], [shop.x1, shop.z + 0.15], shop.H, PARAPET);
  parapet('shop_par_s', [shop.x, shop.z1 - 0.15], [shop.x1, shop.z1 - 0.15], shop.H, PARAPET, [[STAIR_X0, STAIR_X1]]);
  parapet('shop_par_w', [shop.x + 0.15, shop.z], [shop.x + 0.15, shop.z1], shop.H, PARAPET);
  parapet('shop_par_e', [shop.x1 - 0.15, shop.z], [shop.x1 - 0.15, shop.z1], shop.H, PARAPET, [[54.4, 55.6]]);
  parapet('ws_par_n', [ws.x, ws.z + 0.15], [ws.x1, ws.z + 0.15], ws.H, PARAPET);
  parapet('ws_par_s', [ws.x, ws.z1 - 0.15], [ws.x1, ws.z1 - 0.15], ws.H, PARAPET);
  parapet('ws_par_w', [ws.x + 0.15, ws.z], [ws.x + 0.15, ws.z1], ws.H, PARAPET, [[54.4, 55.6]]);
  parapet('ws_par_e', [ws.x1 - 0.15, ws.z], [ws.x1 - 0.15, ws.z1], ws.H, PARAPET, [[56.0, 57.2]]);
  // plank bridge, 0.8 m wide, rising 0.1 m from shop (3.0) to workshop (3.1)
  box('roof_bridge', [(shop.x1 + ws.x) / 2, (shop.H + ws.H) / 2 + 0.03, 55], [0.75, 0.04, 0.4], 'roof', TIMBER);
  // exterior stair from the lane up the shop's south side to the roof (12 risers × 0.25, treads 0.28)
  for (let i = 0; i < 12; i++) {
    const top = 0.25 * (i + 1);
    const zc = shop.z1 + 3.36 - 0.28 * i - 0.14;
    box(`shop_stair_${i}`, [(STAIR_X0 + STAIR_X1) / 2, top / 2, zc], [(STAIR_X1 - STAIR_X0) / 2, top / 2, 0.14], 'step', MUD_DARK);
  }
  box('shop_stair_wall', [STAIR_X1 + 0.15, 0.85, shop.z1 + 1.7], [0.15, 0.85, 1.7], 'wall', MUD); // low side wall
  // east descent: ladder on the workshop's east wall at z 56.6, down to the lane by (67,59)
  {
    const lx = ws.x1 + 0.06,
      lz = 56.6;
    box('ws_ladder', [lx, ws.H / 2, lz], [0.06, ws.H / 2, 0.3], 'ladder', TIMBER);
    ladders.push({ id: 'ws_ladder', bottom: [lx + 0.06, 0, lz], top: [lx + 0.06, ws.H, lz], rungSpacing: 0.3, faceNormal: [1, 0, 0], owner: 'ws_ladder' });
  }
  // other roofs: guesthouse parapet 1.0 m (interrupts any shortcut), stable and ferry house plain parapets
  for (const [id, h] of [['inn', 1.0], ['stable', PARAPET], ['house', PARAPET]] as const) {
    const b = B[id];
    parapet(`${id}_par_n`, [b.x, b.z + 0.15], [b.x1, b.z + 0.15], b.H, h);
    parapet(`${id}_par_s`, [b.x, b.z1 - 0.15], [b.x1, b.z1 - 0.15], b.H, h);
    parapet(`${id}_par_w`, [b.x + 0.15, b.z], [b.x + 0.15, b.z1], b.H, h);
    parapet(`${id}_par_e`, [b.x1 - 0.15, b.z], [b.x1 - 0.15, b.z1], b.H, h);
  }

  // ── interiors (reasons to visit; walkways kept ≥ 1.2 m) ──
  {
    const s = B.stable; // two stalls off a 2.4 m aisle, trough, halter peg, tack alcove
    for (const px of [19.2, 23.4]) box(`stable_stall_${px}`, [px, 0.65, s.z + 0.36 + 1.6], [0.06, 0.65, 1.6], 'blocker', TIMBER);
    box('stable_trough', [17.2, 0.3, s.z + 0.8], [1.2, 0.3, 0.3], 'blocker', MUD_DARK);
    box('stable_trough2', [21.3, 0.3, s.z + 0.8], [1.2, 0.3, 0.3], 'blocker', MUD_DARK);
    box('stable_tack_wall', [26.4, 1.1, s.z + 3.4], [0.08, 1.1, 1.4], 'wall', MUD); // tack alcove at the east end
    box('stable_tack_roof', [27.6, 2.2, s.z + 3.4], [1.3, 0.06, 1.4], 'roof', TIMBER); // low roof over the alcove
    decor.push({ kind: 'bundle', at: [17.0, 0, s.z + 2.5] }, { kind: 'bundle', at: [21.5, 0, s.z + 2.8] });
  }
  {
    const s = B.shop; // front counter facing the street, stock jars, private shelf behind a screen
    box('shop_counter', [42.5, 0.5, s.z1 - 2.6], [2.6, 0.5, 0.35], 'blocker', MUD_DARK);
    box('shop_shelf_n', [43.0, 0.9, s.z + 0.6], [4.0, 0.9, 0.22], 'blocker', TIMBER);
    box('shop_screen', [48.2, 0.95, s.z + 2.8], [0.05, 0.95, 1.6], 'blocker', REED);
    box('shop_private_shelf', [49.8, 0.8, s.z + 1.5], [0.6, 0.8, 0.22], 'blocker', TIMBER);
    for (const jx of [40.5, 41.6, 42.7, 43.8]) decor.push({ kind: 'jar', at: [jx, 1.8, s.z + 0.6] });
    decor.push({ kind: 'pot', at: [41.0, 1.0, s.z1 - 2.6] }, { kind: 'bowl', at: [43.6, 1.0, s.z1 - 2.6] });
  }
  {
    const s = B.workshop; // lit work bay with frames, reed bundles, water pot; shelf for finished rolls
    box('ws_frame_a', [55.5, 0.18, s.z + 4.5], [1.0, 0.18, 1.4], 'blocker', TIMBER);
    box('ws_frame_b', [60.5, 0.18, s.z + 4.5], [1.0, 0.18, 1.4], 'blocker', TIMBER);
    box('ws_roll_shelf', [63.8, 0.7, s.z + 2.0], [0.5, 0.7, 1.4], 'blocker', TIMBER);
    decor.push(
      { kind: 'mat', at: [55.5, 0.37, s.z + 4.5], size: [1.8, 0.02, 2.6] },
      { kind: 'mat', at: [60.5, 0.37, s.z + 4.5], size: [1.8, 0.02, 2.6] },
      { kind: 'bundle', at: [53.2, 0, s.z + 1.2] },
      { kind: 'bundle', at: [53.2, 0, s.z + 2.2] },
      { kind: 'pot', at: [58.0, 0, s.z + 1.0] },
    );
  }
  {
    const s = B.house; // offset entry, reception mat, private back room, parcel shelf
    box('house_partition_w', [(s.x + 75.0) / 2, 1.4, 37.0], [(75.0 - s.x) / 2 - 0.36, 1.4, 0.15], 'wall', MUD);
    box('house_partition_e', [(76.05 + s.x1) / 2, 1.4, 37.0], [(s.x1 - 76.05) / 2 - 0.36, 1.4, 0.15], 'wall', MUD);
    box('house_parcel_shelf', [82.9, 1.1, 40.0], [0.25, 0.08, 1.4], 'blocker', TIMBER);
    decor.push({ kind: 'mat', at: [77.5, 0.01, 40.2], size: [2.4, 0.02, 1.6] }, { kind: 'mat', at: [74.0, 0.01, 34.0], size: [2.0, 0.02, 2.8] });
  }
  {
    const s = B.inn; // shared shaded sitting room, bedding recess, keeper's supply niche
    box('inn_bench_w', [s.x + 1.1, 0.22, s.z + 6], [0.6, 0.22, 4.0], 'blocker', MUD_DARK);
    box('inn_recess_wall', [s.x1 - 3.6, 1.1, s.z + 3.0], [0.12, 1.1, 2.4], 'wall', MUD);
    box('inn_bed_platform', [s.x1 - 2.0, 0.25, s.z + 2.6], [1.4, 0.25, 2.0], 'blocker', MUD_DARK);
    box('inn_niche_shelf', [s.x + 8.5, 0.9, s.z + 0.6], [1.2, 0.9, 0.22], 'blocker', TIMBER);
    decor.push({ kind: 'mat', at: [s.x + 5.0, 0.01, s.z + 7], size: [3.5, 0.02, 3.0] }, { kind: 'bowl', at: [s.x + 8.2, 1.82, s.z + 0.6] }, { kind: 'pot', at: [s.x + 9.0, 1.8, s.z + 0.6] });
  }

  // ── landmarks and props ──
  const L = plan.landmarks_xz;
  box('jar_stand', [L.water_jar[0], 0.42, L.water_jar[1]], [0.3, 0.42, 0.3], 'blocker', MUD_DARK); // waist-high stand
  decor.push({ kind: 'jar', at: [L.water_jar[0], 0.84, L.water_jar[1]] });
  box('forked_tree_trunk', [L.forked_tree[0], 1.4, L.forked_tree[1]], [0.3, 1.4, 0.3], 'blocker', TIMBER);
  decor.push({ kind: 'tree', at: [L.forked_tree[0], 0, L.forked_tree[1]] });
  decor.push({ kind: 'raft', at: [L.ferry[0], RIVER.surface + 0.05, L.ferry[1]] });
  // hitching post at the stable front, 1.1 m north of the plan point so the lane line stays clear
  box('horse_tie_post', [L.horse_tie[0], 0.6, L.horse_tie[1] - 1.1], [0.08, 0.6, 0.08], 'blocker', TIMBER);
  // awnings over the shop counter street side and the workshop door (visual)
  decor.push({ kind: 'awning', at: [41.0, 2.5, 58.4], size: [3.6, 0.04, 2.2], color: 0x8a2f2a });
  decor.push({ kind: 'awning', at: [61.5, 2.5, 59.4], size: [3.0, 0.04, 2.0], color: 0x6f5a3a });

  // palms along the bank (trunks collide), reed beds at the river edge (visual)
  for (const [px, pz] of [[6, 20], [14, 26], [26, 14], [44, 16], [58, 18], [66, 22], [90, 26], [94, 40], [8, 40], [4, 58], [92, 60], [32, 76], [70, 74]] as const) {
    box(`palm_${px}_${pz}`, [px, 2.5, pz], [0.18, 2.5, 0.18], 'blocker', TIMBER);
    decor.push({ kind: 'palm', at: [px, 0, pz], rotY: (px * 37 + pz * 11) % 6.28 });
  }
  for (let x = 1; x < 100; x += 2.5) {
    if (x > 76 && x < 90) continue; // open bank at the ferry landing
    decor.push({ kind: 'reeds', at: [x, 0, riverEdgeZ(x) + 0.6], rotY: x });
  }

  // ── edges: visible fences on land (south, west, east), the river to the north ──
  const FENCE = 0x8a6a48;
  box('fence_s', [50, 0.55, 79.6], [50, 0.55, 0.08], 'wall', FENCE);
  box('fence_w', [0.4, 0.55, 46], [0.08, 0.55, 34], 'wall', FENCE);
  // east fence with the gate gap (world2 adds the posts and the barred leaf)
  box('fence_e_n', [99.6, 0.55, (12 + GATE.z0 - 0.3) / 2], [0.08, 0.55, (GATE.z0 - 0.3 - 12) / 2], 'wall', FENCE);
  box('fence_e_s', [99.6, 0.55, (GATE.z1 + 0.3 + 80) / 2], [0.08, 0.55, (80 - GATE.z1 - 0.3) / 2], 'wall', FENCE);
  for (const [id, c, h] of [
    ['boundary_s', [50, 4, 81], [52, 4, 0.5]],
    ['boundary_w', [-1, 4, 46], [0.5, 4, 35]], // land only: the river stays open
    // the east boundary is open only at the gate; the river and the wilderness have their own edges
    ['boundary_e_n', [101, 4, (11 + GATE.z0 - 0.3) / 2], [0.5, 4, (GATE.z0 - 0.3 - 11) / 2]],
    ['boundary_e_s', [101, 4, (GATE.z1 + 0.3 + 81) / 2], [0.5, 4, (81 - GATE.z1 - 0.3) / 2]],
    ['boundary_river_w', [-100, 4, 40], [0.5, 4, 80]],
    ['boundary_far_s', [0, 4, 119], [100, 4, 0.5]],
    ['boundary_far_bank', [50, 4, -32], [150, 4, 0.5]],
  ] as [string, Vec3, Vec3][])
    box(id, c, h, 'boundary');

  // boats: mashoof (bitumen-coated reed-and-plank canoe, the everyday craft of the Tigris–Euphrates marshes)
  // and a quffa (round coracle of woven reed sealed with bitumen, used on these rivers since antiquity)
  boats.length = 0;
  const moor = (id: string, kind: 'mashoof' | 'quffa', owner: string, x: number, off: number, yaw: number) =>
    boats.push({ id, kind, owner, pos: [x, riverEdgeZ(x) - off], yaw });
  moor('mashoof_fadil', 'mashoof', 'Fadil the reed cutter', 30, 1.6, Math.PI / 2 + 0.08);
  moor('mashoof_umm_salim', 'mashoof', 'Umm Salim', 58, 1.5, -Math.PI / 2 - 0.1);
  moor('mashoof_ferry', 'mashoof', 'the ferryman', 74, 1.7, Math.PI / 2 - 0.15);
  moor('quffa_bread', 'quffa', 'the baker', 14, 1.6, 0);

  // beyond the gate: wilderness, two routes, Thamila (phases 5–6)
  buildWilderness(building as never, (b) => (plan.buildings as unknown[]).push(b), decor as never);

  // first spawn near (16,72), facing the stable
  SPAWN.pos = [16, 0, 72];
  SPAWN.yaw = Math.PI; // facing −z (north)
}

if (MAP === 'reedbank') buildReedbank();
