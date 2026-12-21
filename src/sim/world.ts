// Pure, deterministic simulation of the alien-biology sandbox.
// MUST NOT import Pixi, jsPsych, or touch the DOM. All randomness via ./rng.

import { dcos, dhypot, dsin } from './dmath';
import { type PairChances, pairIndex } from './pairs';
import { type RngState, gauss, hash01, makeRng, rand, randInt, randRange } from './rng';

// ---------------------------------------------------------------- types

export type Tier = 0 | 1 | 2;

export interface SimConfig {
  hier: boolean;
  eps: number;
  seed: number;
  /** false = still world: no self-propulsion, laws, noise or spin; only springs, contact and walls. Missing = true. */
  move?: boolean;
  /**
   * false = no laws: interaction matrices, self-propulsion and turning are zeroed, and every free-standing
   * entity (not just free cells) random-walks. Contact, springs, downward causation and `dyn` still apply.
   * Missing = true.
   */
  laws?: boolean;
  /** laws=0 only: strength multiplier of the persistent random walk. Missing = 1. */
  wander?: number;
  /**
   * false = composition hidden (the `composition=no` condition): composites keep their parts, but nothing can join,
   * combine or leave a parent, and composites never drain or fall apart. Missing = true.
   */
  compose?: boolean;
  /** same-level dynamics switched on per tier. Missing = all off. */
  dyn?: Dynamics;
  /** size bands [min, unstable) for organisms / herds. Missing = DEFAULT_ORG / DEFAULT_HERD. */
  org?: readonly [number, number];
  herd?: readonly [number, number];
  /** number of loose cells at the start. Missing = P.freeCells. */
  free?: number;
  /** number of herds / lone organisms at the start. Missing = P.nHerds / P.nLoneOrganisms. */
  herds?: number;
  lone?: number;
  /** false = same-type cells never attract through the laws (positive diagonal of K0 set to 0). Missing = true. */
  sameAttract?: boolean;
  /**
   * How likely lock & key and catalysis are at each level: 'graded' = DYNAMICS.lockChance / catChance (default),
   * 'uniform' = the mean of each table at every level, 'none' = never (composition is the only mechanism).
   */
  chance?: ChanceMode;
  /**
   * Who interacts, w in [0, 1]: 0 = only same-size pairs, 1/2 = every size pair at its full chance, 1 = only
   * different-size pairs (see chanceOf). Set: lock & key bonds last DYNAMICS.bondTicks. Missing = legacy: same-size
   * pairs only, permanent bonds.
   */
  cross?: number;
  /**
   * Drawn size-pair chances (src/sim/pairs.ts, README "Drawn size-pair chances"): whole percentages per size pair for
   * lock & key and catalysis. Set: they replace the `chance` / `cross` rule in chanceOf, and bonds are timed.
   * Missing = the chance / cross rule.
   */
  pairChance?: PairChances;
  /**
   * true = every bump counts: any two free-standing things that come near get a line, whatever their colours, and roll
   * again after DYNAMICS.cooldownTicks, during which neither meets anything; spin and flash last DYNAMICS.effectTicks. Missing = legacy: only pairs
   * with a rule meet, one roll until they move apart, and spin lasts while they stay near.
   */
  bumps?: boolean;
}

/** The mechanisms that roll the dice. 'flash' uses the lock & key chances: both are about the same two colours. */
export type Rule = 'lock' | 'catalysis' | 'flash';

export type ChanceMode = 'graded' | 'uniform' | 'none';

/**
 * Same-level dynamics. Lock & key and catalysis act at every level with a per-level chance per encounter
 * (DYNAMICS.lockChance / catChance; `lock` / `catalysis` switch them off entirely). Similarity is switched per tier.
 */
export interface Dynamics {
  lock: boolean;
  catalysis: boolean;
  /** purple makes green flash, for a while and one way, like catalysis (needs `bumps`). Missing = off. */
  flash?: boolean;
  similar: readonly boolean[];
}

// TUNE: composite sizes (size bands [min, unstable)): a composite holds together only with min..unstable-1 members;
// fewer or more and it bursts at once into its parts (step 7). The app's defaults are DEFAULTS.org / herd in
// src/config.ts (these are the fallbacks). Organisms: 2-4 cells. Herds: 2-3 organisms.
export const DEFAULT_ORG: readonly [number, number] = [2, 5];
export const DEFAULT_HERD: readonly [number, number] = [2, 4];

// =====================================================================================================
// TUNE: interaction mechanisms. Which pairs bind / catalyse, how likely, and how strong every mechanism is.
// Switch mechanisms on/off in DEFAULTS (src/config.ts) or the URL. See README "Tuning the interactions" and
// "Size-pair chances". Types at every level: 0 light blue, 1 purple, 2 red, 3 green. Per-level arrays are
// [cells, organisms, herds]. Lock & key and catalysis act between any two sizes, with the chance of the size pair
// (chanceOf: lockChance / catChance, the `chance` condition and the who-interacts value `cross`). Different-size pairs
// only interact between free-standing things. Similarity and the laws act within one level only.
// =====================================================================================================

/**
 * The fixed rules of the same-level dynamics and their strengths per level. Lock & key and catalysis fire with a
 * chance per encounter: when two eligible things start touching, one (seeded, replayable) roll decides; if it fails
 * they must separate and touch again to retry.
 */
export const DYNAMICS = {
  /** lock & key: unordered pairs of types that can bind (purple + green), at every level */
  lockPairs: [[1, 3]] as readonly (readonly [number, number])[],
  /** chance that an encounter of a lock pair binds them, per level (g in chanceOf; different sizes: see crossMix) */
  lockChance: [0.9, 0.5, 0.1],
  /** catalysis: [catalyst, target]: the target spins while the catalyst is near it (light blue -> red) */
  catalysis: [[0, 2]] as readonly (readonly [number, number])[],
  /** chance that an encounter of catalyst and target makes the target spin (while they stay near), per level */
  catChance: [0.5, 0.9, 0.1],
  /**
   * flash: [causer, target]: the target flashes after a successful encounter (purple -> green). Its chances are those of
   * lock & key (lockChance, or the drawn `pairChance.lock`), so a seed keeps its numbers whichever of the two is on.
   */
  flashPairs: [[1, 3]] as readonly (readonly [number, number])[],
  /**
   * `bumps`: after a line, neither of the two things can get another line (with each other or anything else) for this many
   * ticks (120 = 4 s); keep above revealTicks. Longer than effectTicks: a pause between effects even if they stay near
   */
  cooldownTicks: 120,
  /** `bumps`: how long a success makes the target spin or flash, in ticks (90 = 3 s), near or not */
  effectTicks: 90,
  /** starting chance of a different-size pair from its two sizes' chances: 'mean' | 'min' | 'max' */
  crossMix: 'mean' as 'mean' | 'min' | 'max',
  /** how long every lock & key bond lasts, in ticks (360 = 12 s), at any sizes and also inside wholes (needs `cross`) */
  bondTicks: 360,
  /** bond spring strength / damping, per level */
  bondK: [60, 30, 8],
  bondC: [6, 4, 2],
  /**
   * Interaction range: two things of the same level are "near" when the gap between their edges is below rangeMargin.
   * Entering it rolls the dice once (also while one is being dragged). They must then move apart, gap above apartMargin,
   * before they can roll again (with `bumps`: cooldownTicks must have passed instead, and apartMargin is not used).
   */
  rangeMargin: [10, 20, 60],
  apartMargin: [20, 40, 120],
  /** after a roll, a line links the pair for this many ticks (0.4 s) before the result takes effect */
  revealTicks: 12,
  /** a bound cell pushes every cell except its partner within this range (centre to centre; scales with P.cellR) ... */
  lockRepelR: 42,
  /** ... with this strength at contact, fading to 0 at the range, per level (cells only by default) */
  lockRepel: [100, 0, 0],
  /** before binding: two free, unbound lock-pair things within this range (centre to centre, so it follows the sizes:
   * cells 10.5, herds ~80) pull gently toward each other ... */
  lockAttractR: [56, 90, 200],
  /** ... with this strength at contact, fading to 0 at the range, per level (stops once an encounter has been tried) */
  lockAttract: [50, 20, 8],
  /** catalysed spin, rad/s, per level */
  catSpin: [3.0, 3.0, 1.0],
  /** without contact the spin decays by this factor per tick ... */
  catDecay: 0.96,
  /** ... and stops below this (~2 s after contact ends) */
  catStop: 0.2,
  /** gap between the two members of a catalyst-target pair seated together in a whole */
  pairGap: 6,
  /** "touching" for combining a group with C: gap below this, per tier [cells, organisms] */
  combineMargin: [8, 20],
  /** similarity: like types attract, unlike repel (same kernel as the laws) */
  simGain: [45, 18, 20],
};

export type CompositionMode = 'same' | 'pairs' | 'mostly' | 'custom';

/**
 * TUNE: composition, i.e. how cells make up organisms and organisms make up herds. Edit this to change it.
 * Colours at every level: 0 light blue, 1 purple, 2 red, 3 green. Each colour of organism / herd has two recipes
 * (realisations): recipe 0 is used when the world is generated, recipe 1 only via the debug swap (S key).
 *
 *   'same'   (default) a colour is made only of its own colour: a purple organism = purple cells, a purple herd =
 *            purple organisms. Sizes from `sizes`.
 *   'pairs'  a colour is made of itself and its partner `pairs[colour]`, `pairShare` of its own colour (rounded up).
 *   'mostly' at least `mostlyShare` of its own colour, the rest drawn at random by the seed.
 *   'custom' exactly the counts in `custom`: per colour, per recipe, how many of each member colour.
 *
 * Sizes are clamped into the size bands (`org`, `herd`: [min, unstable)) so the generated world is stable. 'custom'
 * counts are not clamped: keep each recipe's total inside the band (organisms 2-4, herds 2-3), or those wholes burst at
 * once.
 * Who may join or combine follows from the recipes: a thing can join a parent if its colour appears in a recipe of
 * the parent's colour, and loose things can combine if one colour's recipes accept all of them.
 */
