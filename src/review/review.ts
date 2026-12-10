// A1 character review scene: loads the delivered Sami.glb unmodified, in the game's lighting.
// Not gameplay: the motor, capsule, camera and yard configuration are untouched.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import samiSrcUrl from '../../production/02_Characters/Sami_Traveller_Wrap/Sami.glb?url';
import samiGameUrl from '../../production/02_Characters/Sami_Game/Sami_game.glb?url';
import turnaroundUrl from '../../production/02_Characters/Messenger_Turnaround.png?url';
import { CAPSULE } from '../config/movement';
import { textSprite } from '../ui/scene';
import '../ui/style.css';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const params = new URLSearchParams(location.search);
const CAPTURE = params.get('capture') === '1';
const MODEL = params.get('model') === 'source' ? 'source' : 'game';
const samiUrl = MODEL === 'game' ? samiGameUrl : samiSrcUrl;

const canvas = $('#view') as unknown as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d3d6);
// Same light rig as the movement yard (src/ui/scene.ts) so browser lighting is judged as in game.
scene.add(new THREE.HemisphereLight(0xe8eef0, 0x8a7a5c, 1.4));
const sun = new THREE.DirectionalLight(0xfff4e2, 2.2);
sun.position.set(-6, 11, 4.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 30 });
sun.shadow.bias = -0.0003;
scene.add(sun, sun.target);

// Floor with 0.25 m grid and a 10 m strip along +Z (the clip's travel axis).
{
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#cdbd99';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(70,55,35,0.22)';
  g.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo(i * 64, 0);
    g.lineTo(i * 64, 256);
    g.moveTo(0, i * 64);
    g.lineTo(256, i * 64);
    g.stroke();
  }
  g.strokeStyle = 'rgba(55,40,25,0.55)';
  g.lineWidth = 4;
  g.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40);
  t.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = 5;
  floor.receiveShadow = true;
  scene.add(floor);
  for (const z of [0, 10]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(2, 0.01, 0.05), new THREE.MeshBasicMaterial({ color: 0x762e2e }));
    m.position.set(0, 0.006, z);
    scene.add(m);
    const s = textSprite(`${z} m`);
    s.scale.multiplyScalar(0.5);
    s.position.set(1.4, 0.4, z);
    scene.add(s);
  }
}

const floorLabels = scene.children.filter((o) => (o as THREE.Sprite).isSprite);
const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 100);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.9, 0);
const resize = () => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  camera.aspect = canvas.clientWidth / canvas.clientHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

$('#turnaround').setAttribute('src', turnaroundUrl);

const state = {
  model: null as THREE.Object3D | null,
  mixer: null as THREE.AnimationMixer | null,
  clips: [] as THREE.AnimationClip[],
  action: null as THREE.AnimationAction | null,
  clip: '',
  playing: true,
  rootTravel: true,
  view: 'threequarter',
  bones: new Map<string, THREE.Bone>(),
  skel: null as THREE.SkeletonHelper | null,
  ghost: null as THREE.Mesh | null,
  // diagnostics
  rootStart: new THREE.Vector3(),
  plant: { L: null as THREE.Vector3 | null, R: null as THREE.Vector3 | null },
  drift: { L: 0, R: 0 },
  kneeBad: 0,
  samples: 0,
  heightRest: 0,
};

const loader = new GLTFLoader();
const info: Record<string, unknown> = {};
loader.load(samiUrl, (gltf) => {
  const m = gltf.scene;
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // skinned bounds come from bind pose
    }
    if ((o as THREE.Bone).isBone) state.bones.set(o.name, o as THREE.Bone);
  });
  scene.add(m);
  state.model = m;
  state.clips = gltf.animations;
  state.mixer = new THREE.AnimationMixer(m);
  const box = new THREE.Box3().setFromObject(m);
  state.heightRest = box.max.y - box.min.y;
  const sel = $('#clip') as unknown as HTMLSelectElement;
  sel.innerHTML = gltf.animations.map((a) => `<option>${a.name}</option>`).join('');
  sel.onchange = () => setClip(sel.value);
  state.skel = new THREE.SkeletonHelper(m);
  state.skel.visible = false;
  scene.add(state.skel);
  const g = new THREE.Mesh(new THREE.CapsuleGeometry(CAPSULE.radius, CAPSULE.halfSegment * 2, 8, 16), new THREE.MeshBasicMaterial({ color: 0x3aa0ff, wireframe: true, transparent: true, opacity: 0.35 }));
  g.visible = false;
  scene.add(g);
  state.ghost = g;
  info.materials = new Set<string>();
  info.drawCalls = 0;
  setClip(params.get('clip') ?? 'Relaxed_stand');
  setView(params.get('view') ?? 'threequarter');
  (window as any).__review.ready = true;
});

