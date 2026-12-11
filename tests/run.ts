// Headless, deterministic movement test suite for ticket A0 (+ capsule-level parts of M01–M05).
// Run: npm test   → writes evidence/test-report.{json,md}
import { mkdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import os from 'node:os';
import { ASSUMPTIONS, CAMERA, CAPSULE, DT, MOTOR, SPEED } from '../src/config/movement';
import { neutralIntent, type Intent } from '../src/input/intent';
import type { MotorTelemetry } from '../src/motor/motor';
import { CameraRig } from '../src/camera/cameraRig';
import { queryLedge } from '../src/traversal/ledgeQuery';
import { STATIC_GROUPS } from '../src/simulation/world';
import { ANGLED, CLIMB_X, LIPS, POOL, RAMP_RISE, RAMP_X0, STEPS, TUNNEL, type Vec3 } from '../src/simulation/course';
import { initPhysics, QUERY_WORLD } from '../src/simulation/world';
import { YardSim } from '../src/simulation/yardSim';
import { ReplayDriver } from '../src/simulation/replayDriver';
import { replayById } from '../src/simulation/replays';

type Status = 'PASS' | 'FAIL' | 'UNVERIFIED';
interface Result {
  id: string;
  gate: string;
  name: string;
  status: Status;
  expected: string;
  observed: string;
  replay?: string;
}
const results: Result[] = [];
const rec = (gate: string, id: string, name: string, ok: boolean | null, expected: string, observed: string, replay?: string) =>
  results.push({ gate, id, name, status: ok === null ? 'UNVERIFIED' : ok ? 'PASS' : 'FAIL', expected, observed, replay });
const f = (n: number, d = 3) => n.toFixed(d);
const deg = (d: number) => (d * Math.PI) / 180;
const E = Math.PI / 2;

type Snap = Pick<MotorTelemetry, 'tick' | 'sole' | 'yaw' | 'vel' | 'actualSpeed' | 'state' | 'crouched' | 'standBlocked' | 'jumps' | 'wading' | 'ceilingHit' | 'landedThisTick' | 'groundAngleDeg'>;
const snap = (t: MotorTelemetry): Snap => ({ tick: t.tick, sole: [...t.sole] as Vec3, yaw: t.yaw, vel: [...t.vel] as Vec3, actualSpeed: t.actualSpeed, state: t.state, crouched: t.crouched, standBlocked: t.standBlocked, jumps: t.jumps, wading: t.wading, ceilingHit: t.ceilingHit, landedThisTick: t.landedThisTick, groundAngleDeg: t.groundAngleDeg });

function runReplay(id: string, frameDt: number | (() => number) = DT, mode: 'tick' | 'frame' = 'tick') {
  const r = replayById(id);
  if (!r) throw new Error(`no replay ${id}`);
  const sim = new YardSim();
  const d = new ReplayDriver(sim, r, mode);
  const trace: Snap[] = [];
  const segAtTick: number[] = [];
  while (d.t < d.duration) {
    const dt = typeof frameDt === 'function' ? frameDt() : frameDt;
    d.frame(dt, (t) => {
      trace.push(snap(t));
      segAtTick.push(d.seg);
    });
  }
  return { sim, trace, segAtTick, end: sim.t.sole as Vec3 };
}
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const it = (o: Partial<Intent> = {}): Intent => ({ ...neutralIntent(E), ...o });

await initPhysics();

// ═════ A0: reproducibility, fixed step, suspend ═════
{
  const a = runReplay('m01_jog');
  const b = runReplay('m01_jog');
  const same = a.trace.length === b.trace.length && a.trace.every((s, i) => s.sole.every((v, k) => v === b.trace[i].sole[k]));
  rec('A0', 'A0-01', 'Deterministic replay (bitwise identical trace, two runs)', same, 'identical per-tick positions', `${a.trace.length} ticks, identical=${same}`, 'm01_jog');
}
{
  // Catch-up clamp & resume backlog discard.
  const sim = new YardSim();
  const n1 = sim.frame(0.2, it()); // 12 ticks of backlog → clamped to 4
  const n2 = sim.frame(10, it()); // tab resume after 10 s → treated as one tick
  rec('A0', 'A0-02', 'Catch-up clamp ≤4 ticks/frame; 10 s resume backlog discarded', n1 === 4 && n2 === 1, 'frame(0.2 s)=4 ticks, frame(10 s)=1 tick', `frame(0.2)=${n1}, frame(10)=${n2}, discarded=${f(sim.stepper.discarded, 2)} s`);
}
{
  // Blur while running and while airborne: input clears, sim pauses, capsule stays on course.
  const sim = new YardSim([-4, 0, -6], E);
  for (let i = 0; i < 60; i++) sim.frame(DT, it({ moveZ: 1, gait: 'sprint' }));
  sim.frame(DT, it({ moveZ: 1, gait: 'sprint', jump: true }));
  for (let i = 0; i < 12; i++) sim.frame(DT, it({ moveZ: 1, gait: 'sprint', jump: true }));
  const before = [...sim.t.sole] as Vec3;
  sim.suspend('blur');
  const pausedTicks = sim.frame(5, it({ moveZ: 1, gait: 'sprint', jump: true }));
  sim.resume();
  // After resume the input layer delivers a cleared intent (held keys dropped on blur).
  let maxH = 0;
  for (let i = 0; i < 120; i++) {
    sim.frame(DT, it());
    maxH = Math.max(maxH, Math.hypot(sim.t.vel[0], sim.t.vel[2]));
  }
  const end = sim.t.sole;
  const ok = pausedTicks === 0 && sim.t.state === 'ground' && Math.abs(end[1] - CAPSULE.skin) < 0.03 && Math.hypot(sim.t.vel[0], sim.t.vel[2]) < 1e-3 && sim.t.jumps === 1 && Number.isFinite(end[0]);
  rec('A0', 'A0-03', 'Blur mid-jump: input cleared, sim paused, capsule lands and stays on course', ok, '0 ticks while paused; lands; stops; no extra jump', `paused ticks=${pausedTicks}; airborne at blur y=${f(before[1])}; end y=${f(end[1])} state=${sim.t.state}; final speed=${f(Math.hypot(sim.t.vel[0], sim.t.vel[2]))}; jumps=${sim.t.jumps}`);
}
{
  // Suspended tab without blur event: single huge frame while holding input.
  const sim = new YardSim([-4, 0, -6], E);
  for (let i = 0; i < 30; i++) sim.frame(DT, it({ moveZ: 1 }));
  const x0 = sim.t.sole[0];
  sim.frame(30, it({ moveZ: 1 }));
  const jump = sim.t.sole[0] - x0;
  rec('A0', 'A0-04', 'Suspended tab (30 s frame, no blur): no catch-up teleport', jump < SPEED.jog * DT * 1.5, `≤ one tick of travel (${f(SPEED.jog * DT)} m)`, `travel in resume frame = ${f(jump)} m`);
}

// ═════ M01 (capsule part): endpoints at 30/60/120 fps ═════
for (const g of ['walk', 'jog', 'sprint'] as const) {
  const id = `m01_${g}`;
  const runs = [30, 60, 120].map((fps) => ({ fps, ...runReplay(id, 1 / fps) }));
  const spread = Math.max(...runs.flatMap((a) => runs.map((b) => dist(a.end, b.end))));
  // steady-state speed oscillation in the middle of the hold at 60 fps
  const r60 = runs[1];
  const holdTicks = Math.round(replayById(id)!.segs[0].dur / DT);
  const win = r60.trace.slice(Math.round(holdTicks * 0.4), Math.round(holdTicks * 0.9)).map((s) => s.actualSpeed);
  const mean = win.reduce((a, b) => a + b, 0) / win.length;
  const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / win.length);
  const target = SPEED[g];
  rec('M01', `M01-${g}`, `Fixed-input ${g}: capsule endpoints at 30/60/120 fps`, spread <= 0.1, 'endpoint spread ≤ 0.10 m', `ends ${runs.map((r) => `${r.fps}fps x=${f(r.end[0])}`).join(', ')}; spread ${f(spread)} m`, id);
  rec('M01', `M01-${g}-speed`, `${g}: steady speed and no oscillation`, Math.abs(mean - target) < 0.01 && sd < 0.01, `${target} m/s, σ < 0.01`, `mean ${f(mean)} m/s, σ ${f(sd, 4)}`, id);
}
for (const g of ['walk', 'jog', 'sprint'] as const) {
  // Live input is sampled per display frame: a release can land up to one frame late.
  const id = `m01_${g}`;
  const ends = [30, 60, 120].map((fps) => runReplay(id, 1 / fps, 'frame').end);
  const spread = Math.max(...ends.flatMap((a) => ends.map((b) => dist(a, b))));
  const bound = SPEED[g] / 30 + 0.01; // one 30 fps frame of travel
  rec('M01', `M01-live-${g}`, `${g}, frame-sampled live input at 30/60/120 fps (informative)`, spread <= bound, `≤ one 30 fps frame of travel (${f(bound)} m)`, `spread ${f(spread)} m`, id);
}
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const a = runReplay('m01_jog', 1 / 60).end;
  const b = runReplay('m01_jog', () => 1 / (30 + rnd() * 114)).end;
  rec('M01', 'M01-jitter', 'Fixed-step playback with jittered frame times (30–144 fps)', dist(a, b) <= 1e-9, 'identical to 60 fps run', `Δ ${f(dist(a, b), 6)} m`, 'm01_jog');
}
rec('M01', 'M01-feet', 'Planted-foot drift ≤0.04 m, no mirrored knee', null, 'needs rig + contact-tagged gait clips', 'UNVERIFIED: no skinned courier or clips supplied (A1 open)');

