// Sami in the yard: the accepted Traveller Wrap model (game export) driven by motor telemetry.
// Clips are in place (CMU mocap retargeted, see production/02_Characters/Sami_Game/clips.json);
// the capsule motor owns all movement. This module only chooses clips and playback rates.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import samiUrl from '../../production/02_Characters/Sami_Game/Sami_game.glb?url';
import clipMeta from '../../production/02_Characters/Sami_Game/clips.json';
import type { MotorTelemetry } from '../motor/motor';
import { ClimbRig, bone, type SurfaceProbe } from './climbRig';
import { ProneRig } from './proneRig';
import { PaddleRig } from './boats';

type Meta = Record<string, { duration: number; loop: boolean; speed_mps?: number; climb_speed_mps?: number }>;
const META = clipMeta as unknown as Meta;
const ONE_SHOT = new Set(['parry', 'slide_start', 'slide_exit', 'jump_takeoff', 'land_soft', 'land_hard', 'roll', 'ledge_reach', 'mantle_low', 'mantle_high', 'vault', 'drop', 'pivot_l', 'pivot_r', 'rise', 'fall']);

/**
 * The game body mesh is only head and hands: under the tunic and trousers there is nothing, so wherever the
 * cloth parts (legs spread when prone or kneeling, looking up under the hem) you saw straight through the
 * open cloth tubes. Owner 2026-12-11: "cover this area with clothes, he IS wearing pants". These rigid
 * cloth-coloured inner forms ride on the pelvis, chest, thigh and shin bones, just inside the clothes.
 */
function fillUnderClothes(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const mat = new THREE.MeshStandardMaterial({ color: 0x3a3530, roughness: 1, metalness: 0 });
  const pos = (n: string) => bone(root, n).getWorldPosition(new THREE.Vector3());
  const seg = (parent: string, a: THREE.Vector3, b: THREE.Vector3, r: number, sx = 1, sz = 1) => {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len), 4, 12), mat);
    m.scale.set(sx, 1, sz);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    // orient explicitly: capsule axis along the bone, its wide (x) axis kept across the body, not front-to-back
    const ay = b.clone().sub(a).normalize();
    const side = new THREE.Vector3().crossVectors(F, new THREE.Vector3(0, 1, 0));
    const ax = side.addScaledVector(ay, -side.dot(ay)).normalize();
    const az = new THREE.Vector3().crossVectors(ax, ay);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, ay, az));
    m.castShadow = false;
    m.receiveShadow = true;
    m.name = 'underclothes';
    bone(root, parent).attach(m); // keeps the bind-pose placement, then follows the bone
  };
  // forward = the way his feet point (heel → toes), whatever axis the export uses
  const foot = bone(root, 'foot.L');
  const toe = (foot.children.find((c) => (c as THREE.Bone).isBone) ?? foot) as THREE.Object3D;
  const F = toe.getWorldPosition(new THREE.Vector3()).sub(foot.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
  if (F.lengthSq() < 0.5) F.set(0, 0, 1);
  (window as any).__samiFwd = F.toArray();
  const fwd = F.clone().multiplyScalar(0.02); // the clothes sit a little forward of the spine line
  // pelvis / seat (closes the crotch between the trouser legs) and chest
  const hipL = pos('upperleg01.L'), hipR = pos('upperleg01.R');
  const pelvis = hipL.clone().add(hipR).multiplyScalar(0.5).add(fwd);
  // centred between the front and back of the clothes (the spine line sits near the back of the tunic)
  const chestFwd = F.clone().multiplyScalar(0.06);
  seg('root', pelvis.clone().setY(pelvis.y - 0.03), pos('spine04').add(fwd), 0.09, 1.45, 1.0);
  seg('spine02', pos('spine03').add(chestFwd), pos('spine01').add(chestFwd).setY(pos('spine01').y + 0.06), 0.08, 1.6, 1.0);
  for (const s of ['L', 'R']) {
    seg(`upperleg02.${s}`, pos(`upperleg01.${s}`).lerp(pelvis, 0.25), pos(`lowerleg01.${s}`), 0.068);
    seg(`lowerleg01.${s}`, pos(`lowerleg01.${s}`), pos(`foot.${s}`).setY(pos(`foot.${s}`).y + 0.06), 0.05);
  }
}

