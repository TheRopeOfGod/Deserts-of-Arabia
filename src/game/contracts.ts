// Delivery contracts after the first job (phase 4–6). Handcrafted table, stable ids; each pays once.
// Kinds: ordinary · urgent (deadline) · fragile (condition drops on hard landings, rolls, dives) ·
// confidential (keep it private: showing it to an official breaks trust with the sender) · valuable (tempting
// to thieves on the road). Delivering reliably raises trust with both households and the destination hub.
import type { MotorTelemetry } from '../motor/motor';
import type { Choice } from './dialogue';
import type { Game, Prompt } from './game';
import type { Npc } from './npcs';
import { HOUSEHOLD, person } from './people';
import * as S from './state';
import type { Contract } from './state';

type Spec = Omit<Contract, 'state' | 'deadline'> & { hours: number | null; unlock: 'tally' | 'upland'; line: string; thanks: string };

export const CONTRACTS: Spec[] = [
  { id: 'c_bowls', kind: 'fragile', from: 'salma', fromHub: 'reedbank', to: 'nadim', toHub: 'reedbank', item: 'parcel_jar', fee: 2, hours: null, unlock: 'tally', line: 'This oil jar for Nadim at the guesthouse. Carry it like an egg. Two dirhams, and I will know if it was dropped.', thanks: 'Not a crack. Salma will be pleased. Two dirhams.' },
  { id: 'c_reeds', kind: 'ordinary', from: 'rana', fromHub: 'reedbank', to: 'mira', toHub: 'reedbank', item: 'parcel_cloth', fee: 1, hours: null, unlock: 'tally', line: 'The binding cloth for Mira at the workshop. She forgot it on the bank. One dirham.', thanks: 'My binding! One dirham, and thank Rana for me.' },
  { id: 'c_herbs', kind: 'urgent', from: 'hala', fromHub: 'reedbank', to: 'u_healer', toHub: 'upland', item: 'medicine', fee: 6, hours: 10, unlock: 'upland', line: 'Herbs for Yamna, the healer in the upland village. Her patient cannot wait past the evening. Six dirhams if it arrives in time.', thanks: 'In time. Sit — drink something. Six dirhams, as promised.' },
  { id: 'c_letter', kind: 'confidential', from: 'warda', fromHub: 'reedbank', to: 'u_trader', toHub: 'upland', item: 'letter_sealed', fee: 4, hours: null, unlock: 'upland', line: 'A sealed letter for Bishr, the trader up the hill. Nobody else reads it, nobody else hears of it. Four dirhams.', thanks: 'The seal is whole. Good. Four dirhams — and you never carried this.' },
  { id: 'c_purse', kind: 'valuable', from: 'nadim', fromHub: 'reedbank', to: 'u_innkeeper', toHub: 'upland', item: 'purse_coins', fee: 5, hours: null, unlock: 'upland', line: 'A tied purse for Hind, who keeps the upland rest house. Debts between innkeepers. Take the road you trust. Five dirhams.', thanks: 'Every coin. Nadim chose his courier well. Five dirhams.' },
  { id: 'c_return_cloth', kind: 'ordinary', from: 'u_trader', fromHub: 'upland', to: 'warda', toHub: 'reedbank', item: 'parcel_cloth', fee: 3, hours: null, unlock: 'upland', line: 'Wool cloth for Warda, the date seller at Reedbank. Three dirhams on delivery.', thanks: 'From Bishr? Then he has paid his part. Three dirhams.' },
  { id: 'c_return_jar', kind: 'fragile', from: 'u_baker', fromHub: 'upland', to: 'salma', toHub: 'reedbank', item: 'parcel_jar', fee: 4, hours: null, unlock: 'upland', line: 'A starter jar for Salma the potter, down at the river. It must not break. Four dirhams.', thanks: 'Whole! Four dirhams. You have careful hands.' },
  { id: 'c_return_word', kind: 'urgent', from: 'u_innkeeper', fromHub: 'upland', to: 'munir', toHub: 'reedbank', item: 'letter_sealed', fee: 5, hours: 12, unlock: 'upland', line: 'Word for Munir the ferryman before tomorrow morning: a caravan needs the crossing. Five dirhams if it is in time.', thanks: 'Before morning — good. I will have the rope ready. Five dirhams.' },
];

export class Contracts {
  private lastVy = 0;
  constructor(private game: Game) {}

  get g() {
    return this.game.g;
  }
  spec(id: string) {
    return CONTRACTS.find((c) => c.id === id)!;
  }
  describe(c: Contract) {
    return `${S.ITEMS[c.item].label.toLowerCase()} for ${person(c.to).name}`;
  }

  private unlocked(s: Spec) {
    if (s.unlock === 'tally') return this.g.quests.second_tally.state === 'completed';
    return this.g.quests.second_tally.state === 'completed' && !!this.g.world.flags.gateOpen;
  }

  /** Offers from this person (not yet taken) and deliveries you carry for them. */
  choices(n: Npc): Choice[] {
    const out: Choice[] = [];
    const offer = CONTRACTS.find((s) => s.from === n.def.id && this.unlocked(s) && !this.g.contracts.some((c) => c.id === s.id && c.state !== 'declined'));
    if (offer) out.push({ label: `Any deliveries? (${offer.kind})`, go: '', command: `offer:${offer.id}` });
    for (const c of this.g.contracts) if (c.state === 'carrying' && c.to === n.def.id) out.push({ label: `I have ${S.ITEMS[c.item].label.toLowerCase()} from ${person(c.from).name}`, go: '', command: `deliver:${c.id}` });
    return out;
  }
  workLine(n: Npc): string | undefined {
    const offer = CONTRACTS.find((s) => s.from === n.def.id && this.unlocked(s) && !this.g.contracts.some((c) => c.id === s.id));
    if (offer) return `${offer.line}`;
    return undefined;
  }

