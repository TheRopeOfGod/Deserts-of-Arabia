import { initPhysics } from '../src/simulation/world';
import { YardSim } from '../src/simulation/yardSim';
import { neutralIntent, type Intent } from '../src/input/intent';
import { CLIMB_X, LIPS } from '../src/simulation/course';
await initPhysics();
const E = Math.PI / 2;
function run(name: string, start: [number, number, number], n: number, script: (i: number) => Partial<Intent>) {
  const sim = new YardSim(start, E);
  let pen = 0, maxStep = 0, prev = { ...sim.motor.sole }; const st: string[] = [];
  for (let i = 0; i < n; i++) {
    const t = sim.tick({ ...neutralIntent(E), ...script(i) });
    if (i > 2) maxStep = Math.max(maxStep, Math.hypot(t.sole[0]-prev.x, t.sole[1]-prev.y, t.sole[2]-prev.z));
    prev = { ...sim.motor.sole };
    if (sim.traversal.penetrating()) pen++;
    const s = t.state + (t.action ? ':' + t.action : ''); if (st[st.length-1] !== s) st.push(s);
  }
  console.log(name.padEnd(12), 'end', sim.t.sole.map(v=>v.toFixed(2)).join(','), 'pen', pen, 'maxStep', maxStep.toFixed(3), '| last:', sim.traversal.lastEvent, '\n   ', st.slice(0,14).join(' → '));
}
const sw = (i: number, stop = 9999) => ({ moveZ: i < stop ? 1 : 0, gait: 'sprint' as const });
run('roof', [CLIMB_X - 3, 0, LIPS.roof.z], 400, (i) => sw(i));
run('lowlip', [CLIMB_X - 3, 0, LIPS.low.z], 200, (i) => sw(i));
run('over3.4', [CLIMB_X - 3, 0, LIPS.over.z], 500, (i) => sw(i));
run('blocked', [CLIMB_X - 3, 0, LIPS.blocked.z], 400, (i) => sw(i));
run('blockedC', [CLIMB_X - 3, 0, LIPS.blocked.z], 400, (i) => ({ ...sw(i), crouch: i > 300 }));
run('ladder', [CLIMB_X - 3, 0, -12], 500, (i) => sw(i));
run('rail', [CLIMB_X - 4, 0, -8], 120, (i) => sw(i, 90));
run('rock', [CLIMB_X - 3, 0, -16], 600, (i) => sw(i));
run('eave', [2, 0, 26], 500, (i) => sw(i));
run('sideways', [CLIMB_X - 3, 0, LIPS.over.z], 300, (i) => (i < 100 ? sw(i) : { moveX: 1, gait: 'sprint' as const }));
run('open', [-4, 0, -6], 200, (i) => sw(i));
