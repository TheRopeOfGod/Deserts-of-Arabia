import { NodeIO } from '@gltf-transform/core';
import { readFileSync } from 'node:fs';
const doc = await new NodeIO().readBinary(new Uint8Array(readFileSync(process.argv[2])));
for (const a of doc.getRoot().listAnimations()) {
  console.log('anim', a.getName(), 'channels', a.listChannels().length);
  for (const c of a.listChannels().filter(c => ['root','upperleg01.L','lowerleg01.L'].includes(c.getTargetNode().getName()))) {
    const s = c.getSampler(); const i = s.getInput(), o = s.getOutput();
    const n = i.getCount(); const e = [];
    const first=o.getElement(0,[]), last=o.getElement(n-1,[]), mid=o.getElement(Math.floor(n/2),[]);
    console.log(' ', c.getTargetNode().getName(), c.getTargetPath(), 'keys', n, 't', i.getMin([])[0].toFixed(2), i.getMax([])[0].toFixed(2), 'first', first.map(v=>v.toFixed(3)).join(','), 'mid', mid.map(v=>v.toFixed(3)).join(','));
  }
}
