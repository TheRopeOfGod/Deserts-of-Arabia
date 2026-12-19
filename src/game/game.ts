// The game director (phases 3–6). Runs inside the fixed tick: clock, needs, villagers, animals, interactions,
// trespass/witnesses/rumours, the first delivery, trade, rest, contracts. UI reads `view()` and sends commands.
import type { MotorTelemetry } from '../motor/motor';
import type { YardSim } from '../simulation/yardSim';
import { Animals, type Animal } from './animals';
import { Dialogue, type Choice, type DialogueCtx } from './dialogue';
import { buildNav, type NavGrid } from './nav';
import { canSee, Villagers, type Npc } from './npcs';
import { Combat } from './combat';
import { BUILDING_DOORS, HOUSEHOLD, isNight, LANDMARKS, PEOPLE, person, REST_MATS, SHOPS, SPOTS, WATER_POINTS, ZONES } from './people';
import * as S from './state';
import type { GameState } from './state';
import { Contracts } from './contracts';
import { Travel } from './travel';
import { wildHeight } from '../simulation/world2';

export type Panel = null | 'dialogue' | 'trade' | 'inventory' | 'journal' | 'map' | 'pause' | 'rest' | 'animal' | 'title' | 'camp';

export interface Prompt {
  key: string;
  text: string;
}

export interface Caption {
  text: string;
  t: number;
  kind?: 'speech' | 'sound' | 'note' | 'warn';
}

const DT = 1 / 60;

export class Game {
  g: GameState;
  nav: NavGrid;
  /** wilderness + Thamila grid (1 m) */
  navWild: NavGrid;
  people: Villagers;
  combat: Combat;
  animals: Animals;
  contracts: Contracts;
  travel!: Travel;
  panel: Panel = null;
  dialogue: Dialogue | null = null;
  talkingTo: Npc | null = null;
  animalMenu: Animal | null = null;
  tradeWith: string | null = null;
  prompt: Prompt | null = null;
  captions: Caption[] = [];
  /** live exposure (for HUD and tests) */
  inShade = true;
  temp: 'cool' | 'comfortable' | 'hot' = 'comfortable';
  private sinceSprint = 10;
  private shadeTimer = 0;
  private zoneTime: Record<string, number> = {};
  private warned: Record<string, boolean> = {};
  /** set when the player knocks: who is coming to the door */
  knock: { door: string; npc: Npc; building: string } | null = null;
  /** saving state for the HUD */
  saveState: 'saved' | 'unsaved' | 'saving' | 'failed' = 'unsaved';
  onAutosave?: () => void;
  /** sun direction provider (from the look layer) for shade tests */
  sunDir = { x: -0.45, y: 0.65, z: 0.6 };

  constructor(public sim: YardSim, g?: GameState) {
    this.g = g ?? S.newGame();
    this.nav = buildNav(sim.yard);
    this.navWild = buildNav(sim.yard, { x0: 96, z0: 20, x1: 562, z1: 136 }, 1, (x, z) => (x < 100 ? 0 : wildHeight(x, z)));
    const navFor = (x: number, _z: number) => (x < 101 ? this.nav : this.navWild);
    this.people = new Villagers(sim.yard, navFor, this.g.clock);
    this.combat = new Combat(this);
    this.animals = new Animals(sim.yard, navFor, this.g);
    this.travel = new Travel(this);
    this.contracts = new Contracts(this);
    this.people.onTransition = () => this.spreadRumours();
    sim.interactHook = () => this.interact();
    sim.doorGate = (id, opening) => this.doorGate(id, opening);
    sim.onKnock = (id) => this.onKnock(id);
    sim.afterTick = (t) => this.tick(t);
  }

  // ── time & needs ────────────────────────────────────────────────────────
  /** Any open panel pauses the clock and needs (dialogue included). */
  get paused() {
    return this.panel !== null;
  }
  get minute() {
    return S.minuteOfDay(this.g.clock);
  }

