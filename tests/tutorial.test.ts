import { describe, expect, it } from 'vitest';
import { TUT, type TutorialKey, checkQuiz, emptyProgress, quizHtml, setupActions, stepDone, stepText, tutorialSteps } from '../src/experiment/tutorial';
import { replay } from '../src/replay';
import { VIEW } from '../src/render/view';
import { P } from '../src/sim/world';
import { testSession } from './helpers';

const ALL: TutorialKey[] = ['select', 'drag', 'arrows', 'react', 'add', 'combine', 'detach'];

describe('tutorial steps per condition', () => {
  it('combine and pull apart only where wholes and parts can be used', () => {
    expect(tutorialSteps({ hier: true, composition: true })).toEqual(ALL);
    expect(tutorialSteps({ hier: true, composition: false })).toEqual(['select', 'drag', 'arrows', 'react', 'add']);
    expect(tutorialSteps({ hier: false, composition: true })).toEqual(['select', 'drag', 'arrows', 'react', 'add']);
  });

  it('texts never name levels or mechanisms', () => {
    for (const step of ALL) {
      for (const parts of [true, false]) {
        const t = `${stepText(step, parts).title} ${stepText(step, parts).text}`.toLowerCase();
        for (const word of ['cell', 'organism', 'herd', 'membrane', 'haze', 'level', 'stick', 'spin', 'bind', 'lock', 'catalys']) expect(t).not.toContain(word);
      }
    }
  });
});

describe('tutorial done-checks', () => {
  const done = (step: TutorialKey, change: Partial<ReturnType<typeof emptyProgress>>, parts = true) => stepDone(step, { ...emptyProgress(), ...change }, parts);

  it('nothing is done before the participant acts', () => {
    for (const step of ALL) expect(stepDone(step, emptyProgress(), true)).toBe(false);
  });

  it('select: a part then its whole (with parts), or a selection then clearing it (without)', () => {
    expect(done('select', { selectedAny: true, selectedPart: true })).toBe(false);
    expect(done('select', { selectedAny: true, selectedPart: true, selectedWhole: true })).toBe(true);
    expect(done('select', { selectedAny: true }, false)).toBe(false);
    expect(done('select', { selectedAny: true, cleared: true }, false)).toBe(true);
  });

  it('drag, arrows, react, add, combine, detach', () => {
    expect(done('drag', { dragged: TUT.minDragUnits - 1 })).toBe(false);
    expect(done('drag', { dragged: TUT.minDragUnits })).toBe(true);
    expect(done('arrows', { targetInView: true })).toBe(true);
    expect(done('react', {})).toBe(false);
    expect(done('react', { bumps: 1 })).toBe(true);
    expect(done('add', { spawns: 1 })).toBe(false);
    expect(done('add', { spawns: 1, removes: 1 })).toBe(true);
    expect(done('combine', { founded: true })).toBe(true);
    expect(done('detach', { detachedPart: true })).toBe(true);
  });
});

describe('tutorial set-up', () => {
  it('practice worlds are placed by spawn actions and replay; the hidden thing starts outside the window', () => {
    for (const step of ALL) {
      const session = testSession('?seed=3&hier=1&composition=yes');
      for (const a of setupActions(step, true)) session.act(a);
      for (let t = 0; t < 30; t++) session.tick();
      session.end();
      expect(replay(JSON.parse(JSON.stringify(session.toJSON()))).ok).toBe(true);
    }
    const [hidden] = setupActions('arrows', true);
    expect(hidden.kind === 'spawn' && hidden.x - P.worldW / 2).toBeGreaterThan(VIEW.w / 2);
    // react uses bigger things where they exist, small ones in the flat world
    expect(setupActions('react', true).every((a) => a.kind === 'spawn' && a.tier === 1)).toBe(true);
    expect(setupActions('react', false, false).every((a) => a.kind === 'spawn' && a.tier === 0)).toBe(true);
  });
});

