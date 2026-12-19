// Road combat checks (headless): parry → stagger, strike a staggered bandit, undefended blows, dodge roll,
// winning a fight, being beaten down, getting away on Ash, and the road event that starts it.
export {};
process.env.DOA_MAP = 'reedbank';
await import('../src/simulation/reedbank');
const { initPhysics } = await import('../src/simulation/world');
const { YardSim } = await import('../src/simulation/yardSim');
const { neutralIntent } = await import('../src/input/intent');
const { Game } = await import('../src/game/game');
const S = await import('../src/game/state');
const { COMBAT } = await import('../src/game/combat');
const { wildHeight } = await import('../src/simulation/world2');
await initPhysics();

const results: { id: string; pass: boolean; detail: string }[] = [];
const rec = (id: string, pass: boolean, detail: string) => {
  results.push({ id, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id.padEnd(22)} ${detail}`);
};
const X = 150,
  Z = 113;
function arena(clock = 21 * 60) {
  const y = wildHeight(X, Z) + 0.02;
  const sim = new YardSim([X, y, Z], Math.PI / 2);
  const g = S.newGame();
  g.clock = clock;
  g.quests.second_tally.state = 'completed';
  const game = new Game(sim, g);
  game.people.settle(g.clock);
  (game.travel as any).lastEvent = 1e12; // no random road events
  sim.teleport([X, y, Z], Math.PI / 2);
  for (let i = 0; i < 10; i++) sim.tick(neutralIntent(0, 0.25));
  return { sim, game, g };
}
type Plan = (ctx: { b: any; t: number }) => 'parry' | 'strike' | 'dodge' | null;
/** Run the fight for `secs`, answering each bandit's swing per `plan`. */
function fight(sim: any, game: any, secs: number, plan: Plan, extra: (i: number) => object = () => ({})) {
  let parrySeq = 0,
    strikeSeq = 0,
    dodgeSeq = 0;
  const events: string[] = [];
  for (let i = 0; i < Math.round(secs * 60) && game.combat.active; i++) {
    let act: string | null = null;
    for (const b of game.combat.bandits) {
      const a = plan({ b, t: i / 60 });
      if (a) act = a;
    }
    if (act === 'parry') parrySeq++;
    if (act === 'strike') strikeSeq++;
    if (act === 'dodge') dodgeSeq++;
    sim.tick({ ...neutralIntent(0, 0.25), parrySeq, strikeSeq, dodgeSeq, ...(act === 'dodge' ? { moveX: 1 } : {}), ...extra(i) });
    events.push(...game.combat.drain());
  }
  events.push(...game.combat.drain());
  return events;
}
// answer: parry just before the blow lands (wind-up almost done), strike any staggered bandit once
const parryAt = (b: any) => b.state === 'windup' && b.t >= COMBAT.windup - 0.03 && b.t < COMBAT.windup - 0.01;
const struck = new WeakSet<object>();
const smart: Plan = ({ b }) => {
  if (parryAt(b)) return 'parry';
  if (b.state === 'stagger' && b.t > 0.35 && b.t < 0.4 && !struck.has(b)) {
    struck.add(b);
    return 'strike';
  }
  if (b.state !== 'stagger') struck.delete(b);
  return null;
};

// ── C01 parry: a timed parry turns the blow and staggers him; health unchanged ──
{
  const { sim, game, g } = arena();
  game.combat.start('thief', 1);
  const h0 = g.needs.health;
  const ev = fight(sim, game, 6, ({ b }) => (parryAt(b) ? 'parry' : null));
  const b = game.combat.bandits[0];
  rec('C01-parry-stagger', ev.includes('clang') && ev.includes('stagger') && g.needs.health === h0, `events ${[...new Set(ev)].join(',')} · health ${h0}→${g.needs.health} · his resolve ${b.resolve}`);
}

// ── C02 strike: a staggered bandit takes the heavy blow ──
{
  const { sim, game } = arena();
  game.combat.start('thief', 1);
  const b = game.combat.bandits[0];
  let resolveAtStagger = -1;
  const ev = fight(sim, game, 8, (ctx) => {
    if (ctx.b.state === 'stagger' && resolveAtStagger < 0) resolveAtStagger = ctx.b.resolve;
    return smart(ctx);
  });
  rec('C02-strike-staggered', ev.includes('hit') && resolveAtStagger - b.resolve >= COMBAT.heavy - 1, `resolve at the stagger ${resolveAtStagger} → after the blow ${b.resolve} · events ${[...new Set(ev)].join(',')}`);
}

// ── C03 undefended: blows land for 16 each ──
{
  const { sim, game, g } = arena();
  game.combat.start('thief', 1);
  const ev = fight(sim, game, 7, () => null);
  const hurts = ev.filter((e) => e === 'hurt').length;
  rec('C03-undefended-hurts', hurts >= 2 && Math.abs(g.needs.health - (100 - hurts * COMBAT.damage)) < 1.5, `${hurts} blows landed · health ${g.needs.health.toFixed(1)}`);
}

// ── C04 dodge roll through the swing: a clean miss ──
{
  const { sim, game, g } = arena();
  game.combat.start('thief', 1);
  const ev = fight(sim, game, 3.2, ({ b }) => (b.state === 'windup' && b.t >= COMBAT.windup - 0.06 && b.t < COMBAT.windup - 0.04 ? 'dodge' : null));
  rec('C04-dodge-miss', ev.includes('miss') && !ev.includes('hurt') && g.needs.health === 100, `events ${[...new Set(ev)].join(',')} · health ${g.needs.health}`);
}

// ── C05 a whole fight against two, won by parry-and-strike: they run, the journal and Thamila remember ──
{
  const { sim, game, g } = arena();
  const trust0 = g.trust.upland ?? 0;
  game.combat.start('bandits', 2);
  const ev = fight(sim, game, 90, smart);
  rec('C05-win-two', game.combat.outcome === 'won' && game.combat.bandits.every((b: any) => b.state === 'flee' || b.state === 'gone') && (g.trust.upland ?? 0) === trust0 + 1 && g.journal.some((j: any) => /held them off|stood my ground/.test(j.text ?? j)), `outcome ${game.combat.outcome} · health ${g.needs.health} · upland trust ${trust0}→${g.trust.upland} · flee events ${ev.filter((e) => e === 'flee').length}`);
}

// ── C06 beaten down: they take half the purse and the valuable delivery; Sami wakes at 30 health ──
{
  const { sim, game, g } = arena();
  g.purse = 8;
  g.items.push({ uid: 'v1', item: 'sealed_purse', qty: 1 } as any);
  g.contracts.push({ id: 'cv1', kind: 'valuable', item: 'sealed_purse', from: 'nadim', to: 'hind', state: 'carrying', pay: 4, accepted: g.clock } as any);
  game.combat.start('bandits', 2);
  fight(sim, game, 120, () => null);
  const c = g.contracts.find((x: any) => x.id === 'cv1') as any;
  rec('C06-beaten-down', game.combat.outcome === 'lost' && g.purse === 4 && g.needs.health === 30 && c.state === 'failed' && !g.items.some((i: any) => i.item === 'sealed_purse'), `outcome ${game.combat.outcome} · purse 8→${g.purse} · health ${g.needs.health} · delivery ${c.state}`);
}

// ── C07 getting away on Ash: a horse outruns men on foot ──
{
  const { sim, game } = arena(10 * 60);
  const y = wildHeight(X, Z) + 0.02;
  game.combat.start('bandits', 2);
  sim.motor.enterRide({ x: X, y, z: Z }, -Math.PI / 2, 100); // turn away from them
  fight(sim, game, 20, () => null, () => ({ moveZ: 1, gait: 'sprint' }));
  rec('C07-escape-on-ash', game.combat.outcome === 'escaped', `outcome ${game.combat.outcome}`);
}

// ── C08 the road event: fight, pay or run ──
{
  const { sim, game } = arena();
  (game.travel as any).open({ id: 'bandits', where: 'any', name: 'Two men on the road', role: '', line: '…', choices: [{ label: 'Stand your ground (fight)', command: 'road:bandits_fight' }] });
  const opened = game.panel === 'dialogue';
  game.command('road:bandits_fight');
  game.closePanel();
  for (let i = 0; i < 5; i++) sim.tick(neutralIntent(0, 0.25));
  rec('C08-event-starts-fight', opened && game.combat.active && game.combat.bandits.length === 2, `dialogue ${opened} · fight on ${game.combat.active} with ${game.combat.bandits.length}`);
}

const pass = results.filter((r) => r.pass).length;
console.log(JSON.stringify({ PASS: pass, FAIL: results.length - pass }));
if (pass !== results.length) process.exit(1);