// ═════ M02 (capsule part) ═════
{
  const { trace, segAtTick } = runReplay('m02_crouch_tunnel');
  const inside = trace.filter((s) => s.sole[0] > TUNNEL.x0 - CAPSULE.radius && s.sole[0] < TUNNEL.x1 + CAPSULE.radius);
  const maxTop = Math.max(...inside.map((s) => s.sole[1] + (s.crouched ? CAPSULE.crouchHeight : CAPSULE.height)));
  const refused = trace.some((s, i) => segAtTick[i] === 2 && s.standBlocked && s.crouched);
  const stoodAfter = !trace[trace.length - 1].crouched;
  const settled = trace.filter((s) => s.state === 'ground').map((s) => s.sole[1]);
  const soleDev = Math.max(...settled.map((y) => Math.abs(y - CAPSULE.skin)));
  rec('M02', 'M02-crouch', 'Crouch under 1.40 m ceiling; stand refused inside; stands after exit', maxTop <= TUNNEL.underside + 0.001 && refused && stoodAfter, 'capsule top ≤ 1.40 inside; stand refused; stands outside', `max top inside ${f(maxTop)} m; refused=${refused}; standing at end=${stoodAfter}`, 'm02_crouch_tunnel');
  rec('M02', 'M02-sole', 'Sole height when settled (crouch resize keeps soles in place)', soleDev <= 0.03, '|sole − floor| ≤ 0.03 m', `max deviation ${f(soleDev, 4)} m (skin ${CAPSULE.skin})`, 'm02_crouch_tunnel');
}
{
  const { trace } = runReplay('m02_jump_spam');
  const firstLand = trace.findIndex((s, i) => i > 15 && s.landedThisTick);
  const jumpsBeforeLand = trace[firstLand - 1].jumps;
  const apex = Math.max(...trace.slice(0, firstLand).map((s) => s.sole[1])) - CAPSULE.skin;
  const theory = MOTOR.jumpImpulse ** 2 / (2 * -MOTOR.gravity);
  rec('M02', 'M02-nodouble', 'Repeated jump presses in air: one jump only', jumpsBeforeLand === 1 && trace[trace.length - 1].jumps === 2, '1 jump per ground contact (2 in script)', `jumps before first landing=${jumpsBeforeLand}, total=${trace[trace.length - 1].jumps}`, 'm02_jump_spam');
  rec('M02', 'M02-apex', 'Jump apex', Math.abs(apex - theory) < 0.02, `≈${f(theory)} m (5.4²/2·17)`, `${f(apex)} m`, 'm02_jump_spam');
}
{
  // Coyote time: walk off the 2 m platform top of ramp_30.
  const top = RAMP_X0 + RAMP_RISE / Math.tan(deg(30));
  const run = (pressAfter: number | null) => {
    const sim = new YardSim([top + 0.6, RAMP_RISE, -5], E);
    let left = -1;
    for (let i = 0; i < 120; i++) {
      const press = left >= 0 && pressAfter !== null && i >= left + pressAfter && i < left + pressAfter + 2;
      const t = sim.tick(it({ moveZ: 1, gait: 'walk', jump: press }));
      if (left < 0 && t.state !== 'ground' && i > 5) left = i;
    }
    return sim.t.jumps;
  };
  const inWin = run(3);
  const outWin = run(9);
  rec('M02', 'M02-coyote', 'Coyote 80 ms: jump 50 ms after leaving edge; refused at 150 ms', inWin === 1 && outWin === 0, '50 ms → jump; 150 ms → none', `50 ms jumps=${inWin}; 150 ms jumps=${outWin}`);
}
{
  // Jump buffer 100 ms.
  const land = (() => {
    const sim = new YardSim([-6, 0, -10], E);
    for (let i = 0; i < 10; i++) sim.tick(it());
    sim.tick(it({ jump: true }));
    for (let i = 1; i < 120; i++) if (sim.tick(it()).landedThisTick) return i;
    return -1;
  })();
  const run = (early: number) => {
    const sim = new YardSim([-6, 0, -10], E);
    for (let i = 0; i < 10; i++) sim.tick(it());
    sim.tick(it({ jump: true }));
    for (let i = 1; i < 120; i++) sim.tick(it({ jump: i >= land - early && i < land - early + 2 }));
    return sim.t.jumps;
  };
  const inB = run(5);
  const outB = run(12);
  rec('M02', 'M02-buffer', 'Jump buffer 100 ms: press 83 ms before landing jumps; 200 ms does not', inB === 2 && outB === 1, '83 ms → 2 jumps; 200 ms → 1', `83 ms → ${inB}; 200 ms → ${outB} (landing tick ${land})`);
}
{
  const { trace, segAtTick } = runReplay('m02_precision');
  const steady = (seg: number) => {
    const w = trace.filter((_, i) => segAtTick[i] === seg).slice(40);
    return w.reduce((a, s) => a + s.actualSpeed, 0) / w.length;
  };
  const back = steady(0),
    strR = steady(1),
    strL = steady(2);
  const turnRates = trace.slice(1).map((s, i) => Math.abs(Math.atan2(Math.sin(s.yaw - trace[i].yaw), Math.cos(s.yaw - trace[i].yaw))) / DT);
  const maxTurn = (Math.max(...turnRates) * 180) / Math.PI;
  const yawEnd = trace[trace.length - 1].yaw;
  rec('M02', 'M02-precision', 'Precision mode back / strafe speeds, facing held', Math.abs(back - SPEED.reverse) < 0.02 && Math.abs(strR - SPEED.strafe) < 0.02 && Math.abs(strL - SPEED.strafe) < 0.02, `back ${SPEED.reverse}, strafe ${SPEED.strafe} m/s`, `back ${f(back)}, strafe R ${f(strR)}, L ${f(strL)}`, 'm02_precision');
  rec('M02', 'M02-turn', 'Free-mode 180° turn respects 480°/s cap', maxTurn <= 480.5 && Math.abs(Math.abs(yawEnd) - Math.PI / 2) < 0.02, 'peak ≤ 480°/s, ends facing −X', `peak ${f(maxTurn, 1)}°/s, final yaw ${f((yawEnd * 180) / Math.PI, 1)}°`, 'm02_precision');
}
{
  const { trace } = runReplay('m02_door_lintel');
  const maxTop = Math.max(...trace.map((s) => s.sole[1] + CAPSULE.height));
  const hit = trace.some((s) => s.ceilingHit);
  const through = trace[trace.length - 1].sole[0] > 6;
  rec('M02', 'M02-lintel', 'Door: open with E, jump under 1.95 m lintel, walk through', maxTop <= 1.95 + 0.001 && hit && through, 'head ≤ 1.95 m, ceiling contact, passes door', `max head ${f(maxTop)} m; ceiling hit=${hit}; through=${through}`, 'm02_door_lintel');
}
rec('M02', 'M02-pose', 'No bind-pose pop or hyperextended leg', null, 'needs rig + clips', 'UNVERIFIED: no rig (A1 open)');

