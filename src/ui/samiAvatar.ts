// Sami in the yard: the accepted Traveller Wrap model (game export) driven by motor telemetry.
// Clips are in place (CMU mocap retargeted, see production/02_Characters/Sami_Game/clips.json);
// the capsule motor owns all movement. This module only chooses clips and playback rates.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import samiUrl from '../../production/02_Characters/Sami_Game/Sami_game.glb?url';
import clipMeta from '../../production/02_Characters/Sami_Game/clips.json';
import type { MotorTelemetry } from '../motor/motor';
import { ClimbRig, type SurfaceProbe } from './climbRig';
import { ProneRig } from './proneRig';

type Meta = Record<string, { duration: number; loop: boolean; speed_mps?: number; climb_speed_mps?: number }>;
const META = clipMeta as unknown as Meta;
const ONE_SHOT = new Set(['parry', 'slide_start', 'slide_exit', 'jump_takeoff', 'land_soft', 'land_hard', 'roll', 'ledge_reach', 'mantle_low', 'mantle_high', 'vault', 'drop', 'pivot_l', 'pivot_r', 'rise', 'fall']);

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
  private wasSliding = false;
  private pitch = 0;
  private probe: SurfaceProbe | null = null;
  private prevPos = new THREE.Vector3();
  private vel = new THREE.Vector3();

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
      case 'mantle':
      case 'vault':
        break;
    }
    this.mixer.update(dt);
    this.climb?.apply(dt, climbing, this.group.position, t.wallNormal, this.vel);
    this.prone?.apply(dt, proneOn, this.group.position, yaw, this.vel);
  }
}
