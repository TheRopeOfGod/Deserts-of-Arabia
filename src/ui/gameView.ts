// Visuals for the living village: villagers (Quaternius UBC bodies, CC0, dressed by tools/build_villagers.py),
// animals (stand-ins from tools/build_animals.py, procedural gaits), speech over heads, day/night lighting.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import maleUrl from '../../production/02_Characters/Villagers/villager_male.glb?url';
import femaleUrl from '../../production/02_Characters/Villagers/villager_female.glb?url';
import animsUrl from '../../production/02_Characters/Villagers/villager_anims.glb?url';
import horseUrl from '../../production/05_Animals/Standins/horse.glb?url';
import dogUrl from '../../production/05_Animals/Standins/dog.glb?url';
import catUrl from '../../production/05_Animals/Standins/cat.glb?url';
import type { Game } from '../game/game';
import type { Npc } from '../game/npcs';
import type { Animal } from '../game/animals';
import { OUTFITS, type Outfit } from '../game/people';
import type { Bandit } from '../game/combat';
import { minuteOfDay } from '../game/state';

const loader = new GLTFLoader();
const load = (u: string) => new Promise<GLTF>((res, rej) => loader.load(u, res, undefined, rej));

const COVER: Record<string, string[]> = {
  tunic: ['torso', 'upperarm', 'forearm'],
  robe_long: ['thigh', 'calf'],
  robe_knee: ['thigh'],
  trousers: ['thigh', 'calf'],
  scarf: ['neck'],
};
const GARMENTS = ['tunic', 'trousers', 'robe_long', 'robe_knee', 'mantle', 'scarf', 'sash', 'turban', 'skullcap', 'beard'];

class VillagerView {
  group = new THREE.Group();
  mixer: THREE.AnimationMixer;
  actions = new Map<string, THREE.AnimationAction>();
  current = '';
  head?: THREE.Object3D;
  constructor(src: GLTF, clips: THREE.AnimationClip[], public npc: Npc, outfit?: Outfit) {
    const o = outfit ?? OUTFITS[npc.def.id];
    const root = SkeletonUtils.clone(src.scene);
    const wear = new Set(o.wear);
    const covered = new Set<string>();
    for (const w of o.wear) for (const c of COVER[w] ?? []) covered.add(c);
    const mats = new Map<THREE.Material, THREE.Material>();
    root.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (m.name || m.parent?.name || '').replace(/_\d+$/, '');
      const base = GARMENTS.find((g) => name === g || name.startsWith(g + '_') || name.startsWith(g + '.'));
      if (base) m.visible = wear.has(base);
      const region = name.startsWith('body_') ? name.slice(5).split(/[._]/)[0] : null;
      if (region && covered.has(region)) m.visible = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      const swap = (mat: THREE.Material) => {
        if (!mats.has(mat)) {
          const cl = (mat as THREE.MeshStandardMaterial).clone();
          const col = o.colors[mat.name];
          if (col !== undefined) {
            cl.color.setHex(col);
            cl.roughness = 0.93;
          } else if (/Superhero/i.test(mat.name)) cl.color.setHex(o.skin).multiplyScalar(1.55);
          mats.set(mat, cl);
        }
        return mats.get(mat)!;
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
    this.head = root.getObjectByName('Head');
    this.group.add(root);
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
  }
  play(name: string, fade = 0.35) {
    if (name === this.current) return;
    const next = this.actions.get(name) ?? this.actions.get('Idle_Loop');
    if (!next) return;
    const prev = this.actions.get(this.current);
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev) prev.fadeOut(fade);
    this.current = name;
  }
}