function setClip(name: string) {
  const src = state.clips.find((c) => c.name === name);
  if (!src || !state.mixer) return;
  state.mixer.stopAllAction();
  let clip = src;
  if (!state.rootTravel) {
    // In-place variant: remove root X/Z travel relative to frame 0 (review comparison only).
    clip = src.clone();
    for (const tr of clip.tracks)
      if (tr.name === 'root.position') {
        const v = tr.values;
        const x0 = v[0],
          z0 = v[2];
        for (let i = 0; i < v.length; i += 3) {
          v[i] = x0;
          v[i + 2] = z0;
        }
      }
  }
  state.action = state.mixer.clipAction(clip);
  state.action.setLoop(name === 'Captured_walk_review' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
  state.action.clampWhenFinished = true;
  state.action.play();
  state.clip = name;
  (document.querySelector('#clip') as HTMLSelectElement).value = name;
  state.mixer.update(0);
  resetDiag();
}
function resetDiag() {
  state.plant = { L: null, R: null };
  state.drift = { L: 0, R: 0 };
  state.kneeBad = 0;
  state.samples = 0;
  state.model?.updateMatrixWorld(true);
  boneMap.get('root')?.getWorldPosition(state.rootStart);
}

const VIEWS: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
  front: { pos: [0, 1.0, 4.6], target: [0, 0.88, 0] },
  rear: { pos: [0, 1.0, -4.6], target: [0, 0.88, 0] },
  left: { pos: [4.6, 1.0, 0], target: [0, 0.88, 0] }, // character's left side is +X
  right: { pos: [-4.6, 1.0, 0], target: [0, 0.88, 0] },
  threequarter: { pos: [3.0, 1.35, 3.6], target: [0, 0.88, 0] },
  face: { pos: [0.35, 1.6, 1.25], target: [0, 1.56, 0.05] },
  track: { pos: [6.5, 1.6, 2.0], target: [0, 0.9, 2.2] },
};
function setView(v: string) {
  const c = VIEWS[v];
  if (!c) return;
  state.view = v;
  camera.position.set(...c.pos);
  controls.target.set(...c.target);
  controls.update();
}
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => (b.onclick = () => setView(b.dataset.view!)));
$('#play').onclick = () => {
  state.playing = !state.playing;
  $('#play').textContent = state.playing ? 'pause' : 'play';
};
$('#restart').onclick = () => setClip(state.clip);
$('#inplace').onclick = () => {
  state.rootTravel = !state.rootTravel;
  $('#inplace').textContent = `root travel: ${state.rootTravel ? 'on' : 'off (in place)'}`;
  setClip(state.clip);
};
const tog = (id: string, label: string, get: () => boolean, set: (v: boolean) => void) => {
  $(id).onclick = () => {
    set(!get());
    $(id).textContent = `${label}: ${get() ? 'on' : 'off'}`;
  };
};
tog('#skel', 'skeleton', () => !!state.skel?.visible, (v) => state.skel && (state.skel.visible = v));
tog('#capsule', 'capsule ghost', () => !!state.ghost?.visible, (v) => state.ghost && (state.ghost.visible = v));
let wire = false;
tog('#wire', 'wireframe', () => wire, (v) => {
  wire = v;
  state.model?.traverse((o) => {
    const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[] | undefined;
    if (mm) (Array.isArray(mm) ? mm : [mm]).forEach((x) => (x.wireframe = v));
  });
});
tog('#ref', 'turnaround', () => $('#refpanel').style.display !== 'none', (v) => ($('#refpanel').style.display = v ? '' : 'none'));

const tmp = new THREE.Vector3(),
  tmp2 = new THREE.Vector3(),
  tmp3 = new THREE.Vector3();