export const COMPOSITION = {
  mode: 'same' as CompositionMode,
  /** members per recipe [recipe 0, recipe 1], for 'same' / 'pairs' / 'mostly' */
  sizes: { organism: [4, 3], herd: [3, 2] },
  /** 'pairs': partner colour of each colour (light blue+green, purple+red) */
  pairs: [3, 2, 1, 0],
  pairShare: 0.6,
  /** 'mostly': minimum share of its own colour */
  mostlyShare: 0.6,
  /** 'custom': [colour][recipe] = counts of member colours [light blue, purple, red, green] */
  custom: {
    organism: [
      [[4, 0, 0, 0], [3, 0, 0, 0]],
      [[0, 4, 0, 0], [0, 3, 0, 0]],
      [[0, 0, 4, 0], [0, 0, 3, 0]],
      [[0, 0, 0, 4], [0, 0, 0, 3]],
    ],
    herd: [
      [[3, 0, 0, 0], [2, 0, 0, 0]],
      [[0, 3, 0, 0], [0, 2, 0, 0]],
      [[0, 0, 3, 0], [0, 0, 2, 0]],
      [[0, 0, 0, 3], [0, 0, 0, 2]],
    ],
  },
};

/**
 * TUNE: exactly which elements within a level interact, per level [cells, organisms, herds].
 *
 * laws[level][i][j]: how strongly type i is pulled toward type j (row = the one that moves, column = the one it
 *   reacts to). null = drawn by the seed (default). A number in -1..1 fixes it: + attract, - repel, 0 no interaction.
 *   It is multiplied by P.gain[level]. Applied after `same=0`, so an explicit entry wins; ignored when `laws=0`;
 *   the flat condition keeps its all-zero laws.
 * similarTypes[level]: types that take part in similarity (when `similar` is on at that level). Two listed types of
 *   the same kind attract; two different listed types repel; unlisted types ignore similarity entirely.
 * similarRepel[level]: false = keep only the "like attracts like" half (different listed types don't repel).
 */
export const PAIR_RULES = {
  laws: [
    // cells: rows/columns light blue, purple, red, green
    [
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ],
    // organisms: rows/columns light blue, purple, red, green
    [
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ],
    // herds: rows/columns light blue, purple, red, green
    [
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ],
  ] as (number | null)[][][],
  similarTypes: [
    [0, 1, 2, 3],
    [0, 1, 2, 3],
    [0, 1, 2, 3],
  ] as number[][],
  similarRepel: [true, true, true],
};

/** One struct for every tier keeps hashing/serialisation trivial. Unused fields stay 0. */
export interface Entity {
  id: number;
  tier: Tier;
  /** cell type (T0), species (T1) or herd kind (T2) */
  type: number;
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** composites: slot-ring orientation and heading */
  angle: number;
  /** -1 = belongs to nothing */
  parent: number;
  children: number[];
  /** T0: crowding by cells of other organisms (smoothed) */
  stress: number;
  /** T0: noisy read of own organism's hormone. T1: noisy read of own herd's density. */
  signal: number;
  /** T1: mean stress of its cells (smoothed) */
  hormone: number;
  /** T1/T2: 0..1 */
  health: number;
  /** lock & key partner (two free entities, or two members of the same whole), -1 = none */
  bond: number;
  /** tick at which the lock & key bond lets go; -1 = permanent (legacy worlds without `cross`) */
  bondUntil: number;
  /** T2: packing of its organisms (1 = nominal) */
  density: number;
  /** T1/T2: which recipe realises this species / herd kind */
  realisation: number;
  /** laws=0 only: direction of the persistent random walk (separate from `angle`, which catalysis turns) */
  heading: number;
  /** catalysed spin, rad/s (any level); set while a successful catalyst contact lasts, decays after */
  spin: number;
  /** `bumps`: the ticks at which the catalysed spin and the flash end (0 = never started) */
  spinUntil: number;
  flashUntil: number;
  /** `bumps`: no new line or roll with anything before this tick */
  coolUntil: number;
}

export interface Grammar {
  /** species[s][r] = multiset (sorted) of cell types */
  species: number[][][];
  /** herds[k][r] = multiset (sorted) of species */
  herds: number[][][];
}

export interface Laws {
  /** per-tier same-tier interaction matrices ("laws of the tier") */
  K0: number[][];
  K1: number[][];
  K2: number[][];
  /** flat condition: one uniform matrix for all cells */
  Kflat: number[][];
  cruise1: number[];
  cruise2: number[];
  spin1: number[];
  spin2: number[];
}

/** Flat condition only: health attached to fixed regions of the world. */
export interface Region {
  x: number;
  y: number;
  r: number;
  stress: number;
  health: number;
}

export interface WorldState {
  config: SimConfig;
  tick: number;
  rng: RngState;
  nextId: number;
  /** index === id; dead entities stay in place with alive=false */
  entities: Entity[];
  grammar: Grammar;
  laws: Laws;
  regions: Region[];
  drag: { id: number; x: number; y: number } | null;
  /**
   * Encounters already rolled for, by pair key (lower id * PAIR_KEY + higher id). An entry is cleared when the pair
   * moves apart (or stops being siblings), which allows a new roll.
   */
  contacts: Map<number, Encounter>;
}

/** One roll per encounter of a pair. `rules`, `ok` and `done` are RULE_* bit sets. */
export interface Encounter {
  /** which rules were rolled for */
  rules: number;
  /** which rolls succeeded */
  ok: number;
  /** which results have taken effect (after the reveal) */
  done: number;
  /** tick of the roll */
  tick: number;
}

export const PAIR_KEY = 1_000_000;
export const RULE_LOCK = 1;
export const RULE_CAT = 2;
export const RULE_FLASH = 4;
/** `bumps`: the two colours have no rule, so the line always breaks */
export const RULE_NONE = 8;

export type Action =
  | { kind: 'select'; id: number | null }
  | { kind: 'dragStart'; id: number; x: number; y: number }
  | { kind: 'dragMove'; id: number; x: number; y: number }
  | { kind: 'dragEnd'; id: number }
  | { kind: 'detach'; id: number }
  | { kind: 'join'; id: number; parent: number }
  /** free same-tier entities (2+) found a new parent one tier up; ids[0] is the dragged one */
  | { kind: 'combine'; ids: number[] }
  | { kind: 'swap'; id: number }
  /** generalisation tasks: drop a new element into the world (a larger one arrives made of its recipe-0 parts) */
  | { kind: 'spawn'; tier: Tier; type: number; x: number; y: number }
  /** participant deletes a thing (Delete key): it and everything inside it. A part leaves its whole, which may drain */
  | { kind: 'remove'; id: number };

export type SimEvent =
  | { kind: 'organism_death'; id: number; cause: 'health' | 'empty' | 'size'; cells: number[] }
  | { kind: 'herd_dissolved'; id: number; cause?: 'size'; organisms?: number[] }
  | { kind: 'region_depleted'; index: number }
  | { kind: 'swapped'; id: number; realisation: number; removed: number[]; added: number[] }
  | { kind: 'founded'; id: number; tier: Tier; type: number; realisation: number; members: number[] }
  /** a roll's result took effect (after the reveal): ok = they bound / the target started spinning or flashing.
   * 'none' = a bump between colours without a rule (never ok) */
  /** tier: a's level, tierB: b's level (the same for a same-size pair) */
  | { kind: 'encounter'; rule: Rule | 'none'; tier: Tier; tierB: Tier; a: number; b: number; ok: boolean }
  /** a participant deleted `id`; ids = every entity removed (it first, then everything inside it) */
  | { kind: 'removed'; id: number; tier: Tier; ids: number[] };

// ---------------------------------------------------------------- parameters

export const P = {
  dt: 1 / 30,
  ticksPerSecond: 30,
  worldW: 2400,
  worldH: 1600,
  // TUNE: cell radius (world units). Change rmin[0] (cell contact) with it; organisms grow with it (naturalRadius).
  cellR: 10.5,
  damping: 0.9,
  maxSpeed: 400,
  /** four colours at every level: 0 light blue, 1 purple, 2 red, 3 green */
  nCellTypes: 4,
  nSpecies: 4,
  nHerdKinds: 4,
  // TUNE: starting world (the app's defaults are in DEFAULTS in src/config.ts; these are the fallbacks)
  /** starting herds (SimConfig.herds overrides) */
  nHerds: 7,
  /** starting lone organisms (SimConfig.lone overrides) */
  nLoneOrganisms: 18,
  /** cap on cells inside organisms (generated herds + lone organisms) */
  maxComposedCells: 380,
  /** loose cells floating around at the start (SimConfig.free overrides) */
  freeCells: 140,
  // TUNE: same-tier interactions, per level [T0, T1, T2]: core range (rmin), reach (rmax),
  // contact repulsion strength (repel) and overall strength of the laws (gain)
  // (rmin: cells touch at 2 x cellR + 1; organisms at about twice a 4-cell organism's radius + 4; herds at about twice
  // a herd's radius)
  rmin: [22, 68, 180],
  rmax: [63, 220, 800],
  repel: [600, 400, 300],
  gain: [150, 60, 70],
  // TUNE: springs member -> parent slot, indexed by parent tier (how tightly parts are held)
  springK: [0, 70, 10],
  springC: [0, 4, 2],
  // TUNE: downward causation (hormone / herd density)
  stressR: 28,
  stressRate: 0.15,
  hormoneRate: 0.1,
  hormoneNoise: 0.08,
  hormoneThr: 0.25,
  jitter: 220,
  stressRepelR: 34,
  stressRepel: 260,
  densityRate: 0.1,
  densityNoise: 0.08,
  densityGain: 80,
  // light goal
  healthDecay: 0.15,
  healthRecover: 0.03,
  // misc
  freeNoise: 30,
  flatNoise: 60,
  // laws=0: persistent random walk of free-standing things, per tier [cells, organisms, herds].
  // Force along `heading` (top speed ~ force/3 u/s); heading turns by gauss * wanderTurn per tick
  // (direction persists for ~3 s). Same for every type, so it is random, not a law.
  // organisms and herds are set so they meet about as often as with laws on (probe: ~13 vs ~17 meetings / 2 min)
  wander: [30, 90, 90],
  wanderTurn: 0.15,
  // flat: uniform matrix value. Any attraction > 0 makes clumps that persist; 0 keeps groupings transient.
  flatUniform: 0,
  wallK: 20,
  /** collision between free-standing things of different levels: push per unit of overlap */
  crossK: 40,
  joinMargin: 25,
  nRegions: 6,
  regionR: 230,
  regionCrowdThr: 1.5,
};

// ---------------------------------------------------------------- geometry helpers

export function ringRadius(tier: Tier, n: number): number {
  // TUNE: organism ring radius for n cells (the cells' centres sit on it; it must leave the cells, radius P.cellR, clear
  // of each other for 2-4)
  if (tier === 1) return 6 + 2.8 * n;
  // TUNE: herd ring radius for n organisms (smaller = tighter, smaller herds; organisms stay clear of each other for 2-3).
  // 11 rather than 16 + ...: with the bigger cells (cellR 10.5) organisms grew by ~5, so herds keep their old size
  if (tier === 2) return 11 + 11 * n;
  return 0;
}

