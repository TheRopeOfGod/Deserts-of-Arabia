// Game state for the living village, survival, trade, quests and travel (phases 3–6).
// Pure data + domain commands. Every state change goes through a command that validates first and
// then applies atomically; commands carry stable event keys so a repeated input never pays twice.
import itemDefs from '../../production/07_Inventory_UI/Items.json';
import extraItems from './items_extra.json';

export const SCHEMA_VERSION = 3;

/** Game minutes per real second. A day passes in 24 real minutes. */
export const CLOCK_RATE = 1;

export interface ItemDef {
  id: string;
  label: string;
  category: 'food' | 'water' | 'delivery' | 'clothing' | 'equipment' | 'trade' | 'fuel' | 'horse';
  empty_mass_kg: number;
  properties: Record<string, any>;
}
export const ITEMS: Record<string, ItemDef> = Object.fromEntries([...(itemDefs as ItemDef[]), ...(extraItems as ItemDef[])].map((d) => [d.id, d]));

export interface Stack {
  /** stable stack id within the save */
  uid: string;
  item: string;
  qty: number;
  /** waterskin: litres inside */
  water_l?: number;
  /** owner/sender for deliveries */
  owner?: string;
  equipped?: boolean;
}

export interface Needs {
  health: number;
  satiety: number;
  hydration: number;
  stamina: number;
  energy: number;
}

export type QuestState = 'available' | 'carrying' | 'completed';

export interface Contract {
  id: string;
  kind: 'ordinary' | 'urgent' | 'fragile' | 'confidential' | 'valuable';
  from: string; // npc id
  fromHub: string;
  to: string; // npc id
  toHub: string;
  item: string;
  fee: number;
  /** game minute by which it must arrive (urgent), or null */
  deadline: number | null;
  state: 'offered' | 'carrying' | 'delivered' | 'failed' | 'declined';
  /** condition 0..1 for fragile goods */
  condition?: number;
  route?: string;
}

export interface GameState {
  schemaVersion: number;
  revision: number;
  /** game minutes since the start of day 1 at 00:00 */
  clock: number;
  player: { pos: [number, number, number]; yaw: number; map: string; safeAnchor: [number, number, number] };
  needs: Needs;
  purse: number;
  items: Stack[];
  quests: Record<string, { state: QuestState; branch?: string; asked_by_watch?: boolean; refused?: number; witnessClue?: boolean }>;
  contracts: Contract[];
  /** trust per household / hub (−5..5) */
  trust: Record<string, number>;
  /** per-npc memory: met, last talk minute, witnessed trespass */
  npcs: Record<string, { met: boolean; lastTalk: number; warned?: boolean; rumoursHeard?: string[] }>;
  animals: Record<string, { trust: number; lastFed: number; days: number[]; following?: boolean; nourishment?: number; hydration?: number; groomed?: number; stamina?: number }>;
  horse: { id: string; bond: number; panniers: Stack[]; pos: [number, number, number]; yaw: number; tied: boolean };
  /** event keys already applied (idempotency) */
  appliedEvents: string[];
  journal: { t: number; text: string }[];
  /** landmarks visited (map reveal) + user pin */
  visited: string[];
  pin: [number, number] | null;
  /** shop stock per merchant */
  stock: Record<string, Record<string, number>>;
  /** rumours that will spread at the next schedule transition */
  pendingRumours: { about: string; household: string; text: string; at: number }[];
  /** world: camp placed, fuel, weather seed, unlocked routes */
  world: { camp: null | { pos: [number, number, number]; fire: number }; weatherSeed: number; flags: Record<string, boolean | number | string> };
  settings: { reducedPressure: boolean; toggleSprint: boolean; textScale: number; subtitles: boolean; reducedCamera: boolean };
}

