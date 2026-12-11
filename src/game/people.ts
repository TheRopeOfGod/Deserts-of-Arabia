// Reedbank people: personal spots for each schedule anchor, outfits, private zones and shops.
// Roster, schedules, greetings, directions and rumours come from production/09_Dialogues/Reedbank_People.json.
import roster from '../../production/09_Dialogues/Reedbank_People.json';
import { parseHM, type Shop } from './state';
import { UPLAND_DOORS, UPLAND_HOUSEHOLD, UPLAND_OUTFITS, UPLAND_PEOPLE, UPLAND_REST, UPLAND_SPOTS, UPLAND_WATER, UPLAND_ZONES } from './world2';

export interface PersonDef {
  id: string;
  name: string;
  role: string;
  schedule: { start: string; anchor: string; activity: string }[];
  greeting: string;
  directions: string;
  rumour: string;
}
export const PEOPLE: (PersonDef & { hub?: string })[] = [...(roster as PersonDef[]), ...UPLAND_PEOPLE];
export const person = (id: string) => PEOPLE.find((p) => p.id === id)!;

/** A spot: x, z, facing yaw (0 = +z south, π/2 = +x east), the clip to play there and its building. */
export interface Spot {
  x: number;
  z: number;
  yaw: number;
  clip: string;
  building?: string;
}
const S = (x: number, z: number, yaw: number, clip: string, building?: string): Spot => ({ x, z, yaw, clip, building });
const N = Math.PI,
  E = Math.PI / 2,
  W = -Math.PI / 2;

/** Each person's spot per (anchor, activity). 'work or patrol' · 'evening chores' · 'rest'. */
export const SPOTS: Record<string, Record<string, Spot>> = {
  mira: { work: S(53.9, 52.4, E, 'Fixing_Kneeling', 'workshop'), evening: S(31.0, 30.0, W, 'Sitting_Talking_Loop', 'inn'), rest: S(33.0, 33.4, N, 'Sitting_Idle_Loop', 'inn') },
  hala: { work: S(79.6, 40.6, W, 'Sitting_Idle_Loop', 'house'), evening: S(80.6, 39.0, W, 'Interact', 'house'), rest: S(73.6, 34.0, E, 'Sitting_Idle_Loop', 'house') },
  sahl: { work: S(21.3, 64.0, N, 'Farm_Watering', 'stable'), evening: S(25.0, 66.4, W, 'Fixing_Kneeling', 'stable'), rest: S(17.0, 66.8, E, 'Sitting_Idle_Loop', 'stable') },
  warda: { work: S(42.5, 53.2, 0, 'Idle_Loop', 'shop'), evening: S(81.0, 35.4, W, 'Sitting_Talking_Loop', 'house'), rest: S(82.0, 33.0, W, 'Sitting_Idle_Loop', 'house') },
  nadim: { work: S(37.5, 27.4, N, 'Interact', 'inn'), evening: S(35.0, 30.6, W, 'Idle_Talking_Loop', 'inn'), rest: S(40.6, 33.4, N, 'Sitting_Idle_Loop', 'inn') },
  rana: { work: S(23.5, 13.6, N, 'Farm_Harvest'), evening: S(31.0, 32.6, W, 'Sitting_Talking_Loop', 'inn'), rest: S(35.4, 34.6, N, 'Sitting_Idle_Loop', 'inn') },
  munir: { work: S(80.6, 13.8, N, 'Push_Loop'), evening: S(74.0, 40.4, E, 'Idle_Talking_Loop', 'house'), rest: S(72.6, 32.6, E, 'Sitting_Idle_Loop', 'house') },
  salma: { work: S(39.2, 59.4, 0, 'Fixing_Kneeling'), evening: S(31.0, 27.4, W, 'Sitting_Talking_Loop', 'inn'), rest: S(31.6, 34.8, N, 'Sitting_Idle_Loop', 'inn') },
  idris: { work: S(65.8, 60.8, W, 'Idle_FoldArms_Loop'), evening: S(26.6, 67.0, W, 'Idle_FoldArms_Loop', 'stable'), rest: S(27.4, 68.6, N, 'Sitting_Idle_Loop', 'stable') },
  nura: { work: S(50.0, 63.6, 0, 'Idle_Loop'), evening: S(39.0, 30.4, N, 'Sitting_Talking_Loop', 'inn'), rest: S(39.4, 34.4, N, 'Sitting_Idle_Loop', 'inn') },
  ...UPLAND_SPOTS,
};
/** Nura walks the lane between these while "patrolling". */
export const PATROLS: Record<string, [number, number][]> = {
  nura: [
    [50.0, 63.6],
    [34.5, 65.0],
    [30.0, 71.5],
    [48.0, 62.4],
  ],
};

export const activityKey = (a: string) => (a.startsWith('work') ? 'work' : a.startsWith('evening') ? 'evening' : 'rest');

