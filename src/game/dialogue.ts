// Dialogue interpreter for production/09_Dialogues/Dialogue_Graph.json (plus contextual extras added by the
// game: trade at any merchant, beds, contracts, the watchman's question).
import graph from '../../production/09_Dialogues/Dialogue_Graph.json';
import { person } from './people';

export interface Choice {
  label: string;
  go: string;
  /** extra choice injected by the game: a command run directly */
  command?: string;
}

export interface DialogueCtx {
  speaker: string;
  /** facts for conditions: shop_open, witnessed_trespass, quest=carrying, asked_by_watch, … */
  facts: Set<string>;
  /** context keys in priority order that apply now */
  contexts: Set<string>;
  /** extra choices for this speaker (trade elsewhere, beds, contracts, …) */
  extras: Choice[];
  /** overrides: line text for a node by id (contracts, knock) */
  lineFor?: (node: string) => string | undefined;
  /** a stranger or the weather (not in the roster) */
  nameOverride?: { name: string; role: string };
}

type Node = { line?: string; lines?: Record<string, string>; choices?: [string, string, string?][]; next?: string; command?: string; branches?: any[]; ui?: string; on_close?: string; choices_from?: string; release?: string };
const G = graph as unknown as { entry: string; context_order: string[]; nodes: Record<string, Node> };

export interface DialogueView {
  speaker: string;
  name: string;
  role: string;
  text: string;
  choices: Choice[];
}

export class Dialogue {
  view!: DialogueView;
  done = false;
  /** commands emitted by the graph, consumed by the game */
  commands: string[] = [];
  /** 'trade' when the trade panel should open */
  ui: string | null = null;
  constructor(public ctx: DialogueCtx) {
    if (ctx.nameOverride) this.show(ctx.lineFor?.('greet') ?? '', []);
    else this.enter(G.entry);
  }

  private resolve(text: string) {
    if (!text) return '';
    if (text.startsWith('@speaker.')) {
      const k = text.slice(9) as 'greeting' | 'directions' | 'rumour';
      return (person(this.ctx.speaker) as any)[k] ?? '';
    }
    return text;
  }

  private cond(c?: string): boolean {
    if (!c) return true;
    return c.split(/\s+AND\s+/).every((t) => {
      t = t.trim();
      if (t.startsWith('speaker=')) return this.ctx.speaker === t.slice(8);
      return this.ctx.facts.has(t);
    });
  }

  private menuChoices(): Choice[] {
    const base = (G.nodes.greet.choices ?? []).filter((c) => this.cond(c[2])).map(([label, go]) => ({ label, go }));
    const leave = base.findIndex((c) => c.go === 'exit');
    const extras = this.ctx.extras;
    if (leave >= 0) base.splice(leave, 0, ...extras);
    else base.push(...extras);
    return base;
  }

  private show(text: string, choices: Choice[]) {
    const p = this.ctx.nameOverride ?? person(this.ctx.speaker);
    this.view = { speaker: this.ctx.speaker, name: p.name, role: p.role, text, choices };
  }

  enter(id: string): void {
    const over = this.ctx.lineFor?.(id);
    const n = G.nodes[id];
    if (id === 'exit' || !n) {
      this.done = true;
      return;
    }
    if (n.command) this.commands.push(n.command);
    if (n.ui) {
      this.ui = n.ui;
      this.show(this.view?.text ?? '', this.menuChoices());
      return;
    }
    if (id === 'greet') {
      const ctxKey = G.context_order.find((k) => k === 'default' || this.ctx.contexts.has(k))!;
      this.show(over ?? this.resolve(n.lines![ctxKey]), this.menuChoices());
      return;
    }
    if (n.branches) {
      for (const b of n.branches) {
        if (b.if && this.cond(b.if.replace('quest=', 'quest='))) {
          if (b.goto) return this.enter(b.goto);
          this.show(over ?? b.line, this.menuChoices());
          return;
        }
        if (b.else) {
          this.show(over ?? b.else, this.menuChoices());
          return;
        }
      }
    }
    if (n.choices_from) {
      this.show(this.view.text, this.menuChoices());
      return;
    }
    const text = over ?? this.resolve(n.line ?? '');
    if (n.choices) {
      this.show(text, n.choices.filter((c) => this.cond(c[2])).map(([label, go]) => ({ label, go })));
      return;
    }
    if (n.next === 'exit') {
      this.done = true;
      return;
    }
    if (n.next === 'menu' || n.next) {
      this.show(text, this.menuChoices());
      return;
    }
    this.show(text, this.menuChoices());
  }

  choose(i: number) {
    const c = this.view.choices[i];
    if (!c) return;
    this.ui = null;
    if (c.command) {
      this.commands.push(c.command);
      if (c.go === 'exit') this.done = true;
      else if (c.go) this.enter(c.go);
      return;
    }
    this.enter(c.go);
  }

  /** The game replaces the current line (e.g. the result of a command). */
  say(text: string, choices?: Choice[]) {
    this.show(text, choices ?? this.menuChoices());
  }
}