export class SamiAvatar {
  group = new THREE.Group();
  ready = false;
  current = '';
  rate = 1;
  private mixer?: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private overlay: { name: string; until: number } | null = null;
  private time = 0;
  private prevYaw = 0;
  private yawRate = 0;
  private lastState = '';
  onError?: (e: unknown) => void;
  climb?: ClimbRig;
  prone?: ProneRig;
  paddle?: PaddleRig;
  /** set by the scene so the paddle matches the village wood */
  boatMats: import('./boats').BoatMats = {};
  private wasSliding = false;
  shoulderY = 0;
  private pitch = 0;
  private probe: SurfaceProbe | null = null;
  private prevPos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  /** combat staff: shown while a fight is on (set by the game view) */
  staffOn = false;
  private staff?: THREE.Mesh;
  private strikeTime = -1;
  private prevStrike: string | null = null;

  constructor() {
    new GLTFLoader().load(
      samiUrl,
      (g) => {
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
            m.frustumCulled = false;
          }
        });
        this.group.add(g.scene);
        fillUnderClothes(g.scene);
        this.mixer = new THREE.AnimationMixer(g.scene);
        for (const c of g.animations) {
          const a = this.mixer.clipAction(c);
          const oneShot = ONE_SHOT.has(c.name);
          a.setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
          a.clampWhenFinished = oneShot;
          this.actions.set(c.name, a);
        }
        this.climb = new ClimbRig(g.scene, this.probe);
        this.prone = new ProneRig(g.scene, this.probe);
        this.paddle = new PaddleRig(g.scene, this.group, this.boatMats);
        this.play('idle', 1, 0);
        this.ready = true;
      },
      undefined,
      (e) => this.onError?.(e),
    );
  }

  /** Ray-cast against the world so hands and feet grip the real surface while climbing. */
  setSurfaceProbe(p: SurfaceProbe) {
    this.probe = p;
    this.climb?.setProbe(p);
    this.prone?.setProbe(p);
  }

  get clipNames() {
    return [...this.actions.keys()];
  }

  private play(name: string, rate: number, fade = 0.18) {
    const next = this.actions.get(name);
    if (!next) return;
    this.rate = rate;
    next.timeScale = rate;
    if (name === this.current) return;
    const prev = this.actions.get(this.current);
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (prev && fade > 0) prev.crossFadeTo(next, fade, false);
    else if (prev) prev.stop();
    this.current = name;
  }

  private oneShot(name: string, duration?: number) {
    const m = META[name];
    if (!m) return;
    const rate = duration ? m.duration / duration : 1;
    this.overlay = { name, until: this.time + m.duration / rate };
    this.play(name, rate, 0.1);
  }

  /** Riding seat: thighs down and apart around the barrel, lower legs hanging, a little rise with the trot. */
  private straddle(yaw: number, gait: string) {
    const root = this.group.children[0];
    if (!root) return;
    this.group.updateMatrixWorld(true);
    const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)); // character's left
    const rot = (name: string, axis: THREE.Vector3, ang: number) => {
      const b = bone(root, name);
      const pq = (b.parent as THREE.Object3D).getWorldQuaternion(new THREE.Quaternion());
      const wq = b.getWorldQuaternion(new THREE.Quaternion());
      const q = new THREE.Quaternion().setFromAxisAngle(axis, ang).multiply(wq);
      b.quaternion.copy(pq.invert().multiply(q));
      b.updateMatrixWorld(true);
    };
    for (const [s, k] of [['L', 1], ['R', -1]] as const) {
      // swing the thigh down about the lateral axis, then out to the side
      rot(`upperleg01.${s}`, side, 0.75);
      rot(`upperleg01.${s}`, f, -k * 0.38);
      rot(`lowerleg01.${s}`, side, -0.35);
    }
    const bounce = gait === 'trot' ? Math.abs(Math.sin(performance.now() / 160)) * 0.04 : gait === 'canter' ? Math.sin(performance.now() / 220) * 0.03 : 0;
    this.group.position.y += bounce;
    this.sitUp(yaw, gait === 'gallop' ? 0.35 : gait === 'canter' ? 0.2 : 0.06);
  }

  /** Straighten the back over the hips (the kneel capture leans far forward, working on the ground). */
  private sitUp(yaw: number, lean: number) {
    const root = this.group.children[0];
    if (!root) return;
    this.group.updateMatrixWorld(true);
    const low = bone(root, 'spine05'),
      neck = bone(root, 'neck01');
    const a = low.getWorldPosition(new THREE.Vector3()),
      d = neck.getWorldPosition(new THREE.Vector3()).sub(a).normalize();
    const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const target = new THREE.Vector3(0, Math.cos(lean), 0).addScaledVector(f, Math.sin(lean));
    const q = new THREE.Quaternion().setFromUnitVectors(d, target);
    const wq = low.getWorldQuaternion(new THREE.Quaternion());
    const pq = (low.parent as THREE.Object3D).getWorldQuaternion(new THREE.Quaternion());
    low.quaternion.copy(pq.invert().multiply(q.multiply(wq)));
    low.updateMatrixWorld(true);
  }

  /** Choose the clip for this frame from the latest tick telemetry. */
  update(dt: number, t: MotorTelemetry, yaw: number, precision: boolean) {
    if (!this.mixer) return;
    this.time += dt;
    const dyaw = Math.atan2(Math.sin(yaw - this.prevYaw), Math.cos(yaw - this.prevYaw));
    this.prevYaw = yaw;
    if (dt > 0) this.vel.subVectors(this.group.position, this.prevPos).divideScalar(dt);
    this.prevPos.copy(this.group.position);
    const climbing = t.state === 'wallclimb' || (t.state === 'reach' && !!t.action && (t.action.startsWith('grab wall') || ['climb leap', 'inside corner', 'outside corner', 'wall jump', 'wall jump back', 'side leap'].includes(t.action)));
    this.yawRate = dt > 0 ? this.yawRate * 0.7 + (dyaw / dt) * 0.3 : this.yawRate;

    // events
    if (t.state !== this.lastState) {
      if (t.state === 'mantle') this.oneShot(t.action === 'step-up' ? 'mantle_low' : 'mantle_high', t.action === 'step-up' ? 0.55 : 0.9);
      if (t.state === 'vault') this.oneShot('vault', 0.55);
      if (t.state === 'reach' && !climbing) this.oneShot('ledge_reach', t.action === 'leap to lip' ? 0.5 : 0.18);
      if (this.lastState === 'air' && t.state === 'ground') {
        if (t.landingSpeed > 6 && t.actualSpeed > 2.5) this.oneShot('roll', 0.8); // fast and hard: roll it out
        else this.oneShot(t.landingSpeed > 6 ? 'land_hard' : 'land_soft', t.landingSpeed > 6 ? 0.5 : 0.3);
      }
      this.lastState = t.state;
    }
    if (t.jumpedThisTick && !t.dodging) this.oneShot('jump_takeoff', 0.12); // push-off, then the tuck (rise)
    // slide: drop in, hold the slide, and get up (or stay flat) at the end
    if (t.sliding && !this.wasSliding) this.oneShot('slide_start', 0.25);
    if (!t.sliding && this.wasSliding && !t.crawling) this.oneShot('slide_exit', 0.3);
    this.wasSliding = !!t.sliding;
    if (t.dodging && this.overlay?.name !== 'roll') this.oneShot('roll', 0.55);
    if (t.parry && this.overlay?.name !== 'parry' && !this.overlay) this.oneShot('parry', 0.45);
    const proneOn = !!t.crawling && !t.sliding && t.state === 'ground';
    // body pitch: swimming down/up underwater follows the velocity; a fall into deep water turns head-first (dive)
    this.group.rotation.order = 'YXZ';
    let pitch = 0;
    const h = Math.hypot(t.vel[0], t.vel[2]);
    if (t.state === 'underwater') pitch = Math.atan2(-t.vel[1], Math.max(0.4, h)) * 0.9;
    else if (t.state === 'air' && t.waterSurface != null && t.sole[1] > t.waterSurface + 0.3 && t.vel[1] < -2) pitch = Math.min(1.45, (-t.vel[1] - 2) * 0.35);
    this.pitch += (pitch - this.pitch) * Math.min(1, dt * 6);
    this.group.rotation.x = this.pitch;
    if (Math.abs(this.pitch) > 1e-3) {
      // turn about the hips (1.1 m up), not the soles
      const hp = 1.1, yw = this.group.rotation.y;
      this.group.position.y += hp * (1 - Math.cos(this.pitch));
      this.group.position.x -= Math.sin(yw) * hp * Math.sin(this.pitch);
      this.group.position.z -= Math.cos(yw) * hp * Math.sin(this.pitch);
    }
    if (this.overlay && this.time < this.overlay.until && (t.state === 'ground' || t.state === 'mantle' || t.state === 'vault' || t.state === 'reach' || (t.state === 'air' && (this.overlay.name === 'jump_takeoff' || this.overlay.name === 'roll')))) {
      this.mixer.update(dt);
      this.climb?.apply(dt, false, this.group.position, t.wallNormal, this.vel);
      this.prone?.apply(dt, false, this.group.position, yaw, this.vel);
      return;
    }
    this.overlay = null;

    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const vx = t.vel[0],
      vz = t.vel[2];
    const sp = t.actualSpeed;
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    const sync = (name: string, speed: number, lo = 0.6, hi = 1.8) => this.play(name, clamp(speed / (META[name]?.speed_mps || 1), lo, hi));

    switch (t.state) {
      case 'ground': {
        if (t.sliding) {
          this.play('slide_loop', 1, 0.1);
          break;
        }
        if (t.crawling) {
          this.play('prone', 1, 0.25); // flat on the stomach; the prone rig moves elbows and knees
          break;
        }
        if (t.crouched) {
          if (sp < 0.12) this.play('crouch_idle', 1);
          else sync('crouch_walk', sp);
          break;
        }
        if (sp < 0.15) {
          if (Math.abs(this.yawRate) > 1.6) this.play(this.yawRate > 0 ? 'pivot_l' : 'pivot_r', 1.4, 0.12);
          else this.play('idle', 1);
          break;
        }
        const f = vx * fwd.x + vz * fwd.z; // forward component
        const right = vx * -fwd.z + vz * fwd.x; // right = forward × up = (−fz, 0, fx)
        if (precision && Math.abs(f) < Math.abs(right) * 1.2) sync(right > 0 ? 'walk_r' : 'walk_l', Math.abs(right), 0.7, 3.2);
        else if (f < -0.1) sync('walk_b', -f, 0.7, 2.4);
        else if (sp < 2.2) sync('walk_f', sp);
        else if (sp < 4.2) sync('jog_f', sp);
        else sync('sprint_f', sp);
        break;
      }
      case 'air':
      case 'slide':
        this.play(t.vel[1] > 0.4 ? 'rise' : 'fall', 1, 0.12);
        break;
      case 'reach':
        if (climbing) this.play('hang', 1, 0.15);
        break;
      case 'hang':
        this.play('hang', 1, 0.15);
        break;
      case 'swim':
      case 'underwater': {
        const v = Math.hypot(t.vel[0], t.vel[1] * (t.state === 'underwater' ? 1 : 0), t.vel[2]);
        if (v < 0.25) this.play('swim_idle', 1, 0.3);
        else this.play('swim_f', clamp(v / 1.3, 0.6, 2.0), 0.25);
        break;
      }
      case 'wallclimb':
        // body from the hang capture; hands and feet are placed on the real surface by the climb rig
        this.play('hang', 1, 0.2);
        break;
      case 'ladder': {
        const vy = t.vel[1];
        const moving = Math.abs(vy) > 0.05 || t.actualSpeed > 0.1;
        const clip = vy < -0.05 ? 'ladder_down' : 'ladder_up';
        const base = Math.abs(META[clip]?.climb_speed_mps ?? 0.2);
        this.play(clip, moving ? clamp(Math.max(Math.abs(vy), t.actualSpeed) / base, 0.8, 3.5) : 0.0001, 0.2);
        break;
      }
      case 'boat':
        // kneeling on the reed mat, low in the hull; the paddle rig works the arms
        // mashoof: kneeling on the reed mat; quffa: sitting low in the basket
        if (t.boat?.startsWith('quffa')) {
          this.play('boat_sit', 1, 0.3);
          this.group.position.y -= 0.12;
          // sits against the right-hand rim and paddles over it (a quffa is too wide to reach from the middle)
          this.group.position.x -= Math.cos(yaw) * 0.45;
          this.group.position.z += Math.sin(yaw) * 0.45;
        } else {
          this.play('boat_kneel', 1, 0.3);
          this.group.position.y -= 0.12;
        }
        break;
      case 'ride':
        // in the saddle: the seated clip, raised to Ash's back; legs straddle in straddle()
        this.play('boat_sit', 1, 0.3);
        this.group.position.y += 0.98;
        break;
      case 'mantle':
      case 'vault':
        break;
    }
    this.mixer.update(dt);
    this.climb?.apply(dt, climbing, this.group.position, t.wallNormal, this.vel);
    this.prone?.apply(dt, proneOn, this.group.position, yaw, this.vel);
    if (t.state === 'ride') this.straddle(yaw, t.horseGait ?? 'still');
    if (t.state === 'boat') {
      this.sitUp(yaw, t.boat?.startsWith('quffa') ? 0.12 : 0.18);
      // centre the shoulders over the rower's spot so the stroke (laid out around it) is within reach
      const root = this.group.children[0];
      const mid = bone(root, 'upperarm01.L').getWorldPosition(new THREE.Vector3()).add(bone(root, 'upperarm01.R').getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
      const loc = this.group.worldToLocal(mid.clone());
      this.shoulderY = loc.y;
      const off = this.group.localToWorld(new THREE.Vector3(loc.x, 0, loc.z)).sub(this.group.getWorldPosition(new THREE.Vector3()));
      this.group.position.sub(off);
      this.group.updateMatrixWorld(true);
    }
    const fwdSpeed = t.vel[0] * Math.sin(yaw) + t.vel[2] * Math.cos(yaw);
    this.group.updateMatrixWorld(true);
    this.paddle?.apply(dt, t.state === 'boat', fwdSpeed, this.yawRate, t.actualSpeed > 4.6, t.boat?.startsWith('quffa') ? 'quffa' : 'mashoof');
    this.strikeAndStaff(dt, t, yaw);
  }

  /** F strike: a procedural overhead swing layered on the clip (twist through the spine, right arm up then down),
   *  and the staff held in the right fist, swung with the forearm. */
  private strikeAndStaff(dt: number, t: MotorTelemetry, yaw: number) {
    const root = this.group.children[0];
    if (!root) return;
    const st = t.strike ?? null;
    if (st && !this.prevStrike) this.strikeTime = 0;
    this.prevStrike = st;
    if (this.strikeTime >= 0) this.strikeTime += dt;
    if (this.strikeTime > 0.6) this.strikeTime = -1;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = new THREE.Vector3(0, 1, 0);
    const rotW = (name: string, axis: THREE.Vector3, ang: number) => {
      const b = bone(root, name);
      if (!b?.parent) return;
      const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.clone().applyQuaternion(pq).normalize(), ang));
      b.updateMatrixWorld(true);
    };
    if (this.strikeTime >= 0) {
      const s = this.strikeTime;
      // 0–0.18 raise, 0.18–0.32 swing through, then settle
      const raise = s < 0.18 ? s / 0.18 : s < 0.32 ? 1 - (s - 0.18) / 0.14 : 0;
      const through = s < 0.18 ? 0 : s < 0.32 ? (s - 0.18) / 0.14 : Math.max(0, 1 - (s - 0.32) / 0.25);
      const arm = -2.3 * raise + 0.5 * through; // about the body's right axis: negative lifts the arm forward/up
      const twist = -0.35 * raise + 0.4 * through;
      rotW('spine03', up, twist * 0.5);
      rotW('spine01', up, twist * 0.5);
      rotW('upperarm01.R', right, arm);
      rotW('lowerarm01.R', right, -0.6 * raise);
    }
    // the staff
    if (!this.staff) {
      const g = new THREE.CylinderGeometry(0.016, 0.02, 1.45, 7);
      g.translate(0, 0.45, 0); // held a third of the way up
      this.staff = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6b4c30, roughness: 0.85 }));
      this.staff.castShadow = true;
      this.group.parent?.add(this.staff);
    }
    if (!this.staff.parent && this.group.parent) this.group.parent.add(this.staff);
    this.staff.visible = this.staffOn && this.group.visible;
    if (!this.staff.visible) return;
    const w = bone(root, 'wrist.R').getWorldPosition(new THREE.Vector3());
    const e = bone(root, 'lowerarm01.R').getWorldPosition(new THREE.Vector3());
    const fore = w.clone().sub(e).normalize();
    // the stick crosses the fist: the forearm direction turned ~75° up/forward about the body's right axis
    const dir = fore.clone().applyAxisAngle(right, -1.3).normalize();
    this.staff.position.copy(w);
    this.staff.quaternion.setFromUnitVectors(up, dir);
  }
}