export function newGame(): GameState {
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    clock: 7 * 60 + 30, // day 1, 07:30
    player: { pos: [16, 0.02, 72], yaw: Math.PI, map: 'reedbank', safeAnchor: [16, 0.02, 72] },
    needs: { health: 100, satiety: 70, hydration: 60, stamina: 100, energy: 85 },
    purse: 2,
    items: [
      { uid: 's1', item: 'bread', qty: 1 },
      { uid: 's2', item: 'dates', qty: 4 },
      { uid: 's3', item: 'waterskin', qty: 1, water_l: 0.6, equipped: true },
      { uid: 's4', item: 'mantle', qty: 1, equipped: true },
      { uid: 's5', item: 'satchel', qty: 1, equipped: true },
    ],
    quests: { second_tally: { state: 'available' } },
    contracts: [],
    trust: {},
    npcs: {},
    animals: { fig: { trust: 0, lastFed: -9999, days: [] }, reed: { trust: 0, lastFed: -9999, days: [] }, ash: { trust: 2, lastFed: -9999, days: [], nourishment: 70, hydration: 60, groomed: 40, stamina: 100 } },
    horse: { id: 'ash', bond: 1, panniers: [], pos: [24.2, 0, 73.2], yaw: Math.PI, tied: true },
    appliedEvents: [],
    journal: [{ t: 7 * 60 + 30, text: 'Reedbank. Two dirhams, a loaf, four dates and a skin a little over half full. Ash is tied by the stable.' }],
    visited: [],
    pin: null,
    stock: {
      warda: { dates: 40, bread: 12, waterskin: 2 },
      nadim: { bed: 4, bread: 6 },
      salma: { bowl: 3, jar_small: 2 },
      u_baker: { bread: 20, dates: 10 },
      u_trader: { fuel: 12, fodder: 10, mat: 2, waterskin: 3 },
      u_innkeeper: { bed: 4, bread: 4 },
    },
    pendingRumours: [],
    world: { camp: null, weatherSeed: 1, flags: {} },
    settings: { reducedPressure: false, toggleSprint: false, textScale: 1, subtitles: true, reducedCamera: false },
  };
}

// ── clock ───────────────────────────────────────────────────────────────
export const day = (m: number) => Math.floor(m / 1440) + 1;
export const minuteOfDay = (m: number) => ((m % 1440) + 1440) % 1440;
export const hhmm = (m: number) => {
  const d = minuteOfDay(m);
  return `${String(Math.floor(d / 60)).padStart(2, '0')}:${String(Math.floor(d % 60)).padStart(2, '0')}`;
};
export const parseHM = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};

// ── inventory ───────────────────────────────────────────────────────────
export const CARRY_SLOW_KG = 12;
export const CARRY_CAP_KG = 18;

export function stackMass(s: Stack) {
  const d = ITEMS[s.item];
  if (!d) return 0;
  return d.empty_mass_kg * s.qty + (s.water_l ?? 0) * (d.properties.water_kg_per_l ?? 1);
}
export const carriedMass = (g: GameState) => g.items.reduce((a, s) => a + stackMass(s), 0);
export const count = (g: GameState, item: string) => g.items.filter((s) => s.item === item).reduce((a, s) => a + s.qty, 0);
export const find = (g: GameState, item: string) => g.items.find((s) => s.item === item);

let uidN = 0;
export const newUid = (g: GameState) => `s${Date.now().toString(36)}${(uidN++).toString(36)}${g.items.length}`;

export interface Result {
  ok: boolean;
  why?: string;
  events?: string[];
}
const fail = (why: string): Result => ({ ok: false, why });

/** Is the item protected from sale/drop (contract goods, the letter)? */
export const isProtected = (s: Stack) => {
  const d = ITEMS[s.item];
  return !!d && (d.category === 'delivery' || d.properties.trade === false || d.properties.drop === false);
};

export function addItem(g: GameState, item: string, qty: number, extra: Partial<Stack> = {}): Result {
  const d = ITEMS[item];
  if (!d) return fail(`unknown item ${item}`);
  if (!(qty > 0) || !Number.isInteger(qty)) return fail('bad quantity');
  const mass = d.empty_mass_kg * qty + (extra.water_l ?? 0);
  if (d.empty_mass_kg > 0 && carriedMass(g) + mass > CARRY_CAP_KG + 1e-9) return fail(`too heavy: ${(carriedMass(g) + mass).toFixed(1)} kg of ${CARRY_CAP_KG} kg`);
  if (d.properties.unique && count(g, item) > 0) return fail('already carried');
  const same = !d.properties.unique && d.category !== 'water' && !extra.owner && g.items.find((s) => s.item === item && !s.owner && !s.equipped);
  if (same) same.qty += qty;
  else g.items.push({ uid: newUid(g), item, qty, ...extra });
  return { ok: true };
}

