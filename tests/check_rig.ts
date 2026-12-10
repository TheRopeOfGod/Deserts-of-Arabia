// A1 intake check for the courier rig. Verifies the machine-checkable parts of
// production/02_Characters/Model_Brief.md and the clip contract in
// production/08_Animation/Controller_and_Climbing.md. It never edits the file.
// Usage: npm run check:rig -- path/to/sami.glb   (exit 1 on any FAIL)
import { NodeIO, type Node as GNode } from '@gltf-transform/core';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const REQUIRED_BONES = ['root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r', 'toe_l', 'toe_r'];
export const REQUIRED_SOCKETS = ['hand_R', 'hip_L', 'flask_R', 'saddle_seat'];
export const PHASE1_CLIPS = ['idle', 'walk_f', 'walk_b', 'walk_l', 'walk_r', 'jog_f', 'sprint_f', 'pivot_l', 'pivot_r', 'jump_takeoff', 'rise', 'fall', 'land_soft', 'land_hard', 'crouch_idle', 'crouch_walk', 'ladder_up', 'ladder_down', 'ledge_reach', 'hang', 'mantle_low', 'mantle_high', 'vault', 'drop'];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const file = process.argv[2];
if (!file) {
  console.log('usage: npm run check:rig -- <file.glb>');
  process.exit(2);
}
const rows: [string, 'PASS' | 'FAIL' | 'INFO', string][] = [];
const rec = (n: string, ok: boolean | null, o: string) => rows.push([n, ok === null ? 'INFO' : ok ? 'PASS' : 'FAIL', o]);

const bytes = readFileSync(file);
rec('sha256 (record in review)', null, createHash('sha256').update(bytes).digest('hex'));
const doc = await new NodeIO().readBinary(new Uint8Array(bytes));
const root = doc.getRoot();

const skins = root.listSkins();
rec('skinned mesh present', skins.length > 0, `${skins.length} skin(s)`);
const joints = skins.flatMap((s) => s.listJoints().map((j) => j.getName()));
const jn = new Set(joints.map(norm));
// Role → accepted names (project convention, left/right spelling, MakeHuman default skeleton).
const MH: Record<string, string[]> = {
  root: ['root'], pelvis: ['root', 'hips'], spine: ['spine05', 'spine04', 'spine03'], chest: ['spine02', 'spine01'], neck: ['neck01'], head: ['head'],
  clavicle: ['clavicle'], upperarm: ['upperarm01'], lowerarm: ['lowerarm01'], hand: ['wrist'], thigh: ['upperleg01'], shin: ['lowerleg01'], foot: ['foot'], toe: ['toe1-1'],
};
const roleFound = (b: string) => {
  const m = b.match(/^(.*?)(?:_([lr]))?$/)!;
  const role = m[1], side = m[2];
  const cands = [b, side ? `${role}_${side === 'l' ? 'left' : 'right'}` : b];
  for (const mh of MH[role] ?? []) cands.push(side ? `${mh}.${side.toUpperCase()}` : mh);
  const hit = cands.find((c) => jn.has(norm(c)));
  return hit ?? null;
};
const roleMap = REQUIRED_BONES.map((b) => [b, roleFound(b)] as const);
const missingBones = roleMap.filter(([, h]) => !h).map(([b]) => b);
rec('rig hierarchy bones (by role)', missingBones.length === 0, missingBones.length ? `missing ${missingBones.join(', ')}` : `${joints.length} joints; ` + roleMap.map(([b, h]) => `${b}=${h}`).join(' '));

const allNodes = root.listNodes();
const nn = new Set(allNodes.map((n) => norm(n.getName())));
const missingSockets = REQUIRED_SOCKETS.filter((s) => !nn.has(norm(s)) && !nn.has(norm(s.replace(/_([LR])$/, '.$1'))));
rec('socket markers hand_R, hip_L, flask_R, saddle-seat', missingSockets.length === 0, missingSockets.length ? `missing ${missingSockets.join(', ')}` : 'all present');

