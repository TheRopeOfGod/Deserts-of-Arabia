// Beyond the village gate (phases 5–6): wilderness terrain, two routes to the upland settlement of Thamila,
// and Thamila itself. One height function drives both the Rapier heightfield and the visible terrain.
//  • Dry ridge shortcut (≈330 m): straight east over a rocky spine with a 2.2 m rock band at the crest —
//    climb or jump-catch it on foot; a horse cannot. Exposed, no water, a tollman by day.
//  • Farm road (≈480 m): loops south around the ridge through date palms (shade), past a well, across a
//    shallow flood wadi. Horse-friendly.
import { boats, box, fixtures, labels, type Vec3 } from './course';

export const WILD = { x0: 100, x1: 600, z0: -36, z1: 146, step: 2 };
export const THAMILA = { x0: 462, x1: 560, z0: 26, z1: 96 };
export const GATE = { x: 99.6, z0: 50, z1: 56 };
export const WELL = { x: 300, z: 112 };
export const TOLL = { x: 286, z: 54 };
export const ROCK_BAND_X = 292;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// deterministic value noise
function hash(i: number, j: number) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z);
  const fx = x - i,
    fz = z - j;
  const u = fx * fx * (3 - 2 * fx),
    v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j),
    b = hash(i + 1, j),
    c = hash(i, j + 1),
    d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x: number, z: number) => noise(x * 0.05, z * 0.05) * 0.6 + noise(x * 0.13, z * 0.13) * 0.28 + noise(x * 0.31, z * 0.31) * 0.12;

/** Ground height in the wilderness (x ≥ 100). 0 at the village edge. */
export function wildHeight(x: number, z: number): number {
  const fade = smooth(103, 116, x); // flat land right outside the gate
  // river continues east to x≈210 then turns north behind bluffs
  const riverMask = (1 - smooth(196, 214, x)) * smooth(15, 9, z);
  const river = -2.0 * riverMask;
  // bluffs north of the old riverbed and north of the ridge
  const bluffs = smooth(206, 236, x) * smooth(6, -14, z) * 7 + smooth(-6, -30, z) * 9;
  // the ridge: rises from x≈170, crest 13 m at x≈292, falls to the Thamila hollow by x≈440; narrow in z
  const along = smooth(165, 290, x) * (1 - smooth(300, 440, x));
  const across = Math.exp(-((z - 52) ** 2) / (2 * 26 * 26));
  const ridge = 13.5 * along * across;
  const rough = (fbm(x, z) - 0.5) * 3.2 * along * across + (fbm(x * 1.7 + 40, z * 1.7) - 0.5) * 0.6;
  // the shortcut path is a shallow trough along z≈54 (easier walking line)
  const path = -0.9 * Math.exp(-((z - 54) ** 2) / 8) * along;
  // farm road: kept level along z≈112 with a wadi crossing at x≈248
  const farm = smooth(80, 100, z) * (1 - smooth(122, 132, z));
  const wadi = -1.1 * Math.exp(-((x - 248) ** 2) / 30) * smooth(70, 90, z) * (1 - smooth(136, 146, z));
  // south rim hills enclose the farm road
  const south = smooth(128, 146, z) * 6;
  // the Thamila hollow is level; hills ring it to the east
  const hollow = smooth(THAMILA.x0 - 18, THAMILA.x0, x) * (1 - smooth(THAMILA.x1, THAMILA.x1 + 20, x)) * smooth(THAMILA.z0 - 16, THAMILA.z0, z) * (1 - smooth(THAMILA.z1, THAMILA.z1 + 16, z));
  const eastHills = smooth(560, 595, x) * 10;
  let h = (ridge * (1 - farm * 0.85) + rough * (1 - farm) + path + bluffs + south + eastHills) * (1 - hollow) + river + wadi;
  h *= fade;
  return h;
}

export const UPLAND_BUILDINGS = [
  { id: 'u_resthouse', label: 'Rest house', x: 474, z: 36, width: 15, depth: 10, roof_y: 3.0, door_x: 481.5, door_z: 46 },
  { id: 'u_bakery', label: 'Bakery', x: 496, z: 62, width: 11, depth: 8, roof_y: 3.0, door_x: 501.5, door_z: 70 },
  { id: 'u_trader', label: "Bishr's storehouse", x: 516, z: 36, width: 13, depth: 9, roof_y: 3.1, door_x: 522.5, door_z: 45 },
  { id: 'u_healer', label: "Yamna's house", x: 534, z: 62, width: 11, depth: 8, roof_y: 3.0, door_x: 539.5, door_z: 70 },
];

