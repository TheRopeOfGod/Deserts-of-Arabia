// Reedbank art pass 1 (owner feedback 2026-12-11: "textures and trees look low budget").
// Visual layer only — collision stays the whitebox fixture set.  Sources (all CC0 / original):
//   • Poly Haven scans (production/06_Textures/PolyHaven, tools/fetch_polyhaven.sh): plaster, ground, timber,
//     palm bark, clay floor, thatch; HDRI dry_field (sky + image-based light); props packed to .glb.
//   • Composited wall material (tools/make_wall_texture.py): cream lime-mud plaster peeling to mud brick.
//   • Procedural foliage cards (tools/make_foliage_textures.py): date-palm fronds, reeds, grass, blossom leaves.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { fixtures, type Fixture } from '../simulation/course';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { VILLAGE, decor, riverEdgeZ, RIVER, pergolaOf, type Decor } from '../simulation/reedbank';
import hdrUrl from '../../production/06_Textures/HDRI/goegap_2k.hdr?url';
import wallA from '../../production/06_Textures/Reedbank/wall_albedo_2k.jpg?url';
import wallN from '../../production/06_Textures/Reedbank/wall_normal_2k.jpg?url';
import wallR from '../../production/06_Textures/Reedbank/wall_arm_2k.jpg?url';
import grA from '../../production/06_Textures/PolyHaven/brown_mud_dry/brown_mud_dry_Diffuse_1k.jpg?url';
import grN from '../../production/06_Textures/PolyHaven/brown_mud_dry/brown_mud_dry_nor_gl_1k.jpg?url';
import grR from '../../production/06_Textures/PolyHaven/brown_mud_dry/brown_mud_dry_arm_1k.jpg?url';
import laneA from '../../production/06_Textures/PolyHaven/stony_dirt_path/stony_dirt_path_Diffuse_2k.jpg?url';
import laneN from '../../production/06_Textures/PolyHaven/stony_dirt_path/stony_dirt_path_nor_gl_2k.jpg?url';
import bankA from '../../production/06_Textures/PolyHaven/mud_cracked_dry_riverbed_002/mud_cracked_dry_riverbed_002_Diffuse_1k.jpg?url';
import bankN from '../../production/06_Textures/PolyHaven/mud_cracked_dry_riverbed_002/mud_cracked_dry_riverbed_002_nor_gl_1k.jpg?url';
import woodA from '../../production/06_Textures/PolyHaven/rough_wood/rough_wood_Diffuse_1k.jpg?url';
import woodN from '../../production/06_Textures/PolyHaven/rough_wood/rough_wood_nor_gl_1k.jpg?url';
import woodR from '../../production/06_Textures/PolyHaven/rough_wood/rough_wood_arm_1k.jpg?url';
import plankA from '../../production/06_Textures/PolyHaven/weathered_planks/weathered_planks_Diffuse_1k.jpg?url';
import plankN from '../../production/06_Textures/PolyHaven/weathered_planks/weathered_planks_nor_gl_1k.jpg?url';
import plankR from '../../production/06_Textures/PolyHaven/weathered_planks/weathered_planks_arm_1k.jpg?url';
import floorA from '../../production/06_Textures/PolyHaven/clay_floor_001/clay_floor_001_Diffuse_1k.jpg?url';
import floorN from '../../production/06_Textures/PolyHaven/clay_floor_001/clay_floor_001_nor_gl_1k.jpg?url';
import thatchA from '../../production/06_Textures/PolyHaven/thatch_roof_angled/thatch_roof_angled_Diffuse_1k.jpg?url';
import thatchN from '../../production/06_Textures/PolyHaven/thatch_roof_angled/thatch_roof_angled_nor_gl_1k.jpg?url';
import barkA from '../../production/06_Textures/PolyHaven/palm_tree_bark/palm_tree_bark_Diffuse_1k.jpg?url';
import barkN from '../../production/06_Textures/PolyHaven/palm_tree_bark/palm_tree_bark_nor_gl_1k.jpg?url';
import frondUrl from '../../production/06_Textures/Reedbank/palm_frond.png?url';
import frondDeadUrl from '../../production/06_Textures/Reedbank/palm_frond_dead.png?url';
import reedsUrl from '../../production/06_Textures/Reedbank/reeds.png?url';
import grassUrl from '../../production/06_Textures/Reedbank/grass.png?url';
import leafUrl from '../../production/06_Textures/Reedbank/leaf_cluster.png?url';
import waterNUrl from '../../production/06_Textures/Reedbank/water_normal.png?url';
import rockA from '../../production/06_Textures/PolyHaven/rock_face_03/rock_face_03_Diffuse_1k.jpg?url';
import rockN from '../../production/06_Textures/PolyHaven/rock_face_03/rock_face_03_nor_gl_1k.jpg?url';
import rockR from '../../production/06_Textures/PolyHaven/rock_face_03/rock_face_03_arm_1k.jpg?url';
import rgA from '../../production/06_Textures/PolyHaven/rocky_terrain_02/rocky_terrain_02_Diffuse_1k.jpg?url';
import rgN from '../../production/06_Textures/PolyHaven/rocky_terrain_02/rocky_terrain_02_nor_gl_1k.jpg?url';
import { wildHeight, WELL, ROCK_BAND_X } from '../simulation/world2';
import sandA from '../../production/06_Textures/PolyHaven/dry_ground_01/dry_ground_01_Diffuse_2k.jpg?url';
import { makeTerrainMaterial } from './terrainShader';
import { WildDressing } from './wildDressing';
import vase1 from '../../production/04_Environment/PolyHaven/ceramic_vase_01.glb?url';
import vase3 from '../../production/04_Environment/PolyHaven/ceramic_vase_03.glb?url';
import planter from '../../production/04_Environment/PolyHaven/planter_pot_clay.glb?url';
import tableUrl from '../../production/04_Environment/PolyHaven/WoodenTable_01.glb?url';
import stoolUrl from '../../production/04_Environment/PolyHaven/folding_wooden_stool.glb?url';