export function removeItem(g: GameState, item: string, qty: number, uid?: string): Result {
  if (!(qty > 0)) return fail('bad quantity');
  const stacks = g.items.filter((s) => s.item === item && (!uid || s.uid === uid));
  const have = stacks.reduce((a, s) => a + s.qty, 0);
  if (have < qty) return fail(`only ${have}`);
  let left = qty;
  for (const s of stacks) {
    const take = Math.min(s.qty, left);
    s.qty -= take;
    left -= take;
    if (!left) break;
  }
  g.items = g.items.filter((s) => s.qty > 0);
  return { ok: true };
}

export function splitStack(g: GameState, uid: string, qty: number): Result {
  const s = g.items.find((x) => x.uid === uid);
  if (!s) return fail('no such stack');
  if (!Number.isInteger(qty) || qty <= 0 || qty >= s.qty) return fail('split must leave both stacks non-empty');
  s.qty -= qty;
  g.items.push({ ...s, uid: newUid(g), qty, equipped: false });
  return { ok: true };
}

export function dropStack(g: GameState, uid: string, qty?: number): Result {
  const s = g.items.find((x) => x.uid === uid);
  if (!s) return fail('no such stack');
  if (isProtected(s)) return fail('you promised to deliver this — it stays with you');
  const n = qty ?? s.qty;
  if (n <= 0 || n > s.qty) return fail('bad quantity');
  s.qty -= n;
  if (!s.qty) g.items = g.items.filter((x) => x !== s);
  return { ok: true };
}

export function equip(g: GameState, uid: string, on: boolean): Result {
  const s = g.items.find((x) => x.uid === uid);
  if (!s) return fail('no such stack');
  const slot = ITEMS[s.item]?.properties.slot;
  if (!slot) return fail('not wearable');
  if (on) for (const o of g.items) if (o !== s && o.equipped && ITEMS[o.item]?.properties.slot === slot) o.equipped = false;
  s.equipped = on;
  return { ok: true };
}

/** Move a stack to/from the horse panniers (horse must be within reach). */
export function transfer(g: GameState, uid: string, toHorse: boolean, horseNear: boolean): Result {
  if (!horseNear) return fail('Ash is too far away');
  const from = toHorse ? g.items : g.horse.panniers;
  const to = toHorse ? g.horse.panniers : g.items;
  const s = from.find((x) => x.uid === uid);
  if (!s) return fail('no such stack');
  if (toHorse && s.equipped) return fail('take it off first');
  if (toHorse && ITEMS[s.item].category === 'delivery') return fail('keep deliveries on your person');
  const PANNIER_CAP = 30;
  const m = stackMass(s);
  if (toHorse && g.horse.panniers.reduce((a, x) => a + stackMass(x), 0) + m > PANNIER_CAP) return fail('the panniers are full');
  if (!toHorse && carriedMass(g) + m > CARRY_CAP_KG) return fail('too heavy to carry');
  from.splice(from.indexOf(s), 1);
  to.push(s);
  return { ok: true };
}

// ── needs ───────────────────────────────────────────────────────────────
export const clamp100 = (v: number) => Math.max(0, Math.min(100, v));

/** Eat one unit of a food item. Commit happens at the swallow marker (caller decides when). */
export function eat(g: GameState, item: string): Result {
  const d = ITEMS[item];
  if (!d || d.properties.action !== 'eat') return fail('not food');
  if (!count(g, item)) return fail(`no ${d.label.toLowerCase()} left`);
  removeItem(g, item, 1);
  g.needs.satiety = clamp100(g.needs.satiety + d.properties.satiety);
  if (d.properties.hydration) g.needs.hydration = clamp100(g.needs.hydration + d.properties.hydration);
  return { ok: true };
}

/** Drink one 0.25 L step from the waterskin (less if less remains); effect scales with actual volume. */
export function drink(g: GameState): Result {
  const skin = g.items.find((s) => s.item === 'waterskin' && (s.water_l ?? 0) > 1e-6);
  if (!skin) return fail('the skin is empty');
  const p = ITEMS.waterskin.properties;
  const v = Math.min(p.step_l, skin.water_l!);
  skin.water_l = +(skin.water_l! - v).toFixed(4);
  g.needs.hydration = clamp100(g.needs.hydration + v * p.hydration_per_l);
  return { ok: true };
}

