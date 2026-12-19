// Game interface (production/07_Inventory_UI/Interface.md): title menu, compass, clock, needs, prompts, subtitles,
// dialogue, trade, inventory with inspect panel, journal, map, rest, animals, pause/save/load/settings.
// Keyboard first: E interact · I/Tab inventory · J journal · M map · Esc closes one layer / pauses ·
// 1–9 choose · arrows + Enter move focus. Pointer equivalents everywhere.
import breadIcon from '../../production/07_Inventory_UI/Bread.svg?url';
import datesIcon from '../../production/07_Inventory_UI/Dates.svg?url';
import skinIcon from '../../production/07_Inventory_UI/Waterskin.svg?url';
import letterIcon from '../../production/07_Inventory_UI/Letter.svg?url';
import sealIcon from '../../production/07_Inventory_UI/Ferry_Seal.svg?url';
import titleUrl from '../../production/07_Inventory_UI/Title_Lockup.svg?url';
import type { Game } from '../game/game';
import { LANDMARKS, person, SHOPS } from '../game/people';
import * as S from '../game/state';
import { SaveStore, summary } from '../game/save';
import { VILLAGE } from '../simulation/reedbank';
import { CONTRACTS } from '../game/contracts';
import { UPLAND_LANDMARKS } from '../game/world2';

const ICON: Record<string, string> = { bread: breadIcon, dates: datesIcon, waterskin: skinIcon, folded_tally: letterIcon, letter_sealed: letterIcon, medicine: letterIcon };
const CATS: [string, string[]][] = [
  ['Food', ['food']],
  ['Water', ['water']],
  ['Equipment', ['clothing', 'equipment', 'horse', 'fuel']],
  ['Deliveries', ['delivery']],
  ['Trade goods', ['trade']],
];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const el = (html: string) => {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
};

export class Hud {
  root: HTMLElement;
  private top: HTMLElement;
  private needs: HTMLElement;
  private promptEl: HTMLElement;
  private caps: HTMLElement;
  private panelEl: HTMLElement;
  private stamina: HTMLElement;
  private alertEl: HTMLElement;
  private lastPanelKey = '';
  invCat = 0;
  invSel: string | null = null;
  tradeSel: { side: 'buy' | 'sell'; id: string } | null = null;
  store = new SaveStore();
  slots: Awaited<ReturnType<SaveStore['list']>> = [];
  slot = 'journey-1';
  /** set by main: title-screen actions */
  onNewGame?: () => void;
  onLoad?: (slot: string) => void;
  onResume?: () => void;
  onQuitToTitle?: () => void;
  settingsOpen = false;
  title = true;
  titleMsg = '';
  message = '';

  constructor(private game: Game) {
    this.root = el(`<div id="game-ui"></div>`);
    document.body.appendChild(this.root);
    this.top = el(`<div class="g-top"><div class="g-compass"><div class="g-strip"></div><div class="g-needle"></div></div><div class="g-clock"></div></div>`);
    this.needs = el(`<div class="g-needs"></div>`);
    this.promptEl = el(`<div class="g-prompt"></div>`);
    this.caps = el(`<div class="g-caps" aria-live="polite"></div>`);
    this.panelEl = el(`<div class="g-panel" role="dialog"></div>`);
    this.stamina = el(`<div class="g-stamina"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" class="bg"/><circle cx="20" cy="20" r="16" class="fg"/></svg></div>`);
    this.alertEl = el(`<div class="g-alert"></div>`);
    this.root.append(this.top, this.needs, this.promptEl, this.caps, this.stamina, this.alertEl, this.panelEl);
    this.applyTextScale();
    window.addEventListener('keydown', (e) => this.key(e));
    void this.refreshSlots();
  }

  applyTextScale() {
    document.documentElement.style.setProperty('--g-scale', String(this.game.g.settings.textScale));
  }

  async refreshSlots() {
    try {
      this.slots = await this.store.list();
    } catch {
      this.slots = [];
    }
    this.lastPanelKey = '';
  }

