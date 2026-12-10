// Sami in the yard: the accepted Traveller Wrap model (game export) driven by motor telemetry.
// Clips are in place (CMU mocap retargeted, see production/02_Characters/Sami_Game/clips.json);
// the capsule motor owns all movement. This module only chooses clips and playback rates.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import samiUrl from '../../production/02_Characters/Sami_Game/Sami_game.glb?url';
import clipMeta from '../../production/02_Characters/Sami_Game/clips.json';
import type { MotorTelemetry } from '../motor/motor';

type Meta = Record<string, { duration: number; loop: boolean; speed_mps?: number; climb_speed_mps?: number }>;
const META = clipMeta as unknown as Meta;
const ONE_SHOT = new Set(['jump_takeoff', 'land_soft', 'land_hard', 'ledge_reach', 'mantle_low', 'mantle_high', 'vault', 'drop', 'pivot_l', 'pivot_r', 'rise', 'fall']);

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
        this.play('idle', 1, 0);
        this.ready = true;
      },
      undefined,
      (e) => this.onError?.(e),
    );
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
    this.yawRate = dt > 0 ? this.yawRate * 0.7 + (dyaw / dt) * 0.3 : this.yawRate;

    // events
    if (t.state !== this.lastState) {
      if (t.state === 'mantle') this.oneShot(t.action === 'step-up' ? 'mantle_low' : 'mantle_high', t.action === 'step-up' ? 0.55 : 0.9);
      if (t.state === 'vault') this.oneShot('vault', 0.55);
      if (t.state === 'reach' && t.action === 'climb leap') this.oneShot('rise', 0.3);
      else if (t.state === 'reach' && t.action !== 'grab wall') this.oneShot('ledge_reach', 0.18);
      if (this.lastState === 'air' && t.state === 'ground') this.oneShot(t.landingSpeed > 6 ? 'land_hard' : 'land_soft', t.landingSpeed > 6 ? 0.5 : 0.3);
      this.lastState = t.state;
    }
    if (t.jumpedThisTick) this.oneShot('jump_takeoff', 0.12); // push-off, then the tuck (rise)
    if (this.overlay && this.time < this.overlay.until && (t.state === 'ground' || t.state === 'mantle' || t.state === 'vault' || t.state === 'reach' || (t.state === 'air' && this.overlay.name === 'jump_takeoff'))) {
      this.mixer.update(dt);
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
        if (t.action === 'grab wall') this.play('ladder_up', 1);
        break;
      case 'hang':
        this.play('hang', 1, 0.15);
        break;
      case 'ladder':
      case 'wallclimb': {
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
  }
}
