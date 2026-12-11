// Reedbank animals (fixed tick). Fig the stray cat, Reed the stray dog, Ash the horse.
//  Fig  — sleeps on the warm shop sill, moves into shade at noon, wanders the lane in the afternoon. Wary: backs
//         away from a fast approach; offered food, eats only once you step back. Trust grows once per game day.
//  Reed — follows the ferry crew's day: at the landing by day, beside the ferry rope at night. Sniffs and watches.
//         Kind encounters (feeding) on three separate game days → he'll follow you if invited.
//  Ash  — your horse. Tied at the post by the stable at dawn, drinks at the trough. Call → head turns and he walks
//         to you by the nav path when reachable. Lead at walking pace; feed, water, groom, tie, ride (phase 5).
import type { YardWorld } from '../simulation/world';
import { NPC_GROUPS } from '../simulation/world';
import { findPath, heightAt, type NavGrid } from './nav';
import { turn } from './npcs';
import { day, minuteOfDay, type GameState } from './state';

const DT = 1 / 60;

export type Species = 'cat' | 'dog' | 'horse';
export type AnimalMode = 'idle' | 'walk' | 'rest' | 'eat' | 'drink' | 'follow' | 'lead' | 'backoff' | 'approach' | 'ridden' | 'tied';

export interface Animal {
  id: string;
  species: Species;
  name: string;
  x: number;
  z: number;
  y: number;
  yaw: number;
  mode: AnimalMode;
  path: [number, number][];
  speed: number;
  /** gait for the avatar: 0 still, 1 walk, 2 trot, 3 canter, 4 gallop */
  gait: number;
  /** ear/head attention toward the player (0..1) and a lowered head (eating/drinking/sniffing) */
  attention: number;
  headDown: number;
  /** tail up (relaxed/confident) 0..1 */
  tailUp: number;
  /** seconds left in the current timed action (eating …) */
  timer: number;
  target?: [number, number];
  body: any;
  collider: any;
  /** what the player last observed (subtitle) */
  note?: string;
  noteT: number;
}

const SPOT = {
  fig_sill: [42.2, 57.75] as [number, number],
  fig_shade: [39.4, 58.4] as [number, number],
  fig_lane: [47.0, 63.4] as [number, number],
  reed_ferry: [79.0, 15.6] as [number, number],
  reed_rope: [83.6, 14.4] as [number, number],
  ash_post: [24.2, 73.4] as [number, number],
  ash_trough: [18.0, 59.9] as [number, number],
};