  tick(t: MotorTelemetry) {
    const g = this.g;
    if (!this.paused) g.clock += S.CLOCK_RATE * DT;
    const p = { x: t.sole[0], z: t.sole[2], speed: t.actualSpeed };
    this.people.tick(g.clock, p);
    this.animals.tick(g.clock, p, t.state === 'boat');
    if (this.paused) return;
    // shade test 4×/s: ray from the head toward the sun
    this.shadeTimer -= DT;
    if (this.shadeTimer <= 0) {
      this.shadeTimer = 0.25;
      const R = this.sim.yard.R;
      const from = { x: t.sole[0], y: t.sole[1] + 1.5, z: t.sole[2] };
      const hit = this.sim.yard.world.castRay(new R.Ray(from, this.sunDir), 60, true, R.QueryFilterFlags.EXCLUDE_SENSORS, (0xffff << 16) | 0x0001);
      const m = this.minute;
      this.inShade = !!hit || m < 7 * 60 || m > 18.5 * 60;
      this.temp = m >= 11 * 60 && m < 16 * 60 ? 'hot' : m < 7 * 60 || m >= 21 * 60 ? 'cool' : 'comfortable';
    }
    const sprinting = t.actualSpeed > 4.8 && t.grounded;
    this.sinceSprint = sprinting ? 0 : this.sinceSprint + DT;
    S.stepNeeds(g, DT, { sun: !this.inShade, temp: this.temp, sprinting, walkingOrStill: t.actualSpeed < 2.2, sinceSprint: this.sinceSprint, resting: t.state === 'boat' && t.actualSpeed < 0.5 });
    // safe anchor for saves: last grounded spot off roofs edges
    if (t.grounded && t.state === 'ground' && !t.action) g.player.safeAnchor = [t.sole[0], t.sole[1] + 0.02, t.sole[2]];
    g.player.pos = [t.sole[0], t.sole[1], t.sole[2]];
    g.player.yaw = this.sim.motor.yaw;
    // landmarks
    for (const l of LANDMARKS) if (!g.visited.includes(l.id) && Math.hypot(l.x - p.x, l.z - p.z) < l.r) g.visited.push(l.id);
    this.trespass(t);
    this.watchman(t);
    this.knockArrival();
    this.contracts.tick(t);
    this.travel.tick(t);
    this.combat.tick(t, DT);
    this.animals.sync();
    // captions age
    for (const c of this.captions) c.t -= DT;
    this.captions = this.captions.filter((c) => c.t > 0);
    this.prompt = this.findPrompt(t);
  }

  caption(text: string, kind: Caption['kind'] = 'note', t = 4.5) {
    this.captions.push({ text, t, kind });
    if (this.captions.length > 4) this.captions.shift();
  }

  // ── interactions ────────────────────────────────────────────────────────
  private facing(x: number, z: number, maxD: number, minDot = 0.2) {
    const s = this.sim.motor.sole;
    const dx = x - s.x,
      dz = z - s.z;
    const d = Math.hypot(dx, dz);
    if (d > maxD) return false;
    if (d < 0.6) return true;
    const f = { x: Math.sin(this.sim.motor.yaw), z: Math.cos(this.sim.motor.yaw) };
    return (dx * f.x + dz * f.z) / d > minDot;
  }

  nearestNpc(maxD = 2.6) {
    let best: Npc | null = null,
      bd = maxD;
    const s = this.sim.motor.sole;
    // the person you face most squarely wins over someone merely nearer
    const f = { x: Math.sin(this.sim.motor.yaw), z: Math.cos(this.sim.motor.yaw) };
    let bs = Infinity;
    for (const n of this.people.list) {
      const d = Math.hypot(n.x - s.x, n.z - s.z);
      if (d > bd || !this.facing(n.x, n.z, maxD, 0.1) || Math.abs(n.y - s.y) > 1.2) continue;
      const dot = d > 1e-3 ? ((n.x - s.x) * f.x + (n.z - s.z) * f.z) / d : 1;
      const score = d * (1.6 - dot);
      if (score < bs) (bs = score), (best = n);
    }
    return best;
  }
  nearestAnimal(maxD = 2.4) {
    let best: Animal | null = null,
      bd = maxD;
    const s = this.sim.motor.sole;
    for (const a of this.animals.list) {
      if (a.mode === 'ridden') continue;
      const r = a.species === 'horse' ? 2.6 : maxD;
      const d = Math.hypot(a.x - s.x, a.z - s.z);
      if (d < Math.min(bd, r) && this.facing(a.x, a.z, r, 0) && Math.abs(a.y - s.y) < 1.2) (bd = d), (best = a);
    }
    return best;
  }
  private nearPoint<T extends { x: number; z: number }>(list: T[], r: number): T | undefined {
    const s = this.sim.motor.sole;
    return list.find((w) => Math.hypot(w.x - s.x, w.z - s.z) < r && Math.abs(s.y) < 1.0);
  }

