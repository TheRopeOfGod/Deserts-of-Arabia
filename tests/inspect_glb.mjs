import { NodeIO } from '@gltf-transform/core';
import { readFileSync } from 'node:fs';
const doc = await new NodeIO().readBinary(new Uint8Array(readFileSync(process.argv[2])));
const r = doc.getRoot();
const skin = r.listSkins()[0];
const joints = skin.listJoints();
console.log('joints', joints.length);
const set = new Set(joints);
const depth = (n) => { let d=0, p=n; while ((p = p.getParentNode?.() ?? null) && set.has(p)) d++; return d; };
// build parent map via children
const parent = new Map();
for (const n of r.listNodes()) for (const c of n.listChildren()) parent.set(c, n);
const d2 = (n) => { let d=0,p=parent.get(n); while (p && set.has(p)) { d++; p=parent.get(p);} return d; };
console.log(joints.map(j => '  '.repeat(d2(j)) + j.getName()).join('\n'));
console.log('--- anims');
for (const a of r.listAnimations()) { const ch=a.listChannels(); const s=a.listSamplers()[0]; const inp=s?.getInput(); console.log(a.getName(), 'channels', ch.length, 'dur', inp ? inp.getMax([0])[0].toFixed(2) : '?', 'paths', [...new Set(ch.map(c=>c.getTargetPath()))].join(',')); }
console.log('--- materials', r.listMaterials().map(m=>m.getName()).join(' | '));
console.log('--- meshes');
for (const n of r.listNodes().filter(n=>n.getMesh())) { let t=0; for (const p of n.getMesh().listPrimitives()) { const i=p.getIndices(); t += (i? i.getCount(): p.getAttribute('POSITION').getCount())/3; } console.log(n.getName(), Math.round(t), 'prims', n.getMesh().listPrimitives().length); }
console.log('--- non-joint nodes', r.listNodes().filter(n=>!set.has(n)).map(n=>n.getName()).join(', '));
console.log('--- textures', r.listTextures().map(t=>`${t.getName()||t.getURI()} ${t.getMimeType()} ${t.getSize()?.join('x')}`).join(' | '));
console.log('--- root rot/scale', r.listScenes()[0].listChildren().map(n=>`${n.getName()} r=${n.getRotation().map(v=>v.toFixed(3))} s=${n.getScale()}`).join('; '));
const sc = r.listScenes()[0];
console.log('--- scene roots', sc.listChildren().map(n=>`${n.getName()} t=${n.getTranslation().map(v=>v.toFixed(3))} r=${n.getRotation().map(v=>v.toFixed(3))} s=${n.getScale()}`).join('; '));
const byName = Object.fromEntries(r.listNodes().map(n=>[n.getName(), n]));
for (const k of ['root','head','foot.L','foot.R','wrist.L','wrist.R','eye.L','eye.R']) { const n=byName[k]; if (n) console.log(k, n.getWorldTranslation().map(v=>v.toFixed(3)).join(',')); }
