// Road combat (2026-12-19 remake): bandits on the open road, fought with the controls the owner chose —
// left click parry, Space ×2 + direction dodge roll — plus F to strike with the staff.
//
// Rules
//   • Bandits telegraph every swing: a 0.6 s wind-up ("raises his club"), then a short live window.
//   • Parry during the live window → clang, the bandit staggers (open for a heavy blow).
//   • Dodging during the live window → clean miss.  Otherwise the blow lands (health −16).
//   • F strikes: a staggered bandit takes a heavy blow; otherwise he may block (he is on guard).
//   • Nobody is killed. Bandits lose resolve and run; Sami, beaten down, loses the purse and wakes later.
//   • Running far enough away ends the fight (they give up the chase on foot; a horse always outruns them).
// Headless-testable: no rendering here; the view reads `bandits` and `events`.
import type { MotorTelemetry } from '../motor/motor';
import type { Game } from './game';
import * as S from './state';
import { HOUSEHOLD } from './people';
import { wildHeight } from '../simulation/world2';

export type BanditState = 'approach' | 'guard' | 'windup' | 'swing' | 'recover' | 'stagger' | 'flee' | 'gone';
export interface Bandit {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  resolve: number; // 0..100; at 0 he runs
  state: BanditState;
  t: number; // time in state
  cooldown: number;
  landed: boolean; // this swing already resolved
  hitBy: number; // last player swing id that hit him
  speed: number;
  clip: string;
}

export const COMBAT = {
  windup: 0.6,
  swing: 0.2,
  recover: 0.7,
  stagger: 1.5,
  reach: 2.0, // m: a club or stick
  playerReach: 2.1, // m: Sami's staff
  damage: 16,
  heavy: 45, // resolve lost to a blow on a staggered bandit
  light: 14,
  parryCost: 12, // a parried bandit's resolve
  giveUpDistance: 28,
  knockedDownAt: 15,
};

export type CombatEvent = 'windup' | 'swing' | 'clang' | 'miss' | 'hurt' | 'hit' | 'block' | 'stagger' | 'flee' | 'won' | 'lost' | 'escaped' | 'strike';

export class Combat {
  bandits: Bandit[] = [];
  active = false;
  outcome: 'won' | 'lost' | 'escaped' | null = null;
  /** events since the last drain (sound and captions) */
  events: CombatEvent[] = [];
  private swingId = 0;
  private prevStrike: MotorTelemetry['strike'] = null;
  private seed = 1;
  private kind: 'thief' | 'bandits' = 'bandits';
  constructor(private game: Game) {}

