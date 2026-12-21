import { describe, expect, it } from 'vitest';
import { PAIR_ORDER } from '../src/sim/pairs';
import { DYNAMICS } from '../src/sim/world';
import { RANKING, RANKING_SALT, RankingState, questionOrder, rankingItems, seededShuffle } from '../src/ui/ranking';

describe('ranking questions', () => {
  it('six items per question, in PAIR_ORDER, with the right sizes and the question colours', () => {
    const lock = rankingItems('lock');
    expect(lock.map((i) => i.pair)).toEqual([...PAIR_ORDER]);
    expect(lock.map((i) => i.tiers)).toEqual([[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]]);
    expect(lock.every((i) => i.colours.join() === DYNAMICS.lockPairs[0].join())).toBe(true); // purple + green
    expect(rankingItems('catalysis').every((i) => i.colours.join() === DYNAMICS.catalysis[0].join())).toBe(true); // light blue + red
  });

  it('orders are seeded permutations, different between questions and seeds', () => {
    const items = rankingItems('lock');
    const a = seededShuffle(items, 42, RANKING_SALT.lock).map((i) => i.pair);
    expect(seededShuffle(items, 42, RANKING_SALT.lock).map((i) => i.pair)).toEqual(a);
    expect([...a].sort()).toEqual([...PAIR_ORDER].sort());
    const orders = new Set<string>();
    for (let seed = 0; seed < 50; seed++) orders.add(seededShuffle(items, seed, RANKING_SALT.lock).map((i) => i.pair).join());
    expect(orders.size).toBeGreaterThan(40);
    expect(seededShuffle(items, 42, RANKING_SALT.catalysis).map((i) => i.pair)).not.toEqual(a);
    // which question comes first: both orders occur
    const firsts = new Set<string>();
    for (let seed = 0; seed < 50; seed++) {
      const q = questionOrder(seed);
      expect([...q].sort()).toEqual(['catalysis', 'flash']);
      // lock & key on: its question takes the flash question's place, in the same order
      expect(questionOrder(seed, true)).toEqual(q.map((x) => (x === 'flash' ? 'lock' : x)));
      firsts.add(q[0]);
    }
    expect(firsts.size).toBe(2);
  });

  it('slots: place, swap, send back to the pool; done only when all six are placed', () => {
    const s = new RankingState(6);
    expect(s.place('cc', 0)).toEqual([{ op: 'place', pair: 'cc', slot: 0 }]);
    expect(s.place('oo', 1)).toEqual([{ op: 'place', pair: 'oo', slot: 1 }]);
    // moved onto a filled place: the two swap
    expect(s.place('oo', 0)).toEqual([{ op: 'swap', pair: 'oo', slot: 0, with: 'cc', from: 1 }]);
    expect(s.slots.slice(0, 2)).toEqual(['oo', 'cc']);
    // from the pool onto a filled place: the one there goes back to the pool
    expect(s.place('hh', 0)).toEqual([{ op: 'remove', pair: 'oo', slot: 0 }, { op: 'place', pair: 'hh', slot: 0 }]);
    expect(s.slotOf('oo')).toBe(-1);
    expect(s.done()).toBe(false);
    for (const [i, p] of (['oo', 'co', 'ch', 'oh'] as const).entries()) s.place(p, i + 2);
    expect(s.done()).toBe(true);
    expect(s.ranking()).toEqual(['hh', 'cc', 'oo', 'co', 'ch', 'oh']);
    expect(new Set(s.ranking()).size).toBe(6);
    expect(s.remove('cc')).toEqual({ op: 'remove', pair: 'cc', slot: 1 });
    expect(s.done()).toBe(false);
  });

  it('the questions name the effect but never a level', () => {
    for (const q of Object.values(RANKING.questions)) {
      const t = `${q.title} ${q.question}`.toLowerCase();
      for (const word of ['cell', 'organism', 'herd', 'membrane', 'haze', 'level']) expect(t).not.toContain(word);
    }
    expect(RANKING.questions.flash.question).toContain('start flashing');
    expect(rankingItems('flash').every((i) => i.colours.join() === DYNAMICS.flashPairs[0].join())).toBe(true); // purple + green
    expect(RANKING.questions.lock.question).toContain('stick together');
    expect(RANKING.questions.catalysis.question).toContain('start spinning');
  });
});
