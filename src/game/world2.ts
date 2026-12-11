// Thamila and the road (phase 5–6 content). Fictional, ordinary people; no sacred or historical figures.
import type { Outfit, PersonDef, Spot, Zone } from './people';

const N = Math.PI,
  E = Math.PI / 2,
  W = -Math.PI / 2;
const S = (x: number, z: number, yaw: number, clip: string, building?: string): Spot => ({ x, z, yaw, clip, building });
const sched = (work: string, evening: string, rest: string, a = '06:00', b = '18:00', c = '22:00') => [
  { start: a, anchor: work, activity: 'work or patrol' },
  { start: b, anchor: evening, activity: 'evening chores' },
  { start: c, anchor: rest, activity: 'rest' },
];

export const UPLAND_PEOPLE: (PersonDef & { hub: string })[] = [
  { id: 'u_innkeeper', hub: 'upland', name: 'Hind', role: 'keeps the rest house', schedule: sched('u_resthouse', 'u_resthouse', 'u_resthouse'), greeting: 'Dust on your hems. You came over the ridge, then.', directions: 'The well is in the middle; the bakery smoke tells you the rest.', rumour: 'Bishr has been writing letters to the river people again.' },
  { id: 'u_baker', hub: 'upland', name: 'Bakr', role: 'baker', schedule: sched('u_bakery', 'u_bakery', 'u_bakery', '05:30', '17:00', '21:00'), greeting: 'Early bread is the best bread. Late bread is still bread.', directions: 'Yamna lives past my oven, the house with the drying herbs.', rumour: 'The tollman on the ridge takes more on market days.' },
  { id: 'u_trader', hub: 'upland', name: 'Bishr', role: 'trader in cloth and fuel', schedule: sched('u_trader', 'u_resthouse', 'u_trader'), greeting: 'Buying or carrying? Either way, sit.', directions: 'The farm road is longer but your horse will thank you.', rumour: 'Someone at Reedbank counts ferry loads twice. Not my business.' },
  { id: 'u_healer', hub: 'upland', name: 'Yamna', role: 'healer', schedule: sched('u_healer', 'u_healer', 'u_healer'), greeting: 'Sit in the shade before you speak.', directions: 'The rest house takes travellers. Tell Hind I sent you.', rumour: 'A traveller collapsed on the ridge last summer. Carry water.' },
  { id: 'u_goatherd', hub: 'upland', name: 'Sabra', role: 'goatherd', schedule: sched('thamila_pasture', 'u_resthouse', 'u_resthouse'), greeting: 'Mind the kids — the goats, I mean. Well, both.', directions: 'From the well, east is pasture and west is the way home.', rumour: 'Dust comes off the ridge in the afternoons this time of year.' },
  { id: 'u_tollman', hub: 'road', name: 'Marwan', role: 'tollman at the ridge pass', schedule: sched('ridge_pass', 'u_resthouse', 'u_resthouse', '07:00', '17:30', '21:30'), greeting: 'The pass has a keeper. The keeper has a fee.', directions: 'Thamila is down the other side. The farm road goes round — no fee there, and no hurry either.', rumour: 'Couriers with sealed letters walk faster past me. I notice.' },
];

export const UPLAND_SPOTS: Record<string, Record<string, Spot>> = {
  u_innkeeper: { work: S(477.5, 40.5, E, 'Interact', 'u_resthouse'), evening: S(484.0, 41.0, N, 'Idle_Talking_Loop', 'u_resthouse'), rest: S(476.6, 38.4, E, 'Sitting_Idle_Loop', 'u_resthouse') },
  u_baker: { work: S(499.0, 65.2, N, 'PickUp_Table', 'u_bakery'), evening: S(503.0, 66.0, W, 'Sitting_Idle_Loop', 'u_bakery'), rest: S(498.4, 64.0, E, 'Sitting_Idle_Loop', 'u_bakery') },
  u_trader: { work: S(520.0, 40.0, 0, 'Idle_Loop', 'u_trader'), evening: S(486.0, 42.6, N, 'Sitting_Talking_Loop', 'u_resthouse'), rest: S(526.0, 39.0, W, 'Sitting_Idle_Loop', 'u_trader') },
  u_healer: { work: S(537.0, 65.6, N, 'Fixing_Kneeling', 'u_healer'), evening: S(541.0, 66.0, W, 'Idle_Loop', 'u_healer'), rest: S(536.4, 64.0, E, 'Sitting_Idle_Loop', 'u_healer') },
  u_goatherd: { work: S(548.0, 84.0, W, 'Idle_FoldArms_Loop'), evening: S(479.0, 42.6, N, 'Sitting_Talking_Loop', 'u_resthouse'), rest: S(484.0, 38.4, W, 'Sitting_Idle_Loop', 'u_resthouse') },
  u_tollman: { work: S(286.0, 51.0, W, 'Idle_FoldArms_Loop'), evening: S(487.4, 39.6, N, 'Sitting_Talking_Loop', 'u_resthouse'), rest: S(487.6, 38.0, W, 'Sitting_Idle_Loop', 'u_resthouse') },
};

export const UPLAND_HOUSEHOLD: Record<string, string> = { u_innkeeper: 'upland', u_baker: 'upland', u_trader: 'upland', u_healer: 'upland', u_goatherd: 'upland', u_tollman: 'toll' };