/** Refill every waterskin at a public source, capped at its volume. */
export function refill(g: GameState): Result {
  const skins = g.items.filter((s) => s.item === 'waterskin');
  if (!skins.length) return fail('nothing to fill');
  let added = 0;
  for (const s of skins) {
    const cap = ITEMS.waterskin.properties.volume_l * s.qty;
    const room = cap - (s.water_l ?? 0);
    if (room <= 1e-6) continue;
    if (carriedMass(g) + room > CARRY_CAP_KG + 1e-9) {
      const fit = Math.max(0, CARRY_CAP_KG - carriedMass(g));
      s.water_l = (s.water_l ?? 0) + fit;
      added += fit;
      continue;
    }
    s.water_l = cap;
    added += room;
  }
  return added > 0 ? { ok: true } : fail('already full');
}

export interface Exposure {
  /** exposed to midday sun (not in shade) */
  sun: boolean;
  /** 'cool' | 'comfortable' | 'hot' */
  temp: 'cool' | 'comfortable' | 'hot';
  sprinting: boolean;
  walkingOrStill: boolean;
  /** seconds since the sprint stopped */
  sinceSprint: number;
  /** mounted / resting / paused */
  resting: boolean;
  injured?: boolean;
}

/**
 * Advance needs by dt real seconds (game minutes = dt * CLOCK_RATE).
 * Stamina drains 11/s sprinting, recovers 14/s after 1 s at walking pace; thirst 1/min outdoors,
 * doubled in exposed midday heat; low hydration limits recovery before health loss.
 */
export function stepNeeds(g: GameState, dt: number, e: Exposure) {
  const n = g.needs;
  const k = g.settings.reducedPressure ? 0.5 : 1;
  // design rates are per real minute of play (one village circuit costs ~10 hydration), not per game minute
  const gm = dt / 60;
  if (e.sprinting) n.stamina = clamp100(n.stamina - 11 * dt);
  else if (e.sinceSprint > 1 && (e.walkingOrStill || e.resting)) {
    const cap = n.hydration < 15 ? 0.5 : n.hydration < 30 ? 0.75 : 1;
    n.stamina = Math.min(100 * cap, n.stamina + 14 * dt * (n.energy < 15 ? 0.5 : 1));
    if (n.stamina > 100 * cap) n.stamina = Math.max(n.stamina - 14 * dt, 100 * cap);
  }
  const heat = e.temp === 'hot' && e.sun ? 2 : e.temp === 'cool' ? 0.7 : 1;
  n.hydration = clamp100(n.hydration - 1 * gm * heat * k * (e.sprinting ? 1.5 : 1));
  n.satiety = clamp100(n.satiety - 0.5 * gm * k);
  n.energy = clamp100(n.energy - (e.resting ? 0 : 0.35 * gm * k) - (e.sprinting ? 0.03 * dt : 0));
  // health: only after hydration or satiety is exhausted; recovers slowly when both are healthy
  if (n.hydration <= 0 || n.satiety <= 0) n.health = clamp100(n.health - 3 * gm * k);
  else if (n.hydration > 40 && n.satiety > 40 && n.health < 100) n.health = clamp100(n.health + 0.5 * gm);
}

/** Rest on a permitted mat: simulated time passes, energy returns. Returns the minutes rested. */
export function rest(g: GameState, minutes: number) {
  g.clock += minutes;
  g.needs.energy = clamp100(g.needs.energy + minutes * 0.25);
  g.needs.stamina = 100;
  // simulated time: about a tenth of the waking rates (8 hours of sleep ≈ −8 hydration, −3 satiety)
  g.needs.hydration = clamp100(g.needs.hydration - minutes * (1 / 60) * (g.settings.reducedPressure ? 0.5 : 1));
  g.needs.satiety = clamp100(g.needs.satiety - minutes * (0.5 / 60) * (g.settings.reducedPressure ? 0.5 : 1));
  return minutes;
}

// ── trade ───────────────────────────────────────────────────────────────
export const PRICES: Record<string, { lot: number; price: number; label?: string }> = {
  dates: { lot: 4, price: 1 },
  bread: { lot: 2, price: 2 },
  bed: { lot: 1, price: 1, label: 'a bed for the night' },
  waterskin: { lot: 1, price: 3 },
  fuel: { lot: 3, price: 1 },
  fodder: { lot: 2, price: 1 },
  mat: { lot: 1, price: 2 },
  bowl: { lot: 1, price: 2 },
  jar_small: { lot: 1, price: 3 },
  reed_bundle: { lot: 1, price: 1 },
};