/** Which schedule entry is active at minute-of-day m. */
export function scheduleAt(p: PersonDef, m: number) {
  let cur = p.schedule[p.schedule.length - 1];
  for (const e of p.schedule) if (m >= parseHM(e.start)) cur = e;
  return cur;
}

/** Household (for trust and witnesses) per person. */
export const HOUSEHOLD: Record<string, string> = {
  mira: 'workshop',
  hala: 'ferry',
  munir: 'ferry',
  warda: 'shop',
  salma: 'shop',
  sahl: 'stable',
  idris: 'watch',
  nadim: 'inn',
  rana: 'inn',
  nura: 'travellers',
  ...UPLAND_HOUSEHOLD,
};

export interface Outfit {
  body: 'male' | 'female';
  wear: string[];
  colors: Record<string, number>;
  skin: number;
}
// Natural-dye palette: undyed linen, madder, indigo, weld/ochre, walnut brown, soot black.
export const OUTFITS: Record<string, Outfit> = {
  mira: { body: 'female', wear: ['tunic', 'robe_long', 'scarf', 'sash'], colors: { cloth_tunic: 0x8a4b3a, cloth_robe: 0x8a4b3a, cloth_head: 0xd9ccb0, cloth_sash: 0x4a5a3a }, skin: 0xb07a55 },
  hala: { body: 'female', wear: ['tunic', 'robe_long', 'scarf', 'mantle'], colors: { cloth_tunic: 0x2f3b55, cloth_robe: 0x2f3b55, cloth_head: 0x24211f, cloth_mantle: 0xa8843f }, skin: 0xa8734f },
  sahl: { body: 'male', wear: ['tunic', 'robe_knee', 'trousers', 'skullcap', 'sash', 'beard'], colors: { cloth_tunic: 0xb59c74, cloth_robe: 0x6e5a40, cloth_trousers: 0x5c5245, cloth_head: 0xe3dccb, cloth_sash: 0x3a2f25 }, skin: 0x9c6a45 },
  warda: { body: 'female', wear: ['tunic', 'robe_long', 'scarf', 'mantle'], colors: { cloth_tunic: 0x5a5a2e, cloth_robe: 0x5a5a2e, cloth_head: 0x1e1b19, cloth_mantle: 0x2a2622 }, skin: 0xb68360 },
  nadim: { body: 'male', wear: ['tunic', 'robe_long', 'turban', 'sash', 'beard'], colors: { cloth_tunic: 0xe6dfcf, cloth_robe: 0x8d8778, cloth_head: 0xefe9dc, cloth_sash: 0x7a3b2a }, skin: 0xa06d48 },
  rana: { body: 'female', wear: ['tunic', 'robe_knee', 'trousers', 'scarf', 'sash'], colors: { cloth_tunic: 0x5d7488, cloth_robe: 0x5d7488, cloth_trousers: 0x3f4a52, cloth_head: 0xb9a985, cloth_sash: 0x6b4f2f }, skin: 0x95633f },
  munir: { body: 'male', wear: ['tunic', 'robe_knee', 'trousers', 'turban', 'sash', 'beard'], colors: { cloth_tunic: 0xcfc2a5, cloth_robe: 0x9b8f75, cloth_trousers: 0x6d6555, cloth_head: 0x2f3a52, cloth_sash: 0x2f3a52 }, skin: 0x8a5a38 },
  salma: { body: 'female', wear: ['tunic', 'robe_long', 'scarf', 'sash'], colors: { cloth_tunic: 0xa9783f, cloth_robe: 0xa9783f, cloth_head: 0x5a4330, cloth_sash: 0x7d5b3a }, skin: 0xa77450 },
  idris: { body: 'male', wear: ['tunic', 'robe_long', 'mantle', 'turban', 'sash', 'beard'], colors: { cloth_tunic: 0xbfb39a, cloth_robe: 0x4f4a42, cloth_mantle: 0x2b2a27, cloth_head: 0xd8cfb9, cloth_sash: 0x6e2f24 }, skin: 0x93613d },
  nura: { body: 'female', wear: ['tunic', 'robe_knee', 'trousers', 'scarf', 'mantle', 'sash'], colors: { cloth_tunic: 0x7a6a52, cloth_robe: 0x7a6a52, cloth_trousers: 0x4a4238, cloth_head: 0xc9bb98, cloth_mantle: 0x52603f, cloth_sash: 0x3b3128 }, skin: 0xb38059 },
  ...UPLAND_OUTFITS,
};