/** Procedural quadruped gait on the stand-in rigs (bones named pelvis/spine/chest/neck/head/jaw/ear/tail/legs). */
class AnimalView {
  group = new THREE.Group();
  bones = new Map<string, THREE.Bone>();
  rest = new Map<string, THREE.Quaternion>();
  phase = 0;
  constructor(src: GLTF, public a: Animal) {
    const root = SkeletonUtils.clone(src.scene);
    root.traverse((c) => {
      const b = c as THREE.Bone;
      if (b.isBone) {
        this.bones.set(b.name, b);
        this.rest.set(b.name, b.quaternion.clone());
      }
      const m = c as THREE.Mesh;
      if (m.isMesh) (m.castShadow = true), (m.receiveShadow = true), (m.frustumCulled = false);
    });
    this.group.add(root);
  }
  /** rotate bone about an axis given in the animal's local frame (x right, y up, z forward) */
  private rot(name: string, axis: THREE.Vector3, angle: number) {
    const b = this.bones.get(name);
    if (!b || !b.parent) return;
    // axis to the bone's parent space: animal frame → world → parent
    const wq = this.group.getWorldQuaternion(new THREE.Quaternion());
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
    const ax = axis.clone().applyQuaternion(wq).applyQuaternion(pq.invert());
    b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(ax, angle));
    b.updateMatrixWorld(true);
  }
  update(dt: number) {
    const a = this.a;
    for (const [n, q] of this.rest) this.bones.get(n)!.quaternion.copy(q);
    this.group.updateMatrixWorld(true);
    const X = new THREE.Vector3(1, 0, 0),
      Y = new THREE.Vector3(0, 1, 0);
    // stride per gait (m) → cycle rate
    const stride = a.species === 'horse' ? [0, 1.6, 2.6, 3.4, 5.5][a.gait] : a.species === 'dog' ? [0, 0.75, 1.1, 1.6, 2.4][a.gait] : [0, 0.35, 0.5, 0.7, 1][a.gait];
    if (a.speed > 0.05 && stride > 0) this.phase = (this.phase + (a.speed / stride) * dt) % 1;
    const moving = a.speed > 0.05;
    // footfall offsets: walk four-beat (LH, LF, RH, RF), trot diagonal pairs, canter three-beat, gallop four-beat
    const OFF: Record<number, Record<string, number>> = {
      1: { hl_l: 0, fl_l: 0.25, hl_r: 0.5, fl_r: 0.75 },
      2: { fl_l: 0, hl_r: 0, fl_r: 0.5, hl_l: 0.5 },
      3: { hl_r: 0, hl_l: 0.33, fl_r: 0.33, fl_l: 0.66 },
      4: { hl_r: 0, hl_l: 0.1, fl_r: 0.5, fl_l: 0.6 },
    };
    const amp = a.species === 'horse' ? 0.42 : 0.55;
    for (const leg of ['fl_l', 'fl_r', 'hl_l', 'hl_r']) {
      const [fh, s] = leg.split('_');
      if (!moving) continue;
      const ph = (this.phase + (OFF[Math.max(1, a.gait)][leg] ?? 0)) % 1;
      const sw = Math.sin(ph * Math.PI * 2);
      const lift = Math.max(0, Math.sin(ph * Math.PI * 2 - 1.2));
      const front = fh === 'fl';
      // swing the upper leg about the lateral axis; fold the lower joints while the foot is in the air
      this.rot(`${fh}_upper_${s}`, X, -sw * amp * (front ? 0.8 : 0.7));
      this.rot(`${fh}_lower_${s}`, X, front ? lift * 0.9 : -lift * 0.5);
      this.rot(`${fh}_cannon_${s}`, X, front ? lift * 0.6 : lift * 0.7);
      this.rot(`${fh}_pastern_${s}`, X, front ? lift * 0.4 : lift * 0.3);
    }
    // spine bob, head nod with the stride, head lowered when eating/drinking/sniffing, ears and tail
    const bob = moving ? Math.sin(this.phase * Math.PI * 4) : 0;
    this.group.position.y += bob * (a.species === 'horse' ? 0.025 : 0.012);
    this.rot('neck1', X, a.headDown * (a.species === 'horse' ? 0.75 : 0.6) + bob * 0.03);
    this.rot('neck2', X, a.headDown * 0.35);
    this.rot('head', X, a.headDown * 0.25 - a.attention * 0.1);
    if (a.mode === 'eat' || a.mode === 'drink') this.rot('jaw', X, Math.max(0, Math.sin(performance.now() / 160)) * 0.15);
    this.rot('ear_l', X, -a.attention * 0.5);
    this.rot('ear_r', X, -a.attention * 0.5 + (a.attention > 0.5 ? 0 : Math.sin(performance.now() / 900) * 0.3));
    const sway = Math.sin(performance.now() / 700) * 0.25;
    this.rot('tail1', X, -(a.tailUp - 0.5) * 1.1);
    this.rot('tail2', Y, sway * (a.species === 'dog' ? 1.5 * a.tailUp : 0.6));
    if (a.mode === 'rest') {
      // lying down: fold all legs, lower the body
      this.group.position.y -= a.species === 'horse' ? 0 : a.species === 'dog' ? 0.28 : 0.11;
      for (const s of ['l', 'r']) {
        this.rot(`fl_upper_${s}`, X, -0.9);
        this.rot(`fl_lower_${s}`, X, 1.6);
        this.rot(`hl_upper_${s}`, X, 0.9);
        this.rot(`hl_lower_${s}`, X, -1.6);
      }
      this.rot('neck1', X, 0.3);
    }
  }
}