  command(cmd: string): boolean {
    const [k, id] = cmd.split(':');
    const d = this.game.dialogue;
    const g = this.g;
    if (k === 'offer') {
      const s = this.spec(id);
      d?.say(`${s.line}${s.hours ? ` (by ${S.hhmm(g.clock + s.hours * 60)})` : ''}`, [
        { label: 'I will take it', go: '', command: `accept:${id}` },
        { label: 'Not this time', go: '', command: `decline:${id}` },
      ]);
      return true;
    }
    if (k === 'accept') {
      const s = this.spec(id);
      const r = S.once(g, `contract/${id}/accept`, () => {
        const a = S.addItem(g, s.item, 1, { owner: s.from });
        if (!a.ok) return a;
        const { hours, unlock, line, thanks, ...rest } = s;
        void unlock, line, thanks;
        g.contracts.push({ ...rest, state: 'carrying', deadline: hours ? g.clock + hours * 60 : null, condition: 1 });
        S.log(g, `Took ${this.describe(g.contracts[g.contracts.length - 1])} from ${person(s.from).name}. ${s.fee} dirhams on delivery${hours ? `, by ${S.hhmm(g.clock + hours * 60)} (day ${S.day(g.clock + hours * 60)})` : ''}.`);
        return { ok: true };
      });
      d?.say(r.ok ? 'Good. Here it is.' : `(${r.why})`);
      this.game.autosave(true);
      return true;
    }
    if (k === 'decline') {
      d?.say('Another time, then.');
      return true;
    }
    if (k === 'deliver') {
      const c = g.contracts.find((x) => x.id === id)!;
      const s = this.spec(id);
      const r = S.once(g, `contract/${id}/handover`, () => {
        if (c.state !== 'carrying') return { ok: false, why: 'not carrying it' };
        if (!S.count(g, c.item)) return { ok: false, why: 'it is not with you' };
        S.removeItem(g, c.item, 1);
        const late = c.deadline !== null && g.clock > c.deadline;
        const broken = (c.condition ?? 1) < 0.5;
        let pay = c.fee;
        if (late) pay = Math.floor(pay / 2);
        if (c.kind === 'fragile') pay = Math.round(pay * Math.max(0, c.condition ?? 1));
        g.purse += pay;
        c.state = late || broken ? 'failed' : 'delivered';
        const hhFrom = HOUSEHOLD[c.from] ?? c.fromHub,
          hhTo = HOUSEHOLD[c.to] ?? c.toHub;
        if (!late && !broken && !g.world.flags[`breach_${c.id}`]) {
          S.addTrust(g, hhFrom, 1);
          S.addTrust(g, hhTo, 1);
          S.addTrust(g, c.toHub, 1);
        } else S.addTrust(g, hhFrom, -1);
        S.log(g, `Delivered ${this.describe(c)}${late ? ' — late' : ''}${broken ? ' — damaged' : ''}. Paid ${pay}.`);
        return { ok: true };
      });
      if (r.ok && r.why !== 'already done') {
        const late = c.deadline !== null && g.clock > c.deadline;
        d?.say(late ? 'Late. I will pay half, and I will remember.' : (c.condition ?? 1) < 0.5 ? 'It is broken. What use is it now?' : s.thanks);
        this.game.autosave(true);
      } else d?.say(r.why === 'already done' ? 'You already brought it.' : `(${r.why})`);
      return true;
    }
    return false;
  }

  /** Condition loss for fragile goods; deadline notices. */
  tick(t: MotorTelemetry) {
    const g = this.g;
    const carrying = g.contracts.filter((c) => c.state === 'carrying');
    if (!carrying.length) {
      this.lastVy = t.vel[1];
      return;
    }
    const landed = t.grounded && this.lastVy < -6.5;
    const rolled = t.dodging;
    const dived = t.state === 'underwater';
    for (const c of carrying) {
      const frag = S.ITEMS[c.item]?.properties.fragile;
      if (frag && landed) {
        c.condition = Math.max(0, (c.condition ?? 1) - 0.4);
        this.game.caption(`The jar knocks hard against you. (${Math.round(c.condition * 100)}%)`, 'warn');
      }
      if (frag && rolled && Math.random() < 0.02) c.condition = Math.max(0, (c.condition ?? 1) - 0.1);
      if (c.item === 'letter_sealed' && dived && (c.condition ?? 1) > 0.6) {
        c.condition = 0.6;
        this.game.caption('Water soaks the letter. The seal holds, the ink may not.', 'warn');
      }
      if (c.deadline !== null && g.clock > c.deadline && !g.world.flags[`late_${c.id}`]) {
        g.world.flags[`late_${c.id}`] = true;
        this.game.caption(`Too late for the ${S.ITEMS[c.item].label.toLowerCase()}.`, 'warn');
      }
    }
    this.lastVy = t.vel[1];
  }

  promptHere(): Prompt | null {
    return null;
  }
  interact() {
    return false;
  }
}