/** Private zones: entering one while its owner can see you is trespass (they warn you). */
export interface Zone {
  id: string;
  label: string;
  household: string;
  owners: string[];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** allowed when this game flag is set (e.g. bed paid for the night at the guesthouse) */
  allowFlag?: string;
}
export const ZONES: Zone[] = [
  { id: 'shop_private', label: "Warda's private shelf", household: 'shop', owners: ['warda', 'salma'], x0: 48.3, x1: 51, z0: 48.3, z1: 52.2 },
  { id: 'shop_counter', label: 'behind the shop counter', household: 'shop', owners: ['warda', 'salma'], x0: 39.5, x1: 46, z0: 52.6, z1: 54.0 },
  { id: 'house_back', label: "the ferry house's back room", household: 'ferry', owners: ['hala', 'munir'], x0: 71.3, x1: 83.7, z0: 31.3, z1: 36.8 },
  { id: 'ws_rolls', label: 'the finished rolls', household: 'workshop', owners: ['mira'], x0: 62.4, x1: 64.7, z0: 48.4, z1: 52.6 },
  { id: 'inn_recess', label: 'the guest bedding', household: 'inn', owners: ['nadim'], x0: 42.3, x1: 45.6, z0: 25.4, z1: 30.0, allowFlag: 'bedPaid' },
  { id: 'stable_tack', label: 'the tack alcove', household: 'stable', owners: ['sahl'], x0: 26.5, x1: 28.8, z0: 62.0, z1: 64.8 },
  ...UPLAND_ZONES,
];

/** Buildings barred after hours (22:00–06:00); residents come to the door when you knock. */
export const BUILDING_DOORS: Record<string, string> = {
  door_stable: 'stable',
  door_shop: 'shop',
  door_workshop: 'workshop',
  door_house: 'house',
  door_inn: 'inn',
  ...UPLAND_DOORS,
};
export const NIGHT = { from: parseHM('22:00'), to: parseHM('06:00') };
export const isNight = (m: number) => m >= NIGHT.from || m < NIGHT.to;

export const SHOPS: Record<string, Shop> = {
  warda: { merchant: 'warda', household: 'shop', open: [parseHM('06:00'), parseHM('18:00')], sells: ['dates', 'bread', 'waterskin'], buys: ['reed_bundle', 'dates', 'bowl'] },
  nadim: { merchant: 'nadim', household: 'inn', open: [parseHM('06:00'), parseHM('22:00')], sells: ['bed', 'bread'], buys: ['dates'] },
  salma: { merchant: 'salma', household: 'shop', open: [parseHM('06:00'), parseHM('18:00')], sells: ['bowl', 'jar_small'], buys: ['reed_bundle'] },
  u_baker: { merchant: 'u_baker', household: 'upland', open: [parseHM('05:30'), parseHM('19:00')], sells: ['bread', 'dates'], buys: ['dates', 'bowl'] },
  u_trader: { merchant: 'u_trader', household: 'upland', open: [parseHM('06:00'), parseHM('20:00')], sells: ['fuel', 'fodder', 'mat', 'waterskin'], buys: ['reed_bundle', 'bowl', 'jar_small'] },
  u_innkeeper: { merchant: 'u_innkeeper', household: 'upland', open: [parseHM('06:00'), parseHM('22:00')], sells: ['bed', 'bread'], buys: [] },
};

/** Public water sources (free refill) and permitted rest mats. */
export const WATER_POINTS: { id: string; x: number; z: number; label: string }[] = [
  { id: 'jar', x: 46, z: 62, label: 'the public water jar' },
  { id: 'trough', x: 17.2, z: 60.8, label: 'the stable trough' },
  ...UPLAND_WATER,
];
export const REST_MATS: { id: string; x: number; z: number; label: string; needsFlag?: string; owner?: string }[] = [
  { id: 'inn_bed', x: 44.0, z: 27.6, label: 'the guest bedding', needsFlag: 'bedPaid', owner: 'nadim' },
  { id: 'inn_mat', x: 34.0, z: 32.0, label: 'the shared sitting mat (rest an hour)' },
  ...UPLAND_REST,
];

/** Landmarks revealed on the map when visited. */
export const LANDMARKS: { id: string; x: number; z: number; label: string; r: number }[] = [
  { id: 'stable', x: 22, z: 66, label: 'Stable', r: 8 },
  { id: 'shop', x: 44.5, z: 55, label: 'Date shop', r: 7 },
  { id: 'workshop', x: 58.5, z: 54, label: 'Mat workshop', r: 7 },
  { id: 'house', x: 77.5, z: 39, label: 'Ferry house', r: 8 },
  { id: 'inn', x: 37.5, z: 31, label: 'Guesthouse', r: 9 },
  { id: 'jar', x: 46, z: 62, label: 'Water jar', r: 4 },
  { id: 'forked_tree', x: 76, z: 19, label: 'Forked tree', r: 6 },
  { id: 'ferry', x: 82, z: 9, label: 'Ferry landing', r: 8 },
  { id: 'bank', x: 21, z: 15, label: 'Reed bank', r: 10 },
];
