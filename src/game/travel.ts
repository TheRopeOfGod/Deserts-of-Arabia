// Travel beyond the village (phase 5–6): riding Ash, the gate, weather, camping, the tollman, road events,
// and witnessed boat thefts (reputation follows witnesses; no omniscient response).
import { GATE, ROCK_BAND_X, wildHeight } from '../simulation/world2';
import { setFixtureEnabled } from '../simulation/world';
import type { MotorTelemetry } from '../motor/motor';
import { Dialogue, type Choice } from './dialogue';
import type { Game } from './game';
import { canSee } from './npcs';
import { HOUSEHOLD } from './people';
import * as S from './state';
import { ROAD_EVENTS, type RoadEvent } from './world2';

const BANDITS: RoadEvent = {
  id: 'bandits',
  where: 'any',
  name: 'Two men on the road',
  role: 'clubs in their sashes',
  line: 'Courier! Your coin, and whatever you carry for others. Quickly now.',
  choices: [
    { label: 'Stand your ground (fight)', command: 'road:bandits_fight' },
    { label: 'Pay them off (up to 3 dirhams)', command: 'road:bandits_pay' },
    { label: 'Run for it', command: 'road:bandits_run' },
  ],
};

export type Weather = 'clear' | 'windy' | 'dust';

const DT = 1 / 60;
const BOAT_HOUSEHOLD: Record<string, string> = { 'Fadil the reed cutter': 'inn', 'Umm Salim': 'shop', 'the ferryman': 'ferry', 'the baker': 'shop' };

export class Travel {
  weather: Weather = 'clear';
  /** 0..1 how thick the dust is (for the view) */
  dust = 0;
  private lastWeatherCheck = -1;
  private lastEvent = -9999;
  private theftsSeen = 0;
  tollAsked = false;
  /** a road event in progress */
  event: RoadEvent | null = null;

  constructor(private game: Game) {
    this.syncGate();
  }
  get g() {
    return this.game.g;
  }
  get sim() {
    return this.game.sim;
  }

  /** The gate opens for good once the first delivery is done ("this local delivery precedes wilderness"). */
  syncGate() {
    const open = this.g.quests.second_tally.state === 'completed';
    if (open && !this.g.world.flags.gateOpen) {
      this.g.world.flags.gateOpen = true;
      S.log(this.g, 'Idris has unbarred the east gate. The road runs on to Thamila: over the dry ridge, or round by the farm road.');
      this.game.caption('The east gate is open now.', 'note');
    }
    setFixtureEnabled(this.sim.yard, 'gate_leaf', !this.g.world.flags.gateOpen);
  }

  // ── riding ───────────────────────────────────────────────────────────────
  /** Mount Ash from the side with room; cancel cleanly if neither side is clear. */
  mount(): string {
    const ash = this.game.animals.get('ash');
    const m = this.sim.motor;
    if (this.g.horse.tied) return 'Ash is tied. Take the lead rope first.';
    if (ash.speed > 0.2) return 'Wait for him to stand still.';
    const side = (s: number) => ({ x: ash.x + Math.cos(ash.yaw) * s * 0.9, y: ash.y + 0.02, z: ash.z - Math.sin(ash.yaw) * s * 0.9 });
    const clear = [side(1), side(-1)].some((p) => m.canStandAt(p));
    if (!clear) return 'There is no room beside him to mount here.';
    m.enterRide({ x: ash.x, y: ash.y + 0.02, z: ash.z }, ash.yaw, this.g.animals.ash.stamina ?? 100);
    ash.mode = 'ridden';
    ash.collider.setEnabled(false);
    S.log(this.g, 'Rode out on Ash.');
    return 'You swing up onto Ash. W/S walk on · Q walk · Shift canter, hold for a gallop · E get down.';
  }
  /** Dismount on the requested side, else the other side, else stay mounted. */
  dismount(): string {
    const m = this.sim.motor;
    if (!m.ride) return '';
    const ash = this.game.animals.get('ash');
    const s = m.sole;
    const side = (k: number) => ({ x: s.x + Math.cos(m.yaw) * k * 1.0, y: s.y + 0.05, z: s.z - Math.sin(m.yaw) * k * 1.0 });
    const spot = [side(1), side(-1)].find((p) => m.canStandAt(p) && this.groundUnder(p));
    if (!spot) return 'No room to get down here — ride on a little.';
    this.g.animals.ash.stamina = m.ride.stamina;
    ash.x = s.x;
    ash.z = s.z;
    ash.y = s.y;
    ash.yaw = m.yaw;
    ash.mode = 'idle';
    ash.collider.setEnabled(true);
    m.exitRide(spot);
    return 'You slide down from Ash.';
  }
  private groundUnder(p: { x: number; y: number; z: number }) {
    const R = this.sim.yard.R;
    const hit = this.sim.yard.world.castRay(new R.Ray({ x: p.x, y: p.y + 0.5, z: p.z }, { x: 0, y: -1, z: 0 }), 1.6, true, R.QueryFilterFlags.EXCLUDE_SENSORS, (0xffff << 16) | 0x0001);
    return !!hit;
  }

