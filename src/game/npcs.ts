// Villager simulation (fixed tick, deterministic). Each person follows the authored schedule: at a transition
// they path to the spot for the new activity, open doors on the way, wait (then re-route) when someone stands in
// their way, and play the activity there. Talking stops them where they are (a safe spot: on the path or at
// their place), turns them toward the player, and they resume afterwards. Each has a kinematic capsule so the
// player cannot walk through them.
import type { YardWorld } from '../simulation/world';
import { NPC_GROUPS } from '../simulation/world';
import { findPath, heightAt, type NavGrid } from './nav';
import { activityKey, PATROLS, PEOPLE, scheduleAt, SPOTS, type PersonDef, type Spot } from './people';
import { minuteOfDay } from './state';

export const WALK = 1.25; // m/s
const DT = 1 / 60;

export type NpcMode = 'walk' | 'at' | 'wait' | 'talk' | 'knock';

export interface Npc {
  def: PersonDef;
  x: number;
  z: number;
  y: number;
  yaw: number;
  mode: NpcMode;
  /** current activity key and the spot for it */
  act: string;
  spot: Spot;
  path: [number, number][];
  /** walking speed this tick (for the animation) */
  speed: number;
  /** seconds waiting for the way to clear */
  waited: number;
  /** clip the avatar should play */
  clip: string;
  /** door ids this person opened and should close behind them */
  opened: string[];
  body: any;
  collider: any;
  /** talking: face this point */
  faceX?: number;
  faceZ?: number;
  /** mode to return to after talking */
  resume?: NpcMode;
  patrolIdx: number;
  /** a short line shown over their head (subtitle) and how long it stays */
  bark?: string;
  barkT: number;
}

export class Villagers {
  list: Npc[] = [];
  private lastMinute = -1;
  /** called at each schedule transition (rumours spread then) */
  onTransition?: (npc: Npc, from: string, to: string) => void;

