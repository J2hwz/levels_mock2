// Interactive tutorial: before exploring, participants practise each control in a small sandbox of their own.
// Each step is its own short sandbox trial (and its own Session and log): an empty world with a few practice things
// placed by ordinary `spawn` actions, the step's text, and a done-check. Next unlocks once the step's action is done.
//
// The practice things are all white / grey hexagons (TUTORIAL_SKIN in src/render/skins.ts), and the step world
// has lock & key and catalysis off, so the tutorial never shows which real colours do what. The "reacting" step only
// shows a white line between two things while they are near (drawn by the app, not a sim mechanism).

import type { Action } from '../sim/world';
import { P } from '../sim/world';
import { VIEW } from '../render/view';

export type TutorialKey = 'select' | 'drag' | 'arrows' | 'react' | 'add' | 'combine' | 'detach';

export interface TutorialText {
  title: string;
  /** what to do; may contain <b> */
  text: string;
}

// =====================================================================================================
// TUNE: the tutorial. Texts never name levels or mechanisms ("small thing", "the bigger thing it is part of",
// "they react"), and say the practice things look different from the real ones.
// =====================================================================================================
export const TUT = {
  /** a "skip this step" link appears after this long, so nobody gets stuck */
  skipAfterMs: 45_000,
  /** step "drag": the drag must move the thing at least this far (world units) */
  minDragUnits: 40,
  /** step "arrows": the hidden thing starts this far beyond the window's right edge, in the blurred margin (world units) */
  hiddenGap: 80,
  intro:
    'First, a short tutorial. You will try out each way of doing things in a small tutorial world. ' +
    'Do what each step asks; <b>Next</b> appears when you have done it. ' +
    'The things in the tutorial <b>look different from the real ones</b>, so nothing here tells you how the real world works.' +
    '</p><p><b>At the end there is a short quiz about what you learned. If any answer is wrong, you will go through the ' +
    'tutorial again, so please pay attention.</b>',
  done: 'Well done! Press Next to continue.',
  skip: 'Skip this step',
  status: 'Try it in the window on the left.',
  // TUNE: the comprehension quiz at the end of the tutorial. All five must be right, or the whole tutorial is done
  // again (no limit). The same five in every condition: they only ask about steps every condition has.
  quiz: {
    title: 'Quick quiz',
    intro: 'Please answer these questions about the tutorial.',
    questions: [
      { id: 'click_then_drag', text: 'To move something, do you have to click on it first, and then drag it?', answer: 'yes' },
      { id: 'arrows_zoom', text: 'Do the arrow keys zoom in and out of the world?', answer: 'no' },
      { id: 'white_line', text: 'When two things bump into each other, does a white line link them?', answer: 'yes' },
      { id: 'drop_stays', text: 'If you drop one thing on top of another and let go, do they stay on top of each other?', answer: 'no' },
      { id: 'same_look', text: 'Do the things in the tutorial look the same as the real ones?', answer: 'no' },
    ] as readonly QuizQuestion[],
    button: 'Submit',
    failed: 'Some of your answers were not correct. Please go through the tutorial again.',
    failedButton: 'Redo the tutorial',
    passed: 'All correct! Now on to the study.',
    passedButton: 'Continue',
  },
};

export interface QuizQuestion {
  id: string;
  text: string;
  answer: 'yes' | 'no';
}

/** Mark a quiz: `answers` maps question id to 'yes' / 'no' (a missing answer counts as wrong). */
export function checkQuiz(answers: Record<string, unknown>, questions: readonly QuizQuestion[] = TUT.quiz.questions): { correct: boolean[]; passed: boolean } {
  const correct = questions.map((q) => answers[q.id] === q.answer);
  return { correct, passed: correct.every(Boolean) };
}

/** The quiz form: one required Yes / No pair per question, styled like the demographics form. */
export function quizHtml(questions: readonly QuizQuestion[] = TUT.quiz.questions): string {
  return `<style>
      .quiz-q { margin-bottom: 28px; }
      .quiz-q p { font-weight: bold; margin-bottom: 8px; }
      .quiz-q label { margin-right: 24px; }
    </style>
    <div style="text-align: left;">
      ${questions.map((q, i) => `
      <div class="quiz-q">
        <p>${i + 1}. ${q.text}</p>
        <label><input name="${q.id}" type="radio" value="yes" required /> Yes</label>
        <label><input name="${q.id}" type="radio" value="no" /> No</label>
      </div>`).join('')}
    </div>`;
}

