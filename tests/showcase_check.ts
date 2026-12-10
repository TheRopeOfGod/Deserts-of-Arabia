// Verifies the showcase replay actually exercises each fixture (so the review clips show what they claim).
import { initPhysics } from '../src/simulation/world';
import { YardSim } from '../src/simulation/yardSim';
import { ReplayDriver } from '../src/simulation/replayDriver';
import { replayById } from '../src/simulation/replays';
import { queryLedge } from '../src/traversal/ledgeQuery';
await initPhysics();
const sim = new YardSim();
const d = new ReplayDriver(sim, replayById('showcase')!);
const bySeg = new Map<string, { maxY: number; minY: number; standBlocked: boolean; ledge: Set<string>; ceiling: boolean; end: number[]; jumps: number }>();
while (d.t < d.duration) d.frame(1 / 60, (t) => {
  const k = d.note;
  const r = bySeg.get(k) ?? { maxY: -9, minY: 9, standBlocked: false, ledge: new Set(), ceiling: false, end: [], jumps: 0 };
  r.maxY = Math.max(r.maxY, t.sole[1]); r.minY = Math.min(r.minY, t.sole[1]);
  r.standBlocked ||= t.standBlocked; r.ceiling ||= t.ceilingHit; r.end = t.sole.map((v) => +v.toFixed(2)); r.jumps = t.jumps;
  const q = queryLedge(sim.yard, t.sole, t.yaw, sim.motor.collider);
  r.ledge.add(q.ok ? 'ELIGIBLE ' + q.anchorId : q.reason.replace(/[0-9.]+/g, '#'));
  bySeg.set(k, r);
});
for (const [k, r] of bySeg) console.log(k.padEnd(26), 'y', r.minY.toFixed(2), '→', r.maxY.toFixed(2), 'end', r.end.join(','), r.standBlocked ? 'STAND-BLOCKED' : '', r.ceiling ? 'CEILING' : '', [...r.ledge].filter(x=>x.startsWith('ELIG')||x.startsWith('lip')||x.startsWith('top')||x.startsWith('no clear')).join(' | '));