  constructor(private y: YardWorld, private navFor: (x: number, z: number) => NavGrid, clockMinute: number) {
    const R = y.R;
    const m = minuteOfDay(clockMinute);
    for (const def of PEOPLE) {
      const act = activityKey(scheduleAt(def, m).activity);
      const spot = SPOTS[def.id][act];
      const body = y.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(spot.x, 0.85, spot.z));
      const collider = y.world.createCollider(R.ColliderDesc.capsule(0.55, 0.28).setCollisionGroups(NPC_GROUPS), body);
      this.list.push({ def, x: spot.x, z: spot.z, y: heightAt(navFor(spot.x, spot.z), spot.x, spot.z) ?? 0, yaw: spot.yaw, mode: 'at', act, spot, path: [], speed: 0, waited: 0, clip: spot.clip, opened: [], body, collider, patrolIdx: 0, barkT: 0 });
    }
    this.lastMinute = m;
  }

  get(id: string) {
    return this.list.find((n) => n.def.id === id);
  }

  /** Send someone to a spot (schedule, or a door when you knock). */
  goTo(n: Npc, spot: Spot, avoid?: { x: number; z: number }) {
    const nav = this.navFor(n.x, n.z);
    const extra = avoid
      ? (i: number, j: number) => {
          const cx = nav.x0 + (i + 0.5) * nav.cell - avoid.x,
            cz = nav.z0 + (j + 0.5) * nav.cell - avoid.z;
          return cx * cx + cz * cz < 1.2 ? 40 : 0;
        }
      : undefined;
    const p = findPath(nav, n.x, n.z, spot.x, spot.z, extra);
    n.spot = spot;
    if (!p || !p.length) {
      // nowhere to go (already there or unreachable): stay
      n.mode = 'at';
      n.clip = spot.clip;
      return false;
    }
    p[p.length - 1] = [spot.x, spot.z];
    n.path = p;
    n.mode = 'walk';
    n.waited = 0;
    return true;
  }

  /** Stop for a conversation, facing (x, z). */
  beginTalk(n: Npc, x: number, z: number) {
    if (n.mode !== 'talk') n.resume = n.mode === 'wait' ? 'walk' : n.mode;
    n.mode = 'talk';
    n.faceX = x;
    n.faceZ = z;
    n.speed = 0;
  }
  endTalk(n: Npc) {
    if (n.mode !== 'talk') return;
    n.mode = n.resume ?? 'at';
    if (n.mode === 'walk' && !n.path.length) n.mode = 'at';
    // a schedule may have changed while talking: re-evaluate at the next tick
    this.lastMinute = -1;
  }

  bark(n: Npc, text: string, s = 4) {
    n.bark = text;
    n.barkT = s;
  }

  /** One fixed tick. player: sole position (for blocking/avoidance). */
  tick(clockMinute: number, player: { x: number; z: number }) {
    const m = minuteOfDay(clockMinute);
    const minuteChanged = Math.floor(m) !== Math.floor(this.lastMinute);
    for (const n of this.list) {
      if (n.barkT > 0) n.barkT -= DT;
      if (minuteChanged && n.mode !== 'talk' && n.mode !== 'knock') {
        const act = activityKey(scheduleAt(n.def, m).activity);
        if (act !== n.act) {
          const from = n.act;
          n.act = act;
          this.goTo(n, SPOTS[n.def.id][act]);
          this.onTransition?.(n, from, act);
        } else if (n.mode === 'at' && act === 'work' && PATROLS[n.def.id] && Math.floor(m) % 6 === 0) {
          // patrol: move on to the next point every few minutes
          const pts = PATROLS[n.def.id];
          n.patrolIdx = (n.patrolIdx + 1) % pts.length;
          const [px, pz] = pts[n.patrolIdx];
          this.goTo(n, { ...n.spot, x: px, z: pz });
        }
      }
      this.move(n, player);
    }
    if (minuteChanged) this.lastMinute = m;
    this.closeDoorsBehind();
  }

  private move(n: Npc, player: { x: number; z: number }) {
    if (n.mode === 'talk') {
      const want = Math.atan2((n.faceX ?? n.x) - n.x, (n.faceZ ?? n.z) - n.z);
      n.yaw = turn(n.yaw, want, 4 * DT);
      n.clip = 'Idle_Talking_Loop';
      n.speed = 0;
    } else if (n.mode === 'walk' || n.mode === 'wait' || n.mode === 'knock') {
      if (!n.path.length) {
        n.mode = n.mode === 'knock' ? 'knock' : 'at';
        n.speed = 0;
      } else {
        const [tx, tz] = n.path[0];
        const dx = tx - n.x,
          dz = tz - n.z;
        const d = Math.hypot(dx, dz);
        // someone in the way (player within 0.85 m ahead, or another villager)?
        const ahead = (ox: number, oz: number, r: number) => {
          const px = ox - n.x,
            pz = oz - n.z;
          const along = (px * dx + pz * dz) / Math.max(d, 1e-6);
          return along > 0 && along < r + 0.3 && Math.hypot(px, pz) < r;
        };
        let blocked = ahead(player.x, player.z, 0.9);
        for (const o of this.list) if (o !== n && o.mode !== 'walk' && ahead(o.x, o.z, 0.7)) blocked = true;
        if (blocked) {
          n.waited += DT;
          n.speed = 0;
          if (n.mode === 'walk') n.mode = 'wait';
          if (n.waited > 1.2 && n.barkT <= 0 && Math.hypot(player.x - n.x, player.z - n.z) < 1.3) this.bark(n, 'Excuse me.', 2.5);
          if (n.waited > 3.5) {
            // route around whoever is standing there
            this.goTo(n, n.spot, player);
            n.waited = 0;
          }
        } else {
          if (n.mode === 'wait') n.mode = 'walk';
          n.waited = 0;
          const stepLen = Math.min(d, WALK * DT);
          n.x += (dx / Math.max(d, 1e-6)) * stepLen;
          n.z += (dz / Math.max(d, 1e-6)) * stepLen;
          n.speed = WALK;
          n.yaw = turn(n.yaw, Math.atan2(dx, dz), 6 * DT);
          if (d < 0.08) n.path.shift();
          this.openDoorsAhead(n);
        }
        n.clip = 'Walk_Loop';
        if (!n.path.length && n.mode !== 'knock') {
          n.mode = 'at';
          n.speed = 0;
        }
      }
    }
    if (n.mode === 'at') {
      n.yaw = turn(n.yaw, n.spot.yaw, 3 * DT);
      n.clip = n.spot.clip;
      n.speed = 0;
    }
    if (n.mode === 'knock' && !n.path.length) {
      n.clip = 'Idle_Loop';
      n.yaw = turn(n.yaw, n.spot.yaw, 4 * DT);
    }
    const h = heightAt(this.navFor(n.x, n.z), n.x, n.z);
    if (h != null) n.y += (h - n.y) * 0.3;
    n.body.setNextKinematicTranslation({ x: n.x, y: n.y + 0.85, z: n.z });
  }

  /** Doors within 1.3 m ahead on the path open; remember them to close once clear. */
  private openDoorsAhead(n: Npc) {
    for (const d of this.y.doors) {
      const cx = d.def.hinge[0] + Math.sin(d.def.closedYaw) * (d.def.width / 2),
        cz = d.def.hinge[2] + Math.cos(d.def.closedYaw) * (d.def.width / 2);
      if (Math.hypot(cx - n.x, cz - n.z) > 1.4) continue;
      if (Math.abs(d.target - d.def.openYaw) > 1e-6) {
        d.target = d.def.openYaw;
        if (!n.opened.includes(d.def.id)) n.opened.push(d.def.id);
      }
    }
  }

  /** Close doors their openers have left behind (unless someone is in the doorway or it was left open by the player). */
  private closeDoorsBehind() {
    for (const n of this.list) {
      n.opened = n.opened.filter((id) => {
        const d = this.y.doors.find((x) => x.def.id === id);
        if (!d) return false;
        const cx = d.def.hinge[0] + Math.sin(d.def.closedYaw) * (d.def.width / 2),
          cz = d.def.hinge[2] + Math.cos(d.def.closedYaw) * (d.def.width / 2);
        if (Math.hypot(cx - n.x, cz - n.z) < 2.2) return true;
        const someoneNear = this.list.some((o) => Math.hypot(cx - o.x, cz - o.z) < 1.6);
        if (someoneNear) return true;
        d.target = d.def.closedYaw;
        return false;
      });
    }
  }

  /** Teleport everyone to where their schedule says (after loading or resting through hours). */
  settle(clockMinute: number) {
    const m = minuteOfDay(clockMinute);
    for (const n of this.list) {
      const act = activityKey(scheduleAt(n.def, m).activity);
      n.act = act;
      n.spot = SPOTS[n.def.id][act];
      n.x = n.spot.x;
      n.z = n.spot.z;
      n.yaw = n.spot.yaw;
      n.mode = 'at';
      n.path = [];
      n.clip = n.spot.clip;
      n.body.setTranslation({ x: n.x, y: n.y + 0.85, z: n.z }, true);
    }
    this.lastMinute = m;
  }
}

export function turn(a: number, b: number, max: number) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + Math.max(-max, Math.min(max, d));
}

/** Can npc see point p? (within range, facing within ~110°, unobstructed by statics) */
export function canSee(y: YardWorld, n: Npc, px: number, py: number, pz: number, range = 12) {
  const dx = px - n.x,
    dz = pz - n.z;
  const d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (d > 1.5 && (Math.sin(n.yaw) * dx + Math.cos(n.yaw) * dz) / d < -0.3) return false;
  const R = y.R;
  const from = { x: n.x, y: n.y + 1.55, z: n.z };
  const to = { x: px - from.x, y: py + 1.2 - from.y, z: pz - from.z };
  const L = Math.hypot(to.x, to.y, to.z);
  const hit = y.world.castRay(new R.Ray(from, { x: to.x / L, y: to.y / L, z: to.z / L }), L - 0.3, true, R.QueryFilterFlags.EXCLUDE_SENSORS, (0xffff << 16) | 0x0001);
  return !hit;
}