type BuildingFn = (b: (typeof UPLAND_BUILDINGS)[number]) => unknown;

/** Called from the Reedbank builder after the village exists. */
export function buildWilderness(building: BuildingFn, pushBuilding: (b: (typeof UPLAND_BUILDINGS)[number]) => void, courseDecor: { kind: string; at: Vec3; rotY?: number }[]) {
  // heightfield (rows along z, columns along x, column-major)
  const { x0, x1, z0, z1, step } = WILD;
  const nx = Math.round((x1 - x0) / step),
    nz = Math.round((z1 - z0) / step);
  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) H[ix * (nz + 1) + iz] = wildHeight(x0 + ix * step, z0 + iz * step);
  fixtures.push({ kind: 'heightfield', id: 'wild_ground', center: [(x0 + x1) / 2, 0, (z0 + z1) / 2], nx, nz, step, heights: H });
  // the village gate: posts and a barred leaf in the east fence (opened once the first delivery is done)
  const FENCE = 0x8a6a48,
    TIMBER = 0x7a5a3c;
  box('gate_post_n', [GATE.x, 1.1, GATE.z0 - 0.15], [0.15, 1.1, 0.15], 'wall', TIMBER);
  box('gate_post_s', [GATE.x, 1.1, GATE.z1 + 0.15], [0.15, 1.1, 0.15], 'wall', TIMBER);
  box('gate_leaf', [GATE.x, 0.75, (GATE.z0 + GATE.z1) / 2], [0.07, 0.75, (GATE.z1 - GATE.z0) / 2], 'wall', FENCE);
  labels.push({ text: 'East gate', sub: 'the road to Thamila', at: [GATE.x + 1.2, 2.6, (GATE.z0 + GATE.z1) / 2] });
  // the rock band at the ridge crest (foot route only): 2.2 m step across the shortcut, a gap-free wall
  // it runs across the whole ridge, so the only ways east are climbing it or going round by the farm road
  for (let i = 0; i < 21; i++) {
    const zc = 18 + i * 4;
    const hgt = wildHeight(ROCK_BAND_X, zc);
    box(`ridge_band_${i}`, [ROCK_BAND_X, hgt + 1.1 - 0.4, zc], [1.2, 1.5, 2.1], 'rock', 0x9a7f62);
  }
  labels.push({ text: 'Dry ridge', sub: 'shortcut · on foot only past the rock band', at: [200, wildHeight(200, 54) + 3, 54] });
  labels.push({ text: 'Farm road', sub: 'longer · shade · well · fit for a horse', at: [180, wildHeight(180, 110) + 3, 110] });
  // well on the farm road (public water)
  box('well_ring', [WELL.x, wildHeight(WELL.x, WELL.z) + 0.4, WELL.z], [0.8, 0.4, 0.8], 'blocker', 0xb8a17c);
  // Thamila
  for (const b of UPLAND_BUILDINGS) {
    building(b);
    pushBuilding(b);
  }
  box('thamila_well', [510, 0.4, 54], [0.8, 0.4, 0.8], 'blocker', 0xb8a17c);
  labels.push({ text: 'Thamila', sub: 'upland village', at: [505, 5.5, 52] });
  // palms along the farm road (shade) and around Thamila
  for (let x = 130; x < 460; x += 9) {
    for (const side of [-1, 1]) {
      const z = 112 + side * (6 + ((x * 7) % 5));
      courseDecor.push({ kind: 'palm', at: [x + ((x * 13) % 4), wildHeight(x, z), z], rotY: (x * 0.37 + side) % 6.28 });
    }
  }
  for (const [px, pz] of [[470, 52], [492, 54], [528, 54], [552, 50], [488, 82], [520, 84], [548, 84]])
    courseDecor.push({ kind: 'palm', at: [px, 0, pz], rotY: px * 0.1 });
  // wilderness edges: bluffs, south rim, east hills, plus invisible limits far out
  for (const [id, c, h] of [
    ['wild_bound_n', [350, 8, -34], [260, 8, 0.5]],
    ['wild_bound_s', [350, 8, 144], [260, 8, 0.5]],
    ['wild_bound_e', [598, 8, 55], [0.5, 8, 95]],
  ] as [string, Vec3, Vec3][])
    box(id, c, h, 'boundary');
  void boats;
}

export const UPLAND_SHAPE = { THAMILA, GATE, WELL, TOLL };