describe('tutorial quiz', () => {
  const Q = TUT.quiz.questions;
  const right = Object.fromEntries(Q.map((q) => [q.id, q.answer]));

  it('five yes/no questions, the same in every condition, naming no levels or mechanisms', () => {
    expect(Q).toHaveLength(5);
    expect(new Set(Q.map((q) => q.id)).size).toBe(5);
    for (const q of Q) {
      expect(['yes', 'no']).toContain(q.answer);
      for (const word of ['cell', 'organism', 'herd', 'membrane', 'haze', 'level', 'stick', 'spin', 'bind', 'lock', 'catalys']) expect(q.text.toLowerCase()).not.toContain(word);
    }
    // every question has a required Yes / No pair in the form
    const html = quizHtml();
    for (const q of Q) expect(html).toContain(`name="${q.id}" type="radio" value="yes" required`);
  });

  it('passes only when all five are right; marks each answer', () => {
    expect(checkQuiz(right)).toEqual({ correct: [true, true, true, true, true], passed: true });
    for (let i = 0; i < Q.length; i++) {
      const wrong = { ...right, [Q[i].id]: Q[i].answer === 'yes' ? 'no' : 'yes' };
      const r = checkQuiz(wrong);
      expect(r.passed).toBe(false);
      expect(r.correct).toEqual(Q.map((_, k) => k !== i));
    }
    const { [Q[0].id]: _, ...missing } = right;
    expect(checkQuiz(missing).passed).toBe(false);
  });

  it('step "react": two tutorial things meeting get a line that never does anything (all mechanisms off)', () => {
    const s = testSession('?seed=3&herds=0&lone=0&free=0&move=0&flash=0&lock=0&catalysis=0');
    s.act({ kind: 'spawn', tier: 1, type: 1, x: 1000, y: 800 });
    s.act({ kind: 'spawn', tier: 1, type: 3, x: 1075, y: 800 });
    const evs = Array.from({ length: 30 }, () => s.tick()).flat();
    expect(evs.filter((e) => e.kind === 'encounter')).toMatchObject([{ rule: 'none', ok: false }]);
    expect(s.state.entities.every((e) => e.spin === 0 && e.flashUntil === 0 && e.bond < 0)).toBe(true);
  });

  // the "Moving things" step and quiz question 4 say this: things dropped on top of each other are pushed apart
  it('in a tutorial world, a thing dropped onto another is pushed off it', () => {
    for (const [ta, tb, q] of [[0, 0, ''], [1, 1, ''], [1, 0, ''], [0, 0, '&hier=0'], [1, 1, '&composition=no']] as const) {
      const s = testSession(`?seed=3&herds=0&lone=0&free=0&move=0&flash=0&lock=0&catalysis=0${q}`);
      const top = () => s.state.entities.filter((e) => e.alive && e.parent < 0).map((e) => e.id);
      const before = new Set(top());
      s.act({ kind: 'spawn', tier: ta, type: 0, x: 1000, y: 800 });
      const a = top().find((id) => !before.has(id))!;
      s.act({ kind: 'spawn', tier: tb, type: 1, x: 1300, y: 800 });
      const b = top().find((id) => !before.has(id) && id !== a)!;
      const E = (id: number) => s.state.entities[id];
      const dist = () => Math.hypot(E(a).x - E(b).x, E(a).y - E(b).y);
      s.act({ kind: 'select', id: b });
      s.act({ kind: 'dragStart', id: b, x: E(b).x, y: E(b).y });
      s.act({ kind: 'dragMove', id: b, x: E(a).x + 6, y: E(a).y + 3 });
      for (let i = 0; i < 5; i++) s.tick();
      expect(dist()).toBeLessThan(15); // held on top of it while dragging
      s.act({ kind: 'dragEnd', id: b });
      for (let i = 0; i < 90; i++) s.tick(); // 3 s
      expect(E(b).parent).toBe(-1); // dropping never builds anything
      expect(dist()).toBeGreaterThan(2 * P.cellR); // pushed apart
    }
  });
});