  // ── per tick ─────────────────────────────────────────────────────────────
  tick(t: MotorTelemetry) {
    const g = this.g;
    if (this.pendingFight && !this.game.panel) {
      const f = this.pendingFight;
      this.pendingFight = null;
      this.game.combat.start(f.kind, f.count);
    }
    if (!g.world.flags.gateOpen && g.quests.second_tally.state === 'completed') this.syncGate();
    // the ridden horse goes where the rider goes
    if (this.sim.motor.ride) {
      const ash = this.game.animals.get('ash');
      ash.x = t.sole[0];
      ash.y = t.sole[1];
      ash.z = t.sole[2];
      ash.yaw = t.yaw;
      ash.speed = t.actualSpeed;
      ash.gait = { still: 0, back: 1, walk: 1, trot: 2, canter: 3, gallop: 4 }[t.horseGait ?? 'still'] ?? 0;
      g.animals.ash.stamina = t.horseStamina;
    }
    this.weatherTick(t);
    this.tollman(t);
    this.roadEvents(t);
    this.witnessThefts();
    // the ridge band is no place for a horse: say so once when you ride up to it
    if (this.sim.motor.ride && Math.abs(t.sole[0] - ROCK_BAND_X) < 4 && Math.abs(t.sole[2] - 54) < 20 && !g.world.flags.toldBand) {
      g.world.flags.toldBand = true;
      this.game.caption('A step of bare rock crosses the ridge. Ash cannot climb it — go round by the farm road, or leave him and climb.', 'note');
    }
  }

  private inWild(t: MotorTelemetry) {
    return t.sole[0] > GATE.x + 3 && !(t.sole[0] > 462 && t.sole[0] < 560 && t.sole[2] > 26 && t.sole[2] < 96);
  }

  // weather changes on a slow clock (every 2 game hours), deterministic from the seed
  private weatherTick(t: MotorTelemetry) {
    const g = this.g;
    const slot = Math.floor(g.clock / 120);
    if (slot !== this.lastWeatherCheck) {
      this.lastWeatherCheck = slot;
      const m = S.minuteOfDay(g.clock);
      const r = hash(slot * 31 + g.world.weatherSeed);
      const afternoon = m >= 13 * 60 && m < 18 * 60;
      const next: Weather = afternoon && r < 0.28 ? 'dust' : r < 0.55 ? 'windy' : 'clear';
      if (next === 'dust' && this.weather !== 'dust') this.game.caption('A brown haze is building along the ridge to the east. The wind smells of grit.', 'sound');
      if (next !== 'dust' && this.weather === 'dust') this.game.caption('The dust is settling.', 'sound');
      this.weather = next;
    }
    const want = this.weather === 'dust' ? (this.inWild(t) ? 1 : 0.45) : 0;
    this.dust += (want - this.dust) * Math.min(1, DT * 0.15);
    // dust is thirsty work
    if (this.dust > 0.3 && !this.game.paused) g.needs.hydration = S.clamp100(g.needs.hydration - this.dust * (1 / 60) * DT * 60 * 0.004);
  }

  // Marwan stands at the ridge pass by day and asks a fee of anyone crossing
  private tollman(t: MotorTelemetry) {
    const n = this.game.people.get('u_tollman');
    if (!n || n.act !== 'work' || n.mode !== 'at' || this.game.panel) return;
    const d = Math.hypot(t.sole[0] - n.x, t.sole[2] - n.z);
    if (d > 6) {
      if (d > 20) this.tollAsked = false;
      return;
    }
    if (this.tollAsked) return;
    this.tollAsked = true;
    const hasLetter = this.g.contracts.some((c) => c.state === 'carrying' && c.kind === 'confidential');
    const extras: Choice[] = [
      { label: 'Pay the toll (1 dirham)', go: '', command: 'toll:pay' },
      { label: 'Refuse and go back round by the farm road', go: '', command: 'toll:refuse' },
    ];
    if (hasLetter) extras.push({ label: 'Show him the sealed letter as proof of business', go: '', command: 'toll:show' });
    this.game.startTalk(n, { lineOverride: `One dirham to cross the pass${hasLetter ? '. And a courier with a sealed packet — whose business is that?' : '.'}`, extras });
  }

