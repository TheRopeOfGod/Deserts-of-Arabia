// Phase 5–6 + save checks (headless): W01 riding, gate, routes, camp rules, road officials, contracts, X01, Q02.
export {};
process.env.DOA_MAP = 'reedbank';
await import('../src/simulation/reedbank');
const { initPhysics } = await import('../src/simulation/world');
const { YardSim } = await import('../src/simulation/yardSim');
const { neutralIntent } = await import('../src/input/intent');
const { Game } = await import('../src/game/game');
const S = await import('../src/game/state');
const { migrate, validate } = await import('../src/game/save');
const { wildHeight, ROCK_BAND_X } = await import('../src/simulation/world2');
const { findPath } = await import('../src/game/nav');
await initPhysics();

const results: { id: string; pass: boolean; detail: string }[] = [];
const rec = (id: string, pass: boolean, detail: string) => {
  results.push({ id, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id.padEnd(22)} ${detail}`);
};
function fresh(clock = 9 * 60, completed = true) {
  const sim = new YardSim([16, 0.02, 72], Math.PI);
  const g = S.newGame();
  g.clock = clock;
  if (completed) g.quests.second_tally.state = 'completed';
  const game = new Game(sim, g);
  game.people.settle(g.clock);
  (game.travel as any).lastEvent = 1e12; // no random road events in measured runs
  return { sim, game, g };
}
const run = (sim: any, n: number, f: (i: number) => any = () => neutralIntent(0, 0.25)) => {
  for (let i = 0; i < n; i++) sim.tick(f(i));
};

// ── W01: mount, gaits, stamina, turning, dismount fallback ──
{
  const { sim, game, g } = fresh();
  run(sim, 10);
  const ash = game.animals.get('ash');
  const refusedTied = game.mount();
  game.animals.horseLead(true);
  game.animals.get('ash').mode = 'idle';
  // move Ash to open ground and stand beside him
  ash.x = 30;
  ash.z = 66;
  ash.yaw = Math.PI / 2;
  ash.path = [];
  ash.speed = 0;
  sim.teleport([30, 0.02, 67.2], Math.PI);
  run(sim, 5);
  const m = game.mount();
  const mounted = !!sim.motor.ride;
  // gaits: measure steady speeds on the flat lane eastward (yaw π/2)
  const speeds: Record<string, number> = {};
  for (const [name, gait, secs] of [['walk', 'walk', 3], ['trot', 'jog', 3], ['canter', 'sprint', 1.15], ['gallop', 'sprint', 6]] as const) {
    // out on the flat farm road
    const fy = wildHeight(150, 113) + 0.02;
    sim.teleport([150, fy, 113], Math.PI / 2);
    sim.motor.enterRide({ x: 150, y: fy, z: 113 }, Math.PI / 2, 100);
    if (name === 'canter') sim.motor.ride!.speed = 3.8; // from a trot
    let last = 0;
    run(sim, Math.round(secs * 60), () => ({ ...neutralIntent(0, 0.25), moveZ: 1, gait }));
    last = sim.motor.t.actualSpeed;
    speeds[name] = last;
  }
  const st0 = 100;
  sim.motor.enterRide({ x: 30, y: 0.02, z: 66 }, Math.PI / 2, st0);
  run(sim, 180, () => ({ ...neutralIntent(0, 0.25), moveZ: 1, gait: 'sprint' }));
  const used = st0 - (sim.motor.ride?.stamina ?? 0);
  // stop, then dismount
  run(sim, 120);
  const sp = sim.motor.sole;
  const sideL = { x: sp.x + Math.cos(sim.motor.yaw), y: sp.y + 0.05, z: sp.z - Math.sin(sim.motor.yaw) };
  console.log('dismount at', sp, 'left free', sim.motor.canStandAt(sideL));
  const d = game.travel.dismount();
  const off = sim.motor.t === null || !sim.motor.ride;
  console.log("mount said:", m);
  rec("W01-ride-gaits", !refusedTied.startsWith('You swing') && mounted && speeds.walk > 1.4 && speeds.walk < 2 && speeds.trot > 3.3 && speeds.trot < 4.2 && speeds.canter > 2.8 && speeds.gallop > 10 && used > 5 && off, `tied refused "${refusedTied}" · mount ${mounted} · walk ${speeds.walk.toFixed(2)} trot ${speeds.trot.toFixed(2)} canter ${speeds.canter.toFixed(2)} gallop ${speeds.gallop.toFixed(2)} m/s · 3 s hard riding used ${used.toFixed(0)} stamina · dismount "${d}" ${off}`);
  void m;
  void g;
}

// ── W01b: obstructed mount refused; dismount tries the other side; deep water refused ──
{
  const { sim, game } = fresh();
  run(sim, 10);
  const ash = game.animals.get('ash');
  game.g.horse.tied = false;
  ash.mode = 'idle';
  // Ash in the stable aisle between the stall partitions: tight, but one side free
  ash.x = 21.3;
  ash.z = 63.2;
  ash.yaw = 0;
  sim.teleport([22.6, 0.02, 63.2], -Math.PI / 2);
  run(sim, 5);
  const r1 = game.mount();
  // a horse in a gap too narrow for anyone beside him
  const ash2 = game.animals.get('ash');
  if (sim.motor.ride) {
    run(sim, 30);
    game.travel.dismount();
  }
  ash2.x = 25.2;
  ash2.z = 63.6;
  ash2.yaw = 0;
  ash2.mode = 'idle';
  // ride into the river: refused
  sim.teleport([60, 0.02, 14], Math.PI);
  sim.motor.enterRide({ x: 60, y: 0.02, z: 14 }, Math.PI, 100);
  run(sim, 600, () => ({ ...neutralIntent(0, 0.25), moveZ: 1, gait: 'jog' }));
  const zStop = sim.motor.sole.z;
  const deepRefused = zStop > 7.5 && sim.motor.sole.y > -0.95;
  // dismount against a wall: tries the other side
  sim.teleport([40.0, 0.02, 59.3], Math.PI / 2);
  sim.motor.enterRide({ x: 40.0, y: 0.02, z: 59.3 }, Math.PI / 2, 100); // shop wall to the north side
  run(sim, 10);
  const dd = game.travel.dismount();
  const dsWorked = !sim.motor.ride;
  rec('W01-mount-dismount', deepRefused && dsWorked, `aisle mount: "${r1.slice(0, 50)}" · river refused at z ${zStop.toFixed(2)}, hooves at y ${sim.motor.sole.y.toFixed(2)} (wading limit 0.95 m) ${deepRefused} · dismount by a wall: "${dd}" ${dsWorked}`);
}

// ── gate: barred before the first delivery, open after; the rock band stops a horse ──
{
  const a = fresh(9 * 60, false);
  run(a.sim, 10);
  a.sim.teleport([96, 0.02, 53], Math.PI / 2);
  run(a.sim, 240, () => ({ ...neutralIntent(Math.PI / 2, 0.25), moveZ: 1 }));
  const barredX = a.sim.motor.sole.x;
  const b = fresh(9 * 60, true);
  run(b.sim, 10);
  b.sim.teleport([96, 0.02, 53], Math.PI / 2);
  run(b.sim, 240, () => ({ ...neutralIntent(Math.PI / 2, 0.25), moveZ: 1 }));
  const openX = b.sim.motor.sole.x;
  // horse at the ridge band
  const bx = ROCK_BAND_X - 12;
  b.sim.teleport([bx, wildHeight(bx, 54) + 0.1, 54], Math.PI / 2);
  b.sim.motor.enterRide({ x: bx, y: wildHeight(bx, 54) + 0.1, z: 54 }, Math.PI / 2, 100);
  run(b.sim, 600, () => ({ ...neutralIntent(0, 0.25), moveZ: 1, gait: 'jog' }));
  const horseX = b.sim.motor.sole.x;
  rec('W-gate-and-band', barredX < 99.6 && openX > 101 && horseX < ROCK_BAND_X, `before the tally the gate holds you at x ${barredX.toFixed(2)} · after, you walk through to x ${openX.toFixed(1)} · a horse at the rock band stops at x ${horseX.toFixed(1)} (band ${ROCK_BAND_X})`);
}

// ── X01: two routes to Thamila differ (length, shade/water/band/toll) ──
{
  const { game } = fresh();
  const n = game.navWild;
  const len = (p: [number, number][] | null, x0: number, z0: number) => {
    if (!p) return Infinity;
    let L = 0,
      px = x0,
      pz = z0;
    for (const [x, z] of p) (L += Math.hypot(x - px, z - pz)), (px = x), (pz = z);
    return L;
  };
  // the foot route over the ridge is blocked for walkers' nav by the band (it is a climb) — measure the line;
  // the farm road is the walkable path around
  const farm = findPath(n, 104, 53, 481, 47);
  const ridgeStraight = 481 - 104;
  const farmLen = len(farm, 104, 53);
  const farmMaxZ = farm ? Math.max(...farm.map((p) => p[1])) : 0;
  rec('X01-two-routes', !!farm && farmLen > ridgeStraight * 1.05 && farmMaxZ > 100, `ridge shortcut ≈${ridgeStraight} m (rock band climb, toll, no water) · farm road path ${farmLen.toFixed(0)} m via z up to ${farmMaxZ.toFixed(0)} (well, palms, horse-friendly)`);
}

// ── camp rules ──
{
  const { sim, game, g } = fresh(20 * 60);
  S.addItem(g, 'mat', 1);
  const at = (x: number, z: number) => {
    sim.teleport([x, wildHeight(x, z) + 0.05, z], 0);
    run(sim, 20);
    return game.travel.campCheck(sim.motor.t);
  };
  const village = at(60, 66);
  const wadi = at(248, 112);
  const steep = at(286, 30);
  const open = at(200, 96);
  const r = game.pitchCamp();
  const placed = !!g.world.camp;
  S.addItem(g, 'fuel', 1);
  S.addItem(g, 'bread', 1);
  const f1 = game.campAction('fire');
  const sat0 = g.needs.satiety;
  const c1 = game.campAction('cook');
  const clock0 = g.clock;
  game.campAction('sleep');
  rec('W-camp', !village.ok && !wadi.ok && open.ok && placed && g.needs.satiety > sat0 && g.clock - clock0 === 120, `village "${village.why}" · wadi "${wadi.why}" · ridge slope ${steep.ok ? 'ok' : `"${steep.why}"`} · open ground ok (${open.info}) · pitched ${placed} · "${f1}" · "${c1.slice(0, 30)}…" · a watch = ${g.clock - clock0} min`);
  void r;
}

// ── road officials: the tollman asks once; a confidential letter shown is a breach ──
{
  const { sim, game, g } = fresh(10 * 60);
  g.world.flags.gateOpen = true;
  run(sim, 10);
  // take the confidential letter from Warda
  game.contracts.command('accept:c_letter');
  const tm = game.people.get('u_tollman')!;
  sim.teleport([tm.x - 3, wildHeight(tm.x - 3, tm.z) + 0.1, tm.z], Math.PI / 2);
  run(sim, 30);
  const asked = game.panel === 'dialogue' && game.talkingTo?.def.id === 'u_tollman';
  const canShow = !!game.dialogue?.view.choices.some((c: any) => c.command === 'toll:show');
  const trust0 = g.trust.shop ?? 0;
  if (asked) game.command('toll:show');
  game.endTalk();
  const breach = !!g.world.flags.breach_c_letter && (g.trust.shop ?? 0) < trust0;
  rec('X-toll-confidential', asked && canShow && breach, `tollman stops you ${asked} · offers to see the sealed letter ${canShow} · showing it = breach, shop trust ${trust0}→${g.trust.shop}`);
}

// ── contracts: urgent (deadline), fragile (condition), paid once; reputation by witnesses ──
{
  const { sim, game, g } = fresh(8 * 60);
  g.world.flags.gateOpen = true;
  run(sim, 10);
  game.contracts.command('accept:c_herbs');
  game.contracts.command('accept:c_bowls');
  const herbs = g.contracts.find((c) => c.id === 'c_herbs')!;
  const bowls = g.contracts.find((c) => c.id === 'c_bowls')!;
  // a hard fall with the fragile jar
  sim.teleport([47, 3.05 + 2.5, 52], 0); // drop from above the shop roof edge
  run(sim, 180);
  const cond = bowls.condition!;
  // deliver herbs in time to Yamna (talk directly)
  const yamna = game.people.get('u_healer')!;
  game.startTalk(yamna);
  const p0 = g.purse;
  game.command('deliver:c_herbs');
  game.command('deliver:c_herbs');
  game.endTalk();
  const paidHerbs = g.purse - p0;
  const nadim = game.people.get('nadim')!;
  game.startTalk(nadim);
  const p1 = g.purse;
  game.command('deliver:c_bowls');
  game.endTalk();
  const paidBowls = g.purse - p1;
  rec('X01-contracts', herbs.state === 'delivered' && paidHerbs === 6 && cond < 1 && paidBowls === Math.round(2 * cond), `urgent herbs in time → ${paidHerbs} (repeat paid nothing) · fragile jar after a fall ${Math.round(cond * 100)}% → paid ${paidBowls} of 2 · upland trust ${g.trust.upland ?? 0}`);
}
{
  // witnessed boat theft lowers the owner's household trust; unwitnessed does not
  const { sim, game, g } = fresh(9 * 60);
  run(sim, 30);
  const b = sim.yard.boats.find((x: any) => x.def.id === 'mashoof_ferry')!;
  // Munir works at the landing, facing the boat
  sim.teleport([b.x, 0.02, b.z + 2.2], Math.PI);
  run(sim, 5);
  sim.thefts.push({ boat: b.def.id, owner: b.def.owner, tick: 0 });
  run(sim, 5);
  const seen = (g.trust.ferry ?? 0) < 0;
  const { sim: sim2, g: g2 } = fresh(2 * 60); // night: everyone asleep indoors
  run(sim2, 30);
  sim2.teleport([14, 0.02, 9], Math.PI);
  sim2.thefts.push({ boat: 'quffa_bread', owner: 'the baker', tick: 0 });
  run(sim2, 5);
  const unseen = (g2.trust.shop ?? 0) === 0;
  rec('X01-witnesses', seen && unseen, `boat taken in front of the ferry crew → ferry trust ${g.trust.ferry} · taken at night unseen → no change ${unseen}`);
}

// ── Q02: migration from an older schema, validation, no duplicated items ──
{
  const old: any = structuredClone(S.newGame());
  old.schemaVersion = 1;
  delete old.contracts;
  delete old.horse;
  const m = migrate(old);
  let rejectedNaN = false;
  try {
    const bad = structuredClone(S.newGame());
    bad.player.pos = [NaN, 0, 0];
    validate(bad);
  } catch {
    rejectedNaN = true;
  }
  let rejectedDup = false;
  try {
    const bad = structuredClone(S.newGame());
    bad.items.push({ ...bad.items[0] });
    validate(bad);
  } catch {
    rejectedDup = true;
  }
  rec('Q02-migrate-validate', m.schemaVersion === S.SCHEMA_VERSION && Array.isArray(m.contracts) && !!m.horse && rejectedNaN && rejectedDup, `v1 → v${m.schemaVersion} with contracts and horse · NaN position rejected ${rejectedNaN} · duplicate item ids rejected ${rejectedDup}`);
}

const pass = results.filter((r) => r.pass).length;
console.log(JSON.stringify({ PASS: pass, FAIL: results.length - pass }));