const negScale = allNodes.filter((n) => n.getScale().some((v) => v < 0));
rec('no negative scale (mirroring)', negScale.length === 0, negScale.map((n) => n.getName()).join(', ') || 'none');
const nonUniform = allNodes.filter((n) => {
  const s = n.getScale();
  return Math.abs(s[0] - s[1]) > 1e-4 || Math.abs(s[1] - s[2]) > 1e-4;
});
rec('positive uniform scale', nonUniform.length === 0, nonUniform.map((n) => n.getName()).join(', ') || 'uniform');

// Height from skinned mesh POSITION bounds (bind pose), with node world transforms applied to Y only approx.
let minY = Infinity,
  maxY = -Infinity,
  minX = Infinity,
  maxX = -Infinity,
  minZ = Infinity,
  maxZ = -Infinity,
  tris = 0;
let weightsOk = true,
  over4 = false;
const meshNodes = allNodes.filter((n) => n.getMesh());
const materials = new Set<string>();
for (const n of meshNodes) {
  const wm = n.getWorldMatrix();
  for (const prim of n.getMesh()!.listPrimitives()) {
    const mat = prim.getMaterial();
    if (mat) materials.add(mat.getName() || String(root.listMaterials().indexOf(mat)));
    const pos = prim.getAttribute('POSITION');
    if (!pos) continue;
    const idx = prim.getIndices();
    tris += (idx ? idx.getCount() : pos.getCount()) / 3;
    const v = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      const x = wm[0] * v[0] + wm[4] * v[1] + wm[8] * v[2] + wm[12];
      const y = wm[1] * v[0] + wm[5] * v[1] + wm[9] * v[2] + wm[13];
      const z = wm[2] * v[0] + wm[6] * v[1] + wm[10] * v[2] + wm[14];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const w = prim.getAttribute('WEIGHTS_0');
    if (prim.getAttribute('WEIGHTS_1')) over4 = true;
    if (w) {
      const e = [0, 0, 0, 0];
      for (let i = 0; i < w.getCount(); i++) {
        w.getElement(i, e);
        if (Math.abs(e[0] + e[1] + e[2] + e[3] - 1) > 0.01) {
          weightsOk = false;
          break;
        }
      }
    } else if (skins.length) weightsOk = false;
  }
}
const height = maxY - minY;
rec('height 1.72 m crown to sole (±0.02, includes head wrap)', Math.abs(height - 1.72) <= 0.02, `${height.toFixed(3)} m (y ${minY.toFixed(3)} → ${maxY.toFixed(3)})`);
rec('sole plane at y = 0, root at floor midpoint', Math.abs(minY) <= 0.01 && Math.abs((minX + maxX) / 2) < 0.15 && Math.abs((minZ + maxZ) / 2) < 0.2, `minY ${minY.toFixed(3)}, centre x ${((minX + maxX) / 2).toFixed(3)} z ${((minZ + maxZ) / 2).toFixed(3)}`);
rec('four normalised weights per vertex', skins.length > 0 && weightsOk && !over4, skins.length ? (over4 ? 'WEIGHTS_1 present (>4 influences)' : weightsOk ? 'ok' : 'unnormalised or missing') : 'no skin');
rec('LOD0 15–24k triangles', tris >= 15000 && tris <= 24000, `${Math.round(tris)} triangles`);
rec('≤ 3 material draws', materials.size <= 3 && materials.size > 0, `${materials.size} material(s)`);

const clips = root.listAnimations().map((a) => a.getName());
const cn = new Set(clips.map(norm));
const missingClips = PHASE1_CLIPS.filter((c) => !cn.has(norm(c)));
rec('phase-1 clip names', missingClips.length === 0, missingClips.length ? `missing ${missingClips.length}/${PHASE1_CLIPS.length}: ${missingClips.join(', ')}` : 'all present');
rec('clip contact metadata (stride, L/R plant, toe-off, markers)', null, 'not machine-checked yet: expected as a sidecar JSON per clip version; reviewer confirms');
rec('provenance / license record', null, 'reviewer confirms author, URL, licence, permissions, retrieved date (Asset_Intake.md)');
rec('facing +Z, knee poles forward, no crossed legs', null, 'visual check in A1 preview (front/side/rear + 10 m walk)');

const w = Math.max(...rows.map((r) => r[0].length));
for (const [n, s, o] of rows) console.log(`${s.padEnd(5)} ${n.padEnd(w)}  ${o}`);
if (rows.some((r) => r[1] === 'FAIL')) process.exitCode = 1;
