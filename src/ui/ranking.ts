// Ranking questions (after the generalisation tasks): for each interacting colour pair, participants rank the six size
// pairs (small–small … medium–large) from most to least likely to interact. Items start in a shuffled pool and are
// dragged (or clicked, then a slot clicked) into six slots; Next unlocks once all six are placed.
// They come after the tasks on purpose: showing which colours interact would give the tasks away.
// Every move is reported through onEvent (logged as `ranking` events); the final order uses the PAIR_ORDER keys of
// src/sim/pairs.ts, so it lines up with the participant's drawn chances (`pairChance` in the header).

import { PAIR_ORDER } from '../sim/pairs';
import { makeRng, randInt } from '../sim/rng';
import { DYNAMICS } from '../sim/world';
import { h } from './dom';
import { type TokenLook, tokenSvg } from './tokens';

export type RankingQuestion = 'flash' | 'lock' | 'catalysis';
export type PairKey = (typeof PAIR_ORDER)[number];

// =====================================================================================================
// TUNE: what participants read. Sizes are shown only as pictures (no level names); the effect is named.
// =====================================================================================================
export const RANKING = {
  bannerTitle: 'Last questions',
  questions: {
    flash: {
      title: 'Starting to flash',
      question:
        'When these two meet, how likely is one of them to <b>start flashing</b>? Drag them into order: ' +
        '<b>most likely</b> at the top, <b>least likely</b> at the bottom.',
    },
    lock: {
      title: 'Sticking together',
      question:
        'When these two meet, how likely are they to <b>stick together</b>? Drag them into order: ' +
        '<b>most likely</b> at the top, <b>least likely</b> at the bottom.',
    },
    catalysis: {
      title: 'Starting to spin',
      question:
        'When these two meet, how likely is one of them to <b>start spinning</b>? Drag them into order: ' +
        '<b>most likely</b> at the top, <b>least likely</b> at the bottom.',
    },
  } as Record<RankingQuestion, { title: string; question: string }>,
  pool: 'Drag each pair into a place on the right (or click a pair, then a place).',
  most: 'most likely',
  least: 'least likely',
  next: 'Next',
};

/** Salts for the seeded orders: which question comes first, and each question's pool order ('flash' stands in for 'lock'). */
export const RANKING_SALT = { order: 11, flash: 12, lock: 12, catalysis: 13 } as const;

export interface RankingItem {
  pair: PairKey;
  /** the two sizes (tiers), e.g. [0, 2] for small–large */
  tiers: [number, number];
  /** the two colours (types) of the question, shown at each size */
  colours: [number, number];
}

/** The two colours a question is about: the flash pair, the lock & key pair, or catalyst and target. */
export function questionColours(q: RankingQuestion): [number, number] {
  const [a, b] = q === 'flash' ? DYNAMICS.flashPairs[0] : q === 'lock' ? DYNAMICS.lockPairs[0] : DYNAMICS.catalysis[0];
  return [a, b];
}

const PAIR_TIERS: Record<PairKey, [number, number]> = { cc: [0, 0], oo: [1, 1], hh: [2, 2], co: [0, 1], ch: [0, 2], oh: [1, 2] };

/** The six items of a question, in PAIR_ORDER. */
export function rankingItems(q: RankingQuestion): RankingItem[] {
  return PAIR_ORDER.map((pair) => ({ pair, tiers: PAIR_TIERS[pair], colours: questionColours(q) }));
}

