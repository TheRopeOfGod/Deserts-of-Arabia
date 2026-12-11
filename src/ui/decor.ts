// Visual set dressing for Reedbank (no collision; collision stand-ins live in the fixture list).
// Everything is procedural except the two delivered props (Ferry_Water_Jar.glb, Serving_Bowl.glb).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import jarUrl from '../../production/04_Environment/Ferry_Water_Jar.glb?url';
import bowlUrl from '../../production/04_Environment/Serving_Bowl.glb?url';
import weaveUrl from '../../production/06_Textures/Mantle_Weave.png?url';
import type { Decor } from '../simulation/reedbank';

const rnd = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};
const mat = (color: number, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });

export function buildDecor(scene: THREE.Scene, items: Decor[], matMat?: THREE.Material) {
  const trunk = mat(0x6e5a44),
    frond = mat(0x56703f, 0.8),
    reedM = mat(0xb9a76a),
    reedTop = mat(0xe6dcc4),
    clay = mat(0xa8673f, 0.85),
    timber = mat(0x7a5a3c),
    leaf = mat(0x6d7f4c, 0.85),
    blossom = mat(0xb48aa0, 0.9);
  const weave = new THREE.TextureLoader().load(weaveUrl);
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.colorSpace = THREE.SRGBColorSpace;
  const glb = new Map<string, Promise<THREE.Object3D>>();
  const load = (url: string) => {
    if (!glb.has(url)) glb.set(url, new GLTFLoader().loadAsync(url).then((g) => g.scene));
    return glb.get(url)!;
  };
  const add = (o: THREE.Object3D, d: Decor) => {
    o.position.set(...d.at);
    o.rotation.y = d.rotY ?? 0;
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });
    scene.add(o);
  };

  for (const d of items) {
    const r = rnd(Math.floor(d.at[0] * 131 + d.at[2] * 17));
    const g = new THREE.Group();
    switch (d.kind) {
      case 'palm': {
        const h = 4.6 + r() * 1.4,
          lean = (r() - 0.5) * 0.25;
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, h, 8), trunk);
        t.position.y = h / 2;
        t.rotation.z = lean;
        g.add(t);
        const top = new THREE.Vector3(-Math.sin(lean) * h, h, 0);
        for (let i = 0; i < 9; i++) {
          const f = new THREE.Mesh(new THREE.ConeGeometry(0.28, 2.4, 4, 1, true), frond);
          f.scale.set(1, 1, 0.15);
          f.position.copy(top);
          f.rotation.set(Math.PI / 2 + 0.55 + r() * 0.35, 0, 0);
          const piv = new THREE.Group();
          piv.position.copy(top);
          f.position.set(0, 0, 1.1);
          piv.add(f);
          piv.rotation.y = (i / 9) * Math.PI * 2 + r() * 0.3;
          g.add(piv);
        }
        break;
      }
      case 'tree': {
        // the recognisable forked tree: one trunk splitting into two leaning limbs, broad canopy
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 2.8, 9), trunk);
        t.position.y = 1.4;
        g.add(t);
        for (const s of [-1, 1]) {
          const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.27, 3.4, 8), trunk);
          limb.position.set(s * 0.75, 4.1, 0);
          limb.rotation.z = -s * 0.5;
          g.add(limb);
          for (let k = 0; k < 5; k++) {
            const c = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1 + r() * 0.6, 1), r() > 0.65 ? blossom : leaf);
            c.position.set(s * (1.4 + r() * 1.4), 5.4 + r() * 1.0, (r() - 0.5) * 2.2);
            g.add(c);
          }
        }
        break;
      }
      case 'reeds': {
        for (let i = 0; i < 14; i++) {
          const h = 1.1 + r() * 0.9;
          const s = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, h, 4), reedM);
          const x = (r() - 0.5) * 2.2,
            z = (r() - 0.5) * 0.9;
          s.position.set(x, h / 2, z);
          s.rotation.set((r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2);
          g.add(s);
          if (r() > 0.4) {
            const p = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.32, 5), reedTop);
            p.position.set(x, h + 0.1, z);
            g.add(p);
          }
        }
        break;
      }
      case 'jar':
        void load(jarUrl).then((o) => add(o.clone(), d));
        continue;
      case 'bowl':
        void load(bowlUrl).then((o) => add(o.clone(), d));
        continue;
      case 'awning': {
        const [w, , dep] = d.size ?? [3, 0.04, 2];
        const cloth = new THREE.Mesh(new THREE.PlaneGeometry(w, dep, 8, 4), new THREE.MeshStandardMaterial({ color: d.color ?? 0x8a2f2a, roughness: 0.95, side: THREE.DoubleSide }));
        const pos = cloth.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, -0.12 * Math.sin(((pos.getX(i) / w) + 0.5) * Math.PI)); // sag
        cloth.geometry.computeVertexNormals();
        cloth.rotation.x = -Math.PI / 2 + 0.22; // slopes down toward the street
        g.add(cloth);
        for (const s of [-1, 1]) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, d.at[1], 6), timber);
          pole.position.set((s * w) / 2, -d.at[1] / 2 + 0.05, dep / 2 - 0.1);
          g.add(pole);
        }
        break;
      }
      case 'mat': {
        const [w, h, dep] = d.size ?? [1.6, 0.02, 2.4];
        const tex = weave.clone();
        tex.repeat.set(w / 0.2, dep / 0.2);
        tex.needsUpdate = true;
        g.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, dep), matMat ?? new THREE.MeshStandardMaterial({ color: 0xd9c690, map: tex, roughness: 0.95 })));
        break;
      }
      case 'bundle': {
        for (let i = 0; i < 18; i++) {
          const h = 1.5 + r() * 0.3;
          const s = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, h, 4), reedM);
          s.position.set((r() - 0.5) * 0.25, h / 2, (r() - 0.5) * 0.25);
          s.rotation.set((r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.12);
          g.add(s);
        }
        const tie = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.02, 4, 10), timber);
        tie.rotation.x = Math.PI / 2;
        tie.position.y = 0.8;
        g.add(tie);
        break;
      }
      case 'pot': {
        const pts = [0, 0.1, 0.17, 0.2, 0.18, 0.12, 0.1, 0.12].map((rad, i) => new THREE.Vector2(rad, i * 0.06));
        g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 14), clay));
        break;
      }
      case 'raft': {
        for (let i = 0; i < 7; i++) {
          const log = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.2, 7), timber);
          log.rotation.z = Math.PI / 2;
          log.position.set(0, 0.06, -0.75 + i * 0.25);
          g.add(log);
        }
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 4.5, 5), timber);
        pole.position.set(1.6, 1.2, 0.3);
        pole.rotation.z = 0.6;
        g.add(pole);
        for (const [bx, bz] of [[-1, 0.2], [-0.4, -0.3], [0.3, 0.3]]) {
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.35, 10), new THREE.MeshStandardMaterial({ color: 0xa48b5a, map: weave, roughness: 0.95 }));
          b.position.set(bx, 0.3, bz);
          g.add(b);
        }
        break;
      }
    }
    add(g, d);
  }
}
