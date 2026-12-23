// Drawn size-pair chances (README "Drawn size-pair chances"): six whole numbers in [0, L], one per size pair, each that
// pair's chance per encounter in percent. Two procedures:
//   pairs=mixing (drawMixingFirst)  the share between different sizes, w, and the total, T, are drawn first
//   pairs=draw   (drawPairChances)  a fixed total, split into six and dealt at random to the pairs
// Pure and deterministic: their own seeded stream, never the world's.

import { makeRng, rand, type RngState } from './rng';

/** the six size pairs, in the order the numbers are stored: cell-cell, org-org, herd-herd, cell-org, cell-herd, org-herd */
export const PAIR_ORDER = ['cc', 'oo', 'hh', 'co', 'ch', 'oh'] as const;

export interface PairChances {
  /** whole percentages per pair, in PAIR_ORDER */
  lock: readonly number[];
  catalysis: readonly number[];
}

/** index into PAIR_ORDER of the unordered size pair (ta, tb), sizes 0 cells, 1 organisms, 2 herds */
export function pairIndex(ta: number, tb: number): number {
  if (ta === tb) return ta;
  const lo = Math.min(ta, tb);
  const hi = Math.max(ta, tb);
  return lo === 0 ? (hi === 1 ? 3 : 4) : 5;
}

/**
 * N(k, s): ways to split s into k whole numbers, each 0..L. Returned as a table n[k][s] for k <= parts, s <= total.
 * For 6 parts and totals up to 600 the counts stay far below 2^53, so doubles are exact.
 */
export function countSplits(parts: number, total: number, L: number): number[][] {
  const n: number[][] = [Array.from({ length: total + 1 }, (_, s) => (s === 0 ? 1 : 0))];
  for (let k = 1; k <= parts; k++) {
    const row = new Array<number>(total + 1).fill(0);
    for (let s = 0; s <= total; s++) {
      let sum = 0;
      for (let v = 0; v <= Math.min(L, s); v++) sum += n[k - 1][s - v];
      row[s] = sum;
    }
    n.push(row);
  }
  return n;
}

/**
 * `parts` numbers adding up to `total`, drawn one at a time. y_k = v has weight N(m, R_k - v) / N(m + 1, R_k)
 * (m = numbers still to come), so every valid split is equally likely and nothing is thrown away. The last is forced.
 * Requires 0 <= total <= parts x L.
 */
export function drawSplit(r: RngState, parts: number, total: number, L: number): number[] {
  const n = countSplits(parts, total, L);
  const ys: number[] = [];
  let R = total;
  for (let k = 0; k < parts - 1; k++) {
    const m = parts - 1 - k;
    const lo = Math.max(0, R - L * m);
    const hi = Math.min(L, R);
    let u = rand(r) * n[m + 1][R];
    let v = lo;
    for (; v < hi; v++) {
      u -= n[m][R - v];
      if (u < 0) break;
    }
    ys.push(v);
    R -= v;
  }
  ys.push(R);
  return ys;
}

/** pairs=draw, step 1: six numbers adding up to `total` */
export function drawSix(r: RngState, total: number, L: number): number[] {
  return drawSplit(r, 6, total, L);
}

/** pairs=draw, step 2: deal the numbers to the six pairs by a random ordering (Fisher-Yates). */
export function deal(r: RngState, ys: readonly number[]): number[] {
  const xs = ys.slice();
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand(r) * (i + 1));
    const t = xs[i];
    xs[i] = xs[j];
    xs[j] = t;
  }
  return xs;
}

/** salt for the pair-chance stream (independent of the world's stream and of `cross`) */
const PAIRS_SALT = 0x9a125;

function pairsStream(seed: number): RngState {
  const r = makeRng((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(PAIRS_SALT, 0x85ebca77)) >>> 0);
  rand(r);
  return r;
}

/** pairs=draw: independent draws for lock & key and catalysis from the seed: the same seed always gives the same matrices. */
export function drawPairChances(seed: number, total: number, L: number): PairChances {
  const r = pairsStream(seed);
  const lock = deal(r, drawSix(r, total, L));
  const catalysis = deal(r, drawSix(r, total, L));
  return { lock, catalysis };
}

/** how one mechanism's six numbers came about (pairs=mixing), recorded in the header */
export interface MixingDraw {
  /** the share between different sizes as drawn, uniform in [0, 1) */
  w: number;
  /** the total as drawn: a whole number in [tMin, tMax] */
  T: number;
  /** what cc + oo + hh add up to: (1 - w) T, rounded */
  S: number;
  /** what co + ch + oh add up to: T - S */
  D: number;
  /** the share between different sizes after rounding, D / T */
  mixing: number;
  /** activity skew (activitySkew) */
  skew: number;
}

/**
 * Activity skew: the largest minus the smallest activity of a size, 0 (all equal) to 1. A size's activity is its share
 * of the total, each different-size number counting half for each of its two sizes. 0 if every number is 0.
 */
export function activitySkew(x: readonly number[]): number {
  const [cc, oo, hh, co, ch, oh] = x;
  const T = cc + oo + hh + co + ch + oh;
  if (T === 0) return 0;
  const a = [cc + (co + ch) / 2, oo + (co + oh) / 2, hh + (ch + oh) / 2];
  return (Math.max(...a) - Math.min(...a)) / T;
}

/** One mechanism: w, then T, then the same-size numbers, then the different-size ones. Requires 1 <= tMin <= tMax <= 3 L. */
function mixingFirst(r: RngState, tMin: number, tMax: number, L: number): { x: number[]; draw: MixingDraw } {
  const w = rand(r);
  const T = tMin + Math.floor(rand(r) * (tMax - tMin + 1));
  const S = Math.round((1 - w) * T);
  const D = T - S;
  const x = [...drawSplit(r, 3, S, L), ...drawSplit(r, 3, D, L)];
  return { x, draw: { w, T, S, D, mixing: D / T, skew: activitySkew(x) } };
}

/**
 * pairs=mixing ("Mixing first" in analysis/procedures_compared.ipynb): purple + green (`lock`, also used by flash) first,
 * then catalysis, each with its own w and T. Three numbers can hold at most 3 L, so with tMax <= 3 L nothing is redrawn.
 */
export function drawMixingFirst(seed: number, tMin: number, tMax: number, L: number): { chances: PairChances; draws: { lock: MixingDraw; catalysis: MixingDraw } } {
  const r = pairsStream(seed);
  const lock = mixingFirst(r, tMin, tMax, L);
  const catalysis = mixingFirst(r, tMin, tMax, L);
  return { chances: { lock: lock.x, catalysis: catalysis.x }, draws: { lock: lock.draw, catalysis: catalysis.draw } };
}
