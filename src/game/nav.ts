// Ground navigation for villagers and animals: a 0.5 m walkability grid sampled from the physics world at
// load (ground under a 2.5 m ceiling, clear of statics for a 0.25 m-radius body), A* with a wall-distance
// cost so paths keep to the middle of lanes, then line-of-sight smoothing. Doors are not obstacles: agents
// open them as they pass.
import type { YardWorld } from '../simulation/world';
import { G, groups } from '../simulation/world';

export interface NavGrid {
  x0: number;
  z0: number;
  cell: number;
  nx: number;
  nz: number;
  /** ground height per cell (NaN = not walkable) */
  h: Float32Array;
  /** distance to the nearest blocked cell, in cells (capped) */
  clear: Uint8Array;
}

const STATIC_ONLY = groups(0xffff, G.STATIC);

/** ground: expected terrain height (rays start 1.3 m above it; cells more than 0.7 m above it are furniture/roofs). */
export function buildNav(y: YardWorld, bounds = { x0: -3, z0: 0, x1: 104, z1: 88 }, cell = 0.5, ground: (x: number, z: number) => number = () => 0): NavGrid {
  const R = y.R;
  const nx = Math.ceil((bounds.x1 - bounds.x0) / cell),
    nz = Math.ceil((bounds.z1 - bounds.z0) / cell);
  const h = new Float32Array(nx * nz).fill(NaN);
  const body = new R.Capsule(0.5, 0.25);
  const rot = { x: 0, y: 0, z: 0, w: 1 };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = bounds.x0 + (i + 0.5) * cell,
        z = bounds.z0 + (j + 0.5) * cell;
      const base = ground(x, z);
      const hit = y.world.castRay(new R.Ray({ x, y: base + 1.3, z }, { x: 0, y: -1, z: 0 }), 3, true, undefined, STATIC_ONLY);
      if (!hit) continue;
      const gy = base + 1.3 - hit.timeOfImpact;
      if (gy < -0.12 || gy - base > 0.7) continue; // river, deep bank, roofs and furniture tops
      let blocked = false;
      y.world.intersectionsWithShape({ x, y: gy + 0.8, z }, rot, body, () => ((blocked = true), false), undefined, STATIC_ONLY);
      if (!blocked) h[j * nx + i] = gy;
    }
  // distance to blocked (chamfer, capped at 6 cells)
  const clear = new Uint8Array(nx * nz);
  const q: number[] = [];
  for (let k = 0; k < nx * nz; k++) {
    if (Number.isNaN(h[k])) {
      clear[k] = 0;
      q.push(k);
    } else clear[k] = 255;
  }
  for (let qi = 0; qi < q.length; qi++) {
    const k = q[qi];
    const i = k % nx,
      j = (k - i) / nx;
    const d = clear[k];
    if (d >= 6) continue;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di,
        b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const kk = b * nx + a;
      if (clear[kk] > d + 1) {
        clear[kk] = d + 1;
        q.push(kk);
      }
    }
  }
  for (let k = 0; k < nx * nz; k++) if (clear[k] === 255) clear[k] = 6;
  return { x0: bounds.x0, z0: bounds.z0, cell, nx, nz, h, clear };
}

export const cellOf = (n: NavGrid, x: number, z: number): [number, number] => [Math.floor((x - n.x0) / n.cell), Math.floor((z - n.z0) / n.cell)];
export const centre = (n: NavGrid, i: number, j: number): [number, number] => [n.x0 + (i + 0.5) * n.cell, n.z0 + (j + 0.5) * n.cell];
export function walkable(n: NavGrid, i: number, j: number) {
  return i >= 0 && j >= 0 && i < n.nx && j < n.nz && !Number.isNaN(n.h[j * n.nx + i]);
}
export function heightAt(n: NavGrid, x: number, z: number) {
  const [i, j] = cellOf(n, x, z);
  if (!walkable(n, i, j)) return null;
  return n.h[j * n.nx + i];
}

/** Nearest walkable cell to (x, z) within r metres. */
export function nearestWalkable(n: NavGrid, x: number, z: number, r = 4): [number, number] | null {
  const [ci, cj] = cellOf(n, x, z);
  const R = Math.ceil(r / n.cell);
  let best: [number, number] | null = null,
    bd = Infinity;
  for (let dj = -R; dj <= R; dj++)
    for (let di = -R; di <= R; di++) {
      const i = ci + di,
        j = cj + dj;
      if (!walkable(n, i, j)) continue;
      const d = di * di + dj * dj - n.clear[j * n.nx + i] * 0.3;
      if (d < bd) (bd = d), (best = [i, j]);
    }
  return best;
}