/** Physical ("proxy") radius of an entity in world units. */
export function naturalRadius(s: WorldState, e: Entity): number {
  if (e.tier === 0) return P.cellR;
  if (e.tier === 1) return ringRadius(1, e.children.length) + P.cellR + 4;
  let maxChild = 0;
  for (const c of e.children) maxChild = Math.max(maxChild, naturalRadius(s, s.entities[c]));
  return ringRadius(2, e.children.length) + maxChild + 4;
}

export function slotPos(parent: Entity, k: number, n: number): [number, number] {
  const R = ringRadius(parent.tier, n);
  const a = parent.angle + (2 * Math.PI * k) / n;
  return [parent.x + R * dcos(a), parent.y + R * dsin(a)];
}

/**
 * A parent's children grouped into places on its ring. A pair shares one place, its two members touching: a lock &
 * key pair bound inside this parent, or (catalysis / flash on at the members' level) a causer + target, matched greedily in
 * child order. Everything else gets a place of its own.
 */
export function ringUnits(s: WorldState, p: Entity): number[][] {
  const partner = new Map<number, number>();
  for (const c of p.children) {
    const b = s.entities[c].bond;
    if (b >= 0 && s.entities[b].parent === p.id) partner.set(c, b);
  }
  const cat = catalysisOn(s.config, p.tier - 1);
  const flash = flashOn(s.config, p.tier - 1);
  if (p.tier > 0 && (cat || flash)) {
    for (const c of p.children) {
      if (partner.has(c)) continue;
      for (const t of p.children) {
        if (t !== c && !partner.has(t) && ((cat && catalyses(s.entities[c].type, s.entities[t].type)) || (flash && flashes(s.entities[c].type, s.entities[t].type)))) {
          partner.set(c, t);
          partner.set(t, c);
          break;
        }
      }
    }
  }
  const units: number[][] = [];
  const placed = new Set<number>();
  for (const c of p.children) {
    if (placed.has(c)) continue;
    placed.add(c);
    const q = partner.get(c);
    if (q !== undefined && !placed.has(q)) {
      placed.add(q);
      units.push([c, q]);
    } else {
      units.push([c]);
    }
  }
  return units;
}

/**
 * Where each child of `p` is held: places spread evenly round the ring; the two members of a pair sit either
 * side of their place along the ring, touching (cells) or just apart (organisms, inside catalysis contact).
 */
export function memberTargets(s: WorldState, p: Entity): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>();
  const units = ringUnits(s, p);
  const R = ringRadius(p.tier, p.children.length);
  units.forEach((u, k) => {
    const a = p.angle + (2 * Math.PI * k) / units.length;
    const cx = p.x + R * dcos(a);
    const cy = p.y + R * dsin(a);
    if (u.length === 1) {
      out.set(u[0], [cx, cy]);
      return;
    }
    // tangent along the ring
    const tx = -dsin(a);
    const ty = dcos(a);
    const [m0, m1] = u.map((id) => s.entities[id]);
    // a bound pair touches; a catalyst-target pair sits just apart (inside catalysis contact)
    const gap = m0.bond === m1.id ? 0 : DYNAMICS.pairGap / 2;
    const half = [naturalRadius(s, m0) + gap, naturalRadius(s, m1) + gap];
    out.set(m0.id, [cx - tx * half[0], cy - ty * half[0]]);
    out.set(m1.id, [cx + tx * half[1], cy + ty * half[1]]);
  });
  return out;
}

/** Move each child (with its parts) straight onto its place, e.g. right after building. */
function settle(s: WorldState, p: Entity): void {
  for (const [id, [x, y]] of memberTargets(s, p)) {
    const c = s.entities[id];
    translateTree(s, id, x - c.x, y - c.y);
  }
}

export function pairKey(a: number, b: number): number {
  return a < b ? a * PAIR_KEY + b : b * PAIR_KEY + a;
}

/**
 * Lock & key inside a whole: unbound lock-pair members of the same parent pair up, greedily in child order. Each
 * pair gets one roll (the members' level's lockChance) when it first meets as siblings; it is rolled again only after
 * they have stopped being siblings.
 */
function pairWithin(s: WorldState, o: Entity): void {
  if (o.tier === 0 || !lockOn(s.config, o.tier - 1)) return;
  const chance = chanceOf(s.config, 'lock', o.tier - 1);
  for (const c of o.children) {
    const a = s.entities[c];
    if (a.bond >= 0) continue;
    for (const d of o.children) {
      const b = s.entities[d];
      if (d === c || b.bond >= 0 || !isLockPair(a.type, b.type)) continue;
      const key = pairKey(c, d);
      const seen = s.contacts.get(key);
      if (seen && seen.rules & RULE_LOCK) continue;
      const ok = rand(s.rng) < chance;
      s.contacts.set(key, { rules: RULE_LOCK, ok: ok ? RULE_LOCK : 0, done: RULE_LOCK, tick: s.tick });
      if (ok) {
        bind(s, a, b);
        break;
      }
    }
  }
}

/**
 * `bumps`: two free-standing things of any colours and sizes that are near, neither on cooldown, meet: one line, a roll if
 * their colours have a rule, and both go on cooldown. A thing near several others meets the nearest. Parts of one whole always touch, so among them only colours with a rule roll (no
 * line; lock & key there is pairWithin). Fixed order (by gap, then ids), so replays roll identically.
 */
function meetAll(s: WorldState, byTier: Entity[][], gapOf: (a: Entity, b: Entity) => number): void {
  const { dyn } = s.config;
  const ready = (e: Entity) => s.tick >= e.coolUntil;
  const found: { a: Entity; b: Entity; free: boolean; gap: number; key: number }[] = [];
  const look = (a: Entity, b: Entity, free: boolean) => {
    if (!ready(b) || a.bond === b.id) return;
    const gap = gapOf(a, b);
    if (gap >= DYNAMICS.rangeMargin[Math.min(a.tier, b.tier)]) return;
    const key = pairKey(a.id, b.id);
    if (!s.contacts.has(key)) found.push({ a, b, free, gap, key });
  };
  const meet = (a: Entity, b: Entity, free: boolean, key: number) => {
    if (!ready(a) || !ready(b)) return; // met something nearer just now
    const enc: Encounter = { rules: 0, ok: 0, done: 0, tick: s.tick };
    const roll = (rule: Rule, bit: number) => {
      enc.rules |= bit;
      if (rand(s.rng) < chanceOf(s.config, rule, a.tier, b.tier)) enc.ok |= bit;
    };
    if (free && dyn?.lock && a.bond < 0 && b.bond < 0 && isLockPair(a.type, b.type)) roll('lock', RULE_LOCK);
    if (dyn?.catalysis && (catalyses(a.type, b.type) || catalyses(b.type, a.type))) roll('catalysis', RULE_CAT);
    if (dyn?.flash && (flashes(a.type, b.type) || flashes(b.type, a.type))) roll('flash', RULE_FLASH);
    if (enc.rules === 0) {
      if (!free) return;
      enc.rules = RULE_NONE;
    }
    a.coolUntil = b.coolUntil = s.tick + DYNAMICS.cooldownTicks;
    s.contacts.set(key, enc);
  };
  const tops = s.entities.filter((e) => e.alive && e.parent < 0 && ready(e));
  for (let i = 0; i < tops.length; i++) for (let j = i + 1; j < tops.length; j++) look(tops[i], tops[j], true);
  for (let t = 1; t < 3; t++) {
    for (const p of byTier[t]) {
      const kids = p.children.map((id) => s.entities[id]).filter(ready);
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) look(kids[i], kids[j], false);
    }
  }
  found.sort((x, y) => x.gap - y.gap || x.key - y.key);
  for (const f of found) meet(f.a, f.b, f.free, f.key);
}

export function descendants(s: WorldState, id: number, out: number[] = []): number[] {
  for (const c of s.entities[id].children) {
    out.push(c);
    descendants(s, c, out);
  }
  return out;
}

export function ancestors(s: WorldState, id: number): number[] {
  const out: number[] = [];
  let p = s.entities[id].parent;
  while (p >= 0) {
    out.push(p);
    p = s.entities[p].parent;
  }
  return out;
}

export function aliveEntities(s: WorldState): Entity[] {
  return s.entities.filter((e) => e.alive);
}

// ---------------------------------------------------------------- grammar & generation

/** 'mostly': at least `share` of `dominant`, the rest drawn at random */
function recipe(r: RngState, n: number, dominant: number, kinds: number, share: number): number[] {
  const out: number[] = [];
  const nDom = Math.ceil(n * share);
  for (let i = 0; i < nDom; i++) out.push(dominant);
  for (let i = nDom; i < n; i++) out.push(randInt(r, 0, kinds - 1));
  return out.sort((a, b) => a - b);
}

/** counts per member colour -> sorted multiset */
function fromCounts(counts: readonly number[]): number[] {
  const out: number[] = [];
  counts.forEach((n, t) => {
    for (let i = 0; i < n; i++) out.push(t);
  });
  return out;
}

/** Size band [min, unstable) of composites at this tier: outside it they drain and fall apart. */
export function band(c: SimConfig, tier: Tier): readonly [number, number] {
  return tier === 1 ? (c.org ?? DEFAULT_ORG) : (c.herd ?? DEFAULT_HERD);
}

/**
 * The chance that an encounter between a size-ta and a size-tb thing fires this rule (README "Size-pair chances"):
 *   g = the rule's per-size table, gbar = its mean, s = 1 ('graded') or 0 ('uniform')
 *   d_i = (1 - s) gbar + s g_i                     same-size chance of size i
 *   b_ii = d_i,  b_ij = m(d_i, d_j)                  starting chance of a pair (m = DYNAMICS.crossMix)
 *   P_ii = min(1, 2(1 - w)) b_ii,  P_ij = min(1, 2w) b_ij     w = config.cross
 * 'none' = 0. Without `cross` (legacy): P_ii = d_i and P_ij = 0.
 * With drawn pair chances (`pairChance`) the pair's drawn percentage is used instead, ignoring `chance` and `cross`.
 */
export function chanceOf(c: SimConfig, rule: Rule, ta: number, tb: number = ta): number {
  if (c.pairChance) return (c.pairChance[rule === 'catalysis' ? 'catalysis' : 'lock'][pairIndex(ta, tb)] ?? 0) / 100;
  const table = rule === 'catalysis' ? DYNAMICS.catChance : DYNAMICS.lockChance;
  const mode = c.chance ?? 'graded';
  if (mode === 'none') return 0;
  const mean = table.reduce((sum, p) => sum + p, 0) / table.length;
  const d = (t: number) => (mode === 'uniform' ? mean : (table[t] ?? 0));
  const w = c.cross;
  if (ta === tb) return w === undefined ? d(ta) : Math.min(1, 2 * (1 - w)) * d(ta);
  if (w === undefined) return 0;
  const mix = DYNAMICS.crossMix;
  const b = mix === 'min' ? Math.min(d(ta), d(tb)) : mix === 'max' ? Math.max(d(ta), d(tb)) : (d(ta) + d(tb)) / 2;
  return Math.min(1, 2 * w) * b;
}