export class Animals {
  list: Animal[] = [];
  constructor(private y: YardWorld, private navFor: (x: number, z: number) => NavGrid, private g: GameState) {
    const R = y.R;
    const mk = (id: string, species: Species, name: string, x: number, z: number, yaw: number, r: number, h: number) => {
      const body = y.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, h, z));
      const collider = y.world.createCollider(R.ColliderDesc.capsule(species === 'horse' ? 0.75 : 0.1, r).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setCollisionGroups(NPC_GROUPS), body);
      const a: Animal = { id, species, name, x, z, y: 0, yaw, mode: 'idle', path: [], speed: 0, gait: 0, attention: 0, headDown: 0, tailUp: 0.5, timer: 0, body, collider, noteT: 0 };
      this.list.push(a);
      return a;
    };
    mk('fig', 'cat', 'Fig', ...SPOT.fig_sill, 0, 0.1, 0.18);
    mk('reed', 'dog', 'Reed', ...SPOT.reed_ferry, Math.PI, 0.18, 0.4);
    const h = g.horse;
    const ash = mk('ash', 'horse', 'Ash', h.pos[0], h.pos[2], h.yaw, 0.38, 1.1);
    ash.mode = h.tied ? 'tied' : 'idle';
  }
  get(id: string) {
    return this.list.find((a) => a.id === id)!;
  }

  note(a: Animal, text: string, s = 3.5) {
    a.note = text;
    a.noteT = s;
  }

  private goTo(a: Animal, x: number, z: number) {
    const p = findPath(this.navFor(a.x, a.z), a.x, a.z, x, z);
    if (!p || !p.length) return false;
    p[p.length - 1] = [x, z];
    a.path = p;
    return true;
  }

  /** speed by species and gait */
  private walkSpeed(a: Animal) {
    return a.species === 'cat' ? 0.7 : a.species === 'dog' ? 1.2 : 1.5;
  }

  tick(clock: number, player: { x: number; z: number; speed: number }, riding: boolean) {
    const m = minuteOfDay(clock);
    for (const a of this.list) {
      if (a.noteT > 0) a.noteT -= DT;
      if (a.timer > 0) a.timer -= DT;
      const st = this.g.animals[a.id];
      const dp = Math.hypot(player.x - a.x, player.z - a.z);
      // attention: ears/head toward the player when close
      a.attention += ((dp < 6 ? 1 : 0) - a.attention) * 0.05;
      if (a.mode === 'ridden') continue; // the rider drives the horse (phase 5)

      if (a.species === 'cat') this.cat(a, m, dp, player, st.trust);
      else if (a.species === 'dog') this.dog(a, m, dp, player, st);
      else this.horse(a, m, dp, player);
      this.move(a, player);
    }
    void riding;
  }

  private cat(a: Animal, m: number, dp: number, player: { x: number; z: number; speed: number }, trust: number) {
    a.tailUp = Math.min(1, 0.2 + trust * 0.27);
    if (a.mode === 'eat') {
      a.headDown = 1;
      if (a.timer <= 0) a.mode = 'idle';
      return;
    }
    if (a.mode === 'approach') {
      // comes to the offered food once you've stepped back
      if (a.timer <= 0) a.mode = 'idle';
      if (!a.path.length) {
        a.mode = 'eat';
        a.timer = 6;
        this.note(a, 'Fig eats, one eye on you.');
      }
      return;
    }
    // wary: a fast approach within 2.2 m sends her off
    if (dp < 2.2 && (player.speed > 2.2 || trust < 1) && a.mode !== 'backoff' && !(trust >= 2 && player.speed < 1.6)) {
      const ax = a.x - player.x,
        az = a.z - player.z;
      const L = Math.hypot(ax, az) || 1;
      if (this.goTo(a, a.x + (ax / L) * 3, a.z + (az / L) * 3)) {
        a.mode = 'backoff';
        this.note(a, trust < 1 ? 'Fig slips away and watches from a distance.' : 'Fig steps out of your way.');
      }
      return;
    }
    if (a.mode === 'backoff' && a.path.length) return;
    // daily places: sill at night and morning, shade at noon, lane in the afternoon
    const want = m < 11 * 60 || m >= 19 * 60 ? SPOT.fig_sill : m < 16 * 60 ? SPOT.fig_shade : SPOT.fig_lane;
    const d = Math.hypot(want[0] - a.x, want[1] - a.z);
    if (d > 0.6 && !a.path.length) this.goTo(a, want[0], want[1]);
    a.mode = a.path.length ? 'walk' : want === SPOT.fig_sill ? 'rest' : 'idle';
  }

  private dog(a: Animal, m: number, dp: number, player: { x: number; z: number; speed: number }, st: GameState['animals'][string]) {
    a.tailUp = Math.min(1, 0.3 + st.trust * 0.2);
    if (a.mode === 'eat') {
      a.headDown = 1;
      if (a.timer <= 0) a.mode = st.following ? 'follow' : 'idle';
      return;
    }
    if (st.following) {
      a.mode = 'follow';
      if (dp > 2.6 && (!a.path.length || a.timer <= 0)) {
        const ax = player.x - a.x,
          az = player.z - a.z;
        const L = Math.hypot(ax, az) || 1;
        this.goTo(a, player.x - (ax / L) * 1.8, player.z - (az / L) * 1.8);
        a.timer = 0.8;
      }
      if (dp < 1.6) a.path = [];
      return;
    }
    // never forces proximity: keeps ~1.5 m unless trusted
    if (dp < 1.4 && st.trust < 2 && a.mode !== 'backoff') {
      const ax = a.x - player.x,
        az = a.z - player.z;
      const L = Math.hypot(ax, az) || 1;
      if (this.goTo(a, a.x + (ax / L) * 2, a.z + (az / L) * 2)) a.mode = 'backoff';
      return;
    }
    if (a.mode === 'backoff' && a.path.length) return;
    const want = m >= 6 * 60 && m < 18 * 60 ? SPOT.reed_ferry : SPOT.reed_rope;
    if (Math.hypot(want[0] - a.x, want[1] - a.z) > 0.8 && !a.path.length) this.goTo(a, want[0], want[1]);
    a.mode = a.path.length ? 'walk' : m >= 22 * 60 || m < 6 * 60 ? 'rest' : 'idle';
    // sniffing the ground now and then
    a.headDown = a.mode === 'idle' && Math.floor(m / 3) % 4 === 0 ? 0.8 : 0;
  }

  private horse(a: Animal, m: number, dp: number, player: { x: number; z: number; speed: number }) {
    const h = this.g.horse;
    if (a.mode === 'eat' || a.mode === 'drink') {
      a.headDown = 1;
      if (a.timer <= 0) a.mode = h.tied ? 'tied' : 'idle';
      return;
    }
    if (a.mode === 'lead') {
      // follows at walking pace, 1.6 m behind
      if (dp > 2.0 && (!a.path.length || a.timer <= 0)) {
        const ax = player.x - a.x,
          az = player.z - a.z;
        const L = Math.hypot(ax, az) || 1;
        this.goTo(a, player.x - (ax / L) * 1.6, player.z - (az / L) * 1.6);
        a.timer = 0.6;
      }
      if (dp < 1.7) a.path = [];
      if (dp > 14) {
        a.mode = 'idle';
        this.note(a, 'Ash stops: you walked on too far.');
      }
      return;
    }
    if (a.mode === 'approach') {
      if (!a.path.length || dp < 2.2) {
        a.path = [];
        a.mode = 'idle';
      }
      return;
    }
    if (a.mode === 'tied') {
      a.headDown = Math.floor(m / 4) % 5 === 0 ? 0.7 : 0; // grazes the odd stalk at the post
      return;
    }
    a.mode = a.path.length ? 'walk' : 'idle';
  }

  private move(a: Animal, player: { x: number; z: number }) {
    if (a.path.length) {
      const [tx, tz] = a.path[0];
      const dx = tx - a.x,
        dz = tz - a.z;
      const d = Math.hypot(dx, dz);
      let sp = this.walkSpeed(a);
      if (a.mode === 'backoff') sp *= 1.8;
      if (a.mode === 'follow' || a.mode === 'lead') sp = Math.min(sp * 1.3, Math.max(sp, Math.hypot(player.x - a.x, player.z - a.z) - 1));
      const step = Math.min(d, sp * DT);
      a.x += (dx / Math.max(d, 1e-6)) * step;
      a.z += (dz / Math.max(d, 1e-6)) * step;
      a.speed = sp;
      a.gait = sp > 3 ? 2 : 1;
      a.yaw = turn(a.yaw, Math.atan2(dx, dz), (a.species === 'horse' ? 2.5 : 6) * DT);
      if (d < 0.1) a.path.shift();
      if (!a.path.length && a.mode === 'backoff') a.mode = 'idle';
    } else {
      a.speed = 0;
      a.gait = 0;
      if (a.mode !== 'eat' && a.mode !== 'drink') a.headDown *= 0.97;
      // face the player a little when attentive and idle
      if ((a.mode === 'idle' || a.mode === 'tied') && a.attention > 0.6) {
        const want = Math.atan2(player.x - a.x, player.z - a.z);
        a.yaw = turn(a.yaw, want, 0.4 * DT);
      }
    }
    const h = heightAt(this.navFor(a.x, a.z), a.x, a.z);
    if (h != null) a.y += (h - a.y) * 0.3;
    const lift = a.species === 'horse' ? 1.1 : a.species === 'dog' ? 0.4 : 0.18;
    a.body.setNextKinematicTranslation({ x: a.x, y: a.y + lift, z: a.z });
    const q = { x: 0, y: Math.sin(a.yaw / 2), z: 0, w: Math.cos(a.yaw / 2) };
    // capsule lies along the body (local z after rotating the vertical capsule by 90° about x)
    const rx = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
    a.body.setNextKinematicRotation(mulQ(q, rx));
  }

  // ── player actions (validated; return a line for the subtitle) ─────────────────────────
  talk(a: Animal): string {
    a.attention = 1;
    if (a.species === 'cat') return this.g.animals.fig.trust >= 2 ? 'Fig blinks slowly at you, tail high.' : 'Fig turns one ear toward you. The rest of her stays where it is.';
    if (a.species === 'dog') return this.g.animals.reed.trust >= 2 ? 'Reed comes to sniff your hand, tail swinging low.' : 'Reed watches you, nose working, from where he stands.';
    return 'Ash turns an ear toward your voice.';
  }

  /** Offer food. Cats and dogs: once per game day counts toward trust. */
  feed(a: Animal, playerPos: { x: number; z: number }): { ok: boolean; text: string; item?: string } {
    const st = this.g.animals[a.id];
    const today = day(this.g.clock);
    if (a.species === 'horse') return { ok: false, text: '' };
    const fedToday = st.days.includes(today);
    a.mode = 'approach';
    a.timer = 8;
    // the animal comes to a spot 1 m from where you stood (it needs you to step back first if wary)
    const ax = playerPos.x - a.x,
      az = playerPos.z - a.z;
    const L = Math.hypot(ax, az) || 1;
    this.goTo(a, playerPos.x - (ax / L) * 0.9, playerPos.z - (az / L) * 0.9);
    if (!fedToday) {
      st.days.push(today);
      st.trust = Math.min(3, st.trust + 1);
      st.lastFed = this.g.clock;
    }
    if (a.species === 'cat') return { ok: true, item: 'dates', text: st.trust < 1 ? 'You set a piece down and step back. Fig waits until you do.' : fedToday ? 'Fig eats it — she has already had her share from you today.' : 'Fig comes for it, a little closer than yesterday.' };
    const kindDays = st.days.length;
    return { ok: true, item: 'bread', text: fedToday ? 'Reed takes it politely. Nothing more to prove today.' : kindDays >= 3 ? 'Reed eats, then sits and looks at you as if waiting to be asked along.' : `Reed takes the bread from the ground. (${kindDays} of 3 days)` };
  }

  invite(a: Animal, on: boolean): string {
    const st = this.g.animals[a.id];
    if (a.species !== 'dog') return '';
    if (on && st.days.length < 3) return 'Reed does not know you well enough yet.';
    st.following = on;
    a.mode = on ? 'follow' : 'idle';
    a.path = [];
    return on ? 'Reed falls in behind you.' : 'Reed trots back toward the landing.';
  }

  pet(a: Animal): string {
    const t = this.g.animals[a.id].trust;
    if (a.species === 'cat') return t >= 2 && a.tailUp > 0.6 ? 'Fig leans into your hand.' : 'Fig flattens her ears. Not yet — watch for a relaxed tail.';
    if (a.species === 'dog') return t >= 2 ? 'Reed lets you scratch behind his ear.' : 'Reed ducks away from your hand.';
    return 'Ash lowers his head to your hand.';
  }

  // horse care
  horseFeed(food: 'fodder' | 'bread' | 'dates'): string {
    const a = this.get('ash');
    const st = this.g.animals.ash;
    st.nourishment = Math.min(100, (st.nourishment ?? 0) + (food === 'fodder' ? 30 : food === 'bread' ? 8 : 3));
    a.mode = 'eat';
    a.timer = 5;
    this.g.horse.bond = Math.min(3, this.g.horse.bond + (food === 'fodder' ? 0.1 : 0.05));
    return food === 'fodder' ? 'Ash eats the barley steadily.' : 'Ash takes it from your palm.';
  }
  horseWater(atTrough: boolean): string {
    const a = this.get('ash');
    if (!atTrough) return 'Ash needs to be at the trough to drink.';
    this.g.animals.ash.hydration = 100;
    a.mode = 'drink';
    a.timer = 6;
    return 'Ash drinks long at the trough.';
  }
  horseGroom(): string {
    const st = this.g.animals.ash;
    st.groomed = 100;
    this.g.horse.bond = Math.min(3, this.g.horse.bond + 0.15);
    return 'You work the dust out of his coat. Ash leans into the brush.';
  }
  horseCall(px: number, pz: number): string {
    const a = this.get('ash');
    a.attention = 1;
    if (this.g.horse.tied) return 'Ash lifts his head and looks at you. He is tied at the post.';
    if (!this.goTo(a, px, pz)) return 'Ash looks toward you but cannot find a way through.';
    a.mode = 'approach';
    return 'Ash walks to you.';
  }
  horseLead(on: boolean): string {
    const a = this.get('ash');
    if (on) {
      this.g.horse.tied = false;
      a.mode = 'lead';
      return 'You take the lead rope. Ash walks with you.';
    }
    a.mode = 'idle';
    a.path = [];
    return 'You let the rope drop. Ash waits.';
  }
  horseTie(nearPost: boolean): string {
    const a = this.get('ash');
    if (!nearPost) return 'There is no post here to tie him to.';
    this.g.horse.tied = true;
    a.mode = 'tied';
    a.path = [];
    return 'You tie Ash at the post.';
  }
  /** keep the save in step with the live animals */
  sync() {
    const a = this.get('ash');
    this.g.horse.pos = [a.x, a.y, a.z];
    this.g.horse.yaw = a.yaw;
  }
  static SPOT = SPOT;
}

function mulQ(a: { x: number; y: number; z: number; w: number }, b: { x: number; y: number; z: number; w: number }) {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}
export { heightAt };
