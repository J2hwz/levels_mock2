import { describe, expect, it } from 'vitest';
import { TUT, type TutorialKey, emptyProgress, setupActions, stepDone, stepText, tutorialSteps } from '../src/experiment/tutorial';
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
    expect(done('react', { linkMs: TUT.linkMs - 1 })).toBe(false);
    expect(done('react', { linkMs: TUT.linkMs })).toBe(true);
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
