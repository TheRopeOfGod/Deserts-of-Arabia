// Durable saves (IndexedDB "deserts-of-arabia", stores "slots" and "backups").
// A save writes the slot and moves the previous good snapshot to backups in ONE transaction. Each snapshot
// carries a revision; a write is refused when the stored revision is newer than the one this tab loaded
// (a second tab moved on). Failed writes keep progress in memory and report "unsaved" with a retry.
// Snapshots migrate sequentially from older schema versions; invalid data falls back to the backup.
import { newGame, SCHEMA_VERSION, type GameState } from './state';

const DB = 'deserts-of-arabia';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('slots')) db.createObjectStore('slots');
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

export interface SlotInfo {
  slot: string;
  revision: number;
  clock: number;
  savedAt: number;
  summary: string;
}

export interface Snapshot {
  schemaVersion: number;
  slotId: string;
  revision: number;
  savedAt: number;
  state: GameState;
}

/** Sequential migrations: v1 → v2 → v3. */
const MIGRATIONS: Record<number, (s: any) => any> = {
  1: (s) => ({ ...s, contracts: s.contracts ?? [], schemaVersion: 2 }),
  2: (s) => ({ ...s, horse: { panniers: [], tied: true, pos: [24.2, 0, 73.2], yaw: Math.PI, bond: 1, id: 'ash', ...(s.horse ?? {}) }, world: { camp: null, weatherSeed: 1, flags: {}, ...(s.world ?? {}) }, schemaVersion: 3 }),
};

export function migrate(raw: any): GameState {
  let s = structuredClone(raw);
  let v = s.schemaVersion ?? 1;
  while (v < SCHEMA_VERSION) {
    const f = MIGRATIONS[v];
    if (!f) throw new Error(`no migration from v${v}`);
    s = f(s);
    v = s.schemaVersion;
  }
  // fill anything a newer game added
  const base = newGame();
  for (const k of Object.keys(base) as (keyof GameState)[]) if (s[k] === undefined) (s as any)[k] = base[k];
  return validate(s);
}

/** Reject non-finite positions, unknown or negative quantities; keep ids stable. */
export function validate(s: GameState): GameState {
  const fin = (v: number[]) => v.every((x) => Number.isFinite(x));
  if (!fin(s.player.pos) || !fin(s.player.safeAnchor)) throw new Error('bad position');
  if (!Number.isFinite(s.clock) || !Number.isFinite(s.purse) || s.purse < 0) throw new Error('bad clock or purse');
  for (const it of s.items) if (!(it.qty > 0) || !it.uid || (it.water_l !== undefined && (it.water_l < 0 || it.water_l > 1.0001 * it.qty))) throw new Error(`bad item ${it.item}`);
  const uids = new Set(s.items.map((i) => i.uid));
  if (uids.size !== s.items.length) throw new Error('duplicate item ids');
  return s;
}

export class SaveStore {
  /** revision this tab last loaded or wrote, per slot */
  private base: Record<string, number> = {};

  async list(): Promise<SlotInfo[]> {
    const db = await open();
    return new Promise((res, rej) => {
      const out: SlotInfo[] = [];
      const tx = db.transaction('slots', 'readonly');
      const c = tx.objectStore('slots').openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return res(out.sort((a, b) => b.savedAt - a.savedAt));
        const v = cur.value as Snapshot;
        out.push({ slot: String(cur.key), revision: v.revision, clock: v.state.clock, savedAt: v.savedAt, summary: summary(v.state) });
        cur.continue();
      };
      c.onerror = () => rej(c.error);
    });
  }

  async load(slot: string): Promise<GameState> {
    const db = await open();
    const get = (store: string) =>
      new Promise<Snapshot | undefined>((res, rej) => {
        const r = db.transaction(store, 'readonly').objectStore(store).get(slot);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    const snap = await get('slots');
    if (!snap) throw new Error('empty slot');
    try {
      const st = migrate({ ...snap.state, schemaVersion: snap.schemaVersion });
      this.base[slot] = snap.revision;
      return st;
    } catch (e) {
      // the slot is unreadable: recover the previous good save
      const bk = await get('backups');
      if (!bk) throw e;
      const st = migrate({ ...bk.state, schemaVersion: bk.schemaVersion });
      this.base[slot] = snap.revision; // writing will replace the bad slot
      console.warn('slot unreadable, recovered backup', e);
      return st;
    }
  }

  /** Atomic write: slot ← new snapshot, backups ← previous slot. Rejects when another tab saved newer. */
  async save(slot: string, state: GameState, opts: { force?: boolean; failForTest?: boolean } = {}): Promise<{ ok: boolean; why?: string; revision?: number }> {
    const db = await open();
    validate(state);
    return new Promise((res) => {
      const tx = db.transaction(['slots', 'backups'], 'readwrite');
      const slots = tx.objectStore('slots'),
        backups = tx.objectStore('backups');
      let result: { ok: boolean; why?: string; revision?: number } = { ok: false, why: 'aborted' };
      const g = slots.get(slot);
      g.onsuccess = () => {
        const prev = g.result as Snapshot | undefined;
        const base = this.base[slot] ?? 0;
        if (prev && prev.revision > base && !opts.force) {
          result = { ok: false, why: 'stale: this journey was saved more recently in another tab' };
          tx.abort();
          return;
        }
        const rev = Math.max(base, prev?.revision ?? 0) + 1;
        const snap: Snapshot = { schemaVersion: SCHEMA_VERSION, slotId: slot, revision: rev, savedAt: Date.now(), state: structuredClone({ ...state, revision: rev }) };
        if (prev) backups.put(prev, slot);
        slots.put(snap, slot);
        if (opts.failForTest) {
          result = { ok: false, why: 'storage write failed (simulated)' };
          tx.abort();
          return;
        }
        result = { ok: true, revision: rev };
      };
      tx.oncomplete = () => {
        if (result.ok) this.base[slot] = result.revision!;
        res(result);
      };
      tx.onabort = () => res(result.ok ? { ok: false, why: 'storage write failed' } : result);
      tx.onerror = () => res({ ok: false, why: tx.error?.message ?? 'storage error' });
    });
  }

  async remove(slot: string) {
    const db = await open();
    await new Promise<void>((res) => {
      const tx = db.transaction(['slots', 'backups'], 'readwrite');
      tx.objectStore('slots').delete(slot);
      tx.objectStore('backups').delete(slot);
      tx.oncomplete = () => res();
    });
  }
}

export function summary(s: GameState) {
  const d = Math.floor(s.clock / 1440) + 1;
  const m = ((s.clock % 1440) + 1440) % 1440;
  const q = s.quests.second_tally?.state;
  const where = s.player.map === 'reedbank' ? (s.player.pos[0] > 105 ? 'the road east' : 'Reedbank') : s.player.map;
  return `Day ${d}, ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')} · ${where} · ${s.purse} dirham${s.purse === 1 ? '' : 's'} · ${q === 'completed' ? 'tally delivered' : q === 'carrying' ? 'carrying the tally' : 'no work yet'}`;
}