// ═════ M03 ═════
for (const s of STEPS) {
  const obs: string[] = [];
  let ok = true;
  for (const h of [0, 30, -30]) {
    const { trace, end } = runReplay(`m03_${s.id}_h${h}`);
    const maxY = Math.max(...trace.map((t) => t.sole[1])) - CAPSULE.skin;
    const maxX = Math.max(...trace.map((t) => t.sole[0]));
    const up = maxY > s.h - 0.03;
    const backDown = Math.abs(end[1] - CAPSULE.skin) < 0.03;
    const pass = s.expect === 'pass' ? up && backDown : !up && maxX < 3 - CAPSULE.radius + 0.001 && maxY < 0.03;
    ok &&= pass;
    obs.push(`${h}°: top ${f(maxY)}${s.expect === 'pass' ? `, reverse ends y=${f(end[1] - CAPSULE.skin)}` : `, max x ${f(maxX)}`}`);
  }
  rec('M03', `M03-${s.id}`, `Step ${s.h} m at 0°/±30° and reverse`, ok, s.expect === 'pass' ? `climbs to ${s.h}, walks back down` : 'rejected: no rise, stops at riser', obs.join('; '), `m03_${s.id}_h0`);
}
{
  const { trace, end } = runReplay('m03_stair_narrow');
  const maxY = Math.max(...trace.map((t) => t.sole[1])) - CAPSULE.skin;
  rec('M03', 'M03-stair', 'Marked stair: 4 × 0.28 m risers, 0.20 m tread', maxY > 1.12 - 0.03 && Math.abs(end[1] - CAPSULE.skin) < 0.03, 'reaches 1.12 m, walks back down', `top ${f(maxY)} m, end y ${f(end[1] - CAPSULE.skin)}`, 'm03_stair_narrow');
}
{
  const r30 = runReplay('m03_ramp_30_climb').trace;
  const r44 = runReplay('m03_ramp_44_climb').trace;
  const r52 = runReplay('m03_ramp_52_climb').trace;
  const top = (t: Snap[]) => Math.max(...t.map((s) => s.sole[1])) - CAPSULE.skin;
  rec('M03', 'M03-ramp-climb', '30° climbable; 44° and 52° not climbable', top(r30) > RAMP_RISE - 0.03 && top(r44) < 0.1 && top(r52) < 0.1, '30° reaches 2.0 m; 44°/52° gain < 0.10 m', `30° ${f(top(r30))}; 44° ${f(top(r44))}; 52° ${f(top(r52))}`, 'm03_ramp_30_climb');
  const st = (id: string) => {
    const t = runReplay(id).trace;
    const settle = t.slice(30);
    return { drift: dist(settle[0].sole, settle[settle.length - 1].sole), fell: t[0].sole[1] - t[t.length - 1].sole[1], state: t[t.length - 1].state };
  };
  const s30 = st('m03_ramp_30_stand'),
    s44 = st('m03_ramp_44_stand'),
    s52 = st('m03_ramp_52_stand');
  rec('M03', 'M03-ramp-stand', 'Stand still: 30° stable, 44° stable (no slide below 48°), 52° slides', s30.drift < 0.02 && s44.drift < 0.02 && s52.fell > 0.9, '30°/44° drift < 0.02 m; 52° slides down', `30° drift ${f(s30.drift, 4)}; 44° drift ${f(s44.drift, 4)}; 52° descended ${f(s52.fell)} m`, 'm03_ramp_52_stand');
}
for (const id of ['m03_wall_press', 'm03_wall_press_30']) {
  const { trace } = runReplay(id);
  const face = 18.0;
  const maxX = Math.max(...trace.map((s) => s.sole[0]));
  const maxY = Math.max(...trace.map((s) => s.sole[1])) - CAPSULE.skin;
  const last = trace.slice(-60);
  const pressSpeed = Math.max(...last.map((s) => s.actualSpeed));
  const pen = maxX - (face - CAPSULE.radius - CAPSULE.skin);
  rec('M03', `M03-${id.replace('m03_', '')}`, id.endsWith('30') ? 'Press into wall at 30° for 3 s (slides into corner)' : 'Press into wall head-on for 3 s', pen <= 0.001 && maxY < 0.03 && pressSpeed < 0.05, 'no penetration, no climb, resolved speed → 0', `penetration ${f(pen, 4)} m; max rise ${f(maxY, 4)}; resolved speed last 1 s ≤ ${f(pressSpeed)} m/s`, id);
}

// ═════ M04 camera (capsule-level) ═════
{
  const camCase = (name: string, sole: Vec3, yaw: number, pitch: number, openDoor = false) => {
    const sim = new YardSim(sole, E);
    if (openDoor) {
      sim.motor.teleport([3.6, 0, -19], E);
      sim.tick(it({ interact: true }));
      for (let i = 0; i < 90; i++) sim.tick(it());
      sim.motor.teleport(sole, E);
    }
    for (let i = 0; i < 5; i++) sim.tick(it());
    const cam = new CameraRig(sim.yard, sim.motor.collider);
    cam.yaw = yaw;
    cam.pitch = pitch;
    cam.arm = CAMERA.armLength; // worst case: arm fully out when the wall appears
    const p = cam.update(DT, sim.motor.sole, false);
    const R = sim.yard.R;
    const piv = { x: p.pivot[0], y: p.pivot[1], z: p.pivot[2] };
    const d = [p.eye[0] - p.pivot[0], p.eye[1] - p.pivot[1], p.eye[2] - p.pivot[2]];
    const L = Math.hypot(d[0], d[1], d[2]);
    const los = sim.yard.world.castRay(new R.Ray(piv, { x: d[0] / L, y: d[1] / L, z: d[2] / L }), L, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, sim.motor.collider);
    let inside = false;
    sim.yard.world.intersectionsWithShape({ x: p.eye[0], y: p.eye[1], z: p.eye[2] }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(0.1), () => ((inside = true), false), R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, sim.motor.collider);
    const ok = !los && !inside && p.arm < CAMERA.armLength;
    rec('M04', `M04-${name}`, `Camera ${name}: retract same frame, no view through geometry`, ok, 'arm < 3.1 on first frame; clear line pivot→eye; eye not inside geometry', `arm ${f(p.arm)} m (hit ${p.hit}); LOS blocked=${!!los}; eye inside=${inside}`);
    return { sim, cam };
  };
  const { sim, cam } = camCase('wall', [17.4, 0, -1], -E, 0.25);
  camCase('corner', [17.5, 0, 1.6], (-3 * Math.PI) / 4, 0.25);
  camCase('eave', [4.5, 0, 26], -E, 0.5);
  camCase('doorway', [5.0, 0, -19], E + 1.0, 0.2, true);
  // Recovery: step away from the wall and measure ease-back.
  sim.motor.teleport([-6, 0, -6], E);
  sim.yard.world.step();
  let t = 0;
  while (cam.update(DT, sim.motor.sole, false).arm < 0.97 * CAMERA.armLength && t < 2) t += DT;
  rec('M04', 'M04-recover', 'Camera eases back out after leaving the wall', t <= CAMERA.easeBackS + 0.02, `≥97% arm within ${CAMERA.easeBackS} s`, `${f(t)} s`);
  rec('M04', 'M04-ui150', 'Repeat at 150% UI; HUD does not obscure landing', null, 'manual check in browser at 150% zoom', 'UNVERIFIED: needs human visual review on target display');
}