export class GameView {
  villagers: VillagerView[] = [];
  animals: AnimalView[] = [];
  ready = false;
  barks: HTMLElement;
  lamps: THREE.PointLight[] = [];
  stars: THREE.Points;
  dayLight = 1;
  private skyFill?: THREE.HemisphereLight;
  readonly skySun = new THREE.Vector3(0, 1, 0);
  private camp = new THREE.Group();
  private fireLight = new THREE.PointLight(0xff8a3a, 0, 10, 1.5);
  private flame: THREE.Mesh;
  gateLeaf: THREE.Object3D | null = null;
  /** road bandits (combat): same bodies and clips as the villagers, dark clothes, a club */
  private banditViews = new Map<string, { v: VillagerView; club: THREE.Mesh }>();
  private maleSrc?: GLTF;
  private clips: THREE.AnimationClip[] = [];
  /** when riding: the horse follows the rider's interpolated pose */
  ridden: { pos: THREE.Vector3; yaw: number } | null = null;
  constructor(private game: Game, private scene: THREE.Scene) {
    this.barks = document.createElement('div');
    this.barks.id = 'barks';
    document.body.appendChild(this.barks);
    // starfield for the night sky
    const g = new THREE.BufferGeometry();
    const P: number[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1400; i++) {
      const u = rnd() * 2 - 1,
        th = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      if (u < 0.05) continue;
      P.push(Math.cos(th) * r * 400, u * 400, Math.sin(th) * r * 400);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe6ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.renderOrder = -1;
    scene.add(this.stars);
    // oil lamps by the doors (on after dusk)
    for (const [x, z] of [[22, 70.6], [44.5, 57.6], [58.5, 58.6], [77.5, 43.6], [37.5, 37.6], [37, 30]] as const) {
      const l = new THREE.PointLight(0xffa04a, 0, 9, 1.6);
      l.position.set(x, 2.3, z);
      scene.add(l);
      this.lamps.push(l);
    }
    // camp: a mat, a ring of stones, a fire with its light
    const mat = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 1.9), new THREE.MeshStandardMaterial({ color: 0x8b6f45, roughness: 1 }));
    mat.position.set(1.1, 0.01, 0);
    this.camp.add(mat);
    const stone = new THREE.DodecahedronGeometry(0.12);
    const smat = new THREE.MeshStandardMaterial({ color: 0x77685a, roughness: 1 });
    for (let i = 0; i < 8; i++) {
      const st = new THREE.Mesh(stone, smat);
      st.position.set(Math.cos((i / 8) * Math.PI * 2) * 0.42, 0.06, Math.sin((i / 8) * Math.PI * 2) * 0.42);
      st.castShadow = true;
      this.camp.add(st);
    }
    this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.5, 8), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85 }));
    this.flame.position.y = 0.28;
    this.fireLight.position.y = 0.6;
    this.camp.add(this.flame, this.fireLight);
    this.camp.visible = false;
    scene.add(this.camp);
    this.load();
  }

  private async load() {
    const [male, female, anims, horse, dog, cat] = await Promise.all([load(maleUrl), load(femaleUrl), load(animsUrl), load(horseUrl), load(dogUrl), load(catUrl)]);
    // drop horizontal root motion so the simulation alone places people
    const clips = anims.animations.map((c) => {
      const cl = c.clone();
      cl.tracks = cl.tracks.filter((t) => !/^root\.position$/.test(t.name));
      return cl;
    });
    this.maleSrc = male;
    this.clips = clips;
    for (const n of this.game.people.list) {
      const v = new VillagerView(OUTFITS[n.def.id].body === 'male' ? male : female, clips, n);
      this.scene.add(v.group);
      this.villagers.push(v);
    }
    const src = { horse, dog, cat };
    for (const a of this.game.animals.list) {
      const v = new AnimalView(src[a.species], a);
      this.scene.add(v.group);
      this.animals.push(v);
    }
    this.ready = true;
  }

  private updateBandits(dt: number) {
    const list = this.game.combat.bandits;
    const ids = new Set(list.map((b) => b.id));
    for (const [id, bv] of this.banditViews) if (!ids.has(id)) bv.v.group.visible = bv.club.visible = false;
    list.forEach((b: Bandit, i) => {
      let bv = this.banditViews.get(b.id);
      if (!bv && b.state !== 'gone' && this.maleSrc) {
        const outfit: Outfit = {
          body: 'male',
          wear: ['tunic', 'robe_knee', 'trousers', 'scarf', 'sash', 'beard'],
          colors: { cloth_tunic: i ? 0x4a3f33 : 0x3b3128, cloth_robe: 0x2e2a24, cloth_trousers: 0x3a342c, cloth_head: i ? 0x3a2f24 : 0x1f1c19, cloth_sash: 0x5a2a20 },
          skin: i ? 0x93613d : 0x8a5a38,
        };
        const v = new VillagerView(this.maleSrc, this.clips, { def: { id: b.id } } as unknown as Npc, outfit);
        const club = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.035, 0.75, 7).translate(0, 0.3, 0), new THREE.MeshStandardMaterial({ color: 0x4e3826, roughness: 0.9 }));
        club.castShadow = true;
        this.scene.add(v.group, club);
        bv = { v, club };
        this.banditViews.set(b.id, bv);
      }
      if (!bv) return;
      const on = b.state !== 'gone';
      bv.v.group.visible = bv.club.visible = on;
      if (!on) return;
      bv.v.group.position.set(b.x, b.y, b.z);
      bv.v.group.rotation.y = b.yaw;
      bv.v.play(b.clip, 0.15);
      const run = bv.v.actions.get(b.clip);
      if (run && /Jog|Sprint/.test(b.clip)) run.timeScale = Math.max(0.6, b.speed / 3.5);
      bv.v.mixer.update(dt);
      // the club sits across the right fist, turned up from the forearm
      const hand = bv.v.group.getObjectByName('hand_r'),
        fore = bv.v.group.getObjectByName('lowerarm_r');
      if (hand && fore) {
        bv.v.group.updateMatrixWorld(true);
        const hp = hand.getWorldPosition(new THREE.Vector3());
        const fp = fore.getWorldPosition(new THREE.Vector3());
        const right = new THREE.Vector3(Math.cos(b.yaw), 0, -Math.sin(b.yaw));
        const dir = hp.clone().sub(fp).normalize().applyAxisAngle(right, -1.2).normalize();
        bv.club.position.copy(hp);
        bv.club.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      }
    });
  }

  /** Sun direction for a minute of the day: rises in the east (+x), south (+z) at noon, sets in the west. */
  static sun(m: number) {
    const rise = 6 * 60,
      set = 18.5 * 60;
    const t = (m - rise) / (set - rise);
    const day = t > 0 && t < 1;
    const th = Math.PI * Math.min(1, Math.max(0, t));
    const el = day ? Math.sin(th) * (72 * Math.PI) / 180 : -0.2;
    return { dir: new THREE.Vector3(Math.cos(th) * Math.cos(el), Math.max(0.05, Math.sin(el)), Math.sin(th) * Math.cos(el) * 0.6 + 0.35).normalize(), elevation: el, day };
  }

  update(dt: number, camera: THREE.Camera, sun: THREE.DirectionalLight, sunOffset: THREE.Vector3, renderer: THREE.WebGLRenderer, playerPos: THREE.Vector3) {
    const m = minuteOfDay(this.game.g.clock);
    // ── lighting ──
    const s = GameView.sun(m);
    const light = s.day ? Math.min(1, Math.max(0.12, Math.sin(Math.max(0, s.elevation)) * 2.2)) : 0;
    const dusk = s.day ? Math.max(0, 1 - Math.sin(Math.max(0, s.elevation)) * 3) : 0;
    this.dayLight += (light - this.dayLight) * Math.min(1, dt * 2);
    const L = this.dayLight;
    // sky sun: follows the real elevation (below the horizon at night) so dawn and dusk colour the sky
    {
      const rise = 6 * 60,
        set = 18.5 * 60;
      const t = (m - rise) / (set - rise);
      const th = Math.PI * t;
      const el = Math.sin(th) * (72 * Math.PI) / 180;
      this.skySun.set(Math.cos(th) * Math.cos(el), Math.sin(el), Math.sin(th) * Math.cos(el) * 0.6 + 0.35).normalize();
    }
    if (s.day) sunOffset.copy(s.dir).multiplyScalar(45);
    else sunOffset.set(-20, 35, -15); // moon high in the north-west
    // golden sun, deepening to amber at dusk; a cool blue sky fill from the hemisphere light gives coloured shadows
    sun.intensity = s.day ? (3.4 + dusk * 0.6) * L : 0.35;
    sun.color.setRGB(1, 0.9 - dusk * 0.22, 0.74 - dusk * 0.4);
    if (!this.skyFill) {
      this.skyFill = new THREE.HemisphereLight(0x8fb6ff, 0xc9915a, 0);
      this.scene.add(this.skyFill);
    }
    this.skyFill.intensity = s.day ? 0.75 * L : 0.18;
    this.skyFill.color.setHex(s.day ? 0x8fb6ff : 0x4a5d8c);
    if (!s.day) sun.color.setHex(0x9fb2e0);
    const sc = this.scene;
    sc.environmentIntensity = 0.06 + 0.5 * L;
    sc.backgroundIntensity = 0.02 + 0.93 * L;
    renderer.toneMappingExposure = 0.95 + (1 - L) * 0.35;
    if (sc.fog) (sc.fog as THREE.Fog).color.setRGB(0.8 * L + 0.04, 0.83 * L + 0.05, 0.82 * L + 0.09);
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - L * 3);
    this.stars.position.copy(playerPos);
    const lampOn = m > 18.6 * 60 || m < 6.3 * 60 ? 1 : 0;
    for (const l of this.lamps) l.intensity += (lampOn * 9 - l.intensity) * Math.min(1, dt * 2);
    this.game.sunDir = { x: s.dir.x, y: s.dir.y, z: s.dir.z };
    // dust: brown haze closes the view
    const dust = this.game.travel.dust;
    if (sc.fog) {
      const f = sc.fog as THREE.Fog;
      // aerial haze: land fades into the sky's horizon colour (set by the atmosphere) well before the far plane
      f.near = THREE.MathUtils.lerp(30, 8, dust);
      f.far = THREE.MathUtils.lerp(195, 90, dust);
      if (dust > 0.02) f.color.lerp(new THREE.Color(0.62 * Math.max(0.2, L), 0.5 * Math.max(0.2, L), 0.36 * Math.max(0.2, L)), dust);
    }
    sc.backgroundIntensity *= 1 - dust * 0.85;
    // camp and fire
    const c = this.game.g.world.camp;
    this.camp.visible = !!c;
    if (c) {
      this.camp.position.set(c.pos[0], c.pos[1], c.pos[2]);
      const on = c.fire > 0;
      this.flame.visible = on;
      this.flame.scale.set(1, 0.8 + Math.sin(performance.now() / 90) * 0.2, 1);
      this.fireLight.intensity = on ? 6 + Math.sin(performance.now() / 70) * 1.2 : 0;
    }
    if (this.gateLeaf) this.gateLeaf.visible = !this.game.g.world.flags.gateOpen;
    if (!this.ready) return;
    // ── people ──
    for (const v of this.villagers) {
      const n = v.npc;
      const far = camera.position.distanceTo(v.group.position) > 45;
      v.group.position.set(n.x, n.y, n.z);
      v.group.rotation.y = n.yaw;
      v.play(n.clip);
      const walk = v.actions.get('Walk_Loop');
      if (walk) walk.timeScale = n.speed > 0 ? n.speed / 1.25 : 1;
      if (!far || Math.random() < 0.25) v.mixer.update(far ? dt * 4 : dt);
    }
    this.updateBandits(dt);
    // ── animals ──
    for (const v of this.animals) {
      const a = v.a;
      if (a.mode === 'ridden' && this.ridden) {
        v.group.position.copy(this.ridden.pos);
        v.group.rotation.y = this.ridden.yaw;
      } else {
        v.group.position.set(a.x, a.y, a.z);
        v.group.rotation.y = a.yaw;
      }
      v.update(dt);
    }
    // ── speech over heads and notes ──
    const lines: string[] = [];
    const w = window.innerWidth,
      h = window.innerHeight;
    const pv = new THREE.Vector3();
    for (const v of this.villagers) {
      const n = v.npc;
      if (!(n.barkT > 0 && n.bark)) continue;
      (v.head ?? v.group).getWorldPosition(pv);
      pv.y += 0.45;
      pv.project(camera);
      if (pv.z > 1) continue;
      lines.push(`<div class="bark" style="left:${((pv.x + 1) / 2) * w}px;top:${((1 - pv.y) / 2) * h}px"><b>${n.def.name}</b> ${n.bark}</div>`);
    }
    for (const b of this.game.combat.bandits) {
      const bv = this.banditViews.get(b.id);
      if (!bv || b.state === 'gone' || b.state === 'flee') continue;
      (bv.v.head ?? bv.v.group).getWorldPosition(pv);
      pv.y += 0.5;
      pv.project(camera);
      if (pv.z > 1) continue;
      const bar = `<span class="resolve"><i style="width:${Math.max(0, b.resolve)}%"></i></span>`;
      const warn = b.state === 'windup' ? '<em class="tell">!</em>' : b.state === 'stagger' ? '<em class="open">open</em>' : '';
      lines.push(`<div class="bark foe" style="left:${((pv.x + 1) / 2) * w}px;top:${((1 - pv.y) / 2) * h}px">${warn}<b>${b.name}</b>${bar}</div>`);
    }
    for (const v of this.animals) {
      const a = v.a;
      if (!(a.noteT > 0 && a.note)) continue;
      v.group.getWorldPosition(pv);
      pv.y += a.species === 'horse' ? 2.4 : 0.9;
      pv.project(camera);
      if (pv.z > 1) continue;
      lines.push(`<div class="bark note" style="left:${((pv.x + 1) / 2) * w}px;top:${((1 - pv.y) / 2) * h}px">${a.note}</div>`);
    }
    this.barks.innerHTML = lines.join('');
  }
}