/** This rule can fire between some two different sizes. */
export function crossOn(c: SimConfig, rule: 'lock' | 'catalysis'): boolean {
  const on = rule === 'lock' ? c.dyn?.lock : c.dyn?.catalysis;
  return on === true && c.hier && (chanceOf(c, rule, 0, 1) > 0 || chanceOf(c, rule, 0, 2) > 0 || chanceOf(c, rule, 1, 2) > 0);
}

/** Catalysis can make a thing of this level spin, with a partner of any size. */
export function catalysisAnyOn(c: SimConfig, tier: number): boolean {
  return catalysisOn(c, tier) || (c.dyn?.catalysis === true && [0, 1, 2].some((t) => t !== tier && chanceOf(c, 'catalysis', t, tier) > 0));
}

/** Lock & key is switched on and has a chance above 0 at this level. */
export function lockOn(c: SimConfig, tier: number): boolean {
  return c.dyn?.lock === true && chanceOf(c, 'lock', tier) > 0;
}

/** Catalysis is switched on and has a chance above 0 at this level. */
export function catalysisOn(c: SimConfig, tier: number): boolean {
  return c.dyn?.catalysis === true && chanceOf(c, 'catalysis', tier) > 0;
}

/** Flash is switched on and has a chance above 0 at this level. */
function flashOn(c: SimConfig, tier: number): boolean {
  return c.bumps === true && c.dyn?.flash === true && chanceOf(c, 'flash', tier) > 0;
}

function similarOn(c: SimConfig, tier: number): boolean {
  return c.dyn?.similar[tier] === true;
}

/** Does similarity act between these two types at this level (PAIR_RULES.similarTypes / similarRepel)? */
function similarPair(tier: number, a: number, b: number): boolean {
  const types = PAIR_RULES.similarTypes[tier] ?? [];
  if (!types.includes(a) || !types.includes(b)) return false;
  return a === b || PAIR_RULES.similarRepel[tier] !== false;
}

/** Recipes of every colour of organism (tier 1) or herd (tier 2), built from COMPOSITION. */
function recipesFor(r: RngState, c: SimConfig, tier: 1 | 2): number[][][] {
  const [min, unstable] = band(c, tier);
  const kinds = tier === 1 ? P.nSpecies : P.nHerdKinds;
  const memberKinds = tier === 1 ? P.nCellTypes : P.nSpecies;
  const sizes = tier === 1 ? COMPOSITION.sizes.organism : COMPOSITION.sizes.herd;
  // recipes only use stable sizes
  const fit = (n: number) => Math.min(unstable - 1, Math.max(min, Math.round(n)));
  const out: number[][][] = [];
  for (let k = 0; k < kinds; k++) {
    const recipes: number[][] = [];
    if (COMPOSITION.mode === 'custom') {
      const table = (tier === 1 ? COMPOSITION.custom.organism : COMPOSITION.custom.herd)[k] ?? [];
      for (const counts of table) {
        const rc = fromCounts(counts.slice(0, memberKinds));
        if (rc.length > 0) recipes.push(rc);
      }
      if (recipes.length === 0) throw new Error(`COMPOSITION.custom: no recipe for ${tier === 1 ? 'organism' : 'herd'} colour ${k}`);
    } else {
      for (const size of sizes) {
        const n = fit(size);
        if (COMPOSITION.mode === 'same') {
          recipes.push(Array.from({ length: n }, () => k));
        } else if (COMPOSITION.mode === 'pairs') {
          const own = Math.ceil(n * COMPOSITION.pairShare);
          const partner = COMPOSITION.pairs[k] ?? k;
          recipes.push([...Array.from({ length: own }, () => k), ...Array.from({ length: n - own }, () => partner)].sort((a, b) => a - b));
        } else {
          recipes.push(recipe(r, n, k, memberKinds, COMPOSITION.mostlyShare));
        }
      }
    }
    out.push(recipes);
  }
  return out;
}

function makeGrammar(r: RngState, c: SimConfig): Grammar {
  return { species: recipesFor(r, c, 1), herds: recipesFor(r, c, 2) };
}

function matrix(r: RngState, n: number): number[][] {
  const m: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    for (let j = 0; j < n; j++) row.push(Math.round(randRange(r, -1, 1) * 100) / 100);
    m.push(row);
  }
  return m;
}

/** Overwrite the seed-drawn law entries that PAIR_RULES fixes (non-null entries). */
function applyPairRules(laws: Laws): void {
  [laws.K0, laws.K1, laws.K2].forEach((K, t) =>
    PAIR_RULES.laws[t]?.forEach((row, i) =>
      row.forEach((v, j) => {
        if (v !== null && K[i] && K[i][j] !== undefined) K[i][j] = v;
      }),
    ),
  );
}

// TUNE: the seed draws every law entry from -1..1 (rounded to 0.01), cruise speeds and turning rates from the ranges
// below. Fix individual law entries with PAIR_RULES instead of editing this.
function makeLaws(r: RngState): Laws {
  const sign = () => (rand(r) < 0.5 ? -1 : 1);
  const K0 = matrix(r, P.nCellTypes);
  const K1 = matrix(r, P.nSpecies);
  const K2 = matrix(r, P.nHerdKinds);
  const Kflat = K0.map((row) => row.map(() => P.flatUniform));
  return {
    K0,
    K1,
    K2,
    Kflat,
    cruise1: Array.from({ length: P.nSpecies }, () => randRange(r, 40, 80)),
    cruise2: Array.from({ length: P.nHerdKinds }, () => randRange(r, 40, 70)),
    spin1: Array.from({ length: P.nSpecies }, () => sign() * randRange(r, 0.1, 0.4)),
    spin2: Array.from({ length: P.nHerdKinds }, () => sign() * randRange(r, 0.04, 0.12)),
  };
}

/** The same laws with every matrix entry, cruise speed and turning rate set to 0. */
function lawless(l: Laws): Laws {
  const zero = (m: number[][]) => m.map((row) => row.map(() => 0));
  return {
    K0: zero(l.K0),
    K1: zero(l.K1),
    K2: zero(l.K2),
    Kflat: zero(l.Kflat),
    cruise1: l.cruise1.map(() => 0),
    cruise2: l.cruise2.map(() => 0),
    spin1: l.spin1.map(() => 0),
    spin2: l.spin2.map(() => 0),
  };
}

function newEntity(s: WorldState, tier: Tier, type: number, x: number, y: number): Entity {
  const e: Entity = {
    id: s.nextId++,
    tier,
    type,
    alive: true,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: 0,
    parent: -1,
    children: [],
    stress: 0,
    signal: 0,
    hormone: 0,
    health: tier > 0 ? 1 : 0,
    bond: -1,
    bondUntil: -1,
    density: tier === 2 ? 1 : 0,
    realisation: 0,
    heading: 0,
    spin: 0,
    spinUntil: 0,
    flashUntil: 0,
    coolUntil: 0,
  };
  // stateless hash, so generation consumes no extra rng draws and laws=1 worlds are unchanged
  e.heading = hash01(s.config.seed, e.id) * 2 * Math.PI;
  s.entities.push(e);
  return e;
}

function adopt(parent: Entity, child: Entity): void {
  child.parent = parent.id;
  parent.children.push(child.id);
}

function buildOrganism(s: WorldState, species: number, realisation: number, x: number, y: number, angle: number): Entity {
  const o = newEntity(s, 1, species, x, y);
  o.angle = angle;
  o.realisation = realisation;
  const cells = s.grammar.species[species][realisation];
  cells.forEach((t, k) => {
    const [cx, cy] = slotPos(o, k, cells.length);
    adopt(o, newEntity(s, 0, t, cx, cy));
  });
  pairWithin(s, o);
  settle(s, o);
  return o;
}

function buildHerd(s: WorldState, kind: number, realisation: number, x: number, y: number, angle: number): Entity {
  const h = newEntity(s, 2, kind, x, y);
  h.angle = angle;
  h.realisation = realisation;
  const members = s.grammar.herds[kind][realisation];
  members.forEach((sp, k) => {
    const [ox, oy] = slotPos(h, k, members.length);
    adopt(h, buildOrganism(s, sp, 0, ox, oy, rand(s.rng) * Math.PI * 2));
  });
  settle(s, h);
  return h;
}

function emptyState(config: SimConfig, rng: RngState, grammar: Grammar, laws: Laws): WorldState {
  return { config, tick: 0, rng, nextId: 0, entities: [], grammar, laws, regions: [], drag: null, contacts: new Map() };
}

function placeAwayFrom(r: RngState, pts: [number, number][], minD: number, margin: number): [number, number] {
  let best: [number, number] = [P.worldW / 2, P.worldH / 2];
  let bestD = -1;
  for (let tries = 0; tries < 60; tries++) {
    const x = randRange(r, margin, P.worldW - margin);
    const y = randRange(r, margin, P.worldH - margin);
    let d = Infinity;
    for (const [px, py] of pts) d = Math.min(d, dhypot(px - x, py - y));
    if (d >= minD) return [x, y];
    if (d > bestD) {
      bestD = d;
      best = [x, y];
    }
  }
  return best;
}