  // ── keyboard ──────────────────────────────────────────────────────────────
  key(e: KeyboardEvent) {
    const g = this.game;
    if (this.title) {
      if (e.code === 'Escape' && this.settingsOpen) (this.settingsOpen = false), (this.lastPanelKey = '');
      return;
    }
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') return;
    if (g.panel === 'dialogue' && g.dialogue) {
      const n = Number(e.key);
      if (n >= 1 && n <= 9) {
        e.preventDefault();
        g.choose(n - 1);
        this.lastPanelKey = '';
        return;
      }
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (this.settingsOpen) this.settingsOpen = false;
      else if (g.panel && g.panel !== 'pause') g.closePanel();
      else if (g.panel === 'pause') this.resume();
      else g.openPanel('pause');
      this.lastPanelKey = '';
      return;
    }
    if (g.panel === 'dialogue' || g.panel === 'trade') return;
    if (e.code === 'KeyI' || e.code === 'Tab') {
      e.preventDefault();
      g.openPanel('inventory');
      this.lastPanelKey = '';
    } else if (e.code === 'KeyJ') {
      g.openPanel('journal');
      this.lastPanelKey = '';
    } else if (e.code === 'KeyM') {
      g.openPanel('map');
      this.lastPanelKey = '';
    }
    // arrow keys move focus inside panels
    if (g.panel && (e.code === 'ArrowDown' || e.code === 'ArrowUp')) {
      const btns = [...this.panelEl.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
      const i = btns.indexOf(document.activeElement as HTMLButtonElement);
      const j = e.code === 'ArrowDown' ? Math.min(btns.length - 1, i + 1) : Math.max(0, i - 1);
      btns[j]?.focus();
      e.preventDefault();
    }
  }

  resume() {
    this.game.closePanel();
    this.lastPanelKey = '';
    this.onResume?.();
  }

  // ── per frame ─────────────────────────────────────────────────────────────
  update(camYaw: number) {
    const g = this.game;
    const st = g.g;
    this.root.classList.toggle('title', this.title);
    if (this.title) {
      this.renderTitle();
      return;
    }
    // compass: heading from the camera; landmarks you have visited, and your pin
    const deg = ((((camYaw * 180) / Math.PI) % 360) + 360) % 360;
    const strip = this.top.querySelector('.g-strip') as HTMLElement;
    const p = g.sim.motor.sole;
    const marks: string[] = [];
    const head = (yaw: number) => {
      // camera forward = (sin yaw, cos yaw); bearing of a point relative to it, −180..180
      let d = ((yaw - camYaw) * 180) / Math.PI;
      d = ((d % 360) + 540) % 360 - 180;
      return d;
    };
    const cards: [string, number][] = [['S', 0], ['E', Math.PI / 2], ['N', Math.PI], ['W', -Math.PI / 2]];
    for (const [c, y] of cards) {
      const d = head(y);
      if (Math.abs(d) < 80) marks.push(`<span class="card" style="left:${50 + d / 1.6}%">${c}</span>`);
    }
    for (const l of [...LANDMARKS, ...UPLAND_LANDMARKS]) {
      if (!st.visited.includes(l.id)) continue;
      const d = head(Math.atan2(l.x - p.x, l.z - p.z));
      if (Math.abs(d) < 80) marks.push(`<span class="lm" style="left:${50 + d / 1.6}%" title="${l.label}">◆<i>${l.label}</i></span>`);
    }
    if (st.pin) {
      const d = head(Math.atan2(st.pin[0] - p.x, st.pin[1] - p.z));
      if (Math.abs(d) < 80) marks.push(`<span class="pin" style="left:${50 + d / 1.6}%">▼</span>`);
    }
    strip.innerHTML = marks.join('');
    void deg;
    const m = S.minuteOfDay(st.clock);
    const sunUp = m >= 6 * 60 && m < 18.5 * 60;
    (this.top.querySelector('.g-clock') as HTMLElement).innerHTML = `<span class="${sunUp ? 'sun' : 'moon'}">${sunUp ? '☀' : '☾'}</span> Day ${S.day(st.clock)} · ${S.hhmm(st.clock)}${g.inShade ? '' : g.temp === 'hot' ? ' · <b class="hot">in the sun</b>' : ''} · <span class="save ${g.saveState}">${{ saved: 'saved', unsaved: '', saving: 'saving…', failed: 'NOT SAVED — Esc → Save to retry' }[g.saveState]}</span>`;
    // needs (shapes differ, readable in grayscale)
    const n = st.needs;
    const bar = (cls: string, icon: string, label: string, v: number) => `<div class="need ${cls} ${v < 20 ? 'low' : ''}" title="${label} ${Math.round(v)}"><span class="ic">${icon}</span><span class="bar"><span style="width:${v}%"></span></span><span class="v">${Math.round(v)}</span></div>`;
    this.needs.innerHTML =
      bar('health', '♥', 'Health', n.health) + bar('satiety', '◒', 'Satiety', n.satiety) + bar('hydration', '💧︎', 'Hydration', n.hydration) + bar('energy', '☾', 'Energy', n.energy) + `<div class="purse"><img src="${sealIcon}" alt=""> ${st.purse} dirham${st.purse === 1 ? '' : 's'} · ${S.carriedMass(st).toFixed(1)}/${S.CARRY_CAP_KG} kg · skin ${g.water().toFixed(2)} L</div>`;
    // horse strip when mounted or tending
    const t = g.sim.motor.t;
    if (t?.state === 'ride' || g.panel === 'animal') {
      const hs = st.animals.ash;
      this.needs.innerHTML += `<div class="horse">Ash ${t?.state === 'ride' ? `· <b>${t.horseGait}</b>` : ''} · stamina <span class="bar"><span style="width:${Math.round(t?.horseStamina ?? hs.stamina ?? 100)}%"></span></span> · fed ${Math.round(hs.nourishment ?? 0)} · water ${Math.round(hs.hydration ?? 0)}</div>`;
    }
    // stamina arc near the character when exerting
    const sv = n.stamina;
    this.stamina.style.opacity = sv < 99 ? '1' : '0';
    (this.stamina.querySelector('.fg') as SVGCircleElement).style.strokeDashoffset = String(100.5 * (1 - sv / 100));
    // persistent alerts
    const alerts: string[] = [];
    if (n.hydration < 15) alerts.push('Badly thirsty — drink (open Inventory, Water) or find the public jar');
    if (n.satiety < 10) alerts.push('Hungry — eat something');
    if (n.health < 40) alerts.push('Weak — rest, eat and drink');
    if (S.carriedMass(st) > S.CARRY_SLOW_KG) alerts.push(`Heavily loaded (${S.carriedMass(st).toFixed(1)} kg): slower`);
    this.alertEl.innerHTML = alerts.map((a) => `<div>⚠ ${a}</div>`).join('');
    // prompt and captions
    this.promptEl.innerHTML = g.prompt ? `<kbd>${g.prompt.key}</kbd> ${esc(g.prompt.text)}` : '';
    this.caps.style.display = st.settings.subtitles ? '' : 'none';
    this.caps.innerHTML = g.captions.map((c) => `<div class="cap ${c.kind ?? ''}">${esc(c.text)}</div>`).join('');
    this.renderPanel();
  }

  private renderTitle() {
    const key = `title|${this.slots.length}|${this.settingsOpen}|${this.titleMsg}`;
    if (key === this.lastPanelKey) return;
    this.lastPanelKey = key;
    const cont = this.slots[0];
    this.panelEl.className = 'g-panel title-screen';
    this.panelEl.innerHTML = this.settingsOpen
      ? this.settingsHtml()
      : `<img class="lockup" src="${titleUrl}" alt="DESERTS OF ARABIA">
      <div class="menu">
        ${cont ? `<button data-a="continue" autofocus>Continue<small>${esc(cont.summary)}</small></button>` : ''}
        <button data-a="new" ${cont ? '' : 'autofocus'}>New journey</button>
        <button data-a="load" ${this.slots.length ? '' : 'disabled title="No saved journeys yet"'}>Load journey</button>
        <button data-a="settings">Settings</button>
      </div>
      <p class="fine">${esc(this.titleMsg || 'A fictional journey set in seventh-century Arabia and Mesopotamia.')}</p>
      ${this.slots.length ? `<div class="slots" hidden>${this.slots.map((s) => `<button data-slot="${s.slot}">${esc(s.summary)}<small>saved ${new Date(s.savedAt).toLocaleString()}</small></button>`).join('')}</div>` : ''}`;
    this.wire();
    (this.panelEl.querySelector('[autofocus]') as HTMLElement)?.focus();
  }

  private settingsHtml() {
    const s = this.game.g.settings;
    const t = (k: keyof typeof s, label: string, help: string) => `<label class="tog"><input type="checkbox" data-set="${k}" ${s[k] ? 'checked' : ''}> ${label}<small>${help}</small></label>`;
    return `<h2>Settings</h2>
      ${t('reducedPressure', 'Reduced survival pressure', 'Hunger and thirst fall at half speed')}
      ${t('toggleSprint', 'Toggle sprint', 'Tap Shift to sprint instead of holding it')}
      ${t('subtitles', 'Subtitles and sound captions', 'Speech, knocks, splashes and calls appear as text')}
      ${t('reducedCamera', 'Reduced camera motion', 'Less camera sway and bob')}
      <label class="tog">Sound volume <input type="range" min="0" max="100" step="5" data-vol value="${Math.round(((window as any).__doaSound?.volume ?? 0.8) * 100)}"></label>
      <label class="tog">Graphics <select data-gfx><option value="high" ${(window as any).__doaAtmo?.gfx !== 'low' ? 'selected' : ''}>High (sky haze, bloom, colour grade)</option><option value="low" ${(window as any).__doaAtmo?.gfx === 'low' ? 'selected' : ''}>Low (faster on older laptops)</option></select></label>
      <label class="tog">Text size <select data-set="textScale">${[1, 1.25, 1.5].map((v) => `<option value="${v}" ${s.textScale === v ? 'selected' : ''}>${v * 100}%</option>`).join('')}</select></label>
      <p class="fine">Keys can be remapped in the developer panel (F2). Controls: WASD move · mouse look · Shift sprint · Space jump · Ctrl crouch/prone/slide · left click parry · F strike · E interact · I inventory · J journal · M map · Esc pause.</p>
      <button data-a="settings-close">Back</button>`;
  }

  private renderPanel() {
    const g = this.game;
    const st = g.g;
    const p = g.panel;
    const key = `${p}|${g.g.world.camp?.fire}|${g.dialogue?.view.text}|${g.dialogue?.view.choices.length}|${this.invCat}|${this.invSel}|${JSON.stringify(st.items)}|${st.purse}|${this.tradeSel?.id}|${this.message}|${this.settingsOpen}|${st.journal.length}|${this.slots.length}|${p === 'map' ? Math.floor(st.clock) + String(st.pin) : ''}|${g.animalMenu?.id}|${g.saveState}`;
    if (key === this.lastPanelKey) return;
    this.lastPanelKey = key;
    this.panelEl.className = `g-panel ${p ?? 'none'}`;
    if (!p) {
      this.panelEl.innerHTML = '';
      return;
    }
    if (this.settingsOpen) {
      this.panelEl.innerHTML = this.settingsHtml();
      this.wire();
      return;
    }
    let h = '';
    if (p === 'dialogue' && g.dialogue) {
      const v = g.dialogue.view;
      h = `<div class="who"><b>${esc(v.name)}</b> · ${esc(v.role)}</div><p class="line">${esc(v.text)}</p><ol class="choices">${v.choices.map((c, i) => `<li><button data-choice="${i}">${i + 1}. ${esc(c.label)}</button></li>`).join('')}</ol>`;
    } else if (p === 'trade' && g.tradeWith) h = this.tradeHtml(g.tradeWith);
    else if (p === 'inventory') h = this.invHtml();
    else if (p === 'journal') h = this.journalHtml();
    else if (p === 'map') h = this.mapHtml();
    else if (p === 'pause') h = this.pauseHtml();
    else if (p === 'rest') h = this.restHtml();
    else if (p === 'animal' && g.animalMenu) h = this.animalHtml();
    else if (p === 'camp') h = `<h2>Camp <small>${g.g.world.camp!.fire > 0 ? `fire: ${Math.round(g.g.world.camp!.fire)} min of fuel` : 'no fire'} · ${S.hhmm(g.g.clock)} · ${g.travel.weather}</small></h2><div class="menu">
        <button data-camp="fire" ${S.count(g.g, 'fuel') ? '' : 'disabled title="No fuel"'}>Light / feed the fire (1 fuel)</button>
        <button data-camp="cook" ${g.g.world.camp!.fire > 0 && S.count(g.g, 'bread') ? '' : 'disabled title="Needs a fire and bread"'}>Warm bread on the fire</button>
        <button data-camp="sleep">Sleep one watch (2 hours)</button>
        <button data-camp="tend">Tend to Ash</button>
        <button data-camp="strike">Strike camp</button>
        <button data-a="close">Leave</button></div>`;
    this.panelEl.innerHTML = h + (this.message ? `<p class="msg">${esc(this.message)}</p>` : '');
    this.wire();
    if (p === 'map') this.drawMap();
    const first = this.panelEl.querySelector<HTMLButtonElement>('button:not([disabled])');
    if (first && !this.panelEl.contains(document.activeElement)) first.focus();
  }

  // ── panels ────────────────────────────────────────────────────────────────
  private itemRow(s: S.Stack, sel: boolean, attrs: string) {
    const d = S.ITEMS[s.item];
    const icon = ICON[s.item] ? `<img src="${ICON[s.item]}" alt="">` : `<span class="glyph">${d.label[0]}</span>`;
    const qty = s.item === 'waterskin' ? `${(s.water_l ?? 0).toFixed(2)} L` : `×${s.qty}`;
    return `<button class="item ${sel ? 'sel' : ''}" ${attrs}><span class="cell">${icon}</span><span class="nm">${esc(d.label)}${s.equipped ? ' <em>worn</em>' : ''}${S.isProtected(s) ? ' <em>delivery</em>' : ''}</span><span class="q">${qty}</span></button>`;
  }

  private invHtml() {
    const st = this.game.g;
    const [cat, kinds] = CATS[this.invCat];
    const list = st.items.filter((s) => kinds.includes(S.ITEMS[s.item]?.category));
    const sel = st.items.find((s) => s.uid === this.invSel) ?? list[0];
    if (sel) this.invSel = sel.uid;
    const horseNear = this.horseNear();
    let inspect = '<p class="fine">Nothing here.</p>';
    if (sel) {
      const d = S.ITEMS[sel.item];
      const actions: string[] = [];
      const btn = (a: string, label: string, ok: boolean, why = '') => `<button data-inv="${a}" ${ok ? '' : `disabled title="${esc(why)}"`}>${label}</button>${ok ? '' : `<small class="why">${esc(why)}</small>`}`;
      if (d.properties.action === 'eat') actions.push(btn('eat', `Eat one (+${d.properties.satiety} satiety)`, true));
      if (sel.item === 'waterskin') actions.push(btn('drink', `Drink ${Math.min(0.25, sel.water_l ?? 0).toFixed(2)} L (+${(Math.min(0.25, sel.water_l ?? 0) * 60).toFixed(0)} hydration)`, (sel.water_l ?? 0) > 0, 'The skin is empty'));
      if (d.properties.slot) actions.push(btn(sel.equipped ? 'unequip' : 'equip', sel.equipped ? 'Take off' : 'Wear / equip', true));
      if (sel.item === 'mat') actions.push(btn('camp', 'Pitch camp here', true));
      actions.push(btn('split', 'Split in half', sel.qty > 1, 'Only one'));
      actions.push(btn('drop', 'Drop one', !S.isProtected(sel) && !sel.equipped, S.isProtected(sel) ? 'You promised to deliver this' : 'Take it off first'));
      actions.push(btn('horse', 'Put in Ash’s panniers', horseNear && !sel.equipped && d.category !== 'delivery', horseNear ? 'Not this' : 'Ash is not nearby'));
      const owner = sel.owner ? `${person(sel.owner)?.name ?? sel.owner} → ${this.recipientOf(sel)}` : 'yours';
      inspect = `<h3>${esc(d.label)}</h3><dl><dt>Quantity</dt><dd>${sel.qty}</dd><dt>Unit weight</dt><dd>${d.empty_mass_kg.toFixed(3)} kg</dd>${sel.item === 'waterskin' ? `<dt>Volume</dt><dd>${(sel.water_l ?? 0).toFixed(2)} of ${d.properties.volume_l} L</dd>` : ''}${this.conditionOf(sel)}<dt>Owner</dt><dd>${esc(owner)}</dd></dl>${sel.item === 'folded_tally' ? '<p class="fine">A strip of reed paper folded twice, tied with workshop cord. The knot is tight. From Mira, for Hala at the ferry house. Three dirhams on delivery.</p>' : ''}<div class="acts">${actions.join('')}</div>`;
    }
    const pan = this.game.g.horse.panniers;
    return `<h2>Inventory <small>${S.carriedMass(st).toFixed(1)} / ${S.CARRY_CAP_KG} kg (slows above ${S.CARRY_SLOW_KG}) · ${st.purse} dirhams</small></h2>
      <div class="tabs">${CATS.map(([c], i) => `<button data-cat="${i}" class="${i === this.invCat ? 'on' : ''}">${c}</button>`).join('')}</div>
      <div class="inv"><div class="list" aria-label="${cat}">${list.map((s) => this.itemRow(s, s.uid === sel?.uid, `data-sel="${s.uid}"`)).join('') || '<p class="fine">Empty.</p>'}</div><div class="inspect">${inspect}</div></div>
      ${pan.length ? `<h3>Ash’s panniers ${horseNear ? '' : '(not nearby)'}</h3><div class="list">${pan.map((s) => this.itemRow(s, false, `data-unpan="${s.uid}" ${horseNear ? '' : 'disabled'}`)).join('')}</div>` : ''}
      <button data-a="close">Close (Esc)</button>`;
  }
  private recipientOf(s: S.Stack) {
    if (s.item === 'folded_tally') return 'Hala';
    const c = this.game.g.contracts.find((x) => x.state === 'carrying' && x.item === s.item);
    return c ? person(c.to)?.name ?? c.to : '?';
  }
  private conditionOf(s: S.Stack) {
    const c = this.game.g.contracts.find((x) => x.state === 'carrying' && x.item === s.item);
    if (!c) return '';
    return `<dt>Condition</dt><dd>${Math.round((c.condition ?? 1) * 100)}%</dd>${c.deadline !== null ? `<dt>Due</dt><dd>day ${S.day(c.deadline)}, ${S.hhmm(c.deadline)}</dd>` : ''}`;
  }
  private horseNear() {
    const a = this.game.animals.get('ash');
    const s = this.game.sim.motor.sole;
    return Math.hypot(a.x - s.x, a.z - s.z) < 3;
  }

  private tradeHtml(m: string) {
    const st = this.game.g;
    const shop = SHOPS[m];
    const stock = Object.entries(st.stock[m] ?? {}).filter(([id]) => shop.sells.includes(id));
    const mine = st.items.filter((s) => shop.buys.includes(s.item) && !S.isProtected(s) && !s.equipped);
    const sel = this.tradeSel;
    let confirm = '';
    if (sel) {
      if (sel.side === 'buy') {
        const pr = S.PRICES[sel.id];
        const cost = S.priceFor(st, shop, sel.id)!;
        confirm = `<div class="confirm"><b>Buy ${pr.lot} × ${esc(S.ITEMS[sel.id]?.label ?? pr.label ?? sel.id)}</b> for ${cost} dirham${cost > 1 ? 's' : ''}.<br>Your purse: ${st.purse} → ${st.purse - cost} · Their stock: ${st.stock[m][sel.id]} → ${st.stock[m][sel.id] - pr.lot}${sel.id !== 'bed' ? ` · Weight +${(S.ITEMS[sel.id].empty_mass_kg * pr.lot).toFixed(2)} kg` : ''}<br><button data-trade="confirm-buy">Confirm</button> <button data-trade="cancel">Cancel</button></div>`;
      } else {
        const s = st.items.find((x) => x.uid === sel.id);
        if (s) {
          const pr = S.PRICES[s.item];
          const pay = S.priceFor(st, shop, s.item, true)!;
          confirm = `<div class="confirm"><b>Sell ${pr.lot} × ${esc(S.ITEMS[s.item].label)}</b> for ${pay}.<br>Your purse: ${st.purse} → ${st.purse + pay}<br><button data-trade="confirm-sell">Confirm</button> <button data-trade="cancel">Cancel</button></div>`;
        }
      }
    }
    return `<h2>Trade with ${esc(person(m)?.name ?? m)} <small>purse ${st.purse} dirhams · ${S.carriedMass(st).toFixed(1)}/${S.CARRY_CAP_KG} kg</small></h2>
      <div class="trade-cols"><div><h3>Theirs</h3>${stock.map(([id, n]) => { const pr = S.PRICES[id]; return `<button data-buy="${id}" ${n < pr.lot ? 'disabled' : ''}>${esc(S.ITEMS[id]?.label ?? pr.label ?? id)} — ${pr.lot} for ${S.priceFor(st, shop, id)} <small>(${n} left)</small></button>`; }).join('') || '<p class="fine">Nothing left.</p>'}</div>
      <div><h3>Yours they would buy</h3>${mine.map((s) => `<button data-sellsel="${s.uid}">${esc(S.ITEMS[s.item].label)} ×${s.qty} — ${S.PRICES[s.item]?.lot ?? 1} for ${S.priceFor(st, shop, s.item, true)}</button>`).join('') || '<p class="fine">Nothing they want. Deliveries are never for sale.</p>'}</div></div>
      ${confirm}<button data-a="close">Back (Esc)</button>`;
  }

  private journalHtml() {
    const st = this.game.g;
    const q = st.quests.second_tally;
    const cards: string[] = [];
    if (q.state === 'carrying') cards.push(`<div class="card"><b>The Second Tally</b><dl><dt>Sender</dt><dd>Mira, mat maker (workshop)</dd><dt>Addressee</dt><dd>Hala, ferry bookkeeper (ferry house)</dd><dt>Promise</dt><dd>To her own hand. 3 dirhams.</dd><dt>Last reliable lead</dt><dd>${st.visited.includes('house') ? 'Hala counts the loads in the house above the landing. After dark, knock at the door.' : 'The ferry house is above the landing, past the forked tree.'}</dd></dl></div>`);
    for (const c of st.contracts.filter((c) => c.state === 'carrying')) {
      const spec = CONTRACTS.find((x) => x.id === c.id)!;
      cards.push(`<div class="card"><b>${esc(S.ITEMS[c.item].label)}</b> <small>${c.kind}</small><dl><dt>Sender</dt><dd>${esc(person(c.from)?.name ?? c.from)}</dd><dt>Addressee</dt><dd>${esc(person(c.to)?.name ?? c.to)} (${c.toHub === 'upland' ? 'the upland village' : 'Reedbank'})</dd><dt>Promise</dt><dd>${c.fee} dirhams${c.deadline !== null ? `, by day ${S.day(c.deadline)} ${S.hhmm(c.deadline)}` : ''}${c.kind === 'fragile' ? `, unbroken (${Math.round((c.condition ?? 1) * 100)}%)` : ''}${c.kind === 'confidential' ? ', unseen by anyone else' : ''}</dd><dt>Last reliable lead</dt><dd>${esc(c.toHub === 'upland' ? 'East through the village gate. The ridge is quicker and dry; the farm road is longer and shaded, with a well.' : spec.line.split('.')[0] + '.')}</dd></dl></div>`);
    }
    const trust = Object.entries(st.trust).filter(([, v]) => v).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(' · ');
    return `<h2>Journal</h2>${cards.join('') || '<p class="fine">No promises in hand.</p>'}
      ${trust ? `<p class="fine">Standing: ${esc(trust)}</p>` : ''}
      <div class="log">${st.journal.slice().reverse().map((j) => `<p><small>Day ${S.day(j.t)} ${S.hhmm(j.t)}</small> ${esc(j.text)}</p>`).join('')}</div><button data-a="close">Close (Esc)</button>`;
  }

  private mapHtml() {
    return `<h2>Map <small>landmarks appear once visited · click to place a pin (shown on the compass)</small></h2><canvas class="map" width="900" height="560"></canvas><button data-a="unpin">Remove pin</button> <button data-a="close">Close (Esc)</button>`;
  }
  private drawMap() {
    const cv = this.panelEl.querySelector('canvas.map') as HTMLCanvasElement;
    const c = cv.getContext('2d')!;
    const st = this.game.g;
    const far = st.visited.some((v) => v.startsWith('u_') || v === 'gate' || v === 'ridge' || v === 'well');
    const X0 = -5,
      X1 = far ? 560 : 105,
      Z0 = -12,
      Z1 = far ? 130 : 90;
    const sx = cv.width / (X1 - X0),
      sz = cv.height / (Z1 - Z0);
    const s = Math.min(sx, sz);
    const P = (x: number, z: number) => [(x - X0) * s, (z - Z0) * s] as const;
    c.fillStyle = '#d8c7a2';
    c.fillRect(0, 0, cv.width, cv.height);
    // river
    c.fillStyle = '#7d9aa3';
    c.fillRect(0, 0, cv.width, P(0, 8)[1]);
    for (const b of VILLAGE.buildings) {
      const [x, z] = P(b.x, b.z);
      c.fillStyle = '#9b7f59';
      c.fillRect(x, z, b.width * s, b.depth * s);
      c.strokeStyle = '#3c3024';
      c.strokeRect(x, z, b.width * s, b.depth * s);
      c.fillStyle = '#1e1813';
      c.font = `${Math.max(10, 12)}px Georgia, serif`;
      if (st.visited.includes(b.id)) c.fillText(b.label, x + 3, z + 14);
    }
    c.strokeStyle = '#6b5638';
    c.setLineDash([6, 4]);
    for (const r of Object.values(VILLAGE.routes)) {
      c.beginPath();
      r.forEach(([x, z], i) => (i ? c.lineTo(...P(x, z)) : c.moveTo(...P(x, z))));
      c.stroke();
    }
    c.setLineDash([]);
    for (const l of [...LANDMARKS, ...UPLAND_LANDMARKS]) {
      if (!st.visited.includes(l.id)) continue;
      const [x, z] = P(l.x, l.z);
      c.fillStyle = '#20160f';
      c.beginPath();
      c.moveTo(x, z - 6);
      c.lineTo(x + 5, z);
      c.lineTo(x, z + 6);
      c.lineTo(x - 5, z);
      c.fill();
      c.fillText(l.label, x + 8, z + 4);
    }
    if (st.pin) {
      const [x, z] = P(st.pin[0], st.pin[1]);
      c.fillStyle = '#a3311f';
      c.fillText('▼ pin', x - 8, z);
    }
    // you
    const p = this.game.sim.motor.sole;
    const [px, pz] = P(p.x, p.z);
    const yaw = this.game.sim.motor.yaw;
    c.save();
    c.translate(px, pz);
    c.rotate(-yaw);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#000';
    c.beginPath();
    c.moveTo(0, 9);
    c.lineTo(6, -6);
    c.lineTo(0, -2);
    c.lineTo(-6, -6);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
    cv.onclick = (e) => {
      const r = cv.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * cv.width,
        z = ((e.clientY - r.top) / r.height) * cv.height;
      st.pin = [x / s + X0, z / s + Z0];
      this.lastPanelKey = '';
    };
  }

  private pauseHtml() {
    const st = this.game.g;
    return `<h2>Paused <small>${esc(summary(st))}</small></h2>
      <div class="menu"><button data-a="resume">Resume</button><button data-a="save">Save journey</button><button data-a="loadlist">Load journey</button><button data-a="settings">Settings</button><button data-a="title">Return to title</button></div>
      ${this.slots.length ? `<div class="slots">${this.slots.map((s) => `<button data-slot="${s.slot}">${esc(s.summary)}<small>${s.slot} · saved ${new Date(s.savedAt).toLocaleString()}</small></button>`).join('')}</div>` : ''}`;
  }

  private restHtml() {
    const g = this.game;
    const opts = [1, 4, 8];
    return `<h2>Rest</h2><p class="fine">Time passes; energy returns. It is ${S.hhmm(g.g.clock)}.</p>
      <div class="menu">${opts.map((h) => { const w = g.restWarning(h); return `<button data-rest="${h}">${h} hour${h > 1 ? 's' : ''} (until ${S.hhmm(g.g.clock + h * 60)})${w ? `<small class="why">⚠ ${esc(w)}</small>` : ''}</button>`; }).join('')}<button data-a="close">Not now</button></div>`;
  }

  private animalHtml() {
    const g = this.game;
    const a = g.animalMenu!;
    const st = g.g;
    const acts: [string, string, boolean, string][] = [];
    if (a.species === 'horse') {
      const h = st.animals.ash;
      const atTrough = Math.hypot(a.x - 18, a.z - 60.2) < 2.2;
      const nearPost = Math.hypot(a.x - 24.2, a.z - 73.4) < 2.5;
      acts.push(['ride', st.world.flags.gateOpen || true ? 'Mount and ride' : 'Mount', !st.horse.tied, 'Untie him first (take the lead rope)']);
      acts.push(['lead', a.mode === 'lead' ? 'Let go of the lead rope' : 'Take the lead rope', true, '']);
      acts.push(['call', 'Call him', true, '']);
      acts.push(['feed-fodder', 'Feed barley fodder', S.count(st, 'fodder') > 0, 'No fodder (the upland trader sells it)']);
      acts.push(['feed-bread', 'Offer bread', S.count(st, 'bread') > 0, 'No bread']);
      acts.push(['water', 'Water him at the trough', atTrough, 'Lead him to the stable trough']);
      acts.push(['groom', 'Groom', S.count(st, 'brush') > 0, 'You need a brush — ask Sahl']);
      acts.push(['tie', 'Tie him at the post', nearPost && !st.horse.tied, nearPost ? 'Already tied' : 'Not at the post']);
      const stats = `Nourishment ${Math.round(h.nourishment ?? 0)} · Water ${Math.round(h.hydration ?? 0)} · Groomed ${Math.round(h.groomed ?? 0)} · Bond ${st.horse.bond.toFixed(1)}/3`;
      return `<h2>Ash <small>${stats}</small></h2><div class="menu">${acts.map(([k, l, ok, why]) => `<button data-animal="${k}" ${ok ? '' : `disabled title="${esc(why)}"`}>${l}${ok ? '' : `<small class="why">${esc(why)}</small>`}</button>`).join('')}<button data-a="close">Leave him be</button></div>`;
    }
    const tr = st.animals[a.id].trust;
    acts.push(['talk', 'Talk softly', true, '']);
    acts.push(['feed', a.species === 'cat' ? 'Set down a date' : 'Offer a piece of bread', S.count(st, a.species === 'cat' ? 'dates' : 'bread') > 0, a.species === 'cat' ? 'No dates' : 'No bread']);
    acts.push(['pet', 'Reach out a hand', true, '']);
    acts.push(['watch', 'Watch for a moment', true, '']);
    if (a.species === 'dog') acts.push(['invite', st.animals.reed.following ? 'Send him home' : 'Invite him along', true, '']);
    return `<h2>${a.name} <small>${a.species === 'cat' ? 'stray cat' : 'stray dog'} · ${['wary', 'curious', 'at ease', 'trusting'][tr]}</small></h2><div class="menu">${acts.map(([k, l, ok, why]) => `<button data-animal="${k}" ${ok ? '' : `disabled title="${esc(why)}"`}>${l}${ok ? '' : `<small class="why">${esc(why)}</small>`}</button>`).join('')}<button data-a="close">Leave</button></div>`;
  }

  // ── wiring ────────────────────────────────────────────────────────────────
  private wire() {
    const g = this.game;
    const st = g.g;
    const P = this.panelEl;
    const say = (t: string) => {
      this.message = t;
      this.lastPanelKey = '';
      setTimeout(() => {
        if (this.message === t) (this.message = ''), (this.lastPanelKey = '');
      }, 3500);
    };
    P.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) => (b.onclick = () => (g.choose(Number(b.dataset.choice)), (this.lastPanelKey = ''))));
    P.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((b) => (b.onclick = () => ((this.invCat = Number(b.dataset.cat)), (this.invSel = null), (this.lastPanelKey = ''))));
    P.querySelectorAll<HTMLButtonElement>('[data-sel]').forEach((b) => (b.onclick = () => ((this.invSel = b.dataset.sel!), (this.lastPanelKey = ''))));
    P.querySelectorAll<HTMLButtonElement>('[data-unpan]').forEach((b) => (b.onclick = () => { const r = S.transfer(st, b.dataset.unpan!, false, this.horseNear()); say(r.ok ? 'Taken from the panniers.' : r.why!); }));
    P.querySelectorAll<HTMLButtonElement>('[data-inv]').forEach(
      (b) =>
        (b.onclick = () => {
          const s = st.items.find((x) => x.uid === this.invSel);
          if (!s) return;
          let r: S.Result = { ok: false };
          switch (b.dataset.inv) {
            case 'eat':
              r = S.eat(st, s.item);
              if (r.ok) g.caption(`You eat ${s.item === 'dates' ? 'a date' : 'some bread'}.`, 'sound');
              break;
            case 'drink':
              r = S.drink(st);
              if (r.ok) g.caption('You drink from the skin.', 'sound');
              break;
            case 'equip':
              r = S.equip(st, s.uid, true);
              break;
            case 'unequip':
              r = S.equip(st, s.uid, false);
              break;
            case 'split':
              r = S.splitStack(st, s.uid, Math.floor(s.qty / 2));
              break;
            case 'drop':
              r = S.dropStack(st, s.uid, 1);
              break;
            case 'horse':
              r = S.transfer(st, s.uid, true, this.horseNear());
              break;
            case 'camp': {
              const t = g.pitchCamp();
              r = { ok: t.startsWith('You unroll'), why: t };
              if (r.ok) {
                g.caption(t, 'note');
                g.closePanel();
                this.onResume?.();
              }
              break;
            }
          }
          say(r.ok ? 'Done.' : (r.why ?? 'Not possible.'));
        }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => (b.onclick = () => ((this.tradeSel = { side: 'buy', id: b.dataset.buy! }), (this.lastPanelKey = ''))));
    P.querySelectorAll<HTMLButtonElement>('[data-sellsel]').forEach((b) => (b.onclick = () => ((this.tradeSel = { side: 'sell', id: b.dataset.sellsel! }), (this.lastPanelKey = ''))));
    P.querySelectorAll<HTMLButtonElement>('[data-trade]').forEach(
      (b) =>
        (b.onclick = () => {
          const shop = SHOPS[g.tradeWith!];
          const a = b.dataset.trade;
          if (a === 'cancel') this.tradeSel = null;
          else if (a === 'confirm-buy' && this.tradeSel) {
            const r = S.buy(st, shop, this.tradeSel.id, 1);
            say(r.ok ? 'Bought.' : r.why!);
            this.tradeSel = null;
          } else if (a === 'confirm-sell' && this.tradeSel) {
            const s = st.items.find((x) => x.uid === this.tradeSel!.id)!;
            const r = S.sell(st, shop, s.uid, S.PRICES[s.item]?.lot ?? 1);
            say(r.ok ? 'Sold.' : r.why!);
            this.tradeSel = null;
          }
          this.lastPanelKey = '';
        }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-rest]').forEach((b) => (b.onclick = () => (g.rest(Number(b.dataset.rest)), (this.lastPanelKey = ''), this.onResume?.())));
    P.querySelectorAll<HTMLButtonElement>('[data-animal]').forEach(
      (b) =>
        (b.onclick = () => {
          const a = g.animalMenu!;
          const s = g.sim.motor.sole;
          let t = '';
          switch (b.dataset.animal) {
            case 'talk':
              t = g.animals.talk(a);
              break;
            case 'feed': {
              const item = a.species === 'cat' ? 'dates' : 'bread';
              if (!S.removeItem(st, item, 1).ok) break;
              t = g.animals.feed(a, s).text;
              g.closePanel();
              this.onResume?.();
              break;
            }
            case 'pet':
              t = g.animals.pet(a);
              break;
            case 'watch':
              t = a.species === 'cat' ? (a.tailUp > 0.6 ? 'Her tail is up, the tip relaxed. She is at ease.' : 'Her tail is low and twitching. Give her room.') : st.animals.reed.trust >= 2 ? 'Loose, easy, ears soft. He likes you.' : 'Weight back, ears up. He is not sure of you yet.';
              break;
            case 'invite':
              t = g.animals.invite(a, !st.animals.reed.following);
              break;
            case 'feed-fodder':
              S.removeItem(st, 'fodder', 1);
              t = g.animals.horseFeed('fodder');
              break;
            case 'feed-bread':
              S.removeItem(st, 'bread', 1);
              t = g.animals.horseFeed('bread');
              break;
            case 'water':
              t = g.animals.horseWater(Math.hypot(a.x - 18, a.z - 60.2) < 2.2);
              break;
            case 'groom':
              t = g.animals.horseGroom();
              break;
            case 'call':
              t = g.animals.horseCall(s.x, s.z);
              break;
            case 'lead':
              t = g.animals.horseLead(a.mode !== 'lead');
              g.closePanel();
              this.onResume?.();
              break;
            case 'tie':
              t = g.animals.horseTie(Math.hypot(a.x - 24.2, a.z - 73.4) < 2.5);
              break;
            case 'ride':
              t = g.mount();
              g.closePanel();
              this.onResume?.();
              break;
          }
          if (t) g.caption(t, 'note');
          this.lastPanelKey = '';
        }),
    );
    P.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((i) => (i.oninput = () => (window as any).__doaSound?.setVolume(Number(i.value) / 100)));
    P.querySelectorAll<HTMLSelectElement>('[data-gfx]').forEach((i) => (i.onchange = () => (window as any).__doaAtmo?.setGfx(i.value)));
    P.querySelectorAll<HTMLInputElement>('[data-set]').forEach(
      (i) =>
        (i.onchange = () => {
          const k = i.dataset.set as keyof S.GameState['settings'];
          if (k === 'textScale') st.settings.textScale = Number((i as unknown as HTMLSelectElement).value);
          else (st.settings as any)[k] = i.checked;
          this.applyTextScale();
          try {
            localStorage.setItem('doa.gameSettings', JSON.stringify(st.settings));
          } catch {
            /* private mode */
          }
        }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-camp]').forEach(
      (b) =>
        (b.onclick = () => {
          const t = g.campAction(b.dataset.camp as 'fire');
          g.caption(t, 'note');
          if (b.dataset.camp === 'strike') {
            g.closePanel();
            this.onResume?.();
          }
          this.lastPanelKey = '';
        }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => (b.onclick = () => this.onLoad?.(b.dataset.slot!)));
    P.querySelectorAll<HTMLButtonElement>('[data-a]').forEach(
      (b) =>
        (b.onclick = async () => {
          switch (b.dataset.a) {
            case 'close':
              g.closePanel();
              this.tradeSel = null;
              this.onResume?.();
              break;
            case 'resume':
              this.resume();
              break;
            case 'continue':
              this.onLoad?.(this.slots[0].slot);
              break;
            case 'new':
              this.onNewGame?.();
              break;
            case 'load':
              (P.querySelector('.slots') as HTMLElement).hidden = false;
              break;
            case 'loadlist':
              await this.refreshSlots();
              break;
            case 'settings':
              this.settingsOpen = true;
              break;
            case 'settings-close':
              this.settingsOpen = false;
              break;
            case 'title':
              this.onQuitToTitle?.();
              break;
            case 'unpin':
              st.pin = null;
              break;
            case 'save':
              await this.save();
              break;
          }
          this.lastPanelKey = '';
        }),
    );
  }

  async save(force = false) {
    const g = this.game;
    // never save mid-climb: store the last safe grounded anchor
    const t = g.sim.motor.t;
    const snap = structuredClone(g.g);
    if (!t || t.state !== 'ground' || t.action) snap.player.pos = [...snap.player.safeAnchor];
    g.saveState = 'saving';
    try {
      const r = await this.store.save(this.slot, snap, { force });
      g.saveState = r.ok ? 'saved' : 'failed';
      this.message = r.ok ? 'Journey saved.' : `Not saved: ${r.why}. Your progress is still here — try again.`;
      if (r.ok) g.g.revision = r.revision!;
    } catch (e) {
      g.saveState = 'failed';
      this.message = `Not saved: ${(e as Error).message}. Your progress is still here — try again.`;
    }
    await this.refreshSlots();
    this.lastPanelKey = '';
  }
}