/** GLTFLoader sanitises node names ("foot.L" → "footL"); look up either spelling. */
const boneMap = {
  get: (n: string) => state.bones.get(n) ?? state.bones.get(THREE.PropertyBinding.sanitizeNodeName(n)),
};
function diagnostics() {
  const b = boneMap;
  const root = b.get('root');
  if (!root) return;
  state.model!.updateMatrixWorld(true);
  // Planted-foot drift: while a foot bone is low (≤ 0.10 m above its rest height), track XZ slide.
  for (const s of ['L', 'R'] as const) {
    const foot = b.get(`foot.${s}`)!.getWorldPosition(tmp);
    const toe = b.get(`toe1-1.${s}`)!.getWorldPosition(tmp2);
    const low = foot.y < 0.11 && toe.y < 0.06;
    if (low) {
      if (!state.plant[s]) state.plant[s] = toe.clone();
      else state.drift[s] = Math.max(state.drift[s], Math.hypot(toe.x - state.plant[s]!.x, toe.z - state.plant[s]!.z));
    } else state.plant[s] = null;
    // Knee pole: knee must sit in front of the hip→ankle line (character faces +Z in model space).
    const hip = b.get(`upperleg01.${s}`)!.getWorldPosition(tmp3.set(0, 0, 0)).clone();
    const knee = b.get(`lowerleg01.${s}`)!.getWorldPosition(new THREE.Vector3());
    const ankle = b.get(`foot.${s}`)!.getWorldPosition(new THREE.Vector3());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    fwd.y = 0;
    fwd.normalize();
    const lineDir = ankle.clone().sub(hip).normalize();
    const kOff = knee.clone().sub(hip);
    const perp = kOff.sub(lineDir.multiplyScalar(kOff.dot(lineDir)));
    if (perp.length() > 0.01 && perp.normalize().dot(fwd) < -0.2) state.kneeBad++;
  }
  state.samples++;
  if (state.ghost) {
    root.getWorldPosition(tmp);
    state.ghost.position.set(tmp.x, CAPSULE.centerAboveSole, tmp.z);
  }
}

function statsText() {
  const b = boneMap;
  const root = b.get('root');
  const t = state.action?.time ?? 0;
  const dur = state.action?.getClip().duration ?? 0;
  const p = root ? root.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const travel = Math.hypot(p.x - state.rootStart.x, p.z - state.rootStart.z);
  const head = b.get('head')?.getWorldPosition(new THREE.Vector3());
  return [
    MODEL === 'game' ? `<b>game export</b> Sami_game.glb · 163 joints · 23,808 tris · 3 atlas materials · sockets hand_R hip_L flask_R saddle_seat · <a href="?model=source" style="color:#e5d8bd">view source delivery</a>` : `<b>source delivery</b> Sami.glb sha256 4292a5c5…683d9 · 63,057 tris · 19 materials · <a href="?model=game" style="color:#e5d8bd">view game export</a>`,
    `rest height ${state.heightRest.toFixed(3)} m (target 1.72) · faces +Z · soles at y≈0.008`,
    `clip <b>${state.clip}</b> ${t.toFixed(2)} / ${dur.toFixed(2)} s · root travel ${state.rootTravel ? 'on' : 'stripped'}`,
    `root displacement ${travel.toFixed(3)} m · head y ${head?.y.toFixed(3) ?? '—'}`,
    `planted-toe drift L ${state.drift.L.toFixed(3)} · R ${state.drift.R.toFixed(3)} m (M01 limit 0.04)`,
    `knee-pole violations ${state.kneeBad} / ${state.samples * 2} samples`,
    `<span class="warn">Review clips only — the 24 phase-1 game clips are not in this delivery</span>`,
  ].join('<br>');
}

let last = performance.now();
function frame(dt: number) {
  if (state.mixer && state.playing) state.mixer.update(dt);
  if (state.model) diagnostics();
  if (state.view === 'track' && boneMap.get('root')) {
    const p = boneMap.get('root')!.getWorldPosition(new THREE.Vector3());
    controls.target.set(p.x, 0.9, p.z);
    camera.position.set(p.x + 5.5, 1.5, p.z + 0.5);
  }
  controls.update();
  renderer.render(scene, camera);
  $('#stats').innerHTML = statsText();
}
(window as any).__review = {
  ready: false,
  setView,
  setClip: (n: string, travel = true) => {
    state.rootTravel = travel;
    setClip(n);
  },
  step: (dt: number) => frame(dt),
  setRef: (on: boolean) => ($('#refpanel').style.display = on ? '' : 'none'),
  setHud: (on: boolean) => {
    $('#hud').style.display = on ? '' : 'none';
    floorLabels.forEach((l) => (l.visible = on));
  },
  stats: () => ({ clip: state.clip, t: state.action?.time, duration: state.action?.getClip().duration, drift: state.drift, kneeBad: state.kneeBad, samples: state.samples, height: state.heightRest, root: boneMap.get('root')?.getWorldPosition(new THREE.Vector3()).toArray(), rootStart: state.rootStart.toArray(), draws: renderer.info.render.calls, tris: renderer.info.render.triangles }),
  clips: () => state.clips.map((c) => c.name),
  setSkeleton: (on: boolean) => state.skel && (state.skel.visible = on),
};
if (!CAPTURE)
  renderer.setAnimationLoop((now) => {
    frame(Math.min(0.1, (now - last) / 1000));
    last = now;
  });