// ═════ M05 (query only) ═════
{
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
  const standQuery = (z: number, n = 20) => {
    const sim = new YardSim([-6, 0, -6], E);
    let ok = 0;
    const reasons = new Map<string, number>();
    for (let i = 0; i < n; i++) {
      const pos: Vec3 = [CLIMB_X - CAPSULE.radius - CAPSULE.skin - 0.15 + rnd() * 0.08, CAPSULE.skin, z + rnd() * 0.5];
      const r = queryLedge(sim.yard, pos, E + deg(10) * rnd(), sim.motor.collider);
      if (r.ok) ok++;
      else reasons.set(r.reason.replace(/[0-9.]+/g, '#'), (reasons.get(r.reason.replace(/[0-9.]+/g, '#')) ?? 0) + 1);
    }
    return { ok, reasons: [...reasons].map(([k, v]) => `${k}×${v}`).join(', ') };
  };
  const jumpQuery = (z: number, n = 20, yawFix = E) => {
    let ok = 0;
    const reasons = new Map<string, number>();
    for (let i = 0; i < n; i++) {
      const sim = new YardSim([CLIMB_X - 0.9 + rnd() * 0.1, 0, z + rnd() * 0.5], yawFix + deg(8) * rnd());
      let eligible = false;
      const seen = new Set<string>();
      for (let k = 0; k < 60; k++) {
        const t = sim.tick(it({ camYaw: sim.motor.yaw, moveZ: k < 30 ? 1 : 0, gait: 'walk', jump: k === 14 || k === 15 }));
        if (t.state === 'air') {
          const r = queryLedge(sim.yard, t.sole, t.yaw, sim.motor.collider);
          if (r.ok) eligible = true;
          else if (!/no wall/.test(r.reason)) seen.add(r.reason.replace(/[0-9.]+/g, '#'));
        }
      }
      if (eligible) ok++;
      else for (const k of seen) reasons.set(k, (reasons.get(k) ?? 0) + 1);
    }
    return { ok, reasons: [...reasons].map(([k, v]) => `${k}×${v}`).join(', ') };
  };
  const low = standQuery(LIPS.low.z);
  rec('M05', 'M05-q-low', 'Reachable 1.80 m lip from standing (20 jittered attempts)', low.ok >= 19, '≥19/20 eligible', `${low.ok}/20 ${low.reasons}`);
  const roofStand = standQuery(LIPS.roof.z);
  rec('M05', 'M05-q-roof-stand', '2.60 m roof from standing is out of reach', roofStand.ok === 0, '0/20', `${roofStand.ok}/20 (${roofStand.reasons})`);
  const roofJump = jumpQuery(LIPS.roof.z);
  rec('M05', 'M05-q-roof-jump', '2.60 m open roof becomes eligible during a real jump', roofJump.ok >= 19, '≥19/20 eligible at some airborne tick', `${roofJump.ok}/20 ${roofJump.reasons}`);
  const over = jumpQuery(LIPS.over.z);
  rec('M05', 'M05-q-over', 'Overreach 3.40 m lip refused even at apex', over.ok === 0, '0/20', `${over.ok}/20 (${over.reasons})`);
  const blocked = jumpQuery(LIPS.blocked.z);
  rec('M05', 'M05-q-blocked', 'Blocked roof (no clearance behind lip) refused', blocked.ok === 0, '0/20', `${blocked.ok}/20 (${blocked.reasons})`);
  const angled = standQuery(ANGLED.center[2]);
  rec('M05', 'M05-q-angled', 'Angled edge (50° to approach) refused', angled.ok === 0, '0/20', `${angled.ok}/20 (${angled.reasons})`);
  // Aligned approach to the angled wall (face normal points along local −X rotated 50°) should be eligible.
  {
    const sim = new YardSim([-6, 0, -6], E);
    const c = Math.cos(ANGLED.rotY),
      s = Math.sin(ANGLED.rotY);
    const nrm = { x: -c, z: s }; // face outward normal
    let ok = 0;
    for (let i = 0; i < 20; i++) {
      const off = 0.75 + rnd() * 0.04,
        lat = rnd() * 0.6;
      const face = { x: ANGLED.center[0] + -0.4 * c, z: ANGLED.center[2] - -0.4 * s };
      const pos: Vec3 = [face.x + nrm.x * off + s * lat, CAPSULE.skin, face.z + nrm.z * off + c * lat];
      const yaw = Math.atan2(-nrm.x, -nrm.z) + deg(10) * rnd();
      if (queryLedge(sim.yard, pos, yaw, sim.motor.collider).ok) ok++;
    }
    rec('M05', 'M05-q-angled-aligned', 'Same angled edge, approached square-on: eligible', ok >= 19, '≥19/20', `${ok}/20`);
  }
}

