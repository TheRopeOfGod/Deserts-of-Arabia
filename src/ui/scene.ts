import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import plasterUrl from '../../production/06_Textures/Chalk_Plaster.png?url';
import { CAPSULE } from '../config/movement';
import { fixtures, labels, ladders, ledges, rockChains, doors as doorDefs, boats as boatDefs, STRIP, type Fixture } from '../simulation/course';
import { buildMashoof, buildQuffa, type BoatMats } from './boats';
import { MAP, decor } from '../simulation/reedbank';
import { buildDecor } from './decor';
import { ReedbankLook, SUN_DIR } from './reedbankLook';
import type { YardWorld } from '../simulation/world';

const ROUGH = 0.9; // Material_Notes: plaster roughness 0.9, metalness 0

/** Scale BoxGeometry UVs so the texture repeats once per metre on every face. */
function metricBoxUV(g: THREE.BoxGeometry, sx: number, sy: number, sz: number) {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: [number, number][] = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ];
  for (let face = 0; face < 6; face++)
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[face][0], uv.getY(i) * dims[face][1]);
    }
  uv.needsUpdate = true;
}
function planarUV(g: THREE.BufferGeometry) {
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
}

function gridTexture(): THREE.CanvasTexture {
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
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function textSprite(text: string, sub?: string, color = '#f3ead6', bg = 'rgba(41,37,31,0.82)'): THREE.Sprite {
  const c = document.createElement('canvas');
  const w = 640,
    h = sub ? 150 : 96;
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(4, 4, w - 8, h - 8, 14);
  g.fill();
  g.fillStyle = color;
  g.font = '600 44px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(text, w / 2, 60);
  if (sub) {
    g.font = '34px system-ui, sans-serif';
    g.fillStyle = '#d9c9a6';
    g.fillText(sub, w / 2, 116);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true }));
  const k = 0.0042;
  s.scale.set(w * k, h * k, 1);
  return s;
}

export class YardScene {
  scene = new THREE.Scene();
  doorMeshes: THREE.Mesh[] = [];
  debug = new THREE.Group();
  debugLines: THREE.LineSegments;
  capsuleStand: THREE.Mesh;
  capsuleCrouch: THREE.Mesh;
  player = new THREE.Group();
  queryGroup = new THREE.Group();
  camCastLine: THREE.Line;
  probeLine: THREE.Line;
  ledgeMarkers: THREE.Mesh[] = [];
  sun: THREE.DirectionalLight;
  /** sun position relative to the player (the shadow camera follows the player) */
  sunOffset = new THREE.Vector3(-12, 22, 9);
  look?: ReedbankLook;
  labelSprites: THREE.Sprite[] = [];
  /** one mesh per moored boat, same order as course.boats */
  boatMeshes: THREE.Group[] = [];
  boatMats: BoatMats = {};

  attach(renderer: THREE.WebGLRenderer) {
    this.look?.attach(renderer);
  }
  update(dt: number) {
    this.look?.update(dt);
  }