  findPrompt(t: MotorTelemetry): Prompt | null {
    if (this.panel) return null;
    if (t.state !== 'ground' && t.state !== 'boat') return null;
    if (t.state === 'boat') return null;
    const n = this.nearestNpc();
    if (n) return { key: 'E', text: `Talk to ${n.def.name}${n.mode === 'walk' ? ' (they will stop)' : ''}` };
    const a = this.nearestAnimal();
    if (a) return { key: 'E', text: a.species === 'horse' ? 'Tend to Ash' : `Approach ${a.name}` };
    const w = this.nearPoint(WATER_POINTS, 1.5);
    if (w) return { key: 'E', text: `Refill your waterskin at ${w.label}` };
    const r = this.nearPoint(REST_MATS, 1.6);
    if (r) return { key: 'E', text: `Rest on ${r.label}` };
    if (this.nearCamp()) return { key: 'E', text: 'Your camp' };
    const c = this.contracts.promptHere();
    if (c) return c;
    return null;
  }

  // ── riding & camping ────────────────────────────────────────────────────
  mount(): string {
    return this.travel.mount();
  }
  nearCamp() {
    const c = this.g.world.camp;
    if (!c) return false;
    const s = this.sim.motor.sole;
    return Math.hypot(c.pos[0] - s.x, c.pos[2] - s.z) < 2.2;
  }
  pitchCamp(): string {
    const t = this.sim.motor.t!;
    if (!S.count(this.g, 'mat')) return 'You need a sleeping mat (Bishr in Thamila sells them).';
    if (this.g.world.camp) return 'Your camp is already pitched somewhere. Strike it first.';
    const c = this.travel.campCheck(t);
    if (!c.ok) return `${c.why} (${c.info})`;
    S.removeItem(this.g, 'mat', 1);
    this.g.world.camp = { pos: [...t.sole] as [number, number, number], fire: 0 };
    S.log(this.g, `Made camp. ${c.info}`);
    return `You unroll the mat. ${c.info}`;
  }
  campAction(a: 'fire' | 'cook' | 'sleep' | 'tend' | 'strike'): string {
    const g = this.g;
    const camp = g.world.camp!;
    switch (a) {
      case 'fire':
        if (!S.count(g, 'fuel')) return 'No fuel. Bishr sells tamarisk bundles.';
        S.removeItem(g, 'fuel', 1);
        camp.fire = (camp.fire ?? 0) + S.ITEMS.fuel.properties.burn_min;
        return 'The tamarisk catches. A small, hot fire.';
      case 'cook':
        if (!(camp.fire > 0)) return 'Light the fire first.';
        if (!S.count(g, 'bread')) return 'Nothing to warm through but your hands.';
        S.removeItem(g, 'bread', 1);
        g.needs.satiety = S.clamp100(g.needs.satiety + 26);
        g.needs.energy = S.clamp100(g.needs.energy + 5);
        return 'Bread warmed on a hot stone: it goes further than cold. (+26 satiety)';
      case 'sleep': {
        const w = this.restWarning(2);
        S.rest(g, 120);
        camp.fire = Math.max(0, camp.fire - 120);
        this.people.settle(g.clock);
        const ash = this.animals.get('ash');
        const near = Math.hypot(ash.x - camp.pos[0], ash.z - camp.pos[2]) < 8;
        return `You sleep one watch (2 hours). It is ${S.hhmm(g.clock)}.${camp.fire > 0 ? '' : ' The fire has burned down.'}${near ? ' Ash dozes nearby.' : ''}${w ? ' ⚠ ' + w : ''}`;
      }
      case 'tend': {
        const ash = this.animals.get('ash');
        if (Math.hypot(ash.x - camp.pos[0], ash.z - camp.pos[2]) > 8) return 'Ash is not here.';
        if (S.count(g, 'fodder')) {
          S.removeItem(g, 'fodder', 1);
          return this.animals.horseFeed('fodder');
        }
        return this.animals.horseGroom();
      }
      case 'strike':
        g.world.camp = null;
        S.addItem(g, 'mat', 1);
        return 'You roll up the mat and scatter the ashes.';
    }
  }