export function createWorld(config: SimConfig): WorldState {
  const rng = makeRng(config.seed);
  const grammar = makeGrammar(rng, config);
  // laws are always drawn (so the rng stream, and thus the generated world, is the same either way), then zeroed
  const laws = config.laws === false ? lawless(makeLaws(rng)) : makeLaws(rng);
  if (config.sameAttract === false) {
    // no same-colour attraction between cells; same-colour repulsion and all other laws stay
    laws.K0.forEach((row, i) => (row[i] = Math.min(0, row[i])));
  }
  if (config.laws !== false) applyPairRules(laws);
  const s = emptyState(config, rng, grammar, laws);

  // Always generate the hierarchical world first, so the flat condition gets the same cells.
  const herdPts: [number, number][] = [];
  for (let h = 0; h < (config.herds ?? P.nHerds); h++) {
    const [x, y] = placeAwayFrom(rng, herdPts, 480, 260);
    herdPts.push([x, y]);
    const kind = h % P.nHerdKinds; // herds cycle through the four colours
    buildHerd(s, kind, 0, x, y, rand(rng) * Math.PI * 2);
  }
  const lonePts = herdPts.slice();
  const countCells = () => s.entities.filter((e) => e.tier === 0).length;
  for (let i = 0; i < (config.lone ?? P.nLoneOrganisms); i++) {
    const [x, y] = placeAwayFrom(rng, lonePts, 240, 80);
    lonePts.push([x, y]);
    const sp = randInt(rng, 0, P.nSpecies - 1);
    if (countCells() + s.grammar.species[sp][0].length > P.maxComposedCells) continue;
    buildOrganism(s, sp, 0, x, y, rand(rng) * Math.PI * 2);
  }
  const nFree = config.free ?? P.freeCells;
  for (let i = 0; i < nFree; i++) {
    newEntity(s, 0, randInt(rng, 0, P.nCellTypes - 1), randRange(rng, 40, P.worldW - 40), randRange(rng, 40, P.worldH - 40));
  }

  if (config.hier) return s;

  // Flat: same cells and types, scattered, no parents, plus fixed health regions.
  const flat = emptyState(config, rng, grammar, laws);
  for (const e of s.entities) {
    if (e.tier !== 0) continue;
    newEntity(flat, 0, e.type, randRange(rng, 40, P.worldW - 40), randRange(rng, 40, P.worldH - 40));
  }
  const cols = 3;
  for (let i = 0; i < P.nRegions; i++) {
    const cx = ((i % cols) + 0.5) * (P.worldW / cols);
    const cy = (Math.floor(i / cols) + 0.5) * (P.worldH / 2);
    flat.regions.push({ x: cx, y: cy, r: P.regionR, stress: 0, health: 1 });
  }
  return flat;
}

// ---------------------------------------------------------------- structural edits

function removeChild(parent: Entity, childId: number): void {
  const i = parent.children.indexOf(childId);
  if (i >= 0) parent.children.splice(i, 1);
}

/**
 * Lock & key bonds let go after DYNAMICS.bondTicks. Every app session has `cross` or drawn pair chances; only logs
 * recorded before timed bonds existed have neither, and they keep permanent bonds so they still replay.
 */
export function timedBonds(c: SimConfig): boolean {
  return c.cross !== undefined || c.pairChance !== undefined;
}

/** Lock & key: bind two things, for DYNAMICS.bondTicks (timedBonds) or, in legacy worlds, for good. */
function bind(s: WorldState, a: Entity, b: Entity): void {
  a.bond = b.id;
  b.bond = a.id;
  const until = timedBonds(s.config) ? s.tick + DYNAMICS.bondTicks : -1;
  a.bondUntil = until;
  b.bondUntil = until;
}

/**
 * Mechanisms act only within one scope: two parts of the same whole, or two free-standing things. A part never
 * interacts with anything outside its whole (a loose thing, or a part of another whole).
 */
function sameScope(a: Entity, b: Entity): boolean {
  return a.parent === b.parent;
}

/** Bonded to a thing of another size (only free-standing things bind across sizes). */
function crossBonded(s: WorldState, e: Entity): boolean {
  return e.bond >= 0 && s.entities[e.bond].tier !== e.tier;
}

/** Break e's lock & key bond, if any. */
function unbond(s: WorldState, e: Entity): void {
  if (e.bond >= 0) {
    s.entities[e.bond].bond = -1;
    s.entities[e.bond].bondUntil = -1;
  }
  e.bond = -1;
  e.bondUntil = -1;
}

function kill(s: WorldState, e: Entity): void {
  unbond(s, e);
  e.alive = false;
  e.children = [];
  if (s.drag && s.drag.id === e.id) s.drag = null;
}

/** Remove entity from its parent; cascade dissolution of empty parents. */
function unparent(s: WorldState, e: Entity, events: SimEvent[]): void {
  if (e.parent < 0) return;
  const p = s.entities[e.parent];
  e.parent = -1;
  removeChild(p, e.id);
  if (p.children.length === 0) {
    if (p.tier === 1) {
      events.push({ kind: 'organism_death', id: p.id, cause: 'empty', cells: [] });
    } else {
      events.push({ kind: 'herd_dissolved', id: p.id });
    }
    unparent(s, p, events);
    kill(s, p);
  }
}

/** Free a composite's members with an outward kick; returns their ids. */
function releaseMembers(s: WorldState, p: Entity): number[] {
  const members = p.children.slice();
  for (const c of members) {
    const ce = s.entities[c];
    ce.parent = -1;
    ce.signal = 0;
    const dx = ce.x - p.x;
    const dy = ce.y - p.y;
    const d = dhypot(dx, dy) || 1;
    ce.vx += (dx / d) * 40;
    ce.vy += (dy / d) * 40;
  }
  p.children = [];
  return members;
}

function dissolveHerd(s: WorldState, h: Entity, events: SimEvent[]): void {
  const organisms = releaseMembers(s, h);
  events.push({ kind: 'herd_dissolved', id: h.id, cause: 'size', organisms });
  kill(s, h);
}

function dissolveOrganism(s: WorldState, o: Entity, cause: 'health' | 'size', events: SimEvent[]): void {
  const cells = releaseMembers(s, o);
  events.push({ kind: 'organism_death', id: o.id, cause, cells });
  unparent(s, o, events);
  kill(s, o);
}

function translateTree(s: WorldState, id: number, dx: number, dy: number): void {
  const e = s.entities[id];
  e.x += dx;
  e.y += dy;
  for (const c of e.children) translateTree(s, c, dx, dy);
}

/** Drag translation: the entity's tree plus its bond partner's tree (a bound pair moves as one). */
function translateHeld(s: WorldState, id: number, dx: number, dy: number): void {
  translateTree(s, id, dx, dy);
  const b = s.entities[id].bond;
  if (b >= 0) translateTree(s, b, dx, dy);
}

/**
 * A free entity together with its same-size bond partner (if any): a bound pair always joins / combines as one.
 * A partner of another size is not included; its bond breaks when the entity joins or combines.
 */
export function withPartner(s: WorldState, id: number): number[] {
  const b = s.entities[id].bond;
  return b >= 0 && s.entities[b].tier === s.entities[id].tier ? [id, b] : [id];
}

export function canJoin(s: WorldState, childId: number, parentId: number): boolean {
  if (!s.config.hier) return false;
  const c = s.entities[childId];
  const p = s.entities[parentId];
  if (!c || !p || !c.alive || !p.alive || c.parent >= 0 || p.tier !== c.tier + 1) return false;
  const group = withPartner(s, childId).map((id) => s.entities[id]);
  if (group.some((g) => !g.alive || g.parent >= 0)) return false;
  // joins are allowed up to the unstable size: over-filling makes the composite burst
  if (p.children.length + group.length - 1 >= band(s.config, p.tier)[1]) return false;
  const recipes = p.tier === 1 ? s.grammar.species[p.type] : s.grammar.herds[p.type];
  return group.every((g) => recipes.some((rc) => rc.includes(g.type)));
}

/** Nearest compatible parent the entity is touching (or nearly), or -1. */
export function findJoinTarget(s: WorldState, id: number): number {
  const c = s.entities[id];
  if (!c || !c.alive || c.parent >= 0 || c.tier >= 2) return -1;
  const rc = naturalRadius(s, c);
  let best = -1;
  let bestD = Infinity;
  for (const p of s.entities) {
    if (!p.alive || p.tier !== c.tier + 1 || !canJoin(s, id, p.id)) continue;
    const d = dhypot(p.x - c.x, p.y - c.y);
    // + rc: collision between levels stops things at the parent's edge, so measure from there
    if (d < naturalRadius(s, p) + rc + P.joinMargin && d < bestD) {
      best = p.id;
      bestD = d;
    }
  }
  return best;
}

/**
 * Which species / herd kind (and recipe) a new parent of these member types would be, or null.
 * A kind qualifies if every type appears in some recipe of it (the same test as canJoin); among those,
 * the recipe covering the most of the types (counting repeats) wins, ties to the lowest kind then recipe.
 */