// ═════ M05 / M06 — provisional traversal (swept capsule; diagnostic paths, not authored clips) ═════
{
  let seed = 99;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
  type Run = { sim: YardSim; states: string[]; pen: number; maxStep: number; reachedHang: boolean; end: Vec3 };
  const drive = (start: Vec3, yaw: number, n: number, script: (i: number, sim: YardSim) => Partial<Intent>, onTick?: (i: number, sim: YardSim) => void): Run => {
    const sim = new YardSim(start, yaw);
    let pen = 0,
      maxStep = 0,
      reachedHang = false;
    const states: string[] = [];
    let prev = sim.motor.sole;
    for (let i = 0; i < n; i++) {
      onTick?.(i, sim);
      const t = sim.tick(it({ camYaw: yaw, ...script(i, sim) }));
      if (i > 2) maxStep = Math.max(maxStep, Math.hypot(t.sole[0] - prev.x, t.sole[1] - prev.y, t.sole[2] - prev.z));
      prev = { ...sim.motor.sole };
      if (sim.traversal.penetrating()) pen++;
      if (t.state === 'hang') reachedHang = true;
      const st = t.state;
      if (states[states.length - 1] !== st) states.push(st);
    }
    return { sim, states, pen, maxStep, reachedHang, end: [...sim.t.sole] as Vec3 };
  };
  const jumpAt = (z: number, i0 = 45) => (i: number) => ({ moveZ: i < i0 + 5 ? 1 : 0, gait: 'walk' as const, jump: i === i0 || i === i0 + 1 });
  const trial = (z: number, n = 20) => {
    let hang = 0,
      pen = 0;
    for (let k = 0; k < n; k++) {
      const r = drive([CLIMB_X - 1.6 + rnd() * 0.08, 0, z + rnd() * 0.5], E + deg(6) * rnd(), 110, jumpAt(z, 44 + Math.round(rnd() * 2)));
      if (r.reachedHang) hang++;
      pen += r.pen;
    }
    return { hang, pen };
  };
  const ok = trial(LIPS.roof.z);
  rec('M05', 'M05-catch', 'Jump → reach → catch → hang on open roof (20 jittered runs)', ok.hang >= 19 && ok.pen === 0, '≥19/20 hang, 0 penetrating ticks', `${ok.hang}/20 hang, penetrating ticks ${ok.pen}`);
  for (const [id, z, name] of [
    ['M05-catch-blocked', LIPS.blocked.z, 'blocked roof'],
    ['M05-catch-over', LIPS.over.z, 'overreach 3.40 m'],
    ['M05-catch-angled', ANGLED.center[2], 'angled edge'],
  ] as const) {
    const r = trial(z);
    rec('M05', id, `Invalid catch: ${name}`, r.hang === 0 && r.pen === 0, '0/20', `${r.hang}/20 hang, penetrating ticks ${r.pen}`);
  }
  {
    const r = drive([CLIMB_X - 1.6, 0, LIPS.roof.z], E, 240, (i) => ({ ...jumpAt(0)(i), jump: i === 45 || i === 46 || i === 130 }));
    const handsOk = (() => {
      const s2 = new YardSim([CLIMB_X - 1.6, 0, LIPS.roof.z], E);
      let worst = 0;
      for (let i = 0; i < 125; i++) {
        const t = s2.tick(it(jumpAt(0)(i)));
        if (t.state === 'hang' && t.hands) for (const h of t.hands) worst = Math.max(worst, Math.abs(h[1] - LIPS.roof.h), Math.abs(h[0] - CLIMB_X));
      }
      return worst;
    })();
    const onTop = Math.abs(r.end[1] - LIPS.roof.h - CAPSULE.skin) < 0.03 && r.end[0] > CLIMB_X + 0.2 && r.sim.t.state === 'ground';
    rec('M05', 'M05-mantle', 'Hang → explicit Space → mantle onto roof; continuous (no single-tick relocation)', onTop && r.pen === 0 && r.maxStep <= 0.12, 'standing on roof, max per-tick move ≤ 0.12 m, no penetration', `end (${r.end.map((x) => f(x, 2)).join(', ')}) ${r.sim.t.state}; max step ${f(r.maxStep)} m; penetrating ${r.pen}; ${r.states.join('→')}`);
    rec('M05', 'M05-hands', 'Hands locked to the lip while hanging', handsOk <= 0.03, '≤ 0.03 m from authored lip', `${f(handsOk, 4)} m (anchor-locked; visual hand bones need the rig)`);
  }
  {
    let okN = 0,
      pen = 0;
    for (let k = 0; k < 20; k++) {
      const r = drive([CLIMB_X - 1.2 + rnd() * 0.1, 0, LIPS.low.z + rnd() * 0.5], E + deg(8) * rnd(), 140, (i) => ({ moveZ: i < 40 ? 1 : 0, gait: 'walk', jump: i === 50 }));
      if (Math.abs(r.end[1] - LIPS.low.h - CAPSULE.skin) < 0.03) okN++;
      pen += r.pen;
    }
    rec('M05', 'M05-mantle-low', 'Space at 1.80 m wall → mantle_low (20 jittered runs)', okN >= 19 && pen === 0, '≥19/20 on top, no penetration', `${okN}/20, penetrating ticks ${pen}`);
  }
  {
    // Drop then immediate regrab attempt of the same anchor while falling past it.
    const r = drive([CLIMB_X - 1.6, 0, LIPS.roof.z], E, 200, (i) => ({ ...jumpAt(0)(i), crouch: i >= 110 && i < 112, jump: i === 45 || i === 46 }));
    const after = r.states.slice(r.states.indexOf('hang') + 1);
    const regrabbed = after.includes('hang') || after.includes('reach');
    const r2 = drive([CLIMB_X - 1.6, 0, LIPS.roof.z], E, 260, (i) => ({ ...jumpAt(0)(i), crouch: i >= 110 && i < 112, jump: i === 45 || i === 46 || i === 170 || i === 171 }));
    const regrabLater = r2.states.filter((s) => s === 'hang').length >= 2;
    rec('M05', 'M05-drop', 'C drops; same-anchor lockout blocks instant regrab; a new jump regrabs', !regrabbed && Math.abs(r.end[1] - CAPSULE.skin) < 0.03 && regrabLater && r.pen + r2.pen === 0, 'falls to ground, no auto-regrab, later jump catches', `after drop: ${after.join('→')}; later regrab=${regrabLater}`);
  }
  {
    // Interrupt the mantle 20 times with a blocker appearing in its path at a random tick.
    let safe = 0,
      interrupted = 0,
      endedInside = 0,
      outcomes = new Map<string, number>();
    for (let k = 0; k < 20; k++) {
      const at = 131 + Math.floor(((rnd() + 1) / 2) * 28); // during the rise, before the body crosses the lip
      let blocker: import('@dimforge/rapier3d-compat').Collider | null = null;
      const r = drive([CLIMB_X - 1.6, 0, LIPS.roof.z], E, 300, (i) => ({ ...jumpAt(0)(i), jump: i === 45 || i === 46 || i === 130 }), (i, sim) => {
        if (i >= at && !blocker && sim.motor.sole.x < CLIMB_X - 0.05) {
          // a moving blocker arrives on the roof while the body is still in front of the lip
          const R = sim.yard.R;
          blocker = sim.yard.world.createCollider(R.ColliderDesc.cuboid(0.4, 0.5, 1.0).setTranslation(CLIMB_X + 0.75, LIPS.roof.h + 0.5, LIPS.roof.z).setCollisionGroups(STATIC_GROUPS));
          sim.yard.owners.set(blocker.handle, 'test_blocker');
        }
      });
      const last = r.states[r.states.length - 1];
      const key = r.states.includes('mantle') ? `${last}` : 'mantle not started';
      outcomes.set(key, (outcomes.get(key) ?? 0) + 1);
      if (r.pen === 0 && (last === 'hang' || last === 'ground')) safe++;
      if (/blocked/.test(r.sim.traversal.lastEvent)) interrupted++;
      if (process.env.DOA_VERBOSE) console.log('interrupt', k, 'at', at, r.states.join('→'), r.end, 'pen', r.pen, r.sim.traversal.lastEvent, r.sim.t.groundOwner, r.sim.t.groundAngleDeg);
      if (r.sim.traversal.penetrating()) endedInside++;
    }
    rec('M06', 'M06-interrupt', 'Interrupt mantle with a blocker appearing mid-action (20×)', safe === 20 && interrupted === 20 && endedInside === 0, '20/20 interrupted; all end in valid hang or safe ground, never inside geometry', `${interrupted}/20 interrupted, ${safe}/20 safe; outcomes ${[...outcomes].map(([k, v]) => `${k}×${v}`).join(', ')}`);
  }
  {
    const r = drive([CLIMB_X - 1.2, 0, -12], E, 420, (i) => ({ moveZ: i < 25 ? 1 : i > 40 && i < 300 ? 1 : 0, gait: 'walk', jump: i === 30 }));
    const up = Math.abs(r.end[1] - 4 - CAPSULE.skin) < 0.03 && r.end[0] > CLIMB_X;
    const d = drive([CLIMB_X - 1.2, 0, -12], E, 330, (i) => ({ moveZ: i < 25 ? 1 : i > 40 && i < 120 ? 1 : i >= 130 && i < 300 ? -1 : 0, gait: 'walk', jump: i === 30 }));
    const down = d.states.includes('ladder') && Math.abs(d.end[1] - CAPSULE.skin) < 0.03;
    rec('M06', 'M06-ladder', 'Ladder: Space attaches; climb to top exits onto roof; climb down exits at bottom', up && down && r.pen + d.pen === 0 && r.maxStep <= 0.12, 'top at 4.0 m; back on ground; no penetration', `top end y ${f(r.end[1])}; bottom end y ${f(d.end[1])}; max step ${f(r.maxStep)}; penetrating ${r.pen + d.pen}`);
  }
  {
    const r = drive([CLIMB_X - 2.6, 0, -8], E, 140, (i) => ({ moveZ: i < 90 ? 1 : 0, gait: 'jog', jump: i === 46 }));
    const over = r.end[0] > CLIMB_X + 0.25 + CAPSULE.radius && r.states.includes('vault');
    rec('M06', 'M06-vault', 'Low vault over 0.75 m rail while running (clear takeoff/top/landing swept)', over && r.pen === 0 && Math.abs(r.end[1] - CAPSULE.skin) < 0.03, 'lands beyond rail, no penetration', `end x ${f(r.end[0])}; ${r.states.join('→')}; penetrating ${r.pen}`);
  }
}
{
  // Shift+W climb assist and free climb (owner-requested design change, PATHS.freeClimb).
  const sw = (start: Vec3, n: number, extra: (i: number) => Partial<Intent> = () => ({})) => {
    const sim = new YardSim(start, E);
    let pen = 0, maxY = 0, jumped = false;
    const states: string[] = [];
    for (let i = 0; i < n; i++) {
      const t = sim.tick(it({ moveZ: 1, gait: 'sprint', ...extra(i) }));
      if (sim.traversal.penetrating()) pen++;
      maxY = Math.max(maxY, t.sole[1]);
      jumped ||= t.jumpedThisTick;
      if (states[states.length - 1] !== t.state) states.push(t.state);
    }
    return { sim, pen, maxY, jumped, states, end: [...sim.t.sole] as Vec3 };
  };
  const cases: [string, string, Vec3, number, (r: ReturnType<typeof sw>) => boolean, string][] = [
    ['M06-sw-roof', 'Shift+W into 2.60 m roof: grab wall, climb, pull up (no Space)', [CLIMB_X - 3, 0, LIPS.roof.z], 260, (r) => r.maxY >= LIPS.roof.h, 'reaches roof top'],
    ['M06-sw-over', 'Shift+W into 3.40 m wall (unreachable by jump): free-climbs to top', [CLIMB_X - 3, 0, LIPS.over.z], 330, (r) => r.maxY >= LIPS.over.h, 'reaches 3.40 m top'],
    ['M06-sw-low', 'Shift+W into 1.80 m lip: mantle_low', [CLIMB_X - 3, 0, LIPS.low.z], 150, (r) => r.maxY >= LIPS.low.h, 'reaches 1.80 m top'],
    ['M06-sw-ladder', 'Shift+W into ladder: grabs, climbs, exits on top', [CLIMB_X - 3, 0, -12], 420, (r) => r.maxY >= 4.0, 'reaches 4.0 m top'],
    ['M06-sw-rail', 'Shift+W into rail: vaults', [CLIMB_X - 4, 0, -8], 100, (r) => r.states.includes('vault'), 'vault'],
    ['M06-sw-rock', 'Shift+W into rough rock: wall → shelf → step-ups to the top', [CLIMB_X - 3, 0, -16], 420, (r) => r.maxY >= 3.7, 'reaches the 3.8 m top'],
    ['M06-sw-eave', 'Shift+W under 1 m eave overhang: stays on wall, never pulls up through the roof', [2, 0, 26], 300, (r) => r.end[1] < 2.3 && r.states.includes('wallclimb'), 'on wall below the eave'],
    ['M06-sw-blocked', 'Shift+W at blocked roof: no pull-up into the blocker', [CLIMB_X - 3, 0, LIPS.blocked.z], 300, (r) => r.end[1] < LIPS.blocked.h && r.states.includes('wallclimb'), 'stays on wall below lip'],
  ];
  for (const [id, name, start, n, pass, exp] of cases) {
    const r = sw(start, n);
    rec('M06', id, name, pass(r) && r.pen === 0 && !r.jumped, `${exp}; no penetration; no jump pressed`, `max y ${f(r.maxY)}; end y ${f(r.end[1])}; penetrating ${r.pen}; ${r.states.join('→')}`);
  }
  {
    const r = sw([CLIMB_X - 3, 0, LIPS.blocked.z], 400, (i) => ({ crouch: i >= 250 && i < 252 }));
    const fellOff = r.states.slice(r.states.indexOf('wallclimb') + 1);
    const r2 = sw([-4, 0, -6], 120);
    rec('M06', 'M06-sw-letgo', 'C lets go of the wall (0.5 s no re-grab); open ground sprint never climbs', fellOff.includes('air') && r.pen === 0 && !r2.states.includes('wallclimb'), 'falls off wall; open ground: no climb', `after C: ${fellOff.join('→') || '—'}; open ground states ${r2.states.join('→')}`);
  }
}
{
  // Space while wall climbing: leap up / pull up at the top. Thin walls: up and over.
  const go = (start: Vec3, n: number, script: (i: number) => Partial<Intent>) => {
    const sim = new YardSim(start, E);
    let pen = 0, maxStep = 0, prev = { ...sim.motor.sole };
    const acts: string[] = [];
    for (let i = 0; i < n; i++) {
      const t = sim.tick(it(script(i)));
      if (sim.traversal.penetrating()) pen++;
      if (i > 2) maxStep = Math.max(maxStep, Math.hypot(t.sole[0] - prev.x, t.sole[1] - prev.y, t.sole[2] - prev.z));
      prev = { ...sim.motor.sole };
      if (t.action && acts[acts.length - 1] !== t.action) acts.push(t.action);
    }
    return { sim, pen, maxStep, acts, end: [...sim.t.sole] as Vec3 };
  };
  const lp = go([CLIMB_X - 3, 0, LIPS.over.z], 330, (i) => ({ moveZ: i < 60 ? 1 : 0, gait: 'sprint', jump: i === 80 || i === 130 || i === 180 }));
  const leaps = lp.acts.filter((a) => a === 'climb leap').length;
  rec('M06', 'M06-leap', 'Space on the wall: leaps up, then pulls up at the top (3.40 m wall, Space only after grabbing)', leaps >= 2 && Math.abs(lp.end[1] - LIPS.over.h - CAPSULE.skin) < 0.03 && lp.pen === 0 && lp.maxStep <= 0.12, '≥2 leaps, ends standing on top, no penetration, no single-tick jump', `${leaps} leaps; end y ${f(lp.end[1])}; max step ${f(lp.maxStep)}; penetrating ${lp.pen}`);
  const twSim = new YardSim([15.5, 0, -1], E);
  let twPen = 0;
  const twActs: string[] = [];
  for (let i = 0; i < 420; i++) {
    const past = twSim.motor.sole.x > 18.5 && twSim.t?.state === 'ground';
    const t = twSim.tick(it({ moveZ: past ? 0 : 1, gait: 'sprint' }));
    if (twSim.traversal.penetrating()) twPen++;
    if (t.action && twActs[twActs.length - 1] !== t.action) twActs.push(t.action);
  }
  const tw = { end: [...twSim.t.sole] as Vec3, pen: twPen, acts: twActs };
  {
    // Assassin's Creed-style: climb the eave house wall, Space under the roof leaps up and out to the eave lip, hang, W pulls up.
    const ev = go([3.0, 0, 26], 420, (i) => ({ moveZ: i < 150 || (i > 220 && i < 300) ? 1 : 0, gait: i < 60 ? 'sprint' : 'jog', jump: i === 160 }));
    const hung = ev.acts.includes('leap to lip') && ev.acts.includes('hang');
    rec('M06', 'M06-eave', 'Under an overhang: Space leaps out to the eave lip, hangs, W pulls onto the roof', hung && Math.abs(ev.end[1] - 2.5 - CAPSULE.skin) < 0.05 && ev.pen === 0 && ev.maxStep <= 0.12, 'leap to lip → hang → on the 2.5 m roof, no penetration', `end (${ev.end.map((x) => f(x, 2)).join(', ')}); penetrating ${ev.pen}; max step ${f(ev.maxStep)}; ${ev.acts.join('→')}`);
  }
  {
    // Outside corner: climb the corner block's west face, hold D (right) → swing round onto the north/south face.
    const oc = go([37.5, 0, -6], 360, (i) => ({ moveZ: i < 60 ? 1 : i < 100 ? 1 : 0, moveX: i >= 100 ? 1 : 0, gait: i < 60 ? 'sprint' : 'walk' }));
    rec('M06', 'M06-corner-out', 'Climbing sideways round an outside corner onto the next face', oc.acts.includes('outside corner') && oc.pen === 0 && oc.maxStep <= 0.12, 'outside corner seen, no penetration, no snap', `${oc.acts.join('→')}; end (${oc.end.map((x) => f(x, 2)).join(', ')}); penetrating ${oc.pen}; max step ${f(oc.maxStep)}`);
    // Alley: face wall A (south), climb, Space+S → wall B; then D toward the east end → inside corner onto the end wall.
    const W = (i: number) => i;
    const al = (() => {
      const sim = new YardSim([40, 0, 11.3], Math.PI);
      let pen = 0, maxStep = 0, prev = { ...sim.motor.sole };
      const acts: string[] = [];
      for (let i = 0; i < 520; i++) {
        const sc: Partial<Intent> = i < 50 ? { moveZ: 1, gait: 'sprint', camYaw: Math.PI } : i < 90 ? { moveZ: 1, gait: 'walk', camYaw: Math.PI } : i < 96 ? { moveZ: -1, jump: true, camYaw: Math.PI } : i < 140 ? { camYaw: Math.PI } : { moveX: -1, gait: 'walk', camYaw: Math.PI };
        const t = sim.tick(it(sc));
        if (sim.traversal.penetrating()) pen++;
        if (i > 2) maxStep = Math.max(maxStep, Math.hypot(t.sole[0] - prev.x, t.sole[1] - prev.y, t.sole[2] - prev.z));
        prev = { ...sim.motor.sole };
        if (t.action && acts[acts.length - 1] !== t.action) acts.push(t.action);
      }
      void W;
      return { acts, pen, maxStep, end: [...sim.t.sole] };
    })();
    rec('M06', 'M06-walljump', 'Alley: Space+S leaps to the wall behind; sideways into the end wall takes the inside corner', al.acts.includes('wall jump back') && al.acts.includes('inside corner') && al.pen === 0 && al.maxStep <= 0.12, 'wall jump back → inside corner, no penetration', `${al.acts.join('→')}; end (${al.end.map((x) => f(x, 2)).join(', ')}); penetrating ${al.pen}; max step ${f(al.maxStep)}`);
  }
  rec('M06', 'M06-over', 'Thin 3 m wall (0.4 m): climbs up and over, lands on the far side', tw.end[0] > 18.4 && Math.abs(tw.end[1] - CAPSULE.skin) < 0.03 && tw.pen === 0, 'ends on the ground beyond the wall', `end (${tw.end.map((x) => f(x, 2)).join(', ')}); penetrating ${tw.pen}; ${tw.acts.join('→')}`);
}
{
  // Crawl gap 0.85 m: crawl (Z) gets through; crouch alone is blocked at the entrance.
  const run = (crawl: boolean) => {
    const sim = new YardSim([1.2, 0, -25], E);
    let pen = 0;
    for (let i = 0; i < 900; i++) {
      sim.tick(it({ moveZ: 1, gait: 'walk', crouch: true, crawl } as Partial<Intent>));
      if (sim.traversal.penetrating()) pen++;
    }
    return { end: [...sim.t.sole] as Vec3, pen, crawling: sim.motor.crawling };
  };
  const cr = run(true), cu = run(false);
  rec('M02', 'M02-crawl', 'Crawl gap 0.85 m: Z crawls through, crouch is refused at the entrance', cr.end[0] > 8.3 && cu.end[0] < 3.0 && cr.pen === 0, 'crawl exits beyond x 8.3; crouch stops before x 3.0', `crawl end x ${f(cr.end[0])}; crouch end x ${f(cu.end[0])}; penetrating ${cr.pen}`);
  // Releasing crawl inside the gap must not rise into the ceiling.
  const sim = new YardSim([1.2, 0, -25], E);
  for (let i = 0; i < 330; i++) sim.tick(it({ moveZ: 1, gait: 'walk', crouch: true, crawl: true } as Partial<Intent>));
  for (let i = 0; i < 60; i++) sim.tick(it({ crouch: false, crawl: false } as Partial<Intent>));
  rec('M02', 'M02-crawl-refuse', 'Release crawl under the 0.85 m gap: stays crawling until clear', sim.motor.crawling && !sim.traversal.penetrating(), 'still crawling, no overlap', `x ${f(sim.t.sole[0])}; crawling ${sim.motor.crawling}`);
}
{
  // Sprint + Ctrl: slide under the 0.85 m gap; Ctrl held → ends prone; crawl out the far side.
  const sim = new YardSim([-4, 0, -25], E);
  let pen = 0, slid = false, minProne = 99, slideStartX = 0;
  let seq = 0, at = 0;
  for (let i = 0; i < 900; i++) {
    const x = sim.motor.sole.x;
    if (!seq && x > 0.6) (seq = 1), (slideStartX = x), (at = i);
    // live input: Ctrl down while sprinting = slide; still held after 0.35 s = prone
    const t = sim.tick(it({ moveZ: 1, gait: 'sprint', crouch: !!seq, crawl: !!seq && i - at >= 21, slideSeq: seq } as Partial<Intent>));
    slid ||= !!t.sliding;
    if (sim.traversal.penetrating()) pen++;
  }
  const end = sim.t.sole;
  rec('M02', 'M02-slide', 'Sprint + Ctrl slides under the 0.85 m gap; holding Ctrl ends prone; crawls out', slid && end[0] > 8.3 && pen === 0 && sim.motor.crawling, 'slide seen, exits beyond x 8.3 prone, no penetration', `slide from x ${f(slideStartX)}; end x ${f(end[0])}; prone ${sim.motor.crawling}; penetrating ${pen}`);
  // Dodge: double-tap Space with D held: rolls right ≥ 2 m within 0.6 s and ends standing.
  const d = new YardSim([0, 0, 4], E);
  for (let i = 0; i < 20; i++) d.tick(it({}));
  const p0 = [...d.t.sole];
  let dodged = false;
  for (let i = 0; i < 40; i++) {
    const t = d.tick(it({ moveX: 1, jump: i < 4 || (i >= 10 && i < 14), dodgeSeq: i >= 10 ? 1 : 0 } as Partial<Intent>));
    dodged ||= !!t.dodging;
  }
  for (let i = 0; i < 30; i++) d.tick(it({}));
  const moved = Math.hypot(d.t.sole[0] - p0[0], d.t.sole[2] - p0[2]);
  rec('M01', 'M01-dodge', 'Double-tap Space + D: dodge roll to the right, ends standing', dodged && moved > 2.0 && !d.motor.crouched && d.t.state === 'ground', 'roll ≥ 2 m, standing after', `moved ${f(moved)} m; crouched ${d.motor.crouched}; state ${d.t.state}`);
  // Parry: left click opens a short active window, then recovers.
  const pp = new YardSim([0, 0, 4], E);
  const states: string[] = [];
  for (let i = 0; i < 40; i++) {
    const t = pp.tick(it({ parrySeq: i >= 5 ? 1 : 0 } as Partial<Intent>));
    const st = t.parry ?? 'none';
    if (states[states.length - 1] !== st) states.push(st);
  }
  rec('M01', 'M01-parry', 'Left click: parry stance with an active window (enemies arrive with combat)', states.join('→') === 'none→recover→active→recover→none', 'none→recover→active→recover→none', states.join('→'));
}
{
  // Swim: float at the surface, tap Ctrl to dive, look down + W to go deep, Space up, surface, swim east, climb out onto the landing.
  const P = POOL;
  const cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2;
  const sim = new YardSim([cx, 1.0, cz], E);
  const states = new Set<string>();
  let floatErr = 9, minY = 9, pen = 0, surfacedAfterDive = false, dived = false;
  let outAt: number[] | null = null;
  for (let i = 0; i < 1500; i++) {
    let sc: Partial<Intent> = {};
    if (i < 80) sc = {};
    else if (i < 90) sc = { crouch: true }; // tap Ctrl: dive
    else if (i < 200) sc = { crouch: true, moveZ: 1, camPitch: 1.0 };
    else if (i < 400) sc = { crouch: true, jump: true };
    else sc = { crouch: true, moveZ: 1, gait: 'jog' };
    const t = sim.tick(it(sc));
    states.add(t.state);
    if (i === 75) floatErr = Math.abs(t.sole[1] - (P.surface - ASSUMPTIONS.swimFloatDepth));
    if (t.state === 'underwater') dived = true;
    if (dived && t.state === 'swim') surfacedAfterDive = true;
    minY = Math.min(minY, t.sole[1]);
    if (sim.traversal.penetrating()) pen++;
    if (t.state === 'ground' && t.sole[1] > 2.5 && !outAt) outAt = [...t.sole];
  }
  const end = outAt ?? sim.t.sole;
  rec('M07', 'M07-swim', 'Deep pool: float, dive (Ctrl), swim down (camera pitch), rise (Space), surface, climb out at the edge', floatErr < 0.06 && minY < 0.5 && surfacedAfterDive && !!outAt && pen === 0, 'float within 6 cm, dives below 0.5 m, surfaces, ends standing out of the water', `float err ${f(floatErr)}; deepest sole ${f(minY)}; surfaced ${surfacedAfterDive}; out at (${end.map((x) => f(x, 2)).join(', ')}); states ${[...states].join(',')}; penetrating ${pen}`);
  // Dive from the tower board: run off, enter the water fast → goes under, then comes up.
  const d = new YardSim([cx, 4.62, P.z1 - 0.2], Math.PI);
  let under = false, up = false, entrySpeed = 0;
  for (let i = 0; i < 600; i++) {
    const t = d.tick(it({ moveZ: i < 60 ? 1 : 0, gait: 'jog', camYaw: Math.PI }));
    if (t.state === 'air') entrySpeed = Math.max(entrySpeed, -t.vel[1]);
    if (t.state === 'underwater') under = true;
    if (under && t.state === 'swim') up = true;
  }
  rec('M07', 'M07-dive', 'Run off the 4.5 m diving board: enters fast, goes under, comes back up', under && up, 'underwater after entry, then surface swim', `entry speed ${f(entrySpeed)} m/s; underwater ${under}; surfaced ${up}; end y ${f(d.t.sole[1])}`);
}
rec('M05', 'M05-visual', 'Catch/hang/mantle with authored clips: hand bones planted, no root snap', null, 'authored ledge_reach/hang/mantle clips + baked pelvis curves', 'UNVERIFIED: physics above uses provisional paths; visual acceptance needs the rig (A1/A3)');
rec('M06', 'M06-rock', 'Rough rock hold chain with hand-contact clips', null, 'hold-contact clips', 'UNVERIFIED: free climb covers the rock physically (M06-sw-rock); authored hold-to-hold motion needs clips');
rec('M06', 'M06-save', 'Save while hanging reloads at safe anchor', null, 'save system (ticket E)', 'UNVERIFIED: persistence not in scope until ticket E');
{
  // Door leaf waits when blocked.
  const sim = new YardSim([5.55, 0, -19.05], -E);
  for (let i = 0; i < 3; i++) sim.tick(it({ camYaw: -E }));
  const p0 = [...sim.t.sole] as Vec3;
  sim.tick(it({ camYaw: -E, interact: true }));
  let blockedSeen = false;
  for (let i = 0; i < 120; i++) {
    sim.tick(it({ camYaw: -E }));
    blockedSeen ||= sim.yard.doors[0].blocked;
  }
  const yawStuck = sim.yard.doors[0].yaw;
  const moved = dist(p0, sim.t.sole as Vec3);
  sim.motor.teleport([3.5, 0, -19], E);
  for (let i = 0; i < 120; i++) sim.tick(it());
  const done = Math.abs(sim.yard.doors[0].yaw - sim.yard.doors[0].def.openYaw) < 1e-6;
  rec('A0', 'A0-door', 'Hinged leaf waits while the capsule is in its swing, then completes', blockedSeen && moved < 0.001 && yawStuck < sim.yard.doors[0].def.openYaw && done, 'leaf stops, capsule not pushed, opens once clear', `blocked=${blockedSeen}, leaf held at ${f((yawStuck * 180) / Math.PI, 1)}°, capsule moved ${f(moved, 4)} m, completed=${done}`);
}
{
  const sim = new YardSim([1.0, 0, 19], E);
  let wadeIn = false;
  for (let i = 0; i < 420; i++) {
    const t = sim.tick(it({ moveZ: 1, gait: 'walk' }));
    if (t.sole[0] > 3 && t.sole[0] < 7) wadeIn ||= t.wading;
  }
  const outAfter = !sim.t.wading && sim.t.sole[0] > 8;
  rec('A0', 'A0-water', 'Shallow water 0.45 m raises wade flag, clears on exit (hysteresis)', wadeIn && outAfter, 'wading inside, not after exit', `wading inside=${wadeIn}; after exit=${!outAfter ? 'still wading' : 'clear'}`);
  rec('A0', 'A0-swim', 'Swim on buoyancy threshold', null, 'buoyancy threshold + swim clips', 'UNVERIFIED: threshold not specified; no swim clips');
}