  command(c: string): boolean {
    const g = this.g;
    const d = this.game.dialogue;
    const [k, a] = c.split(':');
    if (k === 'toll') {
      if (a === 'pay') {
        if (g.purse < 1) {
          d?.say('No coin? Then the farm road is free. Go round.', [{ label: 'Leave', go: 'exit' }]);
          return true;
        }
        g.purse -= 1;
        g.world.flags.tollPaid = S.day(g.clock);
        d?.say('The pass is yours today.', [{ label: 'Walk on', go: 'exit' }]);
      } else if (a === 'refuse') {
        d?.say('Then the farm road. It is longer, and it has shade.', [{ label: 'Turn back', go: 'exit' }]);
        // step the player back down the path toward the gate
        const s = this.sim.motor.sole;
        this.sim.teleport([s.x - 6, wildHeight(s.x - 6, s.z) + 0.05, s.z], -Math.PI / 2);
      } else if (a === 'show') {
        const c2 = g.contracts.find((x) => x.state === 'carrying' && x.kind === 'confidential')!;
        g.world.flags[`breach_${c2.id}`] = true;
        S.addTrust(g, HOUSEHOLD[c2.from] ?? 'shop', -1);
        g.world.flags.tollPaid = S.day(g.clock);
        S.log(g, `Showed the sealed letter to the tollman on the ridge. He let me pass for nothing — and he will remember whose seal it was.`);
        d?.say('Warda’s seal. Interesting. Pass, then — no charge.', [{ label: 'Walk on', go: 'exit' }]);
      }
      return true;
    }
    if (k === 'road') {
      const s = this.sim.motor.sole;
      switch (a) {
        case 'rival_pay':
          if (g.purse < 1) d?.say('No coin, no gully.', [{ label: 'Leave', go: 'exit' }]);
          else {
            g.purse -= 1;
            // a real shortcut: through the gully to the far side of the ridge band
            this.sim.teleport([Math.min(ROCK_BAND_X + 14, s.x + 40), wildHeight(Math.min(ROCK_BAND_X + 14, s.x + 40), 60) + 0.1, 60], Math.PI / 2);
            this.g.clock += 10;
            d?.say('Through here — mind your head. There. Past the rock already.', [{ label: 'Thank her', go: 'exit' }]);
          }
          break;
        case 'rival_no':
          d?.say('Suit yourself. See you at the well!', [{ label: 'Leave', go: 'exit' }]);
          break;
        case 'shade_give': {
          const r = S.drink({ ...g, needs: { ...g.needs } } as S.GameState); // just checks there is water
          if (!r.ok) {
            d?.say('Your skin is dry too. Then the well, friend, the well.', [{ label: 'Leave', go: 'exit' }]);
            break;
          }
          const skin = g.items.find((x) => x.item === 'waterskin' && (x.water_l ?? 0) > 0)!;
          skin.water_l = Math.max(0, +(skin.water_l! - 0.25).toFixed(4));
          S.addTrust(g, 'upland', 1);
          S.log(g, 'Shared water with an old traveller on the farm road. He is from Thamila, it turns out.');
          d?.say('God keep you. Tell them at Thamila that old Ghanim sent you — they will treat you well.', [{ label: 'Leave', go: 'exit' }]);
          break;
        }
        case 'shade_point':
          d?.say('The well. Yes. I will rest, then go.', [{ label: 'Leave', go: 'exit' }]);
          break;
        case 'shade_leave':
          d?.say('…', [{ label: 'Leave', go: 'exit' }]);
          break;
        case 'dust_wait':
          S.rest(g, 60);
          this.weather = 'windy';
          this.dust = 0.3;
          this.game.people.settle(g.clock);
          d?.say('You crouch in the lee of a rock with your face wrapped until the worst has passed.', [{ label: 'Go on', go: 'exit' }]);
          break;
        case 'dust_push':
          g.needs.hydration = S.clamp100(g.needs.hydration - 6);
          d?.say('You wrap your face and walk into it. Grit in the teeth; the path comes and goes.', [{ label: 'Go on', go: 'exit' }]);
          break;
        case 'thief_give': {
          const c2 = g.contracts.find((x) => x.state === 'carrying' && x.kind === 'valuable');
          if (c2) {
            S.removeItem(g, c2.item, 1);
            c2.state = 'failed';
            S.addTrust(g, HOUSEHOLD[c2.from] ?? 'inn', -1);
            S.log(g, 'Robbed on the road at night. I handed over the purse to keep my skin. I will have to tell the sender.');
          }
          d?.say('Sensible. Off you go.', [{ label: 'Leave', go: 'exit' }]);
          break;
        }
        case 'thief_run':
          if (g.needs.stamina > 50 || this.sim.motor.ride) {
            S.log(g, 'A man stepped out on the farm road at night. I ran and lost him in the palms.');
            d?.say('You bolt into the dark between the palms. Footsteps, a curse — then nothing.', [{ label: 'Keep going', go: 'exit' }]);
          } else {
            d?.say('You are too winded to outrun him. He blocks the path, waiting.', [
              { label: 'Hand over the purse', go: '', command: 'road:thief_give' },
              { label: 'Talk your way out', go: '', command: 'road:thief_talk' },
            ]);
          }
          break;
        case 'thief_fight':
          this.pendingFight = { kind: 'thief', count: 1 };
          d?.say('“Have it your way.” He pulls a stick from his sash.', [{ label: 'Raise your staff', go: 'exit' }]);
          break;
        case 'bandits_fight':
          this.pendingFight = { kind: 'bandits', count: 2 };
          d?.say('They spread apart, one to each side of the road.', [{ label: 'Raise your staff', go: 'exit' }]);
          break;
        case 'bandits_pay': {
          const fee = Math.min(g.purse, 3);
          g.purse -= fee;
          S.log(g, `Paid ${fee} dirham${fee === 1 ? '' : 's'} to two men who blocked the road.`);
          d?.say(fee ? 'Wise. The road is yours.' : 'Empty? Go on, then — nothing to take.', [{ label: 'Walk on', go: 'exit' }]);
          break;
        }
        case 'bandits_run':
          if (g.needs.stamina > 40 || this.sim.motor.ride) {
            S.log(g, 'Two men blocked the road. I turned and ran, and they did not follow far.');
            d?.say(this.sim.motor.ride ? 'Ash leaps away; they are left shouting in the dust.' : 'You turn and run. Shouts, stones — then only your own breath.', [{ label: 'Keep going', go: 'exit' }]);
          } else {
            this.pendingFight = { kind: 'bandits', count: 2 };
            d?.say('You are too winded. They are on you before you have gone ten steps.', [{ label: 'Raise your staff', go: 'exit' }]);
          }
          break;
        case 'thief_talk':
          S.log(g, 'Talked a would-be thief out of it on the farm road: told him the purse was promised to Hind of Thamila, and that she knows my face.');
          d?.say('“Hind’s, is it.” He spits. “Then go on. I never saw you.”', [{ label: 'Go on', go: 'exit' }]);
          break;
      }
      return true;
    }
    return false;
  }