  /** E pressed (returns true when the game handled it). */
  interact(): boolean {
    if (this.panel) return true;
    const t = this.sim.motor.t;
    if (t?.state === 'ride') {
      this.caption(this.travel.dismount(), 'note');
      return true;
    }
    if (!t || t.state !== 'ground') return false;
    if (this.nearCamp()) {
      this.panel = 'camp';
      this.sim.inputLocked = true;
      return true;
    }
    const n = this.nearestNpc();
    if (n) {
      this.startTalk(n);
      return true;
    }
    const a = this.nearestAnimal();
    if (a) {
      this.animalMenu = a;
      this.panel = 'animal';
      this.sim.inputLocked = true;
      a.attention = 1;
      this.caption(this.animals.talk(a), 'note');
      return true;
    }
    const w = this.nearPoint(WATER_POINTS, 1.5);
    if (w) {
      const r = S.refill(this.g);
      this.caption(r.ok ? `You fill the skin at ${w.label}. (${this.water().toFixed(2)} L)` : `Waterskin: ${r.why}.`, r.ok ? 'sound' : 'note');
      return true;
    }
    const mat = this.nearPoint(REST_MATS, 1.6);
    if (mat) {
      if (mat.needsFlag && this.g.world.flags[mat.needsFlag] !== S.day(this.g.clock)) {
        this.caption(`${person(mat.owner!).name}: "That bedding is for paying guests. One dirham for the night."`, 'speech');
        return true;
      }
      this.panel = 'rest';
      this.sim.inputLocked = true;
      return true;
    }
    if (this.contracts.interact()) return true;
    return false;
  }

  water() {
    return this.g.items.filter((s) => s.item === 'waterskin').reduce((a, s) => a + (s.water_l ?? 0), 0);
  }

  // ── dialogue ────────────────────────────────────────────────────────────
  facts(n: Npc): Set<string> {
    const f = new Set<string>();
    const q = this.g.quests.second_tally;
    f.add(`quest=${q.state}`);
    if (q.asked_by_watch) f.add('asked_by_watch');
    const shop = SHOPS[n.def.id];
    if (shop) {
      const m = this.minute;
      if (m >= shop.open[0] && m < shop.open[1]) f.add('shop_open');
    }
    const hh = HOUSEHOLD[n.def.id];
    if (this.g.npcs[n.def.id]?.warned || (this.g.world.flags[`rumour_${hh}`] && !this.g.world.flags[`amends_${hh}`])) f.add('witnessed_trespass');
    return f;
  }

  contexts(n: Npc, f: Set<string>): Set<string> {
    const c = new Set<string>();
    if (f.has('witnessed_trespass')) c.add('witnessed_trespass');
    if (this.g.needs.hydration < 20) c.add('urgent_thirst');
    if (isNight(this.minute) || (this.knock && this.knock.npc === n)) c.add('after_hours');
    const mem = this.g.npcs[n.def.id];
    if (mem?.met && this.g.clock - mem.lastTalk < 720) c.add('repeat_visit');
    return c;
  }

  startTalk(n: Npc, opts: { lineOverride?: string; extras?: Choice[] } = {}) {
    const f = this.facts(n);
    const ctx: DialogueCtx = {
      speaker: n.def.id,
      facts: f,
      contexts: this.contexts(n, f),
      extras: [...this.extraChoices(n, f), ...(opts.extras ?? [])],
      lineFor: (node) => (node === 'greet' && opts.lineOverride ? opts.lineOverride : this.lineFor(n, node)),
    };
    this.dialogue = new Dialogue(ctx);
    this.talkingTo = n;
    this.panel = 'dialogue';
    this.sim.inputLocked = true;
    const s = this.sim.motor.sole;
    this.people.beginTalk(n, s.x, s.z);
    const mem = (this.g.npcs[n.def.id] ??= { met: false, lastTalk: -9999 });
    mem.met = true;
    mem.lastTalk = this.g.clock;
    this.drainDialogue();
  }

