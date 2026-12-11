// Reedbank (ticket B) headless checks: the uninterrupted route stable → shop stair → two roofs → ladder → lane,
// and walking into all five interiors through their doors.  Run: npx tsx tests/village.ts
process.env.DOA_MAP = 'reedbank';
const { initPhysics } = await import('../src/simulation/world');
const { YardSim } = await import('../src/simulation/yardSim');
const { neutralIntent } = await import('../src/input/intent');
const { VILLAGE, WALL } = await import('../src/simulation/reedbank');
const { SPAWN } = await import('../src/simulation/course');
type V = [number, number];
await initPhysics();
const results: { id: string; ok: boolean; detail: string }[] = [];
const rec = (id: string, ok: boolean, detail: string) => {
  results.push({ id, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(22)} ${detail}`);
};

const recorded: { move: [number, number]; gait: string; camYaw: number; jump: boolean }[] = [];
let recording = false;
const tickRec = (sim: InstanceType<typeof YardSim>, it: ReturnType<typeof neutralIntent>) => {
  if (recording) recorded.push({ move: [it.moveX, it.moveZ], gait: it.gait, camYaw: it.camYaw, jump: it.jump });
  return sim.tick(it);
};
function steer(sim: InstanceType<typeof YardSim>, to: V, gait: 'walk' | 'jog' = 'jog', extra: object = {}) {
  const s = sim.motor.sole;
  const yaw = Math.atan2(to[0] - s.x, to[1] - s.z);
  const it = neutralIntent(yaw, 0.25);
  it.moveZ = 1;
  it.gait = gait;
  Object.assign(it, extra);
  return tickRec(sim, it);
}

// ── route ──
{
  const sim = new YardSim(SPAWN.pos, SPAWN.yaw);
  recording = true;
  let pen = 0, tick = 0, maxRoofY = 0;
  const log: string[] = [];
  const go = (to: V, tol = 0.35, limit = 1200, gait: 'walk' | 'jog' = 'jog') => {
    for (let i = 0; i < limit; i++, tick++) {
      const t = steer(sim, to, gait);
      if (sim.traversal.penetrating()) pen++;
      maxRoofY = Math.max(maxRoofY, t.sole[1]);
      if (Math.hypot(sim.motor.sole.x - to[0], sim.motor.sole.z - to[1]) < tol) return true;
    }
    return false;
  };
  const steps: [string, () => boolean][] = [
    ['lane 30,72', () => go([30, 72])],
    ['lane 34,64', () => go([34, 64])],
    ['stair foot', () => go([46.55, 61.6], 0.3)],
    ['up the stair', () => go([46.55, 56.2], 0.3, 1200, 'walk') && sim.motor.sole.y > 2.9],
    ['shop roof', () => go([46.55, 55.0], 0.3)],
    ['bridge', () => go([52.6, 55.0], 0.3, 1200, 'walk') && sim.motor.sole.y > 3.0],
    ['workshop roof', () => go([64.2, 56.6], 0.3)],
    ['ladder top', () => {
      for (let i = 0; i < 40; i++) { const it = neutralIntent(-Math.PI / 2, 0.25); tickRec(sim, it); }
      const it = neutralIntent(-Math.PI / 2, 0.25);
      it.jump = true;
      tickRec(sim, it);
      for (let i = 0; i < 60; i++) tickRec(sim, neutralIntent(-Math.PI / 2, 0.25));
      return sim.t.state === 'ladder';
    }],
    ['down the ladder', () => {
      for (let i = 0; i < 400; i++) {
        const it = neutralIntent(-Math.PI / 2, 0.25);
        it.moveZ = -1;
        const t = tickRec(sim, it);
        if (sim.traversal.penetrating()) pen++;
        if (t.state === 'ground') return true;
      }
      return false;
    }],
    ['lane 67,59', () => go([67, 59], 0.4)],
  ];
  for (const [name, fn] of steps) {
    const ok = fn();
    log.push(`${name}:${ok ? 'ok' : 'FAILED'}@(${sim.motor.sole.x.toFixed(1)},${sim.motor.sole.y.toFixed(2)},${sim.motor.sole.z.toFixed(1)})`);
    if (!ok) break;
  }
  recording = false;
  const done = log.every((l) => l.includes(':ok'));
  if (done) {
    // merge identical consecutive ticks into replay segments (src/simulation/village_route.json)
    const segs: { dur: number; move: [number, number]; gait: string; camYaw: number; jump?: boolean }[] = [];
    for (const r of recorded) {
      const last = segs[segs.length - 1];
      if (last && last.camYaw === r.camYaw && last.gait === r.gait && last.move[0] === r.move[0] && last.move[1] === r.move[1] && !!last.jump === r.jump) last.dur += 1 / 60;
      else segs.push({ dur: 1 / 60, move: r.move, gait: r.gait, camYaw: r.camYaw, ...(r.jump ? { jump: true } : {}) });
    }
    const fs = await import('node:fs');
    fs.writeFileSync(new URL('../src/simulation/village_route.json', import.meta.url), JSON.stringify(segs.map((x) => ({ ...x, dur: Math.round(x.dur * 1e4) / 1e4 }))));
  }
  rec('V01-route', done && pen === 0, `${log.join(' → ')}; penetrating ${pen}; ${(tick / 60).toFixed(1)} s`);
}

// ── interiors: open each door (E) and walk to the room centre and back out ──
for (const b of VILLAGE.buildings) {
  const sim = new YardSim([b.door_x, 0, b.door_z + 1.2], Math.PI);
  let pen = 0;
  for (let i = 0; i < 30; i++) {
    const it = neutralIntent(Math.PI, 0.25);
    if (i === 5) it.interact = true;
    sim.tick(it);
  }
  for (let i = 0; i < 70; i++) sim.tick(neutralIntent(Math.PI, 0.25)); // door swings
  const inside: V = [b.door_x, b.z + b.depth - 2.2];
  let reached = false;
  for (let i = 0; i < 600 && !reached; i++) {
    steer(sim, inside, 'walk');
    if (sim.traversal.penetrating()) pen++;
    reached = Math.hypot(sim.motor.sole.x - inside[0], sim.motor.sole.z - inside[1]) < 0.4;
  }
  let out = false;
  for (let i = 0; i < 600 && reached && !out; i++) {
    steer(sim, [b.door_x, b.door_z + 2.5], 'walk');
    out = sim.motor.sole.z > b.door_z + 1.5;
  }
  rec(`V01-${b.id}`, reached && out && pen === 0, `door ${sim.yard.doors.find((d) => d.def.id === `door_${b.id}`)?.yaw.toFixed(2)} rad; in ${reached}; out ${out}; penetrating ${pen}`);
}
// ── boats: board (theft), row, stay in water, step ashore ──
{
  const { riverEdgeZ } = await import('../src/simulation/reedbank');
  const e = riverEdgeZ(30);
  const sim = new YardSim([30, 0, e + 0.6], Math.PI);
  for (let i = 0; i < 10; i++) sim.tick(neutralIntent(Math.PI, 0.25));
  const itE = neutralIntent(Math.PI, 0.25);
  itE.interact = true;
  sim.tick(itE);
  sim.tick(neutralIntent(Math.PI, 0.25));
  const boarded = sim.t.state === 'boat';
  const x0 = sim.motor.sole.x;
  let maxSpeed = 0, minDepthOK = true, landed = false;
  for (let i = 0; i < 600; i++) {
    const it = neutralIntent(0, 0.25);
    it.moveZ = 1;
    it.gait = i < 300 ? 'jog' : 'sprint';
    const t = sim.tick(it);
    maxSpeed = Math.max(maxSpeed, t.actualSpeed);
    if (t.sole[1] > -0.2) minDepthOK = false;
  }
  const rowed = sim.motor.sole.x - x0;
  // steer into the south bank for a while: must stay afloat
  for (let i = 0; i < 400; i++) {
    const it = neutralIntent(0, 0.25);
    it.moveZ = 1;
    it.moveX = i < 120 ? 1 : 0; // turn right (south, toward the bank) then drive into it
    const t = sim.tick(it);
    if (t.state !== 'boat' || t.sole[1] > -0.2) minDepthOK = false;
  }
  const atBankZ = sim.motor.sole.z;
  const edgeHere = riverEdgeZ(Math.min(100, Math.max(0, sim.motor.sole.x)));
  const itE2 = neutralIntent(0, 0.25);
  itE2.interact = true;
  sim.tick(itE2);
  for (let i = 0; i < 30; i++) sim.tick(neutralIntent(0, 0.25));
  landed = sim.t.state === 'ground';
  rec('BOAT-row', boarded && sim.thefts.length === 1 && rowed > 20 && maxSpeed > 5.5 && minDepthOK && landed,
    `boarded ${boarded}; theft ${sim.thefts.map((t) => t.boat + ' from ' + t.owner).join(',')}; rowed ${rowed.toFixed(1)} m east; top speed ${maxSpeed.toFixed(2)} m/s; afloat ${minDepthOK}; stopped at bank z ${atBankZ.toFixed(2)} (edge ${edgeHere.toFixed(2)}); ashore ${landed} at (${sim.t.sole.map((v) => v.toFixed(2)).join(', ')})`);
}
// ── roof shade frames: jump from the roof, catch the edge, pull up, stand on the reed cover ──
{
  const { pergolaOf } = await import('../src/simulation/reedbank');
  for (const id of ['stable', 'inn', 'house']) {
    const p = pergolaOf(VILLAGE.buildings.find((b: { id: string }) => b.id === id)!)!;
    const sim = new YardSim([p.x, p.y, p.z + (p.d + 0.4) / 2 + 0.9], Math.PI);
    const states = new Set<string>();
    for (let i = 0; i < 20; i++) sim.tick(neutralIntent(Math.PI, 0.25));
    for (let i = 0; i < 30; i++) { const it = neutralIntent(Math.PI, 0.25); it.moveZ = 1; it.gait = 'walk'; sim.tick(it); }
    for (let i = 0; i < 70; i++) { const it = neutralIntent(Math.PI, 0.25); it.moveZ = 1; it.jump = i < 2; states.add(sim.tick(it).state); }
    for (let i = 0; i < 40; i++) states.add(sim.tick(neutralIntent(Math.PI, 0.25)).state);
    const topY = p.y + p.h + 0.125;
    const on = sim.t.state === 'ground' && Math.abs(sim.t.sole[1] - topY) < 0.05;
    rec(`PERGOLA-${id}`, on && states.has('hang'), `${[...states].join('→')}; ends at y ${sim.t.sole[1].toFixed(2)} (cover top ${topY.toFixed(2)})`);
  }
}

// ── paddle never cuts the hull: every point of shaft + blade below the gunwale lies outside the hull wall ──
{
  const { paddlePose, PADDLE_HULL } = await import('../src/ui/boats');
  let worst = Infinity, where = '', n = 0;
  for (const kind of ['mashoof', 'quffa'] as const)
    for (const back of [false, true])
      for (const rest of [false, true])
        for (let sn = -1; sn <= 1.0001; sn += 0.05)
          for (let ph = 0; ph < 1; ph += 0.01) {
            const { top, blade } = paddlePose(kind, ph, Math.abs(sn) > 0.999 ? Math.sign(sn) : sn, rest, back);
            const H = PADDLE_HULL[kind];
            const dir = blade.clone().sub(top).normalize();
            const len = top.distanceTo(blade) + 0.21; // blade half-length past its centre
            for (let t = 0; t <= len; t += 0.02) {
              const p = top.clone().addScaledVector(dir, t);
              n++;
              if (p.y >= H.rim) continue; // above the gunwale: free
              const clear = Math.abs(p.x) - H.wall; // must be ≥ 0 (outside the wall)
              if (clear < worst) (worst = clear), (where = `${kind} phase ${ph.toFixed(2)} side ${sn.toFixed(2)} rest ${rest} back ${back} at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
            }
          }
  rec('BOAT-paddle', worst >= -0.005, `${n} shaft samples; closest approach to the inside of the hull below the gunwale ${worst === Infinity ? 'none' : (worst * 100).toFixed(1) + ' cm outside'}${where ? ' — ' + where : ''}`);
}
void WALL;
const fails = results.filter((r) => !r.ok).length;
console.log(JSON.stringify({ PASS: results.length - fails, FAIL: fails }));
process.exit(fails ? 1 : 0);