  /** a fight agreed to in a road conversation starts once the conversation closes */
  pendingFight: { kind: 'thief' | 'bandits'; count: number } | null = null;

  // a shared cooldown; each event has an exit; they happen only out on the road
  private roadEvents(t: MotorTelemetry) {
    const g = this.g;
    if (this.game.panel || this.game.combat.active || !this.inWild(t)) return;
    if (g.clock - this.lastEvent < 180) return;
    if (Math.floor(g.clock) % 3 !== 0 || Math.random() > 0.004) return;
    const m = S.minuteOfDay(g.clock);
    const onFarm = Math.abs(t.sole[2] - 112) < 16;
    const valuable = g.contracts.some((c) => c.state === 'carrying' && c.kind === 'valuable');
    let ev: RoadEvent | null = null;
    if (valuable && onFarm && (m > 20 * 60 || m < 5 * 60))
      ev = { id: 'thief', where: 'farm', name: 'A man in the dark', role: 'between the palms', line: 'That purse at your belt looks heavy. I will carry it for you.', choices: [{ label: 'Run for it', command: 'road:thief_run' }, { label: 'Hand it over', command: 'road:thief_give' }, { label: 'Talk', command: 'road:thief_talk' }, { label: 'Stand your ground (fight)', command: 'road:thief_fight' }] };
    else if (!g.world.flags[`bandits_${S.day(g.clock)}`] && (valuable || m > 19 * 60 || m < 5 * 60 || g.purse >= 6) && Math.random() < 0.4) {
      g.world.flags[`bandits_${S.day(g.clock)}`] = true;
      ev = BANDITS;
    }
    else if (this.weather === 'dust' && !g.world.flags[`dust_${S.day(g.clock)}`]) {
      ev = ROAD_EVENTS.find((e) => e.id === 'dust')!;
      g.world.flags[`dust_${S.day(g.clock)}`] = true;
    } else {
      const pool = ROAD_EVENTS.filter((e) => e.id !== 'dust' && (e.where === 'any' || (e.where === 'farm') === onFarm) && !g.world.flags[`ev_${e.id}`]);
      if (pool.length) ev = pool[Math.floor(Math.random() * pool.length)];
    }
    if (!ev) return;
    this.lastEvent = g.clock;
    g.world.flags[`ev_${ev.id}`] = true;
    this.open(ev);
  }