  private lineFor(n: Npc, node: string): string | undefined {
    // villagers who have heard a rumour about you mention it (rumours spread at the next schedule change)
    if (node === 'rumour') {
      const heard = this.g.pendingRumours.find((r) => r.household === HOUSEHOLD[n.def.id] && r.at <= this.g.clock && this.g.world.flags[`rumour_${r.household}`]);
      if (heard) return heard.text;
    }
    if (node === 'work') {
      const c = this.contracts.workLine(n);
      if (c) return c;
    }
    return undefined;
  }

  private extraChoices(n: Npc, f: Set<string>): Choice[] {
    const out: Choice[] = [];
    if ((n.def.id === 'nadim' || n.def.id === 'salma') && f.has('shop_open')) out.push({ label: 'Trade', go: 'trade' });
    if (n.def.id === 'nadim' && this.g.world.flags.bedPaid !== S.day(this.g.clock)) out.push({ label: 'A bed for the night (1 dirham)', go: '', command: 'buy_bed' });
    if (n.def.id === 'sahl') out.push({ label: 'How is Ash?', go: '', command: 'ask_ash' });
    out.push(...this.contracts.choices(n));
    return out;
  }

  choose(i: number) {
    if (!this.dialogue) return;
    this.dialogue.choose(i);
    this.drainDialogue();
  }

  private drainDialogue() {
    const d = this.dialogue!;
    while (d.commands.length) this.command(d.commands.shift()!);
    if (d.ui === 'trade') {
      this.tradeWith = this.talkingTo!.def.id;
      this.panel = 'trade';
      d.ui = null;
    }
    if (d.done) this.endTalk();
  }

  endTalk() {
    if (this.talkingTo) this.people.endTalk(this.talkingTo);
    if (this.knock && this.talkingTo === this.knock.npc) this.knockDone();
    this.dialogue = null;
    this.talkingTo = null;
    this.tradeWith = null;
    this.panel = null;
    this.sim.inputLocked = false;
  }

  closePanel() {
    if (this.panel === 'trade' && this.dialogue) {
      this.panel = 'dialogue';
      this.tradeWith = null;
      return;
    }
    if (this.panel === 'dialogue') return this.endTalk();
    if (this.panel === 'animal') this.animalMenu = null;
    this.panel = null;
    this.sim.inputLocked = false;
  }

  openPanel(p: Exclude<Panel, null | 'dialogue' | 'trade' | 'animal' | 'rest'>) {
    if (this.panel === 'dialogue' || this.panel === 'trade') return;
    this.panel = this.panel === p ? null : p;
    this.sim.inputLocked = this.panel !== null;
  }