const UP = new THREE.Vector3(0, 1, 0);
const rnd = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
};

/** Sun direction matched to the HDRI's sun (azimuth from the image), raised for readable daytime shadows. */
export const SUN_DIR = (() => {
  const az = (0.608 - 0.5) * 2 * Math.PI; // equirect u of the sun in goegap
  const el = THREE.MathUtils.degToRad(40);
  return new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize();
})();

// ── materials ─────────────────────────────────────────────────────────────
const loader = new THREE.TextureLoader();
function tex(url: string, tile: number, srgb = false) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function pbr(a: string, n: string, arm: string | null, tile: number, opts: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex(a, tile, true), normalMap: tex(n, tile), metalness: 0, roughness: 1, ...opts });
  if (arm) {
    const r = tex(arm, tile);
    m.roughnessMap = r;
    m.aoMap = r;
    m.aoMapIntensity = 0.8;
  }
  return m;
}
/** Dirt and damp at the foot of walls, sun-bleach toward the top (world height), plus large-scale colour drift. */
function weathering(m: THREE.MeshStandardMaterial, footDark = 0.66) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float foot = smoothstep(0.0, 0.85, vWPos.y);
        float drift = 0.94 + 0.12 * sin(vWPos.x * 0.37 + sin(vWPos.z * 0.23) * 2.0) * sin(vWPos.z * 0.29 + 1.7);
        diffuseColor.rgb *= mix(vec3(${footDark}, ${footDark * 0.92}, ${footDark * 0.84}), vec3(1.0), foot) * drift;`,
      );
  };
  return m;
}

/** Planar UVs from world-space positions (1 unit = 1 m), so textures run on across neighbouring pieces. */
/** The road east (gate → fork), the ridge path and the farm road. */
const WILD_ROADS = [
  [[86, 53], [100, 53], [118, 54], [140, 56]],
  [[140, 56], [190, 55], [240, 54], [292, 54], [340, 55], [400, 54], [460, 52], [478, 52]],
  [[140, 56], [150, 78], [170, 104], [210, 112], [260, 113], [320, 112], [380, 110], [430, 100], [466, 80], [490, 60]],
];
function worldUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position,
    n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)),
      ay = Math.abs(n.getY(i)),
      az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.set([p.getX(i), p.getZ(i)], i * 2);
    else if (ax >= az) uv.set([p.getZ(i), p.getY(i)], i * 2);
    else uv.set([p.getX(i), p.getY(i)], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export class ReedbankLook {
  group = new THREE.Group();
  private water?: Water;
  private t = 0;
  readonly mats = {
    wall: weathering(pbr(wallA, wallN, wallR, 1.6, { color: 0xfff6ea })),
    wallDark: weathering(pbr(wallA, wallN, wallR, 1.6, { color: 0xdccbb0 }), 0.75),
    floor: pbr(floorA, floorN, null, 2.2, { color: 0xf2dcc0, roughness: 0.95 }),
    wood: pbr(woodA, woodN, woodR, 1.2, { color: 0xc9a27a }),
    plank: pbr(plankA, plankN, plankR, 1.0, { color: 0xd8b48c }),
    thatch: pbr(thatchA, thatchN, null, 1.0, { color: 0xe6cf98, roughness: 1 }),
    ground: pbr(grA, grN, null, 3.0, { color: 0xffe9cc, vertexColors: true, roughness: 1, envMapIntensity: 0.55 }),
    lane: pbr(laneA, laneN, null, 2.5, { color: 0xfff0d8, roughness: 1, envMapIntensity: 0.5, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, vertexColors: true }),
    bank: pbr(bankA, bankN, null, 2.5, { color: 0xd8c4a8 }),
    bark: pbr(barkA, barkN, null, 1.0, { color: 0xb49576 }),
    rock: pbr(rockA, rockN, rockR, 3.5, { color: 0xe8d2b4 }),
    rockyGround: pbr(rgA, rgN, null, 4.0, { color: 0xf0dcc0, vertexColors: true, roughness: 1, envMapIntensity: 0.55 }),
  };

  constructor(private scene: THREE.Scene) {
    scene.add(this.group);
    this.buildFixtures();
    this.buildTerrain();
    this.buildLanes();
    this.buildWater();
    this.buildBuildingDetail();
    this.buildVegetation();
    this.buildProps();
  }

  /** Sky + image-based lighting from the HDRI (needs the renderer for PMREM). */
  attach(renderer: THREE.WebGLRenderer) {
    // Neutral (Khronos PBR) tone mapping keeps hues and saturation (ACES greyed the warm colours out)
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 0.95;
    const pm = new THREE.PMREMGenerator(renderer);
    new RGBELoader().load(hdrUrl, (hdr) => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      this.scene.environment = pm.fromEquirectangular(hdr).texture;
      this.scene.environmentIntensity = 0.85;
      this.scene.background = hdr;
      this.scene.backgroundIntensity = 0.95;
    });
  }

  update(dt: number) {
    this.t += dt;
    if (this.water) this.water.material.uniforms.time.value = this.t * 0.35;
  }

  // ── fixtures → finished meshes ─────────────────────────────────────────
  private matFor(f: Extract<Fixture, { kind: 'box' }>) {
    if (f.tag === 'rock') return this.mats.rock;
    const c = f.color ?? 0;
    if (c === 0x7a5a3c) return this.mats.wood;
    if (c === 0x8a6a48) return this.mats.plank;
    if (c === 0xb9a76a) return this.mats.thatch;
    if (c === 0xb8a17c) return this.mats.wallDark;
    return this.mats.wall;
  }
  private buildFixtures() {
    const bandBoxes: Extract<Fixture, { kind: 'box' }>[] = [];
    for (const f of fixtures as Fixture[]) {
      if (f.kind !== 'box') continue;
      const id = f.id;
      if (f.tag === 'boundary' || f.tag === 'ground' || id.startsWith('palm_') || id.startsWith('forked_tree') || f.tag === 'ladder') continue;
      if (id.startsWith('fence_')) {
        this.reedFence(f);
        continue;
      }
      if (id.startsWith('ridge_band_')) {
        bandBoxes.push(f);
        continue;
      }
      const [hx, hy, hz] = f.half;
      const minH = Math.min(hx, hy, hz);
      const mat = this.matFor(f);
      let mesh: THREE.Mesh;
      if (f.tag === 'roof' && mat !== this.mats.wood) {
        // roof slab: clay-floor deck on top, plaster on the edges
        const g = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
        g.translate(...f.center);
        worldUV(g);
        mesh = new THREE.Mesh(g, [this.mats.wall, this.mats.wall, this.mats.floor, this.mats.wall, this.mats.wall, this.mats.wall]);
      } else {
        const rounded = (mat === this.mats.wall || mat === this.mats.wallDark) && minH > 0.05;
        const g = rounded ? new RoundedBoxGeometry(hx * 2, hy * 2, hz * 2, 2, Math.min(0.07, minH * 0.8)) : new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
        if (f.rotY) g.rotateY(f.rotY);
        g.translate(...f.center);
        worldUV(g);
        mesh = new THREE.Mesh(g, mat);
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = id;
      this.group.add(mesh);
    }
    this.rockBand(bandBoxes);
  }

  /** The ridge's rock band: one continuous weathered outcrop drawn around the collision boxes (which stay as they
   *  are, so footing and climbing are unchanged). Each box becomes a subdivided block whose sides bulge and crack
   *  with world-space noise (shared across neighbours, so there are no seams); the top stays within a few cm. */
  private rockBand(boxes: Extract<Fixture, { kind: 'box' }>[]) {
    if (!boxes.length) return;
    boxes = [...boxes].sort((a, b) => a.center[2] - b.center[2]);
    const tops = boxes.map((b) => [b.center[2], b.center[1] + b.half[1]] as [number, number]);
    // the crest follows the boxes' tops but runs smoothly between their centres (no stair-step skyline)
    const topAt = (z: number) => {
      if (z <= tops[0][0]) return tops[0][1];
      for (let i = 0; i < tops.length - 1; i++)
        if (z <= tops[i + 1][0]) {
          const t = (z - tops[i][0]) / (tops[i + 1][0] - tops[i][0]);
          return tops[i][1] + (tops[i + 1][1] - tops[i][1]) * (t * t * (3 - 2 * t));
        }
      return tops[tops.length - 1][1];
    };
    const n3 = (x: number, y: number, z: number) =>
      Math.sin(z * 0.53 + Math.sin(y * 0.7) * 1.4) * 0.5 + Math.sin(z * 1.37 + y * 1.9 + x) * 0.25 + Math.sin(z * 3.9 + y * 4.3) * 0.1 + Math.sin(y * 2.6 + z * 0.2) * 0.15;
    const x0 = ROCK_BAND_X,
      hx = boxes[0].half[0];
    const z0 = boxes[0].center[2] - boxes[0].half[2] - 0.6,
      z1 = boxes[boxes.length - 1].center[2] + boxes[boxes.length - 1].half[2] + 0.6;
    const nz = Math.ceil((z1 - z0) / 0.5),
      nr = 22; // ring around the cross-section: west face, crest, east face
    const pos: number[] = [],
      idx: number[] = [];
    for (let iz = 0; iz <= nz; iz++) {
      const z = z0 + (iz / nz) * (z1 - z0);
      const top = topAt(z);
      const foot = Math.min(ReedbankLook.height(x0 - hx - 1.2, z), ReedbankLook.height(x0 + hx + 1.2, z)) - 0.8;
      const endTaper = Math.min(1, Math.min(z - z0, z1 - z) / 1.5);
      for (let k = 0; k <= nr; k++) {
        // a: 0 → bottom of the west face, 0.5 → crest, 1 → bottom of the east face
        const a = k / nr;
        const side = a < 0.5 ? -1 : 1;
        const u = a < 0.5 ? a * 2 : (1 - a) * 2; // 0 at the foot, 1 at the crest
        const y = foot + (top - foot) * Math.min(1, u * 1.08);
        const crestRound = Math.max(0, u - 0.86) / 0.14; // round the top edge over the last part
        const bulge = 0.18 + 0.32 * (n3(x0 + side, y, z) * 0.5 + 0.5) * (1 - crestRound * 0.7);
        const ledge = Math.max(0, Math.sin(y * 2.8 + z * 0.11 + side)) * 0.1; // strata
        let x = x0 + side * (hx + bulge + ledge - crestRound * crestRound * (hx + 0.1));
        x += side * (1 - u) * 0.6; // splayed foot
        const yy = u >= 0.97 ? top + 0.02 + n3(x0, top, z) * 0.035 : y - crestRound * 0.06;
        pos.push(x, yy, z + (1 - endTaper) * 0);
        if (endTaper < 1) {
          const p = pos.length - 3;
          pos[p] = x0 + (pos[p] - x0) * (0.5 + 0.5 * endTaper);
        }
      }
    }
    for (let iz = 0; iz < nz; iz++)
      for (let k = 0; k < nr; k++) {
        const a = iz * (nr + 1) + k,
          b = a + nr + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    worldUV(g);
    const mat = this.mats.rock.clone();
    mat.color.set(0xd9c2a2);
    mat.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'ridge_band';
    this.group.add(mesh);
  }

  /** A village fence as built here: palm-trunk posts, two lashed rails and a woven reed screen you can see through. */
  private reedFence(f: Extract<Fixture, { kind: 'box' }>) {
    const [cx, cy, cz] = f.center;
    const [hx, hy, hz] = f.half;
    const alongX = hx > hz;
    const len = (alongX ? hx : hz) * 2;
    const h = hy * 2 + 0.15;
    const base = cy - hy;
    const n = Math.max(2, Math.round(len / 2.4) + 1);
    const post = new THREE.CylinderGeometry(0.06, 0.075, h + 0.2, 7);
    if (!this.fenceWood) {
      this.fenceWood = this.mats.wood.clone();
      this.fenceWood.color.set(0xc9b08c); // sun-greyed palm trunk
    }
    const posts = new THREE.InstancedMesh(post, this.fenceWood, n);
    const at = (t: number) => (alongX ? new THREE.Vector3(cx - hx + t * len, 0, cz) : new THREE.Vector3(cx, 0, cz - hz + t * len));
    const rnd = (i: number) => Math.sin(i * 12.9898 + cx * 3.1 + cz * 7.7) * 0.5 + 0.5;
    for (let i = 0; i < n; i++) {
      const p = at(i / (n - 1));
      const lean = (rnd(i) - 0.5) * 0.06;
      posts.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(p.x, base + (h + 0.2) / 2 - 0.1, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, rnd(i + 9) * 3, -lean)), new THREE.Vector3(1, 0.9 + rnd(i + 3) * 0.2, 1)));
    }
    posts.castShadow = posts.receiveShadow = true;
    this.group.add(posts);
    for (const y of [0.3, h - 0.15]) {
      const rail = new THREE.CylinderGeometry(0.03, 0.03, len, 6);
      rail.rotateZ(Math.PI / 2);
      if (!alongX) rail.rotateY(Math.PI / 2);
      rail.translate(cx, base + y, cz);
      const m = new THREE.Mesh(rail, this.fenceWood);
      m.castShadow = true;
      this.group.add(m);
    }
    // reed screen: vertical reed card texture tiled along the run, alpha-tested so light comes through the gaps
    if (!this.reedScreen) {
      const t = loader.load(reedsUrl);
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.anisotropy = 4;
      this.reedScreen = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.3, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.95, color: 0xc4ad82, envMapIntensity: 0.5 });
    }
    const mat = this.reedScreen.clone();
    mat.map = this.reedScreen.map!.clone();
    mat.map.repeat.set(len / 1.1, 1);
    mat.map.needsUpdate = true;
    const g = new THREE.PlaneGeometry(len, h - 0.05);
    if (!alongX) g.rotateY(Math.PI / 2);
    g.translate(cx, base + h / 2 - 0.02, cz);
    const screen = new THREE.Mesh(g, mat);
    screen.castShadow = true;
    screen.receiveShadow = true;
    screen.name = f.id;
    this.group.add(screen);
  }
  private reedScreen?: THREE.MeshStandardMaterial;
  private fenceWood?: THREE.MeshStandardMaterial;

  // ── terrain: one continuous surface with a real river bank (visual) ───────
  static height(x: number, z: number): number {
    if (x > 100) {
      // blend from the village ground into the wilderness heightfield
      const w = THREE.MathUtils.smoothstep(x, 100, 104);
      return THREE.MathUtils.lerp(ReedbankLook.villageHeight(x, z), wildHeight(x, z), w);
    }
    return ReedbankLook.villageHeight(x, z);
  }
  static villageHeight(x: number, z: number): number {
    const e = riverEdgeZ(Math.min(100, Math.max(0, x)));
    const d = e - z; // metres north of the bank line (into the river)
    let h = 0;
    if (d > 0) h = -0.36 * THREE.MathUtils.smoothstep(d, 0, 0.45) - 1.6 * THREE.MathUtils.smoothstep(d, 0.45, 3.2);
    if (x > 77 && x < 89 && d > 0) {
      const shelf = -1.7 * Math.min(1, d / 7) - 0.05;
      const w = Math.min(1, Math.min(x - 77, 89 - x));
      h = THREE.MathUtils.lerp(h, Math.max(h, shelf), w);
    }
    if (z < -26) h = THREE.MathUtils.lerp(h, 0.15, THREE.MathUtils.smoothstep(-z, 26, 31)); // far bank
    return h;
  }
  private buildTerrain() {
    const x0 = -140,
      x1 = 640,
      z0 = -120,
      z1 = 220,
      step = 2;
    const nx = Math.round((x1 - x0) / step),
      nz = Math.round((z1 - z0) / step);
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz);
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const r = rnd(5);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i);
      const h = ReedbankLook.height(x, z);
      p.setY(i, h);
      const e = riverEdgeZ(Math.min(100, Math.max(0, x)));
      const damp = THREE.MathUtils.smoothstep(z, e + 4, e - 0.2); // darker, cooler near the water
      const v = 0.92 + 0.1 * Math.sin(x * 0.11 + Math.sin(z * 0.07) * 3) * Math.sin(z * 0.09) + (r() - 0.5) * 0.04;
      col.set([v * (1 - 0.3 * damp), v * (1 - 0.33 * damp), v * (1 - 0.36 * damp)], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    worldUV(g);
    // one terrain material, blended per pixel: dirt, sand on the open flats, rocky slopes, bare rock (terrainShader.ts)
    const terrainMat = makeTerrainMaterial({ dirt: loader.load(grA), sand: loader.load(sandA), rocky: loader.load(rgA), rock: loader.load(rockA), normal: loader.load(grN) });
    const m = new THREE.Mesh(g, terrainMat);
    m.receiveShadow = true;
    this.group.add(m);
    this.buildWild();
  }

  /** Beyond the gate: ridge path and farm road tracks, wells. */
  private buildWild() {
    const dressing = new WildDressing({
      height: (x, z) => ReedbankLook.height(x, z),
      roads: WILD_ROADS,
      avoid: [
        { x: WELL.x, z: WELL.z, r: 5 },
        { x: 510, z: 54, r: 5 },
        { x: 286, z: 54, r: 6 }, // the toll
      ],
      boxes: [
        { x0: 455, x1: 566, z0: 20, z1: 102 }, // Thamila
        { x0: ROCK_BAND_X - 6, x1: ROCK_BAND_X + 6, z0: 10, z1: 106 }, // the rock band and its foot
      ],
      rockMat: this.mats.rock,
      leafUrl,
      grassUrl,
      loader,
    });
    this.group.add(dressing.group);
    // wells: a plastered ring, a timber frame and a hanging bucket
    for (const [wx, wz] of [[WELL.x, WELL.z], [510, 54]]) {
      const y = ReedbankLook.height(wx, wz);
      const f = new THREE.Group();
      const beam = new THREE.BoxGeometry(0.12, 2.0, 0.12);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(beam, this.mats.wood);
        post.position.set(s * 0.85, 1.0, 0);
        f.add(post);
      }
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 0.12), this.mats.wood);
      top.position.y = 2.0;
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.26, 10), this.mats.wood);
      bucket.position.set(0, 1.2, 0);
      f.add(top, bucket);
      f.position.set(wx, y, wz);
      f.traverse((c) => ((c as THREE.Mesh).castShadow = true));
      this.group.add(f);
    }
  }

  /** Worn earth along the plan's market lane and bank path (soft-edged ribbons). */
  private buildLanes() {
    const ribbon = (pts: number[][], width: number) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
      const n = Math.ceil(curve.getLength() / 0.8);
      const cols = 6;
      const pos: number[] = [],
        uv: number[] = [],
        c: number[] = [],
        idx: number[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const p = curve.getPointAt(t),
          tg = curve.getTangentAt(t);
        const side = new THREE.Vector3(-tg.z, 0, tg.x).normalize();
        for (let j = 0; j <= cols; j++) {
          const s = (j / cols - 0.5) * width * (1 + 0.15 * Math.sin(t * 40 + j));
          const x = p.x + side.x * s,
            z = p.z + side.z * s;
          pos.push(x, ReedbankLook.height(x, z) + 0.02, z);
          uv.push(x, z);
          const a = Math.max(0, 1 - Math.abs(j / cols - 0.5) * 2) ** 0.7;
          c.push(1, 1, 1, a);
        }
      }
      for (let i = 0; i < n; i++)
        for (let j = 0; j < cols; j++) {
          const a = i * (cols + 1) + j,
            b = a + cols + 1;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 4));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.mats.lane);
      m.receiveShadow = true;
      m.renderOrder = 1;
      this.group.add(m);
    };
    ribbon(VILLAGE.routes.market_lane, 4.2);
    ribbon(VILLAGE.routes.bank_path, 2.6);
    // the road east: gate → fork; ridge path; farm road
    ribbon(WILD_ROADS[0], 3.4);
    ribbon(WILD_ROADS[1], 2.0);
    ribbon(WILD_ROADS[2], 3.0);
  }

  /**
   * River: planar-reflection water (three.js Water: mirrored scene + four layers of drifting ripples, sun
   * glint, Fresnel). Murky green-olive like the lower Euphrates; slightly translucent so the bed reads at
   * the banks. Drawn after the boats' dry-hull caps (renderOrder) so no water shows inside a hull.
   */
  private buildWater() {
    const g = new THREE.PlaneGeometry(600, 240); // Water derives its mirror plane from the mesh transform: keep the rotation on the mesh
    const n = tex(waterNUrl, 1);
    n.colorSpace = THREE.NoColorSpace;
    const w = new Water(g, {
      textureWidth: 1024,
      textureHeight: 1024,
      waterNormals: n,
      sunDirection: SUN_DIR.clone().normalize(),
      sunColor: 0xfff0d6,
      waterColor: 0x1a3a30,
      distortionScale: 1.4,
      alpha: 0.93,
      fog: true,
    });
    w.material.uniforms.size.value = 6.5; // ripple scale for a river, not open sea
    w.material.transparent = true;
    w.rotation.x = -Math.PI / 2;
    w.position.set(50, RIVER.surface, -80);
    w.renderOrder = 20;
    w.receiveShadow = true;
    this.water = w;
    this.group.add(w);
  }

  // ── architecture detail (visual): roof beams, windows, door frames, spouts, roof shades ──
  private buildBuildingDetail() {
    const wood = this.mats.wood;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    const beam = new THREE.CylinderGeometry(0.075, 0.085, 0.55, 7);
    beam.rotateX(Math.PI / 2);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1d1611, roughness: 1 });
    for (const b of VILLAGE.buildings) {
      const x1 = b.x + b.width,
        z1 = b.z + b.depth;
      const r = rnd(b.x * 7 + b.z);
      // vigas: roof joists poking through the north and south walls
      for (let x = b.x + 0.7; x < x1 - 0.5; x += 0.85 + r() * 0.1) {
        if (Math.abs(x - b.door_x) < 0.9) continue;
        if (b.id === 'shop' && x > 45.6 && x < 47.5) continue; // stair
        for (const [z, s] of [[b.z - 0.2, -1], [z1 + 0.2, 1]] as const) {
          const g = beam.clone();
          g.rotateZ(r() * 3);
          g.translate(x, b.roof_y - 0.33 + (r() - 0.5) * 0.04, z + s * 0.02);
          worldUV(g);
          add(g, wood);
        }
      }
      // windows: small deep openings with timber frames and a lattice, on the east and west walls
      for (const [wx, nx] of [[b.x, -1], [x1, 1]] as const) {
        for (const wz of [b.z + b.depth * 0.3, b.z + b.depth * 0.7]) {
          const cx = wx + nx * 0.005;
          const hole = new THREE.BoxGeometry(0.02, 0.62, 0.52);
          hole.translate(cx, 1.75, wz);
          add(hole, dark, false);
          for (const [dy, dz, sy, sz] of [[0.34, 0, 0.07, 0.68], [-0.34, 0, 0.08, 0.72], [0, 0.29, 0.62, 0.07], [0, -0.29, 0.62, 0.07]] as const) {
            const f = new THREE.BoxGeometry(0.07, sy, sz);
            f.translate(cx + nx * 0.02, 1.75 + dy, wz + dz);
            worldUV(f);
            add(f, wood);
          }
          for (const dz of [-0.09, 0.09]) {
            const bar = new THREE.BoxGeometry(0.03, 0.62, 0.03);
            bar.translate(cx + nx * 0.015, 1.75, wz + dz);
            add(bar, wood);
          }
        }
      }
      // door frame posts and a stone threshold
      for (const s of [-1, 1]) {
        const post = new THREE.BoxGeometry(0.13, 2.12, 0.16);
        post.translate(b.door_x + s * 0.6, 1.06, z1 + 0.02);
        worldUV(post);
        add(post, wood);
      }
      const sill = new THREE.BoxGeometry(1.35, 0.05, 0.5);
      sill.translate(b.door_x, 0.025, z1 + 0.05);
      worldUV(sill);
      add(sill, this.mats.wallDark);
      // rain spouts through the north parapet
      for (const sx of [b.x + b.width * 0.25, b.x + b.width * 0.75]) {
        const sp = new THREE.BoxGeometry(0.16, 0.1, 0.7);
        sp.translate(sx, b.roof_y + 0.05, b.z - 0.25);
        worldUV(sp);
        add(sp, wood);
      }
      // roof shade frame (pergola) with reed thatch, on roofs off the walking route
      const pg = pergolaOf(b);
      if (pg) {
        const { x: px, z: pz, w, d, h } = pg;
        for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
          const pole = new THREE.CylinderGeometry(0.06, 0.07, h, 7);
          pole.translate(px + (ox * w) / 2, b.roof_y + h / 2, pz + (oz * d) / 2);
          worldUV(pole);
          add(pole, wood);
        }
        for (let i = -3; i <= 3; i++) {
          const rafter = new THREE.CylinderGeometry(0.035, 0.035, d + 0.6, 5);
          rafter.rotateX(Math.PI / 2);
          rafter.translate(px + (i * w) / 6, b.roof_y + h + 0.04, pz);
          add(rafter, wood);
        }
        const cover = new THREE.BoxGeometry(w + 0.5, 0.05, d + 0.4);
        cover.translate(px, b.roof_y + h + 0.1, pz);
        worldUV(cover);
        add(cover, this.mats.thatch);
      }
    }
  }

  // ── vegetation ────────────────────────────────────────────────────────
  private buildVegetation() {
    const card = (url: string, alphaTest = 0.45, color = 0xffffff) => {
      const t = loader.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      // alpha-to-coverage (MSAA) keeps thin blades smooth at a distance; each card side carries its own up normal
      return new THREE.MeshStandardMaterial({ map: t, alphaTest: alphaTest * 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85, color, envMapIntensity: 0.6 });
    };
    const frond = card(frondUrl, 0.4),
      frondDead = card(frondDeadUrl, 0.4),
      reedM = card(reedsUrl, 0.35),
      grassM = card(grassUrl, 0.35, 0xb0a76a),
      leafM = card(leafUrl, 0.35);
    const items = decor.filter((d) => d.kind === 'palm' || d.kind === 'tree' || d.kind === 'reeds');
    for (const d of items) {
      if (d.kind === 'palm') this.palm(d, frond, frondDead);
      if (d.kind === 'tree') this.forkedTree(d, leafM);
    }
    // distant palm groves across the river and beyond the fences (scenery)
    const r = rnd(99);
    for (let i = 0; i < 70; i++) {
      const x = -60 + r() * 220,
        z = -38 - r() * 50;
      this.palm({ kind: 'palm', at: [x, ReedbankLook.height(x, z), z], rotY: r() * 6 }, frond, frondDead, 0.9 + r() * 0.5);
    }
    for (let i = 0; i < 30; i++) {
      const side = r() < 0.5;
      const x = side ? -8 - r() * 40 : 108 + r() * 40,
        z = 10 + r() * 80;
      this.palm({ kind: 'palm', at: [x, 0, z], rotY: r() * 6 }, frond, frondDead, 0.9 + r() * 0.4);
    }
    // reed beds along the bank: crossed cards, instanced
    const reedGeo = this.crossCards(2.2, 2.1);
    const reedPts: THREE.Matrix4[] = [];
    for (let x = -40; x < 140; x += 0.9) {
      if (x > 76 && x < 90) continue;
      const e = riverEdgeZ(Math.min(100, Math.max(0, x)));
      for (const off of [-0.35, -1.1]) {
        if (r() < 0.25) continue;
        const z = e + off + (r() - 0.5) * 0.6;
        const s = 0.7 + r() * 0.6;
        reedPts.push(new THREE.Matrix4().compose(new THREE.Vector3(x + (r() - 0.5) * 0.6, ReedbankLook.height(x, z) - 0.05, z), new THREE.Quaternion().setFromAxisAngle(UP, r() * Math.PI), new THREE.Vector3(s, s * (0.85 + r() * 0.4), s)));
      }
    }
    this.instanced(reedGeo, reedM, reedPts, true);
    // dry grass tufts at wall feet, fence lines and open ground (kept off the lanes and out of rooms)
    const grassGeo = this.crossCards(1.0, 0.5);
    const gPts: THREE.Matrix4[] = [];
    const inBuilding = (x: number, z: number) => VILLAGE.buildings.some((b) => x > b.x - 0.3 && x < b.x + b.width + 0.3 && z > b.z - 0.3 && z < b.z + b.depth + 0.3);
    const nearLane = (x: number, z: number) =>
      [VILLAGE.routes.market_lane, VILLAGE.routes.bank_path].some((l) =>
        l.some((p, i) => {
          if (i === 0) return false;
          const a = l[i - 1];
          const dx = p[0] - a[0],
            dz = p[1] - a[1];
          const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
          return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < 2.2;
        }),
      );
    for (let i = 0; i < 2600; i++) {
      let x = r() * 100,
        z = r() * 80;
      // bias toward wall feet
      if (r() < 0.45) {
        const b = VILLAGE.buildings[Math.floor(r() * VILLAGE.buildings.length)];
        const side = Math.floor(r() * 4);
        x = side < 2 ? b.x + r() * b.width : side === 2 ? b.x - 0.45 : b.x + b.width + 0.45;
        z = side >= 2 ? b.z + r() * b.depth : side === 0 ? b.z - 0.45 : b.z + b.depth + 0.45;
      }
      if (z < riverEdgeZ(Math.min(100, Math.max(0, x))) + 0.6 || inBuilding(x, z) || nearLane(x, z)) continue;
      if (Math.abs(x - 46.5) < 1.2 && z > 56.8 && z < 61) continue; // stair
      const s = 0.6 + r() * 0.8;
      gPts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(UP, r() * Math.PI), new THREE.Vector3(s, s, s)));
    }
    this.instanced(grassGeo, grassM, gPts, false);
  }
  private crossCards(w: number, h: number) {
    const a = new THREE.PlaneGeometry(w, h);
    a.translate(0, h / 2, 0);
    const b = a.clone();
    b.rotateY(Math.PI / 2);
    const g = new THREE.BufferGeometry();
    const pos = [...(a.attributes.position.array as Float32Array), ...(b.attributes.position.array as Float32Array)];
    const uv = [...(a.attributes.uv.array as Float32Array), ...(b.attributes.uv.array as Float32Array)];
    const nrm: number[] = [];
    for (let i = 0; i < pos.length / 3; i++) nrm.push(0, 1, 0); // up-facing normals: soft, even foliage shading
    const fwd = [...(a.index!.array as Uint16Array), ...Array.from(b.index!.array as Uint16Array, (v) => v + 4)];
    const back: number[] = [];
    for (let i = 0; i < fwd.length; i += 3) back.push(fwd[i], fwd[i + 2], fwd[i + 1]);
    const idx = [...fwd, ...back];
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setIndex(idx);
    return g;
  }
  private instanced(g: THREE.BufferGeometry, m: THREE.Material, mats: THREE.Matrix4[], shadow: boolean) {
    const sm = (m as THREE.MeshStandardMaterial).clone();
    sm.side = THREE.FrontSide; // both sides are real faces with up normals: no flipped, dark backs
    m = sm;
    const im = new THREE.InstancedMesh(g, m, mats.length);
    mats.forEach((mt, i) => im.setMatrixAt(i, mt));
    im.castShadow = shadow;
    im.receiveShadow = true;
    this.group.add(im);
  }

  /** Date palm: curved ringed trunk with real bark, leaf-base boots, ~22 arching fronds, dead skirt, date bunches. */
  private palm(d: Decor, frond: THREE.Material, dead: THREE.Material, scale = 1) {
    const r = rnd(Math.floor(d.at[0] * 91 + d.at[2] * 37) + 3);
    const H = (6 + r() * 3) * scale;
    const yaw = d.rotY ?? 0;
    const lean = (0.4 + r() * 1.1) * scale;
    const dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(dir.x * lean * 0.15, H * 0.35, dir.z * lean * 0.15),
      new THREE.Vector3(dir.x * lean * 0.55, H * 0.7, dir.z * lean * 0.55),
      new THREE.Vector3(dir.x * lean, H, dir.z * lean),
    ]);
    // trunk: rings with leaf-scar bumps
    const rings = 40,
      seg = 10;
    const pos: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    const frames = curve.computeFrenetFrames(rings, false);
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      const c = curve.getPointAt(t);
      const rad = (0.24 - 0.06 * t + 0.018 * Math.max(0, Math.sin(t * 90))) * scale * (i === 0 ? 1.25 : 1);
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        const n = frames.normals[i].clone().multiplyScalar(Math.cos(a)).add(frames.binormals[i].clone().multiplyScalar(Math.sin(a)));
        pos.push(c.x + n.x * rad, c.y + n.y * rad, c.z + n.z * rad);
        uv.push(j / seg, (t * H) / 1.1);
      }
    }
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < seg; j++) {
        const a = i * (seg + 1) + j,
          b = a + seg + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tg.setIndex(idx);
    tg.computeVertexNormals();
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(tg, this.mats.bark);
    trunk.castShadow = trunk.receiveShadow = true;
    g.add(trunk);
    const top = curve.getPointAt(1);
    const boot = new THREE.Mesh(new THREE.ConeGeometry(0.42 * scale, 0.9 * scale, 9, 1, true), this.mats.bark);
    boot.position.copy(top).add(new THREE.Vector3(0, -0.15, 0));
    boot.rotation.x = Math.PI;
    g.add(boot);
    // fronds: bent strips along a drooping arc, with a slight V fold
    const mk = (len: number, el: number, az: number, mat: THREE.Material, droop: number) => {
      const segs = 12;
      const w = len * 0.42;
      const p: number[] = [],
        u: number[] = [],
        ix: number[] = [];
      const fwd = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      const side = new THREE.Vector3(-Math.sin(az), 0, Math.cos(az));
      for (let i = 0; i <= segs; i++) {
        const s = i / segs;
        const c = fwd.clone().multiplyScalar(s * len).add(new THREE.Vector3(0, -droop * s * s * len, 0));
        for (const k of [-1, 0, 1]) {
          const fold = k === 0 ? 0.0 : 0.09 * len * (1 - s * 0.5);
          p.push(c.x + side.x * k * w * 0.5, c.y + (k === 0 ? 0 : -fold * 0.3) + 0.0, c.z + side.z * k * w * 0.5);
          u.push(s, (k + 1) / 2);
        }
      }
      for (let i = 0; i < segs; i++)
        for (let k = 0; k < 2; k++) {
          const a = i * 3 + k,
            b = a + 3;
          ix.push(a, b, a + 1, a + 1, b, b + 1);
        }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      fg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      fg.setIndex(ix);
      fg.computeVertexNormals();
      const fm = new THREE.Mesh(fg, mat);
      fm.position.copy(top);
      fm.castShadow = true;
      g.add(fm);
    };
    const n = 20 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      const az = i * 2.39996 + r() * 0.3;
      const tier = i / n;
      const el = THREE.MathUtils.degToRad(55 - tier * 75 + (r() - 0.5) * 12);
      mk((2.6 + r() * 1.0) * scale, el, az, frond, 0.25 + tier * 0.35);
    }
    for (let i = 0; i < 6; i++) mk((2.2 + r() * 0.6) * scale, THREE.MathUtils.degToRad(-60 - r() * 20), r() * 6.28, dead, 0.1);
    // date bunches
    const dates = new THREE.MeshStandardMaterial({ color: 0xb8692c, roughness: 0.55 });
    for (let k = 0; k < 3; k++) {
      const a = r() * 6.28;
      for (let j = 0; j < 14; j++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.05 * scale, 6, 5), dates);
        s.position.copy(top).add(new THREE.Vector3(Math.cos(a) * 0.4 + (r() - 0.5) * 0.25, -0.45 - r() * 0.5, Math.sin(a) * 0.4 + (r() - 0.5) * 0.25));
        g.add(s);
      }
    }
    g.position.set(...d.at);
    this.group.add(g);
  }

  /** The recognisable forked tree: one trunk splitting into two limbs, canopy of leaf-and-blossom cards. */
  private forkedTree(d: Decor, leaf: THREE.Material) {
    const g = new THREE.Group();
    const r = rnd(77);
    const limb = (pts: THREE.Vector3[], r0: number, r1: number) => {
      const c = new THREE.CatmullRomCurve3(pts);
      const geo = new THREE.TubeGeometry(c, 16, 1, 9, false);
      // taper
      const p = geo.attributes.position;
      const center = (i: number) => c.getPointAt(Math.floor(i / 10) / 16);
      for (let i = 0; i < p.count; i++) {
        const t = Math.floor(i / 10) / 16;
        const cp = center(i);
        const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).sub(cp).multiplyScalar(THREE.MathUtils.lerp(r0, r1, t));
        p.setXYZ(i, cp.x + v.x, cp.y + v.y, cp.z + v.z);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.mats.wood);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return c;
    };
    limb([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.1, 1.2, 0), new THREE.Vector3(0, 2.6, 0.1)], 0.42, 0.32);
    const ends: THREE.Vector3[] = [];
    for (const s of [-1, 1]) {
      const c = limb([new THREE.Vector3(0, 2.5, 0), new THREE.Vector3(s * 0.8, 3.6, 0.2 * s), new THREE.Vector3(s * 1.9, 4.8, -0.3 * s), new THREE.Vector3(s * 2.6, 5.6, 0)], 0.27, 0.1);
      ends.push(c.getPointAt(1), c.getPointAt(0.7));
      // a few side branches
      for (let k = 0; k < 3; k++) {
        const b = c.getPointAt(0.45 + k * 0.17);
        limb([b, b.clone().add(new THREE.Vector3(s * (0.6 + r()), 0.9 + r() * 0.6, (r() - 0.5) * 1.8))], 0.09, 0.04);
      }
    }
    const cardGeo = new THREE.PlaneGeometry(1.6, 1.6);
    const mats: THREE.Matrix4[] = [];
    for (const e of ends)
      for (let i = 0; i < 70; i++) {
        const p = e.clone().add(new THREE.Vector3((r() - 0.5) * 3.4, (r() - 0.3) * 1.8, (r() - 0.5) * 3.4));
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + (r() - 0.5) * 1.4, r() * 6.28, (r() - 0.5) * 1.0));
        const s = 0.8 + r() * 0.8;
        mats.push(new THREE.Matrix4().compose(p, q, new THREE.Vector3(s, s, s)));
      }
    const im = new THREE.InstancedMesh(cardGeo, leaf, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = true;
    g.add(im);
    g.position.set(...d.at);
    this.group.add(g);
  }

  // ── props from Poly Haven ────────────────────────────────────────────
  private buildProps() {
    const gl = new GLTFLoader();
    const place = (url: string, spots: [number, number, number, number?][], scale = 1) =>
      gl.load(url, (gltf) => {
        for (const [x, y, z, ry] of spots) {
          const o = gltf.scene.clone();
          o.position.set(x, y, z);
          o.rotation.y = ry ?? 0;
          o.scale.setScalar(scale);
          o.traverse((c) => {
            const m = c as THREE.Mesh;
            if (m.isMesh) m.castShadow = m.receiveShadow = true;
          });
          this.group.add(o);
        }
      });
    const B = Object.fromEntries(VILLAGE.buildings.map((b) => [b.id, b]));
    // pots and planters by doorways and walls
    place(planter, [
      [B.shop.door_x - 1.2, 0, B.shop.z + B.shop.depth + 0.5],
      [B.workshop.door_x + 1.3, 0, B.workshop.z + B.workshop.depth + 0.5],
      [B.inn.door_x - 1.4, 0, B.inn.z + B.inn.depth + 0.5],
      [B.inn.door_x + 1.4, 0, B.inn.z + B.inn.depth + 0.5],
      [B.house.door_x + 1.3, 0, B.house.z + B.house.depth + 0.5],
    ]);
    place(vase1, [
      [B.workshop.x + 1.0, 0, B.workshop.z + 1.0],
      [B.house.x + 1.0, 0, B.house.z + 5.0],
      [B.stable.x + 1.0, 0, B.stable.z + B.stable.depth - 1.0],
    ], 1.4);
    place(vase3, [
      [B.shop.door_x + 1.6, 0, B.shop.z + B.shop.depth + 0.45],
      [B.inn.x + 3.0, 0, B.inn.z + 1.0],
    ], 1.3);
    place(tableUrl, [[B.inn.x + 5.0, 0, B.inn.z + 7.0, 0.3]]);
    place(stoolUrl, [
      [B.inn.x + 3.8, 0, B.inn.z + 7.2, 1.2],
      [B.inn.x + 6.2, 0, B.inn.z + 6.6, -0.6],
      [B.workshop.x + 6.0, 0, B.workshop.z + 6.6, 0.5],
      [B.shop.x + 4.0, 0, B.shop.z + B.shop.depth - 1.6, 0.2],
    ]);
  }
}
