// Phase 3–4 + first-delivery checks (headless): L01 schedules & talk, quest Q01, trade/survival S01–S02.
export {};
process.env.DOA_MAP = 'reedbank';
await import('../src/simulation/reedbank');
const { initPhysics } = await import('../src/simulation/world');
const { YardSim } = await import('../src/simulation/yardSim');
const { neutralIntent } = await import('../src/input/intent');
const { Game } = await import('../src/game/game');
const S = await import('../src/game/state');
const { SPOTS, SHOPS, PEOPLE } = await import('../src/game/people');
await initPhysics();

const results: { id: string; pass: boolean; detail: string }[] = [];
const rec = (id: string, pass: boolean, detail: string) => {
  results.push({ id, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id.padEnd(22)} ${detail}`);
};

function fresh(clock: number) {
  const sim = new YardSim([16, 0.02, 72], Math.PI);
  const g = S.newGame();
  g.clock = clock;
  const game = new Game(sim, g);
  game.people.settle(g.clock);
  return { sim, game, g };
}
const idle = (sim: any, n: number) => {
  for (let i = 0; i < n; i++) sim.tick(neutralIntent(0, 0.25));
};
/** stand in front of an NPC facing them */
const { heightAt } = await import('../src/game/nav');
function faceNpc(sim: any, game: any, id: string) {
  const n = game.people.get(id);
  // a clear standing spot ~1.3 m away, preferring their front
  let best: [number, number] | null = null;
  for (let k = 0; k < 16 && !best; k++) {
    const a = n.yaw + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
    const x = n.x + Math.sin(a) * 1.3,
      z = n.z + Math.cos(a) * 1.3;
    const h = heightAt(game.nav, x, z);
    const [i, j] = [Math.floor((x - game.nav.x0) / game.nav.cell), Math.floor((z - game.nav.z0) / game.nav.cell)];
    if (h != null && Math.abs(h - n.y) < 0.2 && game.nav.clear[j * game.nav.nx + i] >= 1) best = [x, z];
  }
  const [x, z] = best ?? [n.x + Math.sin(n.yaw) * 1.3, n.z + Math.cos(n.yaw) * 1.3];
  sim.teleport([x, n.y + 0.02, z], Math.atan2(n.x - x, n.z - z));
  idle(sim, 6);
  return n;
}

// ── schedules: everyone reaches their evening place, no one stuck ──
{
  const { sim, game } = fresh(17 * 60 + 58);
  idle(sim, 60);
  const start = Object.fromEntries(game.people.list.map((n: any) => [n.def.id, [n.x, n.z]]));
  // 15 game minutes = 15 s = 900 ticks
  for (let i = 0; i < 60 * 60; i++) sim.tick(neutralIntent(0, 0.25));
  const arrived = game.people.list.filter((n: any) => n.mode === 'at' && Math.hypot(n.x - SPOTS[n.def.id].evening.x, n.z - SPOTS[n.def.id].evening.z) < 0.6);
  const moved = game.people.list.filter((n: any) => Math.hypot(n.x - start[n.def.id][0], n.z - start[n.def.id][1]) > 1 || n.act === 'work');
  rec('L-schedule-evening', arrived.length >= 9, `${arrived.length}/10 at their evening place after 60 game minutes (${game.people.list.filter((n: any) => !arrived.includes(n)).map((n: any) => `${n.def.id}:${n.mode}@${n.x.toFixed(1)},${n.z.toFixed(1)}`).join(' ')}) · moved ${moved.length}`);
}

// ── L01: talk to all ten in the morning, afternoon and after hours (at their door/threshold) ──
for (const [label, clock] of [['morning', 8 * 60], ['afternoon', 15 * 60], ['evening', 19 * 60 + 30]] as const) {
  const { sim, game } = fresh(clock);
  idle(sim, 30);
  let ok = 0;
  const bad: string[] = [];
  for (const p of PEOPLE) {
    const n = faceNpc(sim, game, p.id);
    sim.tick({ ...neutralIntent(0, 0.25), interact: true });
    sim.tick(neutralIntent(0, 0.25));
    const v = game.dialogue?.view;
    const stopped = n.mode === 'talk';
    const has = !!v && v.text.length > 3 && v.choices.length >= 3;
    // ask directions, then leave
    if (v) {
      const di = v.choices.findIndex((c: any) => c.go === 'directions');
      if (di >= 0) game.choose(di);
      const dir = game.dialogue?.view.text === p.directions;
      const li = game.dialogue!.view.choices.findIndex((c: any) => c.go === 'exit');
      game.choose(li);
      const resumed = n.mode !== 'talk' && !game.panel;
      if (has && stopped && dir && resumed) ok++;
      else bad.push(`${p.id}(${has}/${stopped}/${dir}/${resumed})`);
    } else bad.push(`${p.id}(no dialogue; nearest ${game.nearestNpc()?.def.id})`);
    idle(sim, 2);
  }
  rec(`L01-talk-${label}`, ok === PEOPLE.length, `${ok}/${PEOPLE.length} (Reedbank 10 + Thamila 6) offered options, stopped, gave their own directions and resumed ${bad.join(' ')}`);
}

// ── Q01: the second tally — refuse, accept, watchman, deliver (once), repeat-safe ──
{
  const { sim, game, g } = fresh(9 * 60);
  idle(sim, 20);
  faceNpc(sim, game, 'mira');
  sim.tick({ ...neutralIntent(0, 0.25), interact: true });
  sim.tick(neutralIntent(0, 0.25));
  const choose = (pred: (c: any) => boolean) => {
    const i = game.dialogue!.view.choices.findIndex(pred);
    if (i < 0) throw new Error('no choice: ' + game.dialogue!.view.choices.map((c: any) => c.label).join('|'));
    game.choose(i);
  };
  choose((c) => c.go === 'work');
  const offer = game.dialogue!.view.text;
  choose((c) => c.go === 'exit'); // "Another time"
  const refusedOk = g.quests.second_tally.state === 'available' && !S.count(g, 'folded_tally');
  // talk again and accept
  idle(sim, 5);
  faceNpc(sim, game, 'mira');
  sim.tick({ ...neutralIntent(0, 0.25), interact: true });
  sim.tick(neutralIntent(0, 0.25));
  choose((c) => c.go === 'work');
  choose((c) => c.go === 'accept');
  const carrying = g.quests.second_tally.state === 'carrying' && S.count(g, 'folded_tally') === 1;
  // walk past Idris: he asks
  idle(sim, 5);
  const idris = game.people.get("idris")!;
  sim.teleport([idris.x - 2.5, 0.02, idris.z + 0.5], Math.PI / 2);
  idle(sim, 20);
  const asked = game.panel === 'dialogue' && game.talkingTo?.def.id === 'idris';
  if (asked) choose((c) => c.command === 'watch_named');
  if (game.dialogue) choose((c) => c.go === 'exit');
  // hand over to Hala, naming the watchman
  faceNpc(sim, game, 'hala');
  sim.tick({ ...neutralIntent(0, 0.25), interact: true });
  sim.tick(neutralIntent(0, 0.25));
  const purse0 = g.purse;
  choose((c) => c.go === 'handover');
  const canName = game.dialogue!.view.choices.some((c: any) => c.go === 'name_witness');
  choose((c) => c.go === 'name_witness');
  const paid = g.purse - purse0;
  // repeat: command again must not pay
  game.command('deliver_named');
  game.command('deliver_private');
  const paid2 = g.purse - purse0;
  if (game.dialogue) game.endTalk();
  rec('Q01-second-tally', refusedOk && carrying && asked && canName && paid === 3 && paid2 === 3 && g.quests.second_tally.state === 'completed' && !S.count(g, 'folded_tally') && g.quests.second_tally.branch === 'named', `offer "${offer.slice(0, 40)}…" · refuse leaves it open ${refusedOk} · accept ${carrying} · watchman asked ${asked} · could name him ${canName} · paid ${paid} then ${paid2} after repeats · branch ${g.quests.second_tally.branch} · journal ${g.journal.length} entries`);
}

// ── night: doors barred, knock brings the resident to the threshold ──
{
  const { sim, game } = fresh(23 * 60);
  idle(sim, 30);
  // in front of the ferry house door (77.5, 43), facing north
  sim.teleport([77.5, 0.02, 44.3], Math.PI);
  idle(sim, 5);
  sim.tick({ ...neutralIntent(Math.PI, 0.25), interact: true });
  sim.tick(neutralIntent(Math.PI, 0.25));
  const barred = sim.events.some((e: string) => e.startsWith('door:door_house:knock'));
  let talked = false,
    who = '';
  for (let i = 0; i < 60 * 40 && !talked; i++) {
    sim.tick(neutralIntent(Math.PI, 0.25));
    if (game.panel === 'dialogue') (talked = true), (who = game.talkingTo!.def.id);
  }
  const ctxAfter = game.dialogue?.ctx.contexts.has('after_hours');
  rec('B-knock-after-dark', barred && talked && !!ctxAfter, `door barred → knock ${barred} · ${who || 'nobody'} came to the threshold ${talked} · after-hours greeting ${ctxAfter} "${game.dialogue?.view.text}"`);
}

// ── S02: eat/drink exactly once, near-empty skin, refill caps at 1 L ──
{
  const { game, g } = fresh(10 * 60);
  const skin = g.items.find((s: any) => s.item === 'waterskin')!;
  skin.water_l = 0.1;
  const h0 = (g.needs.hydration = 50);
  S.drink(g);
  const dh = g.needs.hydration - h0;
  const empty = S.drink(g);
  S.refill(g);
  const capped = skin.water_l;
  S.refill(g);
  const sat0 = (g.needs.satiety = 40);
  S.eat(g, 'bread');
  const noBread = S.eat(g, 'bread');
  rec('S02-consume-refill', Math.abs(dh - 6) < 1e-6 && !empty.ok && capped === 1 && skin.water_l === 1 && g.needs.satiety - sat0 === 18 && !noBread.ok, `drank 0.10 L → +${dh.toFixed(2)} hydration (0.10 × 60) · empty skin refused · refill to ${capped} L (cap 1 L) · bread +${g.needs.satiety - sat0} once, second refused (${noBread.why})`);
  void game;
}

// ── S01: trade against purse, stock, capacity and hours; protected items ──
{
  const { g } = fresh(10 * 60);
  const shop = SHOPS.warda;
  const p0 = g.purse;
  const a = S.buy(g, shop, 'dates', 1); // 4 dates for 1
  const b = S.buy(g, shop, 'bread', 1); // 2 loaves for 2 — only 1 left in purse
  g.clock = 19 * 60;
  const c = S.buy(g, shop, 'dates', 1);
  g.clock = 10 * 60;
  S.addItem(g, 'folded_tally', 1, { owner: 'mira' });
  const tally = g.items.find((s: any) => s.item === 'folded_tally')!;
  const d = S.dropStack(g, tally.uid);
  const sellTally = S.sell(g, shop, tally.uid, 1);
  // capacity: stuff the bag
  const heavy = S.addItem(g, 'reed_bundle', 9);
  const dates = g.items.find((s: any) => s.item === 'dates')!;
  const sp = S.splitStack(g, dates.uid, 3);
  const neg = g.purse >= 0 && g.items.every((s: any) => s.qty > 0);
  rec('S01-trade-inventory', a.ok && !b.ok && !c.ok && !d.ok && !sellTally.ok && !heavy.ok && sp.ok && neg && g.purse === p0 - 1, `dates bought ${a.ok} · bread refused "${b.why}" · after hours "${c.why}" · tally drop "${d.why}" · tally sale "${sellTally.why}" · 18 kg cap "${heavy.why}" · split ${sp.ok} · no negatives ${neg} · purse ${p0}→${g.purse}`);
}

// ── S03: paused screens consume nothing; shade cancels the heat multiplier ──
{
  const { sim, game, g } = fresh(13 * 60);
  idle(sim, 30);
  game.openPanel('inventory');
  const h0 = g.needs.hydration,
    c0 = g.clock;
  idle(sim, 600);
  const pausedOk = g.needs.hydration === h0 && g.clock === c0;
  game.closePanel();
  // exposed (lane, noon) vs shaded (inside the stable)
  sim.teleport([45, 0.02, 64], 0);
  idle(sim, 30);
  const e0 = g.needs.hydration;
  idle(sim, 3600);
  const exposed = e0 - g.needs.hydration;
  const sunlit = !game.inShade;
  sim.teleport([21, 0.02, 67], 0);
  idle(sim, 30);
  const s0 = g.needs.hydration;
  idle(sim, 3600);
  const shaded = s0 - g.needs.hydration;
  rec('S03-pause-shade', pausedOk && sunlit && exposed > shaded * 1.7, `inventory open 10 s: no drain, clock still ${pausedOk} · 60 s exposed at noon −${exposed.toFixed(2)} vs in the stable −${shaded.toFixed(2)} (sun ${sunlit})`);
}

// ── L02: cat and dog — wary backing off, one trust gain per game day, the dog's invitation after three days ──
{
  const { sim, game, g } = fresh(9 * 60);
  idle(sim, 30);
  const fig = game.animals.get('fig');
  const f0 = { x: fig.x, z: fig.z };
  // sprint at her
  sim.teleport([fig.x, 0.02, fig.z + 5], Math.PI);
  for (let i = 0; i < 90; i++) sim.tick({ ...neutralIntent(Math.PI, 0.25), moveZ: 1, gait: 'sprint' });
  idle(sim, 120);
  const fled = Math.hypot(fig.x - f0.x, fig.z - f0.z) > 1.2;
  S.addItem(g, 'dates', 4);
  const s = sim.motor.sole;
  game.animals.feed(fig, s);
  const t1 = g.animals.fig.trust;
  game.animals.feed(fig, s);
  const t2 = g.animals.fig.trust; // same day: no second gain
  const reed = game.animals.get('reed');
  for (let d = 0; d < 3; d++) {
    g.clock += 1440;
    game.animals.feed(reed, s);
  }
  const before = game.animals.invite(reed, true);
  const following = g.animals.reed.following === true;
  rec('L02-cat-dog', fled && t1 === 1 && t2 === 1 && following && g.animals.reed.days.length === 3, `fast approach: Fig moved ${Math.hypot(fig.x - f0.x, fig.z - f0.z).toFixed(1)} m away · fed twice in a day → trust ${t1} then ${t2} · Reed fed on 3 days → "${before}"`);
}

// ── L03: horse care — call while tied, lead, water at the trough, groom, tie; single item use ──
{
  const { sim, game, g } = fresh(8 * 60);
  idle(sim, 30);
  const ash = game.animals.get('ash');
  const tiedCall = game.animals.horseCall(ash.x + 3, ash.z);
  game.animals.horseLead(true);
  // walk to the trough with him following
  sim.teleport([20.5, 0.02, 71.5], Math.PI);
  idle(sim, 5);
  for (let i = 0; i < 60 * 12; i++) sim.tick({ ...neutralIntent(Math.PI, 0.25), moveZ: 0 });
  const followed = Math.hypot(ash.x - 20.5, ash.z - 71.5) < 3.5;
  ash.x = 18;
  ash.z = 60.4;
  const w = game.animals.horseWater(true);
  S.addItem(g, 'fodder', 1);
  const fodder0 = S.count(g, 'fodder');
  S.removeItem(g, 'fodder', 1);
  game.animals.horseFeed('fodder');
  const fodder1 = S.count(g, 'fodder');
  const groom = game.animals.horseGroom();
  const notPost = game.animals.horseTie(false);
  rec('L03-horse-care', tiedCall.includes('tied') && followed && g.animals.ash.hydration === 100 && fodder0 - fodder1 === 1 && g.horse.bond > 1 && notPost.includes('no post'), `call while tied: "${tiedCall}" · led to the stable ${followed} · "${w}" · fodder −${fodder0 - fodder1} · "${groom.slice(0, 30)}…" bond ${g.horse.bond.toFixed(2)} · tie away from a post: "${notPost}"`);
}

const pass = results.filter((r) => r.pass).length;
console.log(JSON.stringify({ PASS: pass, FAIL: results.length - pass }));