// ═════ report ═════
const counts = results.reduce((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {} as Record<string, number>);
let commit = 'uncommitted';
try {
  commit = execSync('git rev-parse --short HEAD').toString().trim() + (execSync('git status --porcelain').toString().trim() ? '+dirty' : '');
} catch {}
const env = { node: process.version, os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model ?? '?', physicsHz: 1 / DT, commit, date: new Date().toISOString() };
mkdirSync('evidence', { recursive: true });
writeFileSync('evidence/test-report.json', JSON.stringify({ env, counts, results }, null, 2));
const md = [
  `# DESERTS OF ARABIA — A0 movement test report`,
  ``,
  `Commit \`${env.commit}\` · ${env.date} · Node ${env.node} · ${env.os} · ${env.cpu} · physics ${env.physicsHz} Hz (headless Rapier, no renderer)`,
  ``,
  `**${counts.PASS ?? 0} pass · ${counts.FAIL ?? 0} fail · ${counts.UNVERIFIED ?? 0} unverified**`,
  ``,
  `| Gate | ID | Test | Status | Expected | Observed | Replay |`,
  `|---|---|---|---|---|---|---|`,
  ...results.map((r) => `| ${r.gate} | ${r.id} | ${r.name} | ${r.status} | ${r.expected} | ${r.observed.replace(/\|/g, '/')} | ${r.replay ?? ''} |`),
].join('\n');
writeFileSync('evidence/test-report.md', md + '\n');
for (const r of results) console.log(`${r.status.padEnd(10)} ${r.id.padEnd(22)} ${r.observed}`);
console.log(counts);
if (counts.FAIL) process.exitCode = 1;