/** A copy of `items` in a random order drawn from the seed and a salt (Fisher-Yates, like shuffledTokens). */
export function seededShuffle<T>(items: readonly T[], seed: number, salt: number): T[] {
  const out = [...items];
  const r = makeRng((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(salt + 0x51ed, 0x85ebca77)) >>> 0);
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(r, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Which question comes first, drawn from the seed. `sticks`: lock & key is on, so purple + green stick instead of flash. */
export function questionOrder(seed: number, sticks = false): RankingQuestion[] {
  return seededShuffle<RankingQuestion>([sticks ? 'lock' : 'flash', 'catalysis'], seed, RANKING_SALT.order);
}

export type RankingEvent =
  | { op: 'place'; pair: PairKey; slot: number }
  | { op: 'remove'; pair: PairKey; slot: number }
  | { op: 'swap'; pair: PairKey; slot: number; with: PairKey; from: number };

/** Which item is in which slot (no DOM, so it can be tested). Slot 0 = most likely. */
export class RankingState {
  readonly slots: (PairKey | null)[];

  constructor(n: number) {
    this.slots = new Array<PairKey | null>(n).fill(null);
  }

  slotOf(pair: PairKey): number {
    return this.slots.indexOf(pair);
  }

  /**
   * Put `pair` in `slot`. Moved from another slot onto a filled one: the two swap. From the pool onto a filled one:
   * the item there goes back to the pool. Returns what happened (empty if nothing changed).
   */
  place(pair: PairKey, slot: number): RankingEvent[] {
    const from = this.slotOf(pair);
    if (from === slot) return [];
    const there = this.slots[slot];
    this.slots[slot] = pair;
    if (from >= 0) {
      this.slots[from] = there; // the item that was there takes this one's old place (or it is left empty)
      return there ? [{ op: 'swap', pair, slot, with: there, from }] : [{ op: 'place', pair, slot }];
    }
    return there ? [{ op: 'remove', pair: there, slot }, { op: 'place', pair, slot }] : [{ op: 'place', pair, slot }];
  }

  /** Take `pair` out of its slot, back to the pool. */
  remove(pair: PairKey): RankingEvent | null {
    const from = this.slotOf(pair);
    if (from < 0) return null;
    this.slots[from] = null;
    return { op: 'remove', pair, slot: from };
  }

  done(): boolean {
    return this.slots.every((s) => s !== null);
  }

  /** The ranking, most to least likely (only meaningful once done). */
  ranking(): PairKey[] {
    return this.slots.filter((s): s is PairKey => s !== null);
  }
}

/** One ranking question: a pool of six pairs and six slots. */
export class RankingPanel {
  readonly el: HTMLElement;
  readonly state: RankingState;
  private readonly pool = h('div', { class: 'ranking-pool', id: 'ranking-pool' });
  private readonly slotEls: HTMLElement[] = [];
  private readonly itemEls = new Map<PairKey, HTMLElement>();
  private picked: PairKey | null = null;

  constructor(
    look: TokenLook,
    readonly question: RankingQuestion,
    /** the items in pool order (random, see seededShuffle) */
    order: readonly RankingItem[],
    private readonly onEvent: (e: RankingEvent) => void,
    private readonly onChange: (done: boolean) => void,
  ) {
    this.state = new RankingState(order.length);
    const text = RANKING.questions[question];
    const body = h('p', {});
    body.innerHTML = text.question; // fixed text from RANKING
    for (const item of order) this.itemEls.set(item.pair, this.itemEl(item, look));
    const slots = h('ol', { class: 'ranking-slots' });
    for (let i = 0; i < order.length; i++) {
      const slot = h('li', { class: 'ranking-slot', 'data-slot': String(i) });
      this.dropTarget(slot, (pair) => this.put(pair, i));
      slot.addEventListener('click', () => this.picked && this.put(this.picked, i));
      this.slotEls.push(slot);
      slots.append(slot);
    }
    this.dropTarget(this.pool, (pair) => this.takeOut(pair));
    this.el = h('section', { class: 'panel ranking', 'data-question': question },
      h('h3', {}, text.title),
      body,
      h('div', { class: 'ranking-columns' },
        h('div', { class: 'ranking-left' }, h('div', { class: 'muted' }, RANKING.pool), this.pool),
        h('div', { class: 'ranking-right' }, h('div', { class: 'muted ranking-end' }, `▲ ${RANKING.most}`), slots, h('div', { class: 'muted ranking-end' }, `▼ ${RANKING.least}`))));
    this.render();
  }

  private itemEl(item: RankingItem, look: TokenLook): HTMLElement {
    // each side: the size's picture in both colours of the question, e.g. [small purple / small green]
    const side = (tier: number) => {
      const s = h('span', { class: 'ranking-side' });
      s.innerHTML = `${tokenSvg({ tier, type: item.colours[0] }, look)}<span class="muted">/</span>${tokenSvg({ tier, type: item.colours[1] }, look)}`;
      return s;
    };
    const el = h('span', { class: 'ranking-item', draggable: 'true', 'data-pair': item.pair }, side(item.tiers[0]), h('span', { class: 'ranking-plus' }, '+'), side(item.tiers[1]));
    el.addEventListener('dragstart', (e) => e.dataTransfer?.setData('text/plain', item.pair));
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.picked = this.picked === item.pair ? null : item.pair;
      this.render();
    });
    return el;
  }

  private dropTarget(el: HTMLElement, drop: (pair: PairKey) => void): void {
    el.addEventListener('dragover', (e) => e.preventDefault());
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      const pair = e.dataTransfer?.getData('text/plain') as PairKey;
      if (this.itemEls.has(pair)) drop(pair);
    });
  }

  private put(pair: PairKey, slot: number): void {
    for (const ev of this.state.place(pair, slot)) this.onEvent(ev);
    this.picked = null;
    this.render();
  }

  private takeOut(pair: PairKey): void {
    const ev = this.state.remove(pair);
    if (ev) this.onEvent(ev);
    this.picked = null;
    this.render();
  }

  private render(): void {
    const placed = new Set(this.state.slots);
    // pool: the unplaced items, in their original (shuffled) order
    this.pool.replaceChildren(...[...this.itemEls].filter(([p]) => !placed.has(p)).map(([, el]) => el));
    this.slotEls.forEach((slot, i) => {
      const pair = this.state.slots[i];
      slot.replaceChildren(h('span', { class: 'ranking-number' }, String(i + 1)), ...(pair ? [this.itemEls.get(pair)!] : []));
      slot.classList.toggle('filled', !!pair);
    });
    for (const [p, el] of this.itemEls) el.classList.toggle('picked', p === this.picked);
    this.onChange(this.state.done());
  }
}