  private rand() {
    // deterministic per fight (tests replay the same fight)
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Start a fight: bandits step out a few metres ahead of Sami. */
  start(kind: 'thief' | 'bandits', count: number, seed = 7) {
    const s = this.game.sim.motor.sole;
    const yaw = this.game.sim.motor.yaw;
    this.kind = kind;
    this.seed = seed;
    this.bandits = [];
    const names = kind === 'thief' ? ['The man in the dark'] : ['A bandit with a club', 'His companion'];
    for (let i = 0; i < count; i++) {
      const a = yaw + (i === 0 ? 0 : i % 2 ? 0.8 : -0.8);
      const x = s.x + Math.sin(a) * 6,
        z = s.z + Math.cos(a) * 6;
      this.bandits.push({ id: `bandit_${i}`, name: names[i] ?? names[names.length - 1], x, z, y: this.groundY(x, z), yaw: a + Math.PI, resolve: kind === 'thief' ? 70 : 100, state: 'approach', t: 0, cooldown: 0.8 + i * 1.2, landed: false, hitBy: -1, speed: 0, clip: 'Sword_Idle' });
    }
    this.active = true;
    this.outcome = null;
    this.game.caption(count > 1 ? 'Two men close in on the road. Left click to parry when one swings · F to strike · Space ×2 + direction to roll away.' : 'He comes at you with a stick. Left click to parry when he swings · F to strike · Space ×2 + direction to roll away.', 'warn', 8);
  }

  private groundY(x: number, z: number) {
    return x > 100 ? wildHeight(x, z) : 0;
  }

  tick(t: MotorTelemetry, dt: number) {
    if (!this.active) return;
    const g = this.game.g;
    const px = t.sole[0],
      pz = t.sole[2];
    // a new player swing?
    if (t.strike && !this.prevStrike) {
      this.swingId++;
      this.events.push('strike');
    }
    this.prevStrike = t.strike ?? null;
    const attacking = this.bandits.some((b) => b.state === 'windup' || b.state === 'swing');
    let nearest = Infinity;
    for (const b of this.bandits) {
      if (b.state === 'gone') continue;
      b.t += dt;
      const dx = px - b.x,
        dz = pz - b.z;
      const d = Math.hypot(dx, dz);
      nearest = Math.min(nearest, d);
      const face = Math.atan2(dx, dz);
      let move = 0,
        side = 0;
      switch (b.state) {
        case 'approach':
          b.clip = 'Jog_Fwd_Loop';
          b.yaw = face;
          move = d > 1.7 ? (d > 8 ? 4.2 : 3.2) : 0;
          if (d <= 1.8) this.set(b, 'guard');
          break;
        case 'guard':
          b.clip = 'Sword_Idle';
          b.yaw = face;
          b.cooldown -= dt;
          if (d > 2.4) this.set(b, 'approach');
          else {
            side = Math.sin(b.t * 0.9 + (b.id === 'bandit_0' ? 0 : 2)) * 0.9; // circle a little
            if (d < 1.3) move = -1.2; // keep room to swing
            if (b.cooldown <= 0 && !attacking && d < COMBAT.reach + 0.3) {
              this.set(b, 'windup');
              this.events.push('windup');
              this.game.caption(`${b.name} raises his club!`, 'warn', 1.6);
            }
          }
          break;
        case 'windup':
          b.clip = 'TreeChopping_Loop'; // an overhead two-handed downswing reads as a club blow
          b.yaw = face; // tracks you until the swing commits
          if (b.t >= COMBAT.windup) {
            this.set(b, 'swing');
            this.events.push('swing');
          }
          break;
        case 'swing':
          if (!b.landed) {
            // the live window: does the blow reach, and how did Sami answer it?
            const inFront = Math.cos(face - b.yaw) > 0.5;
            if (d <= COMBAT.reach && inFront) {
              if (t.parry === 'active') {
                b.landed = true;
                b.resolve -= COMBAT.parryCost;
                this.events.push('clang', 'stagger');
                this.set(b, 'stagger');
                this.game.caption('Parried! He staggers — strike now (F).', 'note', 2);
                break;
              }
              if (t.dodging) {
                b.landed = true;
                this.events.push('miss');
              } else if (b.t >= COMBAT.swing * 0.6) {
                b.landed = true;
                g.needs.health = S.clamp100(g.needs.health - COMBAT.damage);
                this.events.push('hurt');
              }
            }
          }
          if (b.state === 'swing' && b.t >= COMBAT.swing) {
            if (!b.landed) this.events.push('miss');
            this.set(b, 'recover');
          }
          break;
        case 'recover':
          b.clip = 'Sword_Idle';
          if (b.t >= COMBAT.recover) {
            b.cooldown = 1.1 + this.rand() * 1.4;
            this.set(b, 'guard');
          }
          break;
        case 'stagger':
          b.clip = 'Hit_Chest';
          move = -0.6;
          if (b.t >= COMBAT.stagger) {
            b.cooldown = 0.9 + this.rand();
            this.set(b, b.resolve <= 0 ? 'flee' : 'guard');
            if (b.resolve <= 0) this.events.push('flee');
          }
          break;
        case 'flee':
          b.clip = 'Sprint_Loop';
          b.yaw = face + Math.PI;
          move = 5.5;
          if (b.t > 4) this.set(b, 'gone');
          break;
      }
      // Sami's staff: one hit per swing, the bandit in front within reach
      if (t.strike === 'active' && b.hitBy !== this.swingId && b.state !== 'flee' && d <= COMBAT.playerReach) {
        const myYaw = this.game.sim.motor.yaw;
        const toB = Math.atan2(b.x - px, b.z - pz);
        if (Math.cos(toB - myYaw) > 0.55) {
          b.hitBy = this.swingId;
          if (b.state === 'stagger' || b.state === 'recover' || b.state === 'windup') {
            b.resolve -= b.state === 'stagger' ? COMBAT.heavy : COMBAT.light + 6;
            this.events.push('hit');
            this.set(b, 'stagger');
            b.t = COMBAT.stagger * 0.5;
          } else if (this.rand() < 0.55) {
            this.events.push('block'); // he is on guard
            b.cooldown = Math.min(b.cooldown, 0.35); // and answers quickly
          } else {
            b.resolve -= COMBAT.light;
            this.events.push('hit');
          }
          if (b.resolve <= 0 && (b.state as BanditState) !== 'flee') {
            this.set(b, 'flee');
            this.events.push('flee');
            this.game.caption(`${b.name} has had enough and runs.`, 'note', 2.5);
          }
        }
      }
      // move on the ground, never through Sami
      if (move || side) {
        const fx = Math.sin(b.yaw),
          fz = Math.cos(b.yaw);
        b.x += (fx * move + fz * side) * dt;
        b.z += (fz * move - fx * side) * dt;
      }
      const d2 = Math.hypot(px - b.x, pz - b.z);
      if (d2 < 0.85 && b.state !== 'flee') {
        b.x = px - ((px - b.x) / (d2 || 1)) * 0.85;
        b.z = pz - ((pz - b.z) / (d2 || 1)) * 0.85;
      }
      b.speed = Math.abs(move) + Math.abs(side);
      b.y = this.groundY(b.x, b.z);
    }
    // bandits keep apart
    for (const a of this.bandits)
      for (const b of this.bandits)
        if (a !== b && a.state !== 'gone' && b.state !== 'gone') {
          const d = Math.hypot(a.x - b.x, a.z - b.z);
          if (d < 1.1 && d > 0) {
            const k = ((1.1 - d) / d) * 0.5;
            a.x += (a.x - b.x) * k;
            a.z += (a.z - b.z) * k;
          }
        }
    // endings
    const standing = this.bandits.filter((b) => b.state !== 'gone' && b.state !== 'flee');
    if (!standing.length) return this.end('won');
    if (g.needs.health <= COMBAT.knockedDownAt) return this.end('lost');
    if (nearest > COMBAT.giveUpDistance || (this.game.sim.motor.ride && nearest > 12)) return this.end('escaped');
  }

  private set(b: Bandit, s: BanditState) {
    b.state = s;
    b.t = 0;
    if (s === 'swing') b.landed = false;
  }

  end(o: 'won' | 'lost' | 'escaped') {
    const g = this.game.g;
    this.active = false;
    this.outcome = o;
    this.events.push(o);
    for (const b of this.bandits) if (b.state !== 'gone') b.state = 'flee';
    if (o === 'won') {
      S.addTrust(g, 'upland', 1);
      S.log(g, this.kind === 'thief' ? 'A man tried to rob me on the farm road at night. I stood my ground with the staff and he ran.' : 'Two men tried to rob me on the road. I held them off with my staff until they ran. Word of it will reach Thamila.');
      this.game.caption('They are gone. You are shaking, but whole.', 'note', 5);
    } else if (o === 'escaped') {
      S.log(g, 'Robbers on the road. I got away from them.');
      this.game.caption('You have left them behind.', 'note', 4);
    } else {
      // beaten down: they take what is worth taking, and Sami comes to later
      const c2 = g.contracts.find((x) => x.state === 'carrying' && x.kind === 'valuable');
      if (c2) {
        S.removeItem(g, c2.item, 1);
        c2.state = 'failed';
        S.addTrust(g, HOUSEHOLD[c2.from] ?? 'inn', -1);
      }
      const took = Math.ceil(g.purse / 2);
      g.purse -= took;
      g.needs.health = 30;
      S.rest(g, 40);
      S.log(g, `Beaten down by robbers on the road. They took ${took} dirham${took === 1 ? '' : 's'}${c2 ? ' and the purse I was carrying' : ''}. I came to in the dust.`);
      this.game.caption(`You come to in the dust. They took ${took} dirham${took === 1 ? '' : 's'}${c2 ? ' and the purse you carried' : ''}.`, 'warn', 6);
    }
  }

  /** Remove events (the view and sound read them once). */
  drain() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