  // ── commands (graph + game) ────────────────────────────────────────────
  command(c: string) {
    const g = this.g;
    const d = this.dialogue;
    const q = g.quests.second_tally;
    switch (c) {
      case 'accept_tally': {
        const r = S.once(g, 'second_tally/accept', () => {
          if (q.state !== 'available') return { ok: false, why: 'not available' };
          const a = S.addItem(g, 'folded_tally', 1, { owner: 'mira' });
          if (!a.ok) return a;
          q.state = 'carrying';
          S.log(g, 'Mira gave me a folded tally, cord tight, for Hala at the ferry house. Three dirhams, to her own hand.');
          return { ok: true };
        });
        this.caption(r.ok ? 'Folded tally added to Deliveries. Journal updated.' : `Could not take it: ${r.why}`, 'note');
        this.autosave();
        break;
      }
      case 'deliver_private':
      case 'deliver_named': {
        const named = c === 'deliver_named';
        const r = S.once(g, 'second_tally/handover', () => {
          if (q.state !== 'carrying') return { ok: false, why: 'nothing to deliver' };
          if (this.talkingTo?.def.id !== 'hala') return { ok: false, why: 'only to Hala' };
          if (!S.count(g, 'folded_tally')) return { ok: false, why: 'the tally is not with you' };
          if (named && !q.asked_by_watch) return { ok: false, why: 'nobody stopped you' };
          S.removeItem(g, 'folded_tally', 1);
          g.purse += 3;
          S.addTrust(g, 'ferry', 1);
          S.addTrust(g, 'workshop', 1);
          q.state = 'completed';
          q.branch = named ? 'named' : 'private';
          q.witnessClue = named;
          S.log(g, named ? 'Delivered the tally to Hala and told her Idris asked about the cord. She wrote his name beside the count.' : 'Delivered the tally to Hala. I kept the road to myself. She paid three dirhams and counted twice.');
          return { ok: true };
        });
        if (r.ok && r.why !== 'already done') {
          d?.say(named ? 'Idris. He has his reasons for asking — so do I. Here, three dirhams. Thank you for the cord.' : 'Then it stays between us. Three dirhams — and thank you.', [{ label: 'Leave', go: 'exit' }]);
          this.caption('+3 dirhams · Journal updated · Saving…', 'note');
          this.autosave(true);
        } else d?.say(r.why === 'already done' ? 'You already gave it to me. We are square.' : `(${r.why})`);
        break;
      }
      case 'acknowledge_warning': {
        const hh = HOUSEHOLD[this.talkingTo!.def.id];
        g.world.flags[`amends_${hh}`] = true;
        for (const id of Object.keys(HOUSEHOLD)) if (HOUSEHOLD[id] === hh && g.npcs[id]) g.npcs[id].warned = false;
        S.once(g, `amends/${hh}/${S.day(g.clock)}`, () => (S.addTrust(g, hh, 1), { ok: true }));
        break;
      }
      case 'buy_bed': {
        const r = S.buy(g, SHOPS.nadim, 'bed', 1);
        d?.say(r.ok ? 'The bedding in the recess is yours tonight. I will let you in if the door is barred.' : r.why === 'the shop is closed' ? 'It is too late to take money. Come back in the morning.' : `${r.why}.`);
        break;
      }
      case 'ask_ash': {
        const a = g.animals.ash;
        d?.say(`He has had ${a.nourishment! > 60 ? 'enough to eat' : 'little to eat'}, ${a.hydration! > 60 ? 'plenty of water' : 'not much water'}. ${a.groomed! > 50 ? 'Someone brushed him.' : 'He could use the brush — it hangs in the tack alcove; take it.'} Bond: ${['wary of you', 'used to you', 'fond of you', 'yours'][Math.min(3, Math.floor(g.horse.bond))]}.`);
        if (!S.count(g, 'brush')) S.addItem(g, 'brush', 1);
        break;
      }
      case 'watch_named':
      case 'watch_declined': {
        q.asked_by_watch = true;
        g.world.flags.watchAnswer = c === 'watch_named' ? 'named' : 'declined';
        S.log(g, c === 'watch_named' ? 'Idris, the road watchman, recognized the workshop cord. I told him Mira sent it.' : 'Idris, the road watchman, recognized the workshop cord and asked who sent me. I kept it to myself.');
        d?.say(c === 'watch_named' ? 'Mira. Then go on — the ferry house is past the stable corner.' : 'As you like. The lane is open.', [{ label: 'Walk on', go: 'exit' }]);
        break;
      }
      default:
        if (!this.contracts.command(c) && !this.travel.command(c)) console.warn('unknown command', c);
    }
  }

