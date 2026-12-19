// Wilderness dressing (2026-12-19 art pass): the open land beyond the gate was bare. Scatters, all instanced:
//   • weathered boulders and scree (noise-shaped rocks, more on slopes and the ridge, half sunk into the ground)
//   • desert shrubs (saltbush / camel-thorn shapes: crossed leaf cards, dusty olive) and dry grass clumps
// Visual only: everything stays small enough to walk through or step over (≤ ~0.9 m), clear of the roads,
// the wells, Thamila, the village and the rock band. Deterministic (same world every load).
import * as THREE from 'three';

type H = (x: number, z: number) => number;
export interface DressingOpts {
  height: H;
  roads: number[][][]; // polylines [x, z]
  avoid: { x: number; z: number; r: number }[];
  boxes: { x0: number; x1: number; z0: number; z1: number }[];
  rockMat: THREE.Material;
  leafUrl: string;
  grassUrl: string;
  loader: THREE.TextureLoader;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function vnoise(x: number, z: number) {
  return Math.sin(x * 0.071 + Math.sin(z * 0.053) * 2.1) * Math.sin(z * 0.067 + Math.sin(x * 0.031) * 1.7) * 0.5 + 0.5;
}
function distToPolyline(x: number, z: number, pl: number[][]) {
  let best = Infinity;
  for (let i = 0; i < pl.length - 1; i++) {
    const [ax, az] = pl[i],
      [bx, bz] = pl[i + 1];
    const dx = bx - ax,
      dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

function rockGeometry(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const r = rng(seed);
  const k = [r() * 10, r() * 10, r() * 10];
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = 1 + 0.22 * Math.sin(v.x * 2.3 + k[0]) * Math.sin(v.y * 2.9 + k[1]) + 0.12 * Math.sin(v.z * 5.1 + k[2]) + 0.06 * Math.sin((v.x + v.z) * 9.0);
    v.multiplyScalar(d);
    v.y *= 0.62; // squat
    if (v.y < -0.25) v.y = -0.25 - (v.y + 0.25) * 0.2; // flat-ish base
    // a few planar facets: weathered fracture faces
    if (v.x > 0.55) v.x = 0.55 + (v.x - 0.55) * 0.25;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function cardGeometry(w: number, h: number, n: number) {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2 - 0.02, 0);
    g.rotateY((i / n) * Math.PI);
    // up-facing normals: cards light like the ground they stand on, not like a wall
    const nn = g.attributes.normal;
    for (let k = 0; k < nn.count; k++) nn.setXYZ(k, 0, 1, 0);
    parts.push(g);
  }
  const out = new THREE.BufferGeometry();
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  let off = 0;
  for (const g of parts) {
    pos.push(...(g.attributes.position.array as Float32Array));
    nor.push(...(g.attributes.normal.array as Float32Array));
    uv.push(...(g.attributes.uv.array as Float32Array));
    for (const i of g.index!.array as Uint16Array) idx.push(i + off);
    off += g.attributes.position.count;
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

export class WildDressing {
  readonly group = new THREE.Group();
  constructor(o: DressingOpts, area = { x0: 104, x1: 596, z0: -30, z1: 142 }) {
    const r = rng(1919);
    const free = (x: number, z: number, pad: number) => {
      for (const pl of o.roads) if (distToPolyline(x, z, pl) < pad + 2.2) return false;
      for (const a of o.avoid) if (Math.hypot(x - a.x, z - a.z) < a.r + pad) return false;
      for (const b of o.boxes) if (x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) return false;
      return true;
    };
    const slopeAt = (x: number, z: number) => {
      const e = 0.8;
      const dx = o.height(x + e, z) - o.height(x - e, z),
        dz = o.height(x, z + e) - o.height(x, z - e);
      return Math.hypot(dx, dz) / (2 * e);
    };
    const M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      S = new THREE.Vector3(),
      P = new THREE.Vector3(),
      U = new THREE.Vector3(0, 1, 0);

    // ── rocks: 4 shapes, instanced ─────────────────────────────
    const shapes = [0, 1, 2, 3].map((i) => rockGeometry(31 + i * 17));
    const rockLists: THREE.Matrix4[][] = shapes.map(() => []);
    const rockMat = (o.rockMat as THREE.MeshStandardMaterial).clone();
    rockMat.color.set(0xcdb595);
    for (let i = 0; i < 5200; i++) {
      const x = area.x0 + r() * (area.x1 - area.x0),
        z = area.z0 + r() * (area.z1 - area.z0);
      const sl = slopeAt(x, z);
      const want = 0.08 + Math.min(1, sl * 2.2) * 0.75 + (vnoise(x * 1.3, z * 1.3) > 0.72 ? 0.35 : 0);
      if (r() > want) continue;
      const big = r() < 0.12 + sl * 0.3;
      const s = big ? 0.5 + r() * 0.45 : 0.12 + r() * 0.28;
      if (!free(x, z, s + 0.6)) continue;
      const y = o.height(x, z) - s * 0.28;
      P.set(x, y, z);
      Q.setFromEuler(new THREE.Euler((r() - 0.5) * 0.4, r() * Math.PI * 2, (r() - 0.5) * 0.4));
      S.set(s * (0.8 + r() * 0.5), s * (0.7 + r() * 0.5), s * (0.8 + r() * 0.5));
      rockLists[Math.floor(r() * shapes.length)].push(new THREE.Matrix4().compose(P, Q, S));
    }
    shapes.forEach((g, k) => {
      const list = rockLists[k];
      const im = new THREE.InstancedMesh(g, rockMat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = im.receiveShadow = true;
      im.name = 'wild_rocks';
      this.group.add(im);
    });

    // ── shrubs and dry grass ───────────────────────────────────
    const mk = (url: string, tint: number) => {
      const t = o.loader.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, color: tint, roughness: 1, envMapIntensity: 0.4 });
    };
    const shrubMat = mk(o.leafUrl, 0xc2bd8e); // dusty saltbush green
    const grassMat = mk(o.grassUrl, 0xb3a07a);
    const shrubGeo = cardGeometry(1.1, 0.75, 3);
    const grassGeo = cardGeometry(0.8, 0.45, 2);
    const shrubs: THREE.Matrix4[] = [],
      grass: THREE.Matrix4[] = [];
    for (let i = 0; i < 9000; i++) {
      const x = area.x0 + r() * (area.x1 - area.x0),
        z = area.z0 + r() * (area.z1 - area.z0);
      const sl = slopeAt(x, z);
      if (sl > 0.45) continue;
      const patch = vnoise(x, z);
      const isShrub = r() < 0.35;
      // shrubs gather in the hollows and along the wadi; grass in loose patches
      const want = isShrub ? 0.06 + 0.4 * Math.max(0, patch - 0.55) : 0.05 + 0.6 * Math.max(0, patch - 0.45);
      if (r() > want) continue;
      if (!free(x, z, isShrub ? 1.0 : 0.4)) continue;
      const s = isShrub ? 0.6 + r() * 0.8 : 0.6 + r() * 0.7;
      P.set(x, o.height(x, z) - 0.03, z);
      Q.setFromAxisAngle(U, r() * Math.PI * 2);
      S.set(s, s * (0.8 + r() * 0.4), s);
      (isShrub ? shrubs : grass).push(new THREE.Matrix4().compose(P, Q, S));
    }
    for (const [list, geo, mat, name] of [
      [shrubs, shrubGeo, shrubMat, 'wild_shrubs'],
      [grass, grassGeo, grassMat, 'wild_grass'],
    ] as [THREE.Matrix4[], THREE.BufferGeometry, THREE.Material, string][]) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = name === 'wild_shrubs';
      im.receiveShadow = true;
      im.name = name;
      this.group.add(im);
    }
    void M;
  }
}