export const UPLAND_OUTFITS: Record<string, Outfit> = {
  u_innkeeper: { body: 'female', wear: ['tunic', 'robe_long', 'scarf', 'mantle'], colors: { cloth_tunic: 0x6b3f2e, cloth_robe: 0x6b3f2e, cloth_head: 0xcabd9c, cloth_mantle: 0x3e3a33 }, skin: 0xa87650 },
  u_baker: { body: 'male', wear: ['tunic', 'robe_knee', 'trousers', 'skullcap', 'sash', 'beard'], colors: { cloth_tunic: 0xe4dccb, cloth_robe: 0xc8bba0, cloth_trousers: 0x7a6f5c, cloth_head: 0xf1ece0, cloth_sash: 0x8c6a3e }, skin: 0xa77448 },
  u_trader: { body: 'male', wear: ['tunic', 'robe_long', 'mantle', 'turban', 'sash', 'beard'], colors: { cloth_tunic: 0x3b4a63, cloth_robe: 0x2a2f3c, cloth_mantle: 0x7b5a2c, cloth_head: 0xd6c9a6, cloth_sash: 0x9c3b28 }, skin: 0x9a6744 },
  u_healer: { body: 'female', wear: ['tunic', 'robe_long', 'scarf', 'sash'], colors: { cloth_tunic: 0x58663f, cloth_robe: 0x58663f, cloth_head: 0xe0d8c2, cloth_sash: 0x6e5236 }, skin: 0x996641 },
  u_goatherd: { body: 'female', wear: ['tunic', 'robe_knee', 'trousers', 'scarf', 'sash'], colors: { cloth_tunic: 0x8e7454, cloth_robe: 0x8e7454, cloth_trousers: 0x5a4c3a, cloth_head: 0x3c2f26, cloth_sash: 0x2f3b4d }, skin: 0x8c5b39 },
  u_tollman: { body: 'male', wear: ['tunic', 'robe_long', 'mantle', 'turban', 'sash', 'beard'], colors: { cloth_tunic: 0xb2a487, cloth_robe: 0x5d5546, cloth_mantle: 0x1f1d1b, cloth_head: 0x1f1d1b, cloth_sash: 0x5c2a22 }, skin: 0x8f5e3b },
};

export const UPLAND_ZONES: Zone[] = [
  { id: 'u_store_back', label: "Bishr's storeroom", household: 'upland', owners: ['u_trader'], x0: 523.5, x1: 528.7, z0: 36.3, z1: 41.5 },
  { id: 'u_herbs', label: "Yamna's herb shelves", household: 'upland', owners: ['u_healer'], x0: 534.3, x1: 536.5, z0: 62.3, z1: 66.0 },
];

export const UPLAND_DOORS: Record<string, string> = { door_u_resthouse: 'u_resthouse', door_u_bakery: 'u_bakery', door_u_trader: 'u_trader', door_u_healer: 'u_healer' };

export const UPLAND_WATER = [
  { id: 'farm_well', x: 300, z: 112, label: 'the farm-road well' },
  { id: 'thamila_well', x: 510, z: 54, label: 'the Thamila well' },
];
export const UPLAND_REST = [{ id: 'u_bed', x: 486.0, z: 38.2, label: 'a rest-house mat', needsFlag: 'bedPaidUpland', owner: 'u_innkeeper' }];

export const UPLAND_LANDMARKS: { id: string; x: number; z: number; label: string; r: number }[] = [
  { id: 'gate', x: 100, z: 53, label: 'East gate', r: 6 },
  { id: 'ridge', x: 292, z: 54, label: 'Ridge pass', r: 10 },
  { id: 'well', x: 300, z: 112, label: 'Farm-road well', r: 8 },
  { id: 'wadi', x: 248, z: 112, label: 'Wadi crossing', r: 8 },
  { id: 'u_thamila', x: 505, z: 54, label: 'Thamila', r: 14 },
  { id: 'u_resthouse', x: 481.5, z: 44, label: 'Rest house', r: 7 },
  { id: 'u_healer', x: 539.5, z: 68, label: "Yamna's house", r: 6 },
];

/** Road events: shared cooldown, each with an exit. Triggered on the road between the gate and Thamila. */
export interface RoadEvent {
  id: string;
  where: 'ridge' | 'farm' | 'any';
  /** speaker shown in the dialogue */
  name: string;
  role: string;
  line: string;
  choices: { label: string; command: string }[];
}
export const ROAD_EVENTS: RoadEvent[] = [
  { id: 'rival', where: 'any', name: 'Nura', role: 'travelling courier', line: 'Going to Thamila? I know a gully that cuts an hour off — show you for a dirham. Or race me the long way.', choices: [{ label: 'Pay a dirham for the gully', command: 'road:rival_pay' }, { label: 'No thank you', command: 'road:rival_no' }] },
  { id: 'shade', where: 'farm', name: 'Old traveller', role: 'resting by the road', line: 'I sat down for shade and my legs will not get up again. Is there water in that skin?', choices: [{ label: 'Share a quarter litre of water', command: 'road:shade_give' }, { label: 'Point him to the well', command: 'road:shade_point' }, { label: 'Walk on', command: 'road:shade_leave' }] },
  { id: 'dust', where: 'any', name: '—', role: 'the wind', line: 'A brown haze builds along the ridge. The air tastes of grit. Soon you will not see the path.', choices: [{ label: 'Shelter and wait it out (1 hour)', command: 'road:dust_wait' }, { label: 'Cover your face and push on', command: 'road:dust_push' }] },
];