  // ── night doors and knocking ────────────────────────────────────────────
  private insideBuilding(b: string) {
    const B = { stable: [15, 29, 60, 70], shop: [38, 51, 48, 57], workshop: [52, 65, 48, 58], house: [71, 84, 31, 43], inn: [29, 46, 25, 37] }[b as 'inn'];
    const s = this.sim.motor.sole;
    return !!B && s.x > B[0] && s.x < B[1] && s.z > B[2] && s.z < B[3];
  }
  doorGate(id: string, opening: boolean): 'ok' | 'knock' {
    const b = BUILDING_DOORS[id];
    if (!b || !opening) return 'ok';
    if (!isNight(this.minute)) return 'ok';
    if (this.insideBuilding(b)) return 'ok'; // you can always let yourself out
    if (b === 'inn' && this.g.world.flags.bedPaid === S.day(this.g.clock - 6 * 60)) return 'ok';
    return 'knock';
  }
  onKnock(id: string) {
    const b = BUILDING_DOORS[id];
    this.caption('You knock. (three knocks on the wooden leaf)', 'sound');
    const inside = this.people.list.filter((n) => n.spot.building === b && n.mode === 'at');
    if (!inside.length) {
      this.caption('Nobody answers.', 'note');
      return;
    }
    const n = inside[0];
    const d = this.sim.yard.doors.find((x) => x.def.id === id)!;
    // threshold just inside the door
    const inward = { x: -Math.cos(d.def.closedYaw), z: Math.sin(d.def.closedYaw) };
    void inward;
    const cx = d.def.hinge[0] + Math.sin(d.def.closedYaw) * (d.def.width / 2),
      cz = d.def.hinge[2] + Math.cos(d.def.closedYaw) * (d.def.width / 2);
    const s = this.sim.motor.sole;
    const toIn = { x: cx - s.x, z: cz - s.z };
    const L = Math.hypot(toIn.x, toIn.z) || 1;
    const tx = cx + (toIn.x / L) * 0.9,
      tz = cz + (toIn.z / L) * 0.9;
    this.people.goTo(n, { x: tx, z: tz, yaw: Math.atan2(-toIn.x, -toIn.z), clip: 'Idle_Loop', building: b });
    n.mode = n.path.length ? 'knock' : 'knock';
    this.knock = { door: id, npc: n, building: b };
    this.caption(`Someone stirs inside.`, 'sound');
  }
  private knockArrival() {
    const k = this.knock;
    if (!k || this.panel) return;
    if (k.npc.path.length) return;
    // at the threshold: open the leaf a little and talk
    const d = this.sim.yard.doors.find((x) => x.def.id === k.door)!;
    d.target = d.def.openYaw;
    const letIn = k.building === 'inn' && this.g.world.flags.bedPaid === S.day(this.g.clock - 6 * 60);
    this.startTalk(k.npc, { lineOverride: letIn ? 'Come in, your bedding is ready.' : undefined });
  }
  private knockDone() {
    const k = this.knock!;
    const d = this.sim.yard.doors.find((x) => x.def.id === k.door)!;
    const letIn = k.building === 'inn' && this.g.world.flags.bedPaid === S.day(this.g.clock - 6 * 60);
    if (!letIn) d.target = d.def.closedYaw;
    this.knock = null;
    this.people.goTo(k.npc, SPOTS[k.npc.def.id][k.npc.act]);
  }

  // ── trespass, witnesses and rumours ─────────────────────────────────────
  private trespass(t: MotorTelemetry) {
    const s = { x: t.sole[0], y: t.sole[1], z: t.sole[2] };
    for (const z of ZONES) {
      const inside = s.x > z.x0 && s.x < z.x1 && s.z > z.z0 && s.z < z.z1 && s.y < 1;
      if (!inside) {
        this.zoneTime[z.id] = 0;
        this.warned[z.id] = false;
        continue;
      }
      if (z.allowFlag && this.g.world.flags[z.allowFlag] === S.day(this.g.clock)) continue;
      this.zoneTime[z.id] = (this.zoneTime[z.id] ?? 0) + DT;
      if (Math.floor(this.zoneTime[z.id] * 60) % 12 !== 0) continue; // check 5×/s
      for (const id of z.owners) {
        const n = this.people.get(id);
        if (!n || n.mode === 'talk') continue;
        if (!canSee(this.sim.yard, n, s.x, s.y, s.z)) continue;
        if (!this.warned[z.id]) {
          this.warned[z.id] = true;
          this.people.bark(n, 'Please step back into the lane.', 4);
          this.caption(`${n.def.name}: "Please step back into the lane." (${z.label})`, 'warn');
          (this.g.npcs[id] ??= { met: false, lastTalk: -9999 }).warned = true;
          this.g.world.flags[`amends_${z.household}`] = false;
        } else if (this.zoneTime[z.id] > 4) {
          // stayed after a warning: the household loses trust once, and the story will spread
          const key = `trespass/${z.id}/${S.day(this.g.clock)}`;
          if (!this.g.appliedEvents.includes(key)) {
            this.g.appliedEvents.push(key);
            S.addTrust(this.g, z.household, -1);
            this.g.pendingRumours.push({ about: 'trespass', household: z.household, text: `${n.def.name} says you went into ${z.label} and would not leave.`, at: this.g.clock });
            this.caption(`${n.def.name} will remember this.`, 'warn');
          }
        }
        break;
      }
    }
  }
  private spreadRumours() {
    for (const r of this.g.pendingRumours) if (r.at <= this.g.clock) this.g.world.flags[`rumour_${r.household}`] = true;
  }

