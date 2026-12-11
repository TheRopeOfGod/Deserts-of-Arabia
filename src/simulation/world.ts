import RAPIER from '@dimforge/rapier3d-compat';
import { DT } from '../config/movement';
import { boats as boatDefs, doors, fixtures, type DoorDef, type Fixture } from './course';

// Collision groups: 16-bit membership << 16 | filter.
export const G = { STATIC: 0x0001, PLAYER: 0x0002, SENSOR: 0x0004, DOOR: 0x0008, NPC: 0x0010 };
export const groups = (member: number, filter: number) => (member << 16) | filter;
export const STATIC_GROUPS = groups(G.STATIC, 0xffff);
export const PLAYER_GROUPS = groups(G.PLAYER, G.STATIC | G.DOOR | G.SENSOR | G.NPC);
/** Player movement sweeps: statics, doors and people/animals (camera and ledge queries ignore people). */
export const MOVE_WORLD = groups(0xffff, G.STATIC | G.DOOR | G.NPC);
/** People and animals: solid to the player only. */
export const NPC_GROUPS = groups(G.NPC, G.PLAYER);
/** Filter used by player/camera queries: hit static geometry and doors only. */
export const QUERY_WORLD = groups(0xffff, G.STATIC | G.DOOR);

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  if (!ready) ready = RAPIER.init();
  return ready;
}

export interface DoorRuntime {
  def: DoorDef;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  yaw: number;
  target: number;
  blocked: boolean;
}

export interface YardWorld {
  R: typeof RAPIER;
  world: RAPIER.World;
  /** collider handle → fixture id ("collision owner") */
  owners: Map<number, string>;
  water: { id: string; collider: RAPIER.Collider; min: [number, number, number]; max: [number, number, number] }[];
  doors: DoorRuntime[];
  /** live boat positions (moored where last left) */
  boats: { def: import('./course').BoatDef; x: number; z: number; yaw: number }[];
}

const quatY = (a: number) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });

export function buildYard(): YardWorld {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 }); // gravity handled by the motor
  world.timestep = DT;
  const owners = new Map<number, string>();
  const water: YardWorld['water'] = [];

  for (const f of fixtures as Fixture[]) {
    if (f.kind === 'box') {
      const d = RAPIER.ColliderDesc.cuboid(...f.half)
        .setTranslation(...f.center)
        .setRotation(quatY(f.rotY ?? 0))
        .setCollisionGroups(STATIC_GROUPS)
        .setFriction(0.9);
      owners.set(world.createCollider(d).handle, f.id);
    } else if (f.kind === 'heightfield') {
      const d = RAPIER.ColliderDesc.heightfield(f.nz, f.nx, f.heights, { x: f.nx * f.step, y: 1, z: f.nz * f.step })
        .setTranslation(...f.center)
        .setCollisionGroups(STATIC_GROUPS)
        .setFriction(0.9);
      owners.set(world.createCollider(d).handle, f.id);
    } else if (f.kind === 'hull') {
      const d = RAPIER.ColliderDesc.convexHull(new Float32Array(f.points.flat()))!.setCollisionGroups(STATIC_GROUPS);
      owners.set(world.createCollider(d).handle, f.id);
    } else {
      const d = RAPIER.ColliderDesc.cuboid(...f.half)
        .setTranslation(...f.center)
        .setSensor(true)
        .setCollisionGroups(groups(G.SENSOR, G.PLAYER));
      const c = world.createCollider(d);
      owners.set(c.handle, f.id);
      water.push({
        id: f.id,
        collider: c,
        min: [f.center[0] - f.half[0], f.center[1] - f.half[1], f.center[2] - f.half[2]],
        max: [f.center[0] + f.half[0], f.center[1] + f.half[1], f.center[2] + f.half[2]],
      });
    }
  }

  const doorRts: DoorRuntime[] = doors.map((def) => {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...def.hinge).setRotation(quatY(def.closedYaw)),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(def.thickness / 2, def.height / 2, def.width / 2)
        .setTranslation(0, def.height / 2, def.width / 2)
        .setCollisionGroups(groups(G.DOOR, 0xffff)),
      body,
    );
    owners.set(collider.handle, def.id);
    return { def, body, collider, yaw: def.closedYaw, target: def.closedYaw, blocked: false };
  });

  world.step();
  return { R: RAPIER, world, owners, water, doors: doorRts, boats: boatDefs.map((b) => ({ def: b, x: b.pos[0], z: b.pos[1], yaw: b.yaw })) };
}

const DOOR_RATE = (120 * Math.PI) / 180; // rad/s

/** Advance hinged leaves. A leaf waits (does not move) if its next pose would overlap the player. */
/** Enable/disable a static fixture's collider by id (e.g. the village gate leaf). */
export function setFixtureEnabled(y: YardWorld, id: string, on: boolean) {
  for (const [h, owner] of y.owners) if (owner === id) y.world.getCollider(h)?.setEnabled(on);
}

export function stepDoors(y: YardWorld, player: RAPIER.Collider) {
  for (const d of y.doors) {
    d.blocked = false;
    const diff = d.target - d.yaw;
    if (Math.abs(diff) < 1e-6) continue;
    const next = d.yaw + Math.sign(diff) * Math.min(Math.abs(diff), DOOR_RATE * DT);
    const rot = quatY(next);
    const off = { x: 0, y: d.def.height / 2, z: d.def.width / 2 };
    // rotate offset by yaw
    const c = Math.cos(next),
      s = Math.sin(next);
    const pos = { x: d.def.hinge[0] + off.z * s, y: d.def.hinge[1] + off.y, z: d.def.hinge[2] + off.z * c };
    let hitsPlayer = false;
    y.world.intersectionsWithShape(
      pos,
      rot,
      new y.R.Cuboid(d.def.thickness / 2, d.def.height / 2, d.def.width / 2),
      (c2) => {
        if (c2.handle === player.handle) hitsPlayer = true;
        return !hitsPlayer;
      },
      undefined,
      groups(0xffff, G.PLAYER),
    );
    if (hitsPlayer) {
      d.blocked = true;
      continue;
    }
    d.yaw = next;
    d.body.setNextKinematicRotation(rot);
  }
}