export interface Shop {
  merchant: string;
  household: string;
  open: [number, number]; // minute-of-day range
  sells: string[];
  buys: string[];
}

/** Price per lot after trust: a mild discount at trusted shops. */
export function priceFor(g: GameState, shop: Shop, item: string, selling = false) {
  const p = PRICES[item];
  if (!p) return null;
  const t = g.trust[shop.household] ?? 0;
  if (selling) return Math.max(1, Math.floor(p.price * 0.6));
  return Math.max(1, p.price - (t >= 3 ? 1 : 0) * (p.price >= 2 ? 1 : 0));
}

/** Buy n lots: checks stock, purse, carry capacity and opening hours, then applies all at once. */
export function buy(g: GameState, shop: Shop, item: string, lots: number): Result {
  const p = PRICES[item];
  if (!p) return fail('not for sale');
  if (!shop.sells.includes(item)) return fail('not sold here');
  const m = minuteOfDay(g.clock);
  if (m < shop.open[0] || m >= shop.open[1]) return fail('the shop is closed');
  if (!Number.isInteger(lots) || lots <= 0) return fail('bad quantity');
  const units = lots * p.lot;
  const stock = g.stock[shop.merchant]?.[item] ?? 0;
  if (stock < units) return fail(`only ${stock} left`);
  const cost = lots * priceFor(g, shop, item)!;
  if (g.purse < cost) return fail(`costs ${cost} dirham${cost > 1 ? 's' : ''}, you have ${g.purse}`);
  if (item === 'bed') {
    g.purse -= cost;
    g.stock[shop.merchant][item] -= units;
    g.world.flags.bedPaid = day(g.clock);
    return { ok: true };
  }
  const d = ITEMS[item];
  if (carriedMass(g) + d.empty_mass_kg * units > CARRY_CAP_KG + 1e-9) return fail('your bag is too heavy for that');
  const r = addItem(g, item, units, item === 'waterskin' ? { water_l: 0 } : {});
  if (!r.ok) return r;
  g.purse -= cost;
  g.stock[shop.merchant][item] -= units;
  return { ok: true };
}

export function sell(g: GameState, shop: Shop, uid: string, qty: number): Result {
  const s = g.items.find((x) => x.uid === uid);
  if (!s) return fail('no such stack');
  if (isProtected(s)) return fail('that is not yours to sell');
  if (s.equipped) return fail('take it off first');
  if (!shop.buys.includes(s.item)) return fail(`${shop.merchant} does not buy that`);
  const m = minuteOfDay(g.clock);
  if (m < shop.open[0] || m >= shop.open[1]) return fail('the shop is closed');
  const p = PRICES[s.item];
  if (!p || !Number.isInteger(qty) || qty <= 0 || qty > s.qty || qty % p.lot) return fail(`sold in lots of ${p?.lot ?? 1}`);
  const pay = (qty / p.lot) * priceFor(g, shop, s.item, true)!;
  s.qty -= qty;
  if (!s.qty) g.items = g.items.filter((x) => x !== s);
  g.purse += pay;
  g.stock[shop.merchant] ??= {};
  g.stock[shop.merchant][s.item] = (g.stock[shop.merchant][s.item] ?? 0) + qty;
  return { ok: true };
}

// ── events / trust ──────────────────────────────────────────────────────
/** Run a command once per event key. Repeating returns the first result without re-applying. */
export function once(g: GameState, key: string, apply: () => Result): Result {
  if (g.appliedEvents.includes(key)) return { ok: true, why: 'already done' };
  const snapshot = JSON.stringify(g);
  const r = apply();
  if (!r.ok) {
    Object.assign(g, JSON.parse(snapshot)); // roll back partial changes
    return r;
  }
  g.appliedEvents.push(key);
  return r;
}

export function addTrust(g: GameState, household: string, d: number) {
  g.trust[household] = Math.max(-5, Math.min(5, (g.trust[household] ?? 0) + d));
}

export function log(g: GameState, text: string) {
  g.journal.push({ t: g.clock, text });
  if (g.journal.length > 200) g.journal.shift();
}