  /** Idris at (67,59) recognizes the workshop cord once, if you pass him carrying it. */
  private watchman(t: MotorTelemetry) {
    const q = this.g.quests.second_tally;
    if (q.state !== 'carrying' || q.asked_by_watch !== undefined) return;
    const n = this.people.get('idris');
    if (!n || n.act !== 'work' || n.mode !== 'at' || this.panel) return;
    if (Math.hypot(t.sole[0] - n.x, t.sole[2] - n.z) > 3.5) return;
    q.asked_by_watch = false; // asked once, whatever happens
    this.people.bark(n, 'That cord is from the mat workshop.', 3);
    this.startTalk(n, {
      lineOverride: 'That cord is from the mat workshop. Who sent you down my lane with it?',
      extras: [
        { label: 'Mira did. It is for the ferry house.', go: '', command: 'watch_named' },
        { label: 'That is between me and the sender.', go: '', command: 'watch_declined' },
      ],
    });
  }

  // ── rest ────────────────────────────────────────────────────────────────
  /** Rest h hours on the mat (prompt before crossing a deadline is done by the UI via restWarning). */
  rest(hours: number) {
    const mins = Math.round(hours * 60);
    S.rest(this.g, mins);
    this.people.settle(this.g.clock);
    this.caption(`You rest ${hours} hour${hours > 1 ? 's' : ''}. It is ${S.hhmm(this.g.clock)}.`, 'note');
    this.closePanel();
  }
  restWarning(hours: number): string | null {
    const end = this.g.clock + hours * 60;
    const urgent = this.g.contracts.find((c) => c.state === 'carrying' && c.deadline !== null && c.deadline < end);
    return urgent ? `Resting that long misses the deadline for ${this.contracts.describe(urgent)}.` : null;
  }

  /** Replace the live state with a loaded one (in place, so every system keeps its reference). */
  load(state: GameState) {
    for (const k of Object.keys(this.g)) delete (this.g as any)[k];
    Object.assign(this.g, state);
    const [x, y, z] = state.player.safeAnchor ?? state.player.pos;
    if (this.sim.motor.ride) this.sim.motor.exitRide({ x, y, z });
    if (this.sim.motor.boat) this.sim.motor.exitBoat({ x, y, z });
    this.sim.teleport([x, y, z], state.player.yaw);
    this.people.settle(this.g.clock);
    const ash = this.animals.get('ash');
    [ash.x, ash.y, ash.z] = state.horse.pos;
    ash.yaw = state.horse.yaw;
    ash.mode = state.horse.tied ? 'tied' : 'idle';
    ash.path = [];
    ash.collider.setEnabled(true);
    for (const a of this.animals.list) if (a.id === 'reed' && state.animals.reed.following) a.mode = 'follow';
    this.travel.syncGate();
    this.panel = null;
    this.dialogue = null;
    this.talkingTo = null;
    this.sim.inputLocked = false;
    this.saveState = 'saved';
  }

  /** Replays run the bare movement layer: detach the game's hooks while one plays. */
  setActive(on: boolean) {
    const sim = this.sim;
    sim.interactHook = on ? () => this.interact() : undefined;
    sim.doorGate = on ? (id, opening) => this.doorGate(id, opening) : undefined;
    sim.onKnock = on ? (id) => this.onKnock(id) : undefined;
    sim.afterTick = on ? (t) => this.tick(t) : undefined;
  }

  autosave(important = false) {
    this.g.revision++;
    this.saveState = 'unsaved';
    if (important) this.onAutosave?.();
  }
}

export { PEOPLE };