/** The text of each step; `parts` = wholes and their parts exist and can be used (hier and composition=yes). */
export function stepText(step: TutorialKey, parts: boolean): TutorialText {
  switch (step) {
    case 'select':
      return parts
        ? {
            title: 'Looking and selecting',
            text:
              '<b>Hover</b> over the thing in the window to highlight it and see what is inside. ' +
              '<b>Click</b> one of the small things inside it to select it. Then <b>click again</b> on the same spot to ' +
              'select the bigger thing it is part of. (<b>Esc</b> clears the selection.)',
          }
        : {
            title: 'Looking and selecting',
            text: '<b>Hover</b> over the thing in the window to highlight it, <b>click</b> it to select it, then press <b>Esc</b> to clear the selection.',
          };
    case 'drag':
      return {
        title: 'Moving things',
        text:
          'Select the thing, then <b>drag</b> it somewhere else in the window. ' +
          'Things <b>must</b> be selected before you can drag it. <br>' + 
          'The world has simple <b>physics</b>: things bump into each other. You can drag one thing over another, ' +
          'but when you let go, they are pushed apart.',
      };
    case 'arrows':
      return {
        title: 'Looking around',
        text:
          'You see the world through a <b>window</b>; the rest is blurred and can\'t be touched. ' +
          'Something is hidden in the blur to the right. Use the <b>arrow keys</b> (← ↑ → ↓) to move the window until it is inside.',
      };
    case 'react':
      return {
        title: 'Things can react',
        text:
          'When two things bump into each other, a <b>white line</b> links them for a moment. ' +
          'Sometimes something then happens, and sometimes nothing does. ' +
          '<b>Drag</b> one of the two things right next to the other and watch for the line.',
      };
    case 'add':
      return {
        title: 'Adding and removing',
        text:
          '<b>Drag the picture</b> from the strip at the bottom into the window to add that thing. ' +
          'Then select it and press <b>Delete</b> to remove it.',
      };
    case 'combine':
      return {
        title: 'Combining',
        text:
          'Dropping things next to each other just lets them meet. To <b>combine</b> them, drag one onto the other and ' +
          'press <b>C</b> while you are still dragging.',
      };
    case 'detach':
      return {
        title: 'Pulling apart',
        text: 'Select one of the small things inside the bigger one, then hold <b>Shift</b> and <b>drag</b> it out.',
      };
  }
}

/** The steps a participant does: combining and pulling apart only where wholes and parts exist and can be used. */
export function tutorialSteps(c: { hier: boolean; composition: boolean }): TutorialKey[] {
  const steps: TutorialKey[] = ['select', 'drag', 'arrows', 'react', 'add'];
  if (c.hier && c.composition) steps.push('combine', 'detach');
  return steps;
}

/** What the participant has done so far in a step (filled in by the app). */
export interface TutorialProgress {
  /** selected a small thing inside a bigger one */
  selectedPart: boolean;
  /** after that, selected the bigger thing it is part of */
  selectedWhole: boolean;
  /** selected anything */
  selectedAny: boolean;
  /** cleared a selection (Esc or a click on empty space) after selecting something */
  cleared: boolean;
  /** the longest distance a finished drag moved its thing (world units) */
  dragged: number;
  /** step "arrows": the hidden thing is inside the window */
  targetInView: boolean;
  /** step "react": lines that have run their course */
  bumps: number;
  spawns: number;
  removes: number;
  /** a new whole was made (C) */
  founded: boolean;
  /** a part was pulled out of its whole */
  detachedPart: boolean;
}

export function emptyProgress(): TutorialProgress {
  return { selectedPart: false, selectedWhole: false, selectedAny: false, cleared: false, dragged: 0, targetInView: false, bumps: 0, spawns: 0, removes: 0, founded: false, detachedPart: false };
}

/** Has the step's action been done? */
export function stepDone(step: TutorialKey, p: TutorialProgress, parts: boolean): boolean {
  switch (step) {
    case 'select':
      return parts ? p.selectedPart && p.selectedWhole : p.selectedAny && p.cleared;
    case 'drag':
      return p.dragged >= TUT.minDragUnits;
    case 'arrows':
      return p.targetInView;
    case 'react':
      return p.bumps >= 1;
    case 'add':
      return p.spawns >= 1 && p.removes >= 1;
    case 'combine':
      return p.founded;
    case 'detach':
      return p.detachedPart;
  }
}

/**
 * The practice things placed at the start of a step, as ordinary spawn actions (logged, so the step replays), around
 * the world centre (where the window starts). Every colour number is drawn white / grey in the tutorial skin. `parts`: wholes and
 * their parts can be used; `hier`: bigger things exist at all (not in the flat world).
 */
export function setupActions(step: TutorialKey, parts: boolean, hier = parts): Action[] {
  const cx = P.worldW / 2;
  const cy = P.worldH / 2;
  const spawn = (tier: 0 | 1, type: number, x: number, y: number): Action => ({ kind: 'spawn', tier, type, x, y });
  switch (step) {
    case 'select':
      return [parts ? spawn(1, 0, cx, cy) : spawn(0, 0, cx, cy)];
    case 'drag':
      return [spawn(0, 1, cx - 120, cy)];
    case 'arrows':
      // just past the window's right edge, so it shows faintly in the blur (a bigger thing where they exist)
      return [spawn(hier ? 1 : 0, 2, cx + VIEW.w / 2 + TUT.hiddenGap, cy)];
    case 'react':
      // bigger things where they exist: the line between two touching small things is only a few pixels long
      return hier ? [spawn(1, 1, cx - 180, cy), spawn(1, 3, cx + 180, cy)] : [spawn(0, 1, cx - 160, cy), spawn(0, 3, cx + 160, cy)];
    case 'add':
      return [];
    case 'combine':
      // same colour, so the two can form a whole together
      return [spawn(0, 2, cx - 40, cy), spawn(0, 2, cx + 40, cy)];
    case 'detach':
      return [spawn(1, 1, cx, cy)];
  }
}