  /** Show a road event as a conversation with a stranger (or the weather). */
  open(ev: RoadEvent) {
    const d = new Dialogue({ speaker: 'road', facts: new Set(), contexts: new Set(), extras: [], lineFor: () => ev.line, nameOverride: { name: ev.name, role: ev.role } });
    d.say(ev.line, ev.choices.map((c) => ({ label: c.label, go: '', command: c.command })));
    this.event = ev;
    this.game.dialogue = d;
    this.game.panel = 'dialogue';
    this.sim.inputLocked = true;
    this.game.caption(ev.id === 'dust' ? 'The wind rises.' : `${ev.name} calls out to you.`, 'sound');
  }

  // boats taken in front of people: the owner's household hears of it at the next schedule change
  private witnessThefts() {
    const th = this.sim.thefts;
    while (this.theftsSeen < th.length) {
      const t = th[this.theftsSeen++];
      const s = this.sim.motor.sole;
      const witness = this.game.people.list.find((n) => canSee(this.sim.yard, n, s.x, s.y, s.z, 25));
      if (!witness) continue;
      const hh = BOAT_HOUSEHOLD[t.owner] ?? 'village';
      S.addTrust(this.g, hh, -1);
      this.g.pendingRumours.push({ about: 'theft', household: hh, text: `${witness.def.name} saw you take ${t.owner}'s boat. People are talking.`, at: this.g.clock });
      this.game.people.bark(witness, 'Hey — that boat is not yours!', 3);
      this.game.caption(`${witness.def.name} saw you take ${t.owner}'s boat.`, 'warn');
    }
  }

  /** Can a camp go here? Dry, level, open ground away from doorways, flood channels and the villages. */
  campCheck(t: MotorTelemetry): { ok: boolean; why?: string; info: string } {
    const [x, y, z] = t.sole;
    const info = `Wind: ${this.weather === 'clear' ? 'still' : this.weather}. ${this.game.inShade ? 'In shade.' : 'Open to the sun.'} ${Math.abs(z - 112) < 10 || Math.abs(z - 54) < 8 ? 'Right beside the road.' : 'Away from the road.'}`;
    if (t.state !== 'ground' || !t.grounded) return { ok: false, why: 'Find solid ground first.', info };
    if (x < 102 || (x > 462 && x < 560 && z > 26 && z < 96)) return { ok: false, why: 'Not inside a village — camp out on open ground.', info };
    if ((t.groundAngleDeg ?? 0) > 12) return { ok: false, why: 'Too steep to sleep on.', info };
    if (Math.abs(x - 248) < 8 && z > 80) return { ok: false, why: 'This is a flood channel. Water comes down it without warning.', info };
    if (x < 214 && z < 18) return { ok: false, why: 'Too close to the river bank.', info };
    if (y < -0.1) return { ok: false, why: 'The ground is wet here.', info };
    for (const d of this.sim.yard.doors) if (Math.hypot(d.def.hinge[0] - x, d.def.hinge[2] - z) < 8) return { ok: false, why: 'Too close to someone’s doorway.', info };
    return { ok: true, info };
  }
}

function hash(n: number) {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