export function combineKind(s: WorldState, tier: Tier, types: readonly number[]): { type: number; realisation: number } | null {
  if (tier >= 2) return null;
  const kinds = tier === 0 ? s.grammar.species : s.grammar.herds;
  let best: { type: number; realisation: number } | null = null;
  let bestScore = -1;
  for (let k = 0; k < kinds.length; k++) {
    const recipes = kinds[k];
    if (!types.every((t) => recipes.some((rc) => rc.includes(t)))) continue;
    for (let r = 0; r < recipes.length; r++) {
      const left = recipes[r].slice();
      let score = 0;
      for (const t of types) {
        const i = left.indexOf(t);
        if (i >= 0) {
          left.splice(i, 1);
          score++;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = { type: k, realisation: r };
      }
    }
  }
  return best;
}

/**
 * Can these free same-tier entities (2+) found a new parent one tier up? Every bound member's partner must
 * be in the group too (a pair is never split by combining).
 */
export function canCombine(s: WorldState, ids: readonly number[]): boolean {
  if (!s.config.hier || ids.length < 2 || new Set(ids).size !== ids.length) return false;
  const ms = ids.map((id) => s.entities[id]);
  if (ms.some((m) => !m || !m.alive || m.parent >= 0)) return false;
  const tier = ms[0].tier;
  if (tier >= 2 || ms.some((m) => m.tier !== tier)) return false;
  if (ms.some((m) => m.bond >= 0 && !crossBonded(s, m) && !ids.includes(m.bond))) return false;
  return combineKind(s, tier, ms.map((m) => m.type)) !== null;
}

/**
 * The group C would combine: the dragged entity, its partner, and every free same-tier entity touching the
 * group (and so on outward), each with its partner. Dragged first, then in order of discovery.
 */
export function findCombineGroup(s: WorldState, id: number): number[] {
  const c = s.entities[id];
  if (!c || !c.alive || c.parent >= 0 || c.tier >= 2) return [];
  const margin = DYNAMICS.combineMargin[c.tier];
  const group: number[] = [];
  const add = (x: number) => {
    for (const m of withPartner(s, x)) if (!group.includes(m)) group.push(m);
  };
  add(id);
  for (let i = 0; i < group.length; i++) {
    const g = s.entities[group[i]];
    const rg = naturalRadius(s, g);
    for (const o of s.entities) {
      if (!o.alive || o.tier !== c.tier || o.parent >= 0 || group.includes(o.id)) continue;
      if (dhypot(o.x - g.x, o.y - g.y) - rg - naturalRadius(s, o) < margin) add(o.id);
    }
  }
  return group;
}

function foundParent(s: WorldState, ids: readonly number[], events: SimEvent[]): void {
  const ms = ids.map((id) => s.entities[id]);
  const kind = combineKind(s, ms[0].tier, ms.map((m) => m.type));
  if (!kind) return;
  const tier = (ms[0].tier + 1) as Tier;
  let x = 0, y = 0, vx = 0, vy = 0;
  for (const m of ms) {
    x += m.x / ms.length;
    y += m.y / ms.length;
    vx += m.vx / ms.length;
    vy += m.vy / ms.length;
  }
  const p = newEntity(s, tier, kind.type, x, y);
  p.vx = vx;
  p.vy = vy;
  p.angle = rand(s.rng) * Math.PI * 2;
  p.realisation = kind.realisation;
  // same-size bonds are kept: a lock & key pair stays attached inside the new organism; bonds across sizes break
  for (const m of ms) if (crossBonded(s, m)) unbond(s, m);
  for (const m of ms) {
    adopt(p, m);
    m.signal = 0;
  }
  pairWithin(s, p);
  events.push({ kind: 'founded', id: p.id, tier, type: p.type, realisation: p.realisation, members: [...ids] });
}

function swapRealisation(s: WorldState, e: Entity, events: SimEvent[]): void {
  if (!s.config.hier || e.tier === 0) return;
  const removed = descendants(s, e.id);
  for (const id of removed) kill(s, s.entities[id]);
  e.children = [];
  const recipes = e.tier === 1 ? s.grammar.species[e.type] : s.grammar.herds[e.type];
  e.realisation = (e.realisation + 1) % recipes.length;
  const rc = recipes[e.realisation];
  const first = s.nextId;
  rc.forEach((t, k) => {
    const [x, y] = slotPos(e, k, rc.length);
    const child = e.tier === 1 ? newEntity(s, 0, t, x, y) : buildOrganism(s, t, k % 2, x, y, rand(s.rng) * Math.PI * 2);
    adopt(e, child);
  });
  pairWithin(s, e);
  settle(s, e);
  const added: number[] = [];
  for (let id = first; id < s.nextId; id++) added.push(id);
  events.push({ kind: 'swapped', id: e.id, realisation: e.realisation, removed, added });
}

function isLockPair(a: number, b: number): boolean {
  return DYNAMICS.lockPairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

function catalyses(catalyst: number, target: number): boolean {
  return DYNAMICS.catalysis.some(([c, t]) => c === catalyst && t === target);
}

function flashes(causer: number, target: number): boolean {
  return DYNAMICS.flashPairs.some(([c, t]) => c === causer && t === target);
}

function outsideBand(s: WorldState, e: Entity): boolean {
  const [min, unstable] = band(s.config, e.tier);
  return e.children.length < min || e.children.length >= unstable;
}

/** Drop a new free element into the world. Composites only exist in the hierarchy condition. */
function spawn(s: WorldState, tier: Tier, type: number, x: number, y: number): void {
  const kinds = tier === 0 ? P.nCellTypes : tier === 1 ? P.nSpecies : P.nHerdKinds;
  if (!Number.isInteger(type) || type < 0 || type >= kinds || !Number.isFinite(x) || !Number.isFinite(y)) return;
  if (tier === 0) newEntity(s, 0, type, x, y);
  else if (!s.config.hier) return;
  else if (tier === 1) buildOrganism(s, type, 0, x, y, 0);
  else if (tier === 2) buildHerd(s, type, 0, x, y, 0);
}

function validId(s: WorldState, id: number | null | undefined): id is number {
  return typeof id === 'number' && id >= 0 && id < s.entities.length && s.entities[id].alive;
}

/** Apply one participant action immediately (at the current tick). */
export function applyAction(s: WorldState, a: Action): SimEvent[] {
  const events: SimEvent[] = [];
  switch (a.kind) {
    case 'dragStart': {
      if (!validId(s, a.id)) break;
      s.drag = { id: a.id, x: a.x, y: a.y };
      const e = s.entities[a.id];
      translateHeld(s, a.id, a.x - e.x, a.y - e.y);
      e.vx = 0;
      e.vy = 0;
      break;
    }
    case 'dragMove': {
      if (!s.drag || s.drag.id !== a.id || !validId(s, a.id)) break;
      s.drag.x = a.x;
      s.drag.y = a.y;
      const e = s.entities[a.id];
      translateHeld(s, a.id, a.x - e.x, a.y - e.y);
      break;
    }
    case 'dragEnd':
      if (s.drag && s.drag.id === a.id) s.drag = null;
      break;
    case 'detach': {
      // Shift-drag. A member leaves its parent and takes its bond partner along (the pair stays attached);
      // a free bound entity is pulled off its partner.
      if (!validId(s, a.id)) break;
      const e = s.entities[a.id];
      if (e.parent >= 0) {
        if (s.config.compose === false) break; // parts can't leave their whole
        const partner = e.bond >= 0 && s.entities[e.bond].parent === e.parent ? s.entities[e.bond] : null;
        if (e.bond >= 0 && !partner) unbond(s, e);
        unparent(s, e, events);
        if (partner) unparent(s, partner, events);
      } else {
        unbond(s, e);
      }
      break;
    }
    case 'join':
      // the entity joins with its bond partner, which stays attached inside
      if (s.config.compose !== false && canJoin(s, a.id, a.parent)) {
        const p = s.entities[a.parent];
        for (const id of withPartner(s, a.id)) {
          if (crossBonded(s, s.entities[id])) unbond(s, s.entities[id]);
          adopt(p, s.entities[id]);
        }
        pairWithin(s, p);
      }
      break;
    case 'combine':
      if (s.config.compose !== false && canCombine(s, a.ids)) foundParent(s, a.ids, events);
      break;
    case 'swap':
      if (validId(s, a.id)) swapRealisation(s, s.entities[a.id], events);
      break;
    case 'spawn':
      spawn(s, a.tier, a.type, a.x, a.y);
      break;
    case 'remove': {
      if (!validId(s, a.id)) break;
      const e = s.entities[a.id];
      if (e.parent >= 0 && s.config.compose === false) break; // composition=no: parts can't be picked out
      const inside = descendants(s, a.id);
      for (const id of inside.slice().reverse()) kill(s, s.entities[id]); // deepest first
      e.children = [];
      unparent(s, e, events); // a whole left empty dissolves as usual
      kill(s, e);
      events.push({ kind: 'removed', id: e.id, tier: e.tier, ids: [e.id, ...inside] });
      break;
    }
    case 'select':
      break; // UI-only; logged but no effect on the world
  }
  return events;
}

// ---------------------------------------------------------------- the step

/** Apply this tick's actions, then advance the world by one fixed tick. */
export function step(s: WorldState, actions: readonly Action[] = []): SimEvent[] {
  const events: SimEvent[] = [];
  for (const a of actions) events.push(...applyAction(s, a));
  advance(s, events);
  return events;
}

function advance(s: WorldState, events: SimEvent[]): void {
  const { hier, eps } = s.config;
  const drift = s.config.move !== false;
  const ents = s.entities;
  const n = ents.length;
  const on = (e: Entity) => e.alive;
  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const crowd = new Float64Array(n);

  const byTier: Entity[][] = [[], [], []];
  for (const e of ents) if (on(e)) byTier[e.tier].push(e);

  // natural radii (contact distances for lock & key and catalysis)
  const rad = new Float64Array(n);
  for (const e of ents) if (on(e)) rad[e.id] = naturalRadius(s, e);
  // the dragged entity and its bond partner are held by the pointer
  const held = new Uint8Array(n);
  if (s.drag && ents[s.drag.id].alive) {
    held[s.drag.id] = 1;
    if (ents[s.drag.id].bond >= 0) held[ents[s.drag.id].bond] = 1;
  }

  // 0. lock & key bonds whose time is up let go (anywhere, also inside wholes). Their encounter stays on record, so a
  // free pair rolls again only after moving apart, and siblings not while they share a whole.
  for (const e of ents) if (e.alive && e.bond > e.id && e.bondUntil >= 0 && s.tick >= e.bondUntil) unbond(s, e);

  // the edge gap below which a pair is "near" / above which it has moved apart: the smaller thing's margins
  const rangeOf = (a: Entity, b: Entity) => DYNAMICS.rangeMargin[Math.min(a.tier, b.tier)];
  const apartOf = (a: Entity, b: Entity) => DYNAMICS.apartMargin[Math.min(a.tier, b.tier)];

  const bumps = s.config.bumps === true;

  // 0a. forget encounters that are over (the pair moved apart, or stopped being siblings), so they can roll again
  for (const [key] of s.contacts) {
    const a = ents[Math.floor(key / PAIR_KEY)];
    const b = ents[key % PAIR_KEY];
    if (!a || !b || !a.alive || !b.alive) {
      s.contacts.delete(key);
      continue;
    }
    if (bumps && sameScope(a, b)) {
      // near or not: by now both things' cooldowns are over
      if (s.tick - s.contacts.get(key)!.tick >= DYNAMICS.cooldownTicks) s.contacts.delete(key);
      continue;
    }
    if (a.parent >= 0 && a.parent === b.parent) continue; // siblings: one roll for as long as they share a parent
    // one of them joined (or left) a whole: the encounter is over, so its effect stops and a later meeting rolls afresh
    if (!sameScope(a, b)) {
      s.contacts.delete(key);
      continue;
    }
    if (dhypot(b.x - a.x, b.y - a.y) - naturalRadius(s, a) - naturalRadius(s, b) > apartOf(a, b)) s.contacts.delete(key);
  }

  // 0b. lock & key inside wholes: unbound lock-pair members pair up (one roll per sibling pair, takes effect at once)
  for (let t = 0; t < 2; t++) if (lockOn(s.config, t)) for (const p of byTier[t + 1]) pairWithin(s, p);

  // 0c. encounters. Two things that come within range (gap < rangeMargin), also while one is dragged, roll once for
  // each rule that applies to them: lock & key if both are free and unbound lock-pair types, catalysis if one is the
  // other's catalyst. The chance is that of their size pair (chanceOf). Same-size pairs first, every level, only within
  // one scope (two parts of the same whole, or two free things: sameScope); then different-size pairs of free-standing
  // things. Ascending id order, so replays roll identically.
  const gapOf = (a: Entity, b: Entity) => dhypot(b.x - a.x, b.y - a.y) - rad[a.id] - rad[b.id];
  if (bumps) meetAll(s, byTier, gapOf);
  for (let t = 0; t < 3 && !bumps; t++) {
    const lockHere = lockOn(s.config, t);
    const catHere = catalysisOn(s.config, t);
    if (!lockHere && !catHere) continue;
    const list = byTier[t];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const lockPair = lockHere && a.parent < 0 && b.parent < 0 && a.bond < 0 && b.bond < 0 && isLockPair(a.type, b.type);
        const catPair = catHere && sameScope(a, b) && (catalyses(a.type, b.type) || catalyses(b.type, a.type));
        if (!lockPair && !catPair) continue;
        const key = pairKey(a.id, b.id);
        if (s.contacts.has(key) || gapOf(a, b) >= DYNAMICS.rangeMargin[t]) continue;
        const enc: Encounter = { rules: 0, ok: 0, done: 0, tick: s.tick };
        if (lockPair) {
          enc.rules |= RULE_LOCK;
          if (rand(s.rng) < chanceOf(s.config, 'lock', t)) enc.ok |= RULE_LOCK;
        }
        if (catPair) {
          enc.rules |= RULE_CAT;
          if (rand(s.rng) < chanceOf(s.config, 'catalysis', t)) enc.ok |= RULE_CAT;
        }
        s.contacts.set(key, enc);
      }
    }
  }
  const lockX = hier && crossOn(s.config, 'lock');
  const catX = hier && crossOn(s.config, 'catalysis');
  if (!bumps && (lockX || catX)) {
    const tops = ents.filter((e) => on(e) && e.parent < 0);
    for (let i = 0; i < tops.length; i++) {
      const a = tops[i];
      for (let j = i + 1; j < tops.length; j++) {
        const b = tops[j];
        if (a.tier === b.tier) continue;
        const pLock = lockX && a.bond < 0 && b.bond < 0 && isLockPair(a.type, b.type) ? chanceOf(s.config, 'lock', a.tier, b.tier) : 0;
        const pCat = catX && (catalyses(a.type, b.type) || catalyses(b.type, a.type)) ? chanceOf(s.config, 'catalysis', a.tier, b.tier) : 0;
        if (pLock <= 0 && pCat <= 0) continue;
        const key = pairKey(a.id, b.id);
        if (s.contacts.has(key) || gapOf(a, b) >= rangeOf(a, b)) continue;
        const enc: Encounter = { rules: 0, ok: 0, done: 0, tick: s.tick };
        if (pLock > 0) {
          enc.rules |= RULE_LOCK;
          if (rand(s.rng) < pLock) enc.ok |= RULE_LOCK;
        }
        if (pCat > 0) {
          enc.rules |= RULE_CAT;
          if (rand(s.rng) < pCat) enc.ok |= RULE_CAT;
        }
        s.contacts.set(key, enc);
      }
    }
  }

  // 0d. after the reveal, results take effect. Lock & key: if they are still near, free and unbound, they bind and
  // the partner snaps to touching (a dragged one's partner then follows the drag). Catalysis: the target spins for as
  // long as the pair stays near (with `bumps`, spin and flash last effectTicks instead, near or not). A failed roll, or one whose pair left range in time, does nothing.
  const catTouched = new Uint8Array(n);
  for (const [key, enc] of s.contacts) {
    const a = ents[Math.floor(key / PAIR_KEY)];
    const b = ents[key % PAIR_KEY];
    if (!on(a) || !on(b)) continue;
    const t = a.tier;
    const near = gapOf(a, b) < rangeOf(a, b);
    const due = s.tick - enc.tick >= DYNAMICS.revealTicks;
    if (due && enc.rules & RULE_LOCK && !(enc.done & RULE_LOCK)) {
      enc.done |= RULE_LOCK;
      const bound = (enc.ok & RULE_LOCK) !== 0 && near && a.parent < 0 && b.parent < 0 && a.bond < 0 && b.bond < 0;
      if (bound) {
        bind(s, a, b);
        // snap together: move the one not held by the pointer so they touch
        const [still, mover] = held[b.id] && !held[a.id] ? [b, a] : [a, b];
        const dx = mover.x - still.x;
        const dy = mover.y - still.y;
        const d = dhypot(dx, dy) || 1e-6;
        const want = rad[a.id] + rad[b.id];
        translateTree(s, mover.id, (dx / d) * want - dx, (dy / d) * want - dy);
        mover.vx = still.vx;
        mover.vy = still.vy;
      }
      events.push({ kind: 'encounter', rule: 'lock', tier: t as Tier, tierB: b.tier, a: a.id, b: b.id, ok: bound });
    }
    if (due && enc.rules & RULE_CAT && !(enc.done & RULE_CAT)) {
      enc.done |= RULE_CAT;
      const ok = (enc.ok & RULE_CAT) !== 0 && near;
      if (bumps && ok) (catalyses(a.type, b.type) ? b : a).spinUntil = s.tick + DYNAMICS.effectTicks;
      else if (bumps) enc.ok &= ~RULE_CAT;
      events.push({ kind: 'encounter', rule: 'catalysis', tier: t as Tier, tierB: b.tier, a: a.id, b: b.id, ok });
    }
    if (due && enc.rules & RULE_FLASH && !(enc.done & RULE_FLASH)) {
      enc.done |= RULE_FLASH;
      const ok = (enc.ok & RULE_FLASH) !== 0 && near;
      if (ok) (flashes(a.type, b.type) ? b : a).flashUntil = s.tick + DYNAMICS.effectTicks;
      else enc.ok &= ~RULE_FLASH; // left range in time: the line breaks
      events.push({ kind: 'encounter', rule: 'flash', tier: t as Tier, tierB: b.tier, a: a.id, b: b.id, ok });
    }
    if (due && enc.rules & RULE_NONE && !(enc.done & RULE_NONE)) {
      enc.done |= RULE_NONE;
      events.push({ kind: 'encounter', rule: 'none', tier: t as Tier, tierB: b.tier, a: a.id, b: b.id, ok: false });
    }
    if (!bumps && enc.done & RULE_CAT && enc.ok & RULE_CAT && near && sameScope(a, b)) {
      if (catalyses(a.type, b.type)) catTouched[b.id] = 1;
      if (catalyses(b.type, a.type)) catTouched[a.id] = 1;
    }
  }

  // 1. same-tier interactions (+ crowding for cells)
  for (let t = 0; t < 3; t++) {
    const list = byTier[t];
    const K = !hier ? s.laws.Kflat : t === 0 ? s.laws.K0 : t === 1 ? s.laws.K1 : s.laws.K2;
    const rmin = P.rmin[t];
    const rmax = P.rmax[t];
    const rmax2 = rmax * rmax;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rmax2) continue;
        const d = Math.sqrt(d2) || 1e-6;
        const ux = dx / d;
        const uy = dy / d;
        let fa = 0; // + means a pulled toward b
        let fb = 0; // + means b pulled toward a
        if (d < rmin) {
          const rep = -P.repel[t] * (1 - d / rmin);
          fa += rep;
          fb += rep;
        } else if (drift) {
          // siblings interact fully; non-siblings at the same tier leak through eps.
          // A free cell sits in no unit, so there is no boundary to leak across: it feels everything.
          const free = t === 0 && (a.parent < 0 || b.parent < 0);
          const w = !hier || free || a.parent === b.parent ? 1 : eps;
          const tri = 1 - Math.abs(2 * d - rmax - rmin) / (rmax - rmin);
          fa += P.gain[t] * K[a.type][b.type] * tri * w;
          fb += P.gain[t] * K[b.type][a.type] * tri * w;
          if (similarOn(s.config, t) && similarPair(t, a.type, b.type) && !(lockOn(s.config, t) && isLockPair(a.type, b.type))) {
            // birds of a feather: like types attract, unlike types repel (lock pairs are exempt: they fit)
            const sim = DYNAMICS.simGain[t] * (a.type === b.type ? 1 : -1) * tri * w;
            fa += sim;
            fb += sim;
          }
        }
        const lock = lockOn(s.config, t);
        if (
          lock && drift && d < DYNAMICS.lockAttractR[t] && a.parent < 0 && b.parent < 0 && a.bond < 0 && b.bond < 0 &&
          isLockPair(a.type, b.type) && !s.contacts.has(pairKey(a.id, b.id))
        ) {
          // two loose, unbound lock-pair things near each other pull gently together, so they come within range and roll.
          // Once this encounter has been rolled (and failed), the pull stops until they have moved apart.
          const k = DYNAMICS.lockAttract[t] * (1 - d / DYNAMICS.lockAttractR[t]);
          fa += k;
          fb += k;
        }
        if (lock && DYNAMICS.lockRepel[t] > 0 && d < DYNAMICS.lockRepelR) {
          // a bound thing mildly pushes away everything at its level except its partner, so pairs don't clump
          const k = DYNAMICS.lockRepel[t] * (1 - d / DYNAMICS.lockRepelR);
          if (a.bond >= 0 && a.bond !== b.id) fb -= k;
          if (b.bond >= 0 && b.bond !== a.id) fa -= k;
        }
        if (t === 0) {
          if (d < P.stressR && (a.parent < 0 || a.parent !== b.parent)) {
            const c = 1 - d / P.stressR;
            crowd[a.id] += c;
            crowd[b.id] += c;
          }
          if (hier && drift && d < P.stressRepelR) {
            // stressed cells (high hormone signal) become slightly repulsive
            const k = 1 - d / P.stressRepelR;
            const ea = Math.max(0, a.signal - P.hormoneThr);
            const eb = Math.max(0, b.signal - P.hormoneThr);
            fb -= P.stressRepel * ea * k;
            fa -= P.stressRepel * eb * k;
          }
        }
        fx[a.id] += fa * ux;
        fy[a.id] += fa * uy;
        fx[b.id] -= fb * ux;
        fy[b.id] -= fb * uy;
      }
    }
  }

  // 1b. collision between levels: free-standing things of different levels can't overlap (a loose cell can't
  // pass through an organism or herd, a lone organism can't pass through a herd). Their members are protected
  // by their disc. The push is shared by mass (cells inside), so a cell bounces off a herd rather than shoving it.
  if (hier) {
    const tops = ents.filter((e) => on(e) && e.parent < 0);
    const mass = (e: Entity): number => (e.tier === 0 ? 1 : e.children.reduce((m, c) => m + mass(ents[c]), 0) || 1);
    const m = new Float64Array(n);
    for (const e of tops) m[e.id] = mass(e);
    for (let i = 0; i < tops.length; i++) {
      const a = tops[i];
      for (let j = i + 1; j < tops.length; j++) {
        const b = tops[j];
        if (a.tier === b.tier) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const reach = rad[a.id] + rad[b.id];
        if (dx * dx + dy * dy >= reach * reach) continue;
        const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
        const f = P.crossK * (reach - d);
        const ma = m[a.id];
        const mb = m[b.id];
        fx[a.id] -= ((f * mb) / (ma + mb)) * (dx / d);
        fy[a.id] -= ((f * mb) / (ma + mb)) * (dy / d);
        fx[b.id] += ((f * ma) / (ma + mb)) * (dx / d);
        fy[b.id] += ((f * ma) / (ma + mb)) * (dy / d);
      }
    }
  }

  // 2. cell stress
  for (const c of byTier[0]) c.stress += (crowd[c.id] - c.stress) * P.stressRate;

  if (hier) {
    // 3a. organism hormone = mean stress of its cells
    for (const o of byTier[1]) {
      let sum = 0;
      for (const c of o.children) sum += ents[c].stress;
      const mean = o.children.length ? sum / o.children.length : 0;
      o.hormone += (mean - o.hormone) * P.hormoneRate;
    }
    // 3b. each cell reads a NOISY copy of its own organism's hormone (downward causation)
    for (const c of byTier[0]) {
      if (c.parent < 0) {
        c.signal = 0;
        continue;
      }
      c.signal = Math.max(0, ents[c.parent].hormone + gauss(s.rng) * P.hormoneNoise);
      const ex = c.signal - P.hormoneThr;
      if (drift && ex > 0) {
        fx[c.id] += gauss(s.rng) * P.jitter * ex;
        fy[c.id] += gauss(s.rng) * P.jitter * ex;
      }
    }
    // 3c. herd density = expected spacing / mean nearest-neighbour distance of its organisms
    const orgs = byTier[1];
    for (const h of byTier[2]) {
      const m = h.children.length;
      if (m < 2) {
        h.density += (1 - h.density) * P.densityRate;
        continue;
      }
      const expected = 2 * ringRadius(2, m) * dsin(Math.PI / m);
      let sumNN = 0;
      for (const oid of h.children) {
        const o = ents[oid];
        let nn = Infinity;
        for (const q of orgs) {
          if (q === o) continue;
          nn = Math.min(nn, dhypot(q.x - o.x, q.y - o.y));
        }
        sumNN += Math.min(nn, expected * 3);
      }
      const raw = expected / Math.max(1, sumNN / m);
      h.density += (raw - h.density) * P.densityRate;
    }
    // 3d. each organism reads a NOISY copy of its own herd's density; drifts out when high, in when low
    for (const o of byTier[1]) {
      if (o.parent < 0) {
        o.signal = 0;
        continue;
      }
      const h = ents[o.parent];
      o.signal = Math.max(0, h.density + gauss(s.rng) * P.densityNoise);
      if (!drift) continue;
      const dx = o.x - h.x;
      const dy = o.y - h.y;
      const d = dhypot(dx, dy) || 1;
      const f = P.densityGain * (o.signal - 1);
      fx[o.id] += (f * dx) / d;
      fy[o.id] += (f * dy) / d;
    }
  }

  // 4. springs: members toward their place around the parent (pairs share a place); parent feels eps back-reaction
  const targets = new Map<number, Map<number, [number, number]>>();
  for (const e of ents) {
    if (!on(e) || e.parent < 0) continue;
    const p = ents[e.parent];
    let pt = targets.get(p.id);
    if (!pt) {
      pt = memberTargets(s, p);
      targets.set(p.id, pt);
    }
    const [tx, ty] = pt.get(e.id)!;
    const Fx = P.springK[p.tier] * (tx - e.x) + P.springC[p.tier] * (p.vx - e.vx);
    const Fy = P.springK[p.tier] * (ty - e.y) + P.springC[p.tier] * (p.vy - e.vy);
    fx[e.id] += Fx;
    fy[e.id] += Fy;
    fx[p.id] -= eps * Fx;
    fy[p.id] -= eps * Fy;
  }

  // 4b. lock & key bonds: a spring holds each bound pair touching
  for (const a of ents) {
    if (!on(a) || a.bond < a.id) continue; // each pair once, from its lower id
    const b = ents[a.bond];
    if (!on(b)) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = dhypot(dx, dy) || 1e-6;
    const ext = d - (rad[a.id] + rad[b.id]);
    // across sizes: the larger thing's (softer) spring
    const k = DYNAMICS.bondK[Math.max(a.tier, b.tier)];
    const c = DYNAMICS.bondC[Math.max(a.tier, b.tier)];
    const Fx = k * ext * (dx / d) + c * (b.vx - a.vx);
    const Fy = k * ext * (dy / d) + c * (b.vy - a.vy);
    fx[a.id] += Fx;
    fy[a.id] += Fy;
    fx[b.id] -= Fx;
    fy[b.id] -= Fy;
  }

  // 5. self-propulsion of free composites, noise for free cells, soft walls
  for (const e of ents) {
    if (!on(e)) continue;
    if (drift && e.parent < 0 && e.tier > 0) {
      const c = e.tier === 1 ? s.laws.cruise1[e.type] : s.laws.cruise2[e.type];
      fx[e.id] += c * dcos(e.angle);
      fy[e.id] += c * dsin(e.angle);
    }
    // random walk: free cells always; with laws off, every free-standing entity
    if (drift && e.parent < 0 && (e.tier === 0 || s.config.laws === false)) {
      const nz = hier ? P.freeNoise : P.flatNoise;
      fx[e.id] += gauss(s.rng) * nz;
      fy[e.id] += gauss(s.rng) * nz;
    }
    const wanders = drift && e.parent < 0 && s.config.laws === false;
    if (wanders) {
      // persistent random walk: keep going roughly the same way, drifting direction at random
      e.heading += gauss(s.rng) * P.wanderTurn;
      const w = P.wander[e.tier] * (s.config.wander ?? 1);
      fx[e.id] += w * dcos(e.heading);
      fy[e.id] += w * dsin(e.heading);
    }
    if (e.parent < 0) {
      const R = naturalRadius(s, e);
      if (e.x < R) fx[e.id] += P.wallK * (R - e.x);
      if (e.x > P.worldW - R) fx[e.id] -= P.wallK * (e.x - (P.worldW - R));
      if (e.y < R) fy[e.id] += P.wallK * (R - e.y);
      if (e.y > P.worldH - R) fy[e.id] -= P.wallK * (e.y - (P.worldH - R));
      if (wanders) {
        // bounce the walk off the walls instead of pressing into them
        if ((e.x < R && dcos(e.heading) < 0) || (e.x > P.worldW - R && dcos(e.heading) > 0)) e.heading = Math.PI - e.heading;
        if ((e.y < R && dsin(e.heading) < 0) || (e.y > P.worldH - R && dsin(e.heading) > 0)) e.heading = -e.heading;
      }
    }
  }

  // 6. integrate (all tiers at the same fixed rate)
  for (const e of ents) {
    if (!on(e)) continue;
    // catalysed spin (any level). `bumps`: full speed for effectTicks, then it stops. Legacy: full speed while a
    // successful catalyst contact lasts, then winding down over ~2 s
    if (bumps) e.spin = s.tick < e.spinUntil ? DYNAMICS.catSpin[e.tier] : 0;
    else if (catTouched[e.id]) e.spin = Math.max(e.spin, DYNAMICS.catSpin[e.tier]);
    else if (e.spin > 0) e.spin = e.spin * DYNAMICS.catDecay < DYNAMICS.catStop ? 0 : e.spin * DYNAMICS.catDecay;
    e.angle += e.spin * P.dt;
    if (held[e.id]) {
      e.vx = 0;
      e.vy = 0;
      continue;
    }
    e.vx = e.vx * P.damping + fx[e.id] * P.dt;
    e.vy = e.vy * P.damping + fy[e.id] * P.dt;
    const sp = dhypot(e.vx, e.vy);
    if (sp > P.maxSpeed) {
      e.vx *= P.maxSpeed / sp;
      e.vy *= P.maxSpeed / sp;
    }
    e.x += e.vx * P.dt;
    e.y += e.vy * P.dt;
    if (drift && e.tier === 1) e.angle += s.laws.spin1[e.type] * P.dt;
    if (drift && e.tier === 2) e.angle += s.laws.spin2[e.type] * P.dt;
  }

  // 7. light goal: organism health; organisms and herds outside their size band burst at once.
  // compose=false: composites never drain or fall apart (that would show what they are made of).
  if (hier && s.config.compose !== false) {
    for (const o of byTier[1]) {
      if (!o.alive) continue;
      const ex = o.hormone - P.hormoneThr;
      // too few or too many cells: it bursts at once
      if (outsideBand(s, o)) {
        dissolveOrganism(s, o, 'size', events);
        continue;
      }
      const dh = ex > 0 ? -P.healthDecay * ex : P.healthRecover;
      o.health = Math.min(1, Math.max(0, o.health + dh * P.dt));
      if (o.health <= 0) dissolveOrganism(s, o, 'health', events);
    }
    for (const h of byTier[2]) {
      if (!h.alive) continue;
      // too few or too many organisms: it bursts at once
      if (outsideBand(s, h)) dissolveHerd(s, h, events);
    }
  } else if (!hier) {
    // region "stress" = crowding: cells inside relative to the count expected from uniform spread
    const expected = Math.max(1, (byTier[0].length * Math.PI * P.regionR * P.regionR) / (P.worldW * P.worldH));
    s.regions.forEach((r, i) => {
      let cnt = 0;
      for (const c of byTier[0]) if (dhypot(c.x - r.x, c.y - r.y) < r.r) cnt++;
      r.stress += (cnt / expected - r.stress) * P.hormoneRate;
      const before = r.health;
      const ex = r.stress - P.regionCrowdThr;
      r.health = ex > 0 ? r.health - P.healthDecay * ex * P.dt : r.health + P.healthRecover * P.dt;
      r.health = Math.min(1, Math.max(0, r.health));
      if (before > 0 && r.health <= 0) events.push({ kind: 'region_depleted', index: i });
    });
  }

  s.tick++;
}

/** Deep copy as plain JSON (used for snapshots). */
export function snapshotWorld(s: WorldState): unknown {
  const later = (tick: number) => (tick > s.tick ? tick : undefined);
  // deep copy: the log must not hold live references that keep changing
  return JSON.parse(JSON.stringify({
    tick: s.tick,
    rng: s.rng.s,
    nextId: s.nextId,
    drag: s.drag,
    regions: s.regions,
    // effect and cooldown ends only while they still matter (undefined is left out), to keep snapshots small
    entities: s.entities.filter((e) => e.alive).map((e) => ({ ...e, spinUntil: later(e.spinUntil), flashUntil: later(e.flashUntil), coolUntil: later(e.coolUntil) })),
    contacts: [...s.contacts].sort((a, b) => a[0] - b[0]).map(([key, e]) => ({ key, ...e })),
  }));
}
