import '../src/simulation/reedbank'; // honours DOA_MAP=reedbank
import { initPhysics } from '../src/simulation/world';
import { YardSim } from '../src/simulation/yardSim';
import { ReplayDriver } from '../src/simulation/replayDriver';
import { replayById } from '../src/simulation/replays';
await initPhysics();
const r = replayById(process.argv[process.argv.length - 1])!; console.log('replay', r.id);
const sim = new YardSim(r.start.pos, r.start.yaw);
const d = new ReplayDriver(sim, r);
let last = ''; let pen = 0; let tt = 0;
while (!d.done) {
  d.frame(1 / 60, (t) => {
    tt += 1 / 60;
    if (sim.traversal.penetrating()) pen++;
    const k = `${t.state}|${t.action ?? ''}|${t.crawling ? 'crawl' : ''}`;
    if (k !== last) { console.log(tt.toFixed(2), k, t.sole.map((x) => x.toFixed(2)).join(',')); last = k; }
  });
}
console.log('penetrating ticks', pen);