  constructor(private yard: YardWorld) {
    const s = this.scene;
    s.background = new THREE.Color(0xc9d3d6);
    s.fog = new THREE.Fog(0xc9d3d6, 40, 110);
    s.add(new THREE.HemisphereLight(0xe8eef0, 0x8a7a5c, 1.4));
    this.sun = new THREE.DirectionalLight(0xfff4e2, 2.2);
    this.sun.position.set(-12, 22, 9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -16;
    sc.right = sc.top = 16;
    sc.near = 1;
    sc.far = 70;
    this.sun.shadow.bias = -0.0004;
    s.add(this.sun, this.sun.target);

    const plaster = new THREE.TextureLoader().load(plasterUrl);
    plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping;
    plaster.colorSpace = THREE.SRGBColorSpace;
    plaster.anisotropy = 8;
    const grid = gridTexture();
    const mats = new Map<number, THREE.MeshStandardMaterial>();
    const matFor = (color: number, map: THREE.Texture = plaster) => {
      const key = color + (map === (grid as THREE.Texture) ? 0.5 : 0);
      if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, map, roughness: ROUGH, metalness: 0 }));
      return mats.get(key)!;
    };

    if (MAP === 'reedbank') {
      this.look = new ReedbankLook(s);
      this.sunOffset = SUN_DIR.clone().multiplyScalar(45);
      this.sun.color.set(0xfff0d6);
      this.sun.intensity = 3.2;
      this.sun.shadow.mapSize.set(4096, 4096);
      sc.left = sc.bottom = -28;
      sc.right = sc.top = 28;
      sc.far = 120;
      this.sun.shadow.bias = -0.0002;
      this.sun.shadow.normalBias = 0.03;
      s.children.filter((c) => (c as THREE.HemisphereLight).isHemisphereLight).forEach((h) => ((h as THREE.HemisphereLight).intensity = 0.25));
    }
    for (const f of MAP === 'reedbank' ? [] : (fixtures as Fixture[])) {
      if (f.kind === 'box') {
        if (f.tag === 'boundary') continue; // invisible world edge
        const [hx, hy, hz] = f.half;
        const g = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
        metricBoxUV(g, hx * 2, hy * 2, hz * 2);
        const m = new THREE.Mesh(g, f.tag === 'ground' && MAP !== 'reedbank' ? matFor(0xffffff, grid) : matFor(f.color ?? 0xd8cdb8));
        m.position.set(...f.center);
        m.rotation.y = f.rotY ?? 0;
        m.castShadow = f.tag !== 'ground';
        m.receiveShadow = true;
        m.name = f.id;
        s.add(m);
      } else if (f.kind === 'hull') {
        const g = new ConvexGeometry(f.points.map((p) => new THREE.Vector3(...p)));
        planarUV(g);
        const m = new THREE.Mesh(g, matFor(f.color ?? 0xb9ab92));
        m.castShadow = m.receiveShadow = true;
        m.name = f.id;
        s.add(m);
      } else if (f.kind === 'water') {
        const g = new THREE.BoxGeometry(f.half[0] * 2, f.half[1] * 2, f.half[2] * 2);
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x4f7f8c, transparent: true, opacity: 0.45, roughness: 0.2, depthWrite: false }));
        m.position.set(...f.center);
        m.name = f.id;
        s.add(m);
      }
    }

    // Door leaves (render mirrors the kinematic body each frame)
    for (const d of doorDefs) {
      const g = new THREE.BoxGeometry(d.thickness, d.height, d.width);
      g.translate(0, d.height / 2, d.width / 2);
      const m = new THREE.Mesh(g, this.look ? this.look.mats.plank : new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.85 }));
      if (this.look) {
        // planks run vertically on the leaf
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * d.width, uv.getY(i) * d.height);
      }
      m.castShadow = m.receiveShadow = true;
      this.doorMeshes.push(m);
      s.add(m);
    }

    // Ladder rungs (visual only; collision is the ladder box)
    for (const l of ladders) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.85 });
      const axis = new THREE.Vector3(-l.faceNormal[2], 0, l.faceNormal[0]).normalize(); // rungs run along the wall
      for (let y = l.rungSpacing; y < l.top[1]; y += l.rungSpacing) {
        const r = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5), mat);
        r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
        r.position.set(l.bottom[0] - l.faceNormal[0] * 0.03, y, l.bottom[2] - l.faceNormal[2] * 0.03);
        s.add(r);
      }
    }

    if (MAP === 'reedbank') {
      buildDecor(s, decor.filter((d) => d.kind !== 'palm' && d.kind !== 'tree' && d.kind !== 'reeds'), this.look?.mats.thatch);
      this.boatMats = { reed: this.look?.mats.thatch, wood: this.look?.mats.wood };
      s.fog = new THREE.Fog(0xcdd4d2, 90, 320);
    }
    for (const b of boatDefs) {
      const m = b.kind === 'quffa' ? buildQuffa(this.boatMats) : buildMashoof(this.boatMats);
      m.name = b.id;
      m.position.set(b.pos[0], -0.3, b.pos[1]);
      m.rotation.y = b.yaw;
      s.add(m);
      this.boatMeshes.push(m);
    }
    // Strip markers
    for (const [x, txt] of MAP === 'reedbank' ? [] : [
      [STRIP.start[0], '0 m'],
      [STRIP.end[0], '10 m'],
    ] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 2.0), new THREE.MeshBasicMaterial({ color: 0x762e2e }));
      m.position.set(x, 0.006, 0);
      s.add(m);
      const sp = textSprite(txt);
      sp.position.set(x, 0.5, 1.3);
      sp.scale.multiplyScalar(0.5);
      s.add(sp);
    }

    for (const l of labels) {
      const sp = textSprite(l.text, l.sub);
      sp.position.set(...l.at);
      this.labelSprites.push(sp);
      s.add(sp);
    }

    // Diagnostic capsule — test-only stand-in, NOT the hero.
    const capMat = new THREE.MeshStandardMaterial({ color: 0x7d93a6, roughness: 0.6, transparent: true, opacity: 0.9 });
    this.capsuleStand = new THREE.Mesh(new THREE.CapsuleGeometry(CAPSULE.radius, CAPSULE.halfSegment * 2, 8, 16), capMat);
    this.capsuleStand.position.y = CAPSULE.centerAboveSole;
    this.capsuleCrouch = new THREE.Mesh(new THREE.CapsuleGeometry(CAPSULE.radius, CAPSULE.crouchHalfSegment * 2, 8, 16), capMat);
    this.capsuleCrouch.position.y = CAPSULE.crouchCenterAboveSole;
    this.capsuleStand.castShadow = this.capsuleCrouch.castShadow = true;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 12), new THREE.MeshStandardMaterial({ color: 0x762e2e }));
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.25, CAPSULE.radius + 0.08);
    nose.name = 'nose';
    const band = new THREE.Mesh(new THREE.TorusGeometry(CAPSULE.radius + 0.004, 0.012, 6, 32), new THREE.MeshBasicMaterial({ color: 0x29251f }));
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.02;
    const tag = textSprite('DIAGNOSTIC CAPSULE', 'not the hero · A1 gate open', '#ffd9a0');
    tag.scale.multiplyScalar(0.27);
    tag.position.y = 2.05;
    tag.name = 'tag';
    this.player.add(this.capsuleStand, this.capsuleCrouch, nose, band, tag);
    s.add(this.player);

    // Debug overlay
    this.debugLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.85 }));
    this.debugLines.renderOrder = 999;
    this.debugLines.frustumCulled = false;
    this.debug.add(this.debugLines);
    const mkLine = (color: number) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color, depthTest: false }));
      l.renderOrder = 1000;
      l.frustumCulled = false;
      return l;
    };
    this.camCastLine = mkLine(0xff3fa4);
    this.probeLine = mkLine(0x00e0ff);
    this.debug.add(this.camCastLine, this.probeLine);
    // authored anchors
    const anchorMat = new THREE.LineBasicMaterial({ color: 0xffe14d, depthTest: false });
    for (const a of ledges) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a.a), new THREE.Vector3(...a.b)]), anchorMat);
      l.renderOrder = 1000;
      this.debug.add(l);
    }
    for (const l of ladders) {
      const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...l.bottom), new THREE.Vector3(...l.top)]), anchorMat);
      ln.renderOrder = 1000;
      this.debug.add(ln);
    }
    for (const c of rockChains)
      for (const h of c.holds) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.05), new THREE.MeshBasicMaterial({ color: 0xffe14d, depthTest: false }));
        m.position.set(...h);
        m.renderOrder = 1000;
        this.debug.add(m);
      }
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(i === 2 ? 0.07 : 0.05), new THREE.MeshBasicMaterial({ color: i === 2 ? 0x3cff6e : 0x3cff6e, depthTest: false }));
      m.renderOrder = 1001;
      m.visible = false;
      this.ledgeMarkers.push(m);
      this.debug.add(m);
    }
    s.add(this.debug);
  }

  updateDebugLines() {
    const { vertices, colors } = this.yard.world.debugRender();
    const g = this.debugLines.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    g.attributes.position.needsUpdate = true;
  }
}