/** A* from (x,z) to (tx,tz); returns smoothed world waypoints (excluding the start), or null. */
export function findPath(n: NavGrid, x: number, z: number, tx: number, tz: number, extraCost?: (i: number, j: number) => number): [number, number][] | null {
  const s = nearestWalkable(n, x, z, 2.5),
    t = nearestWalkable(n, tx, tz, 3);
  if (!s || !t) return null;
  const N = n.nx * n.nz;
  const g = new Float32Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const si = s[1] * n.nx + s[0],
    ti = t[1] * n.nx + t[0];
  // binary heap of [f, k]
  const heap: number[] = [];
  const hf: number[] = [];
  const push = (k: number, f: number) => {
    heap.push(k);
    hf.push(f);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (hf[p] <= hf[c]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      [hf[p], hf[c]] = [hf[c], hf[p]];
      c = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const lk = heap.pop()!,
      lf = hf.pop()!;
    if (heap.length) {
      heap[0] = lk;
      hf[0] = lf;
      let c = 0;
      for (;;) {
        const l = 2 * c + 1,
          r = l + 1;
        let m = c;
        if (l < heap.length && hf[l] < hf[m]) m = l;
        if (r < heap.length && hf[r] < hf[m]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        [hf[m], hf[c]] = [hf[c], hf[m]];
        c = m;
      }
    }
    return top;
  };
  const hx = (k: number) => {
    const i = k % n.nx,
      j = (k - i) / n.nx;
    const dx = Math.abs(i - t[0]),
      dz = Math.abs(j - t[1]);
    return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
  };
  g[si] = 0;
  push(si, hx(si));
  let found = false,
    it = 0;
  while (heap.length && it++ < 200000) {
    const k = pop();
    if (closed[k]) continue;
    closed[k] = 1;
    if (k === ti) {
      found = true;
      break;
    }
    const i = k % n.nx,
      j = (k - i) / n.nx;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di,
          b = j + dj;
        if (!walkable(n, a, b)) continue;
        if (di && dj && (!walkable(n, i + di, j) || !walkable(n, i, j + dj))) continue; // no corner cutting
        const kk = b * n.nx + a;
        if (closed[kk]) continue;
        if (Math.abs(n.h[kk] - n.h[k]) > n.cell * 0.8) continue; // too steep to walk
        const c = n.clear[kk];
        // stay off walls; steps up/down cost a little more
        const step = (di && dj ? 1.414 : 1) * (1 + (c <= 1 ? 1.5 : c <= 2 ? 0.6 : c <= 3 ? 0.2 : 0)) + Math.abs(n.h[kk] - n.h[k]) * 2 + (extraCost ? extraCost(a, b) : 0);
        const ng = g[k] + step;
        if (ng < g[kk]) {
          g[kk] = ng;
          from[kk] = k;
          push(kk, ng + hx(kk));
        }
      }
  }
  if (!found) return null;
  const cells: number[] = [];
  for (let k = ti; k !== -1; k = from[k]) cells.push(k);
  cells.reverse();
  // line-of-sight smoothing on the grid
  const los = (a: number, b: number) => {
    let i0 = a % n.nx,
      j0 = (a - i0) / n.nx;
    const i1 = b % n.nx,
      j1 = (b - i1) / n.nx;
    const steps = Math.max(Math.abs(i1 - i0), Math.abs(j1 - j0)) * 2;
    for (let s2 = 0; s2 <= steps; s2++) {
      const u = steps ? s2 / steps : 0;
      const i = Math.round(i0 + (i1 - i0) * u),
        j = Math.round(j0 + (j1 - j0) * u);
      if (!walkable(n, i, j) || n.clear[j * n.nx + i] < 2) return false;
      if (Math.abs(n.h[j * n.nx + i] - n.h[a]) > 0.35) return false;
    }
    return true;
  };
  const out: number[] = [cells[0]];
  let anchor = 0;
  for (let c = 2; c < cells.length; c++) {
    if (!los(cells[anchor], cells[c])) {
      out.push(cells[c - 1]);
      anchor = c - 1;
    }
  }
  out.push(cells[cells.length - 1]);
  return out.slice(1).map((k) => {
    const i = k % n.nx,
      j = (k - i) / n.nx;
    return centre(n, i, j);
  });
}
