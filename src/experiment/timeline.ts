import HtmlButtonResponse from '@jspsych/plugin-html-button-response';
import Instructions from '@jspsych/plugin-instructions';
import SurveyHtmlForm from '@jspsych/plugin-survey-html-form';
import { type JsPsych, initJsPsych } from 'jspsych';
import type { Config } from '../config';
import { Session } from '../log/session';
import { GEN, type TaskKey, taskOrder } from './generalisation';
import { RankingPlugin } from './RankingPlugin';
import { SandboxPlugin } from './SandboxPlugin';
import { CONSENT } from '../ui/consent';
import { DEMOGRAPHICS } from '../ui/demographics';
import { questionOrder } from '../ui/ranking';
import { TUT, type TutorialKey, checkQuiz, quizHtml, tutorialSteps } from './tutorial';
import { download, fileName, saveBackup } from './storage';

export function buildSession(cfg: Config): Session {
  return new Session(cfg, {
    userAgent: navigator.userAgent,
    screen: {
      width: screen.width,
      height: screen.height,
      dpr: window.devicePixelRatio || 1,
      viewport_w: window.innerWidth,
      viewport_h: window.innerHeight,
    },
    startedAt: new Date().toISOString(),
  });
}

/** rough time the tutorial steps and its quiz take, for the estimate on the welcome page */
const TUTORIAL_MINUTES = 4;

export function run(cfg: Config): JsPsych {
  const jsPsych = initJsPsych();
  let session: Session | null = null;
  // one session (empty world + log) per generalisation task, in taskOrder, and per tutorial step
  const tasks: Session[] = [];
  const tutorial: Session[] = [];
  const minutes = Math.round(cfg.exploreMs / 6000) / 10;
  // composition=no: leave out the lines about abilities that don't exist there (looking inside, parts, combining, bars)
  const comp = cfg.composition;

  // consent comes first. Its time is kept until the main session exists (built after the instructions), then logged
  let consentedAt: string | null = null;
  const consent = {
    type: HtmlButtonResponse,
    stimulus: CONSENT.html,
    choices: [CONSENT.button],
    on_load: () => {
      window.scrollTo(0, 0);
      document.getElementById('consent-print')?.addEventListener('click', () => window.print());
    },
    on_finish: () => {
      consentedAt = new Date().toISOString();
    },
  };

  const welcome = {
    type: HtmlButtonResponse,
    stimulus: `<div class="prose"><h1>Welcome</h1>
      <p>In this study you will explore a small world full of made-up living things.
      Nothing in it comes from Earth, so there is nothing you are expected to already know.</p>
      <p>This is a test version. It takes about ${Math.ceil(minutes) + 5 + TUTORIAL_MINUTES + Math.ceil((taskOrder(cfg).length * GEN.durationMs) / 60000)} minutes.</p></div>`,
    choices: ['Begin'],
  };

  // tutorial: an intro page, one practice step per control (each in its own small practice world and log), then a
  // comprehension quiz. Any wrong answer sends the participant through the whole tutorial again, until all are right.
  // The main session doesn't exist yet, so quiz attempts are kept here and logged into it once it is built.
  let attempt = 0;
  let lastPassed = false;
  const quizAttempts: { attempt: number; answers: Record<string, unknown>; correct: boolean[]; passed: boolean }[] = [];
  const tutorialIntro = {
    type: HtmlButtonResponse,
    stimulus: () =>
      `<div class="prose"><h2>Tutorial</h2>${attempt > 1 ? '<p><b>Let\'s go through the tutorial once more.</b></p>' : ''}<p>${TUT.intro}</p></div>`,
    choices: ['Start the tutorial'],
    on_start: () => {
      attempt++;
    },
  };
  const steps = tutorialSteps(cfg);
  const tutorialTrials = steps.map((step: TutorialKey, index: number) => {
    let stepSession: Session | null = null;
    return {
      type: SandboxPlugin,
      config: cfg,
      tutorial: { step, index, count: steps.length },
      getSession: () => stepSession,
      on_start: () => {
        // empty and still, with no mechanisms: nothing reveals how the real world works
        stepSession = buildSession({ ...cfg, herds: 0, lone: 0, free: 0, move: false, flash: false, lock: false, catalysis: false, tutorial: step });
        stepSession.log('tutorial_attempt', { attempt });
      },
      on_finish: () => {
        if (stepSession) tutorial.push(stepSession);
      },
    };
  });

  const quiz = {
    type: SurveyHtmlForm,
    preamble: `<h2>${TUT.quiz.title}</h2><p>${TUT.quiz.intro}</p>`,
    html: quizHtml(),
    button_label: TUT.quiz.button,
    data: { question_id: 'tutorial_quiz' },
    on_finish: (data: { response: Record<string, unknown> }) => {
      const { correct, passed } = checkQuiz(data.response);
      quizAttempts.push({ attempt, answers: data.response, correct, passed });
      lastPassed = passed;
    },
  };
  const quizFeedback = {
    type: HtmlButtonResponse,
    stimulus: () => `<div class="prose"><p>${lastPassed ? TUT.quiz.passed : TUT.quiz.failed}</p></div>`,
    choices: () => [lastPassed ? TUT.quiz.passedButton : TUT.quiz.failedButton],
  };
  const tutorialLoop = {
    timeline: [tutorialIntro, ...tutorialTrials, quiz, quizFeedback],
    loop_function: () => !lastPassed,
  };

  const instructions = {
    type: Instructions,
    show_clickable_nav: true,
    pages: [
      `<div class="prose"><h2>Your notepad</h2>
        <ul>
          <li>Use the <b>notepad</b> (bottom right) to write down anything you notice. You can show or hide it at any time.</li>
          <li>When you answer the questions afterwards, <b>you won't be able to see the world any more, only your notes</b>.
            So write down anything you want to remember.</li>
        </ul></div>`,
      `<div class="prose"><h2>Your first task</h2>
        <p>For about ${minutes} minute${minutes === 1 ? '' : 's'}, just <b>explore</b>. Watch, poke and try things out.
        Try to work out how this world works.</p>
        ${comp
          ? `<p>Some things carry a small bar. If a bar runs out, that thing falls apart. You can help if you like,
        but exploring is what matters most.</p>`
          : ''}
        <p>The <b>Controls</b> box (top right of the world) lists everything you learned in the tutorial, in case you forget.</p>
        <p>Afterwards you will be asked to describe what you found out.</p></div>`,
    ],
    on_finish: () => {
      session = buildSession(cfg);
      session.log('consent', { form: CONSENT.id, agreed_at: consentedAt });
      for (const q of quizAttempts) session.log('tutorial_quiz', q);
    },
  };

  const sandbox = {
    type: SandboxPlugin,
    config: cfg,
    getSession: () => session,
  };

  // generalisation: an intro page, then each task in its own empty world (same seed, so the same laws)
  const genIntro = {
    type: HtmlButtonResponse,
    stimulus: `<div class="prose"><h2>Two short tasks</h2><p>${GEN.intro}</p></div>`,
    choices: ['Start'],
  };
  const taskTrials = taskOrder(cfg).map((key: TaskKey) => {
    let taskSession: Session | null = null;
    return {
      type: SandboxPlugin,
      config: cfg,
      task: key,
      getSession: () => taskSession,
      on_start: () => {
        taskSession = buildSession({ ...cfg, herds: 0, lone: 0, free: 0, task: key });
      },
      on_finish: () => {
        if (taskSession) tasks.push(taskSession);
        if (session) saveBackup(session, tasks, tutorial);
      },
    };
  });

  // ranking questions: after the tasks, because they show which colours interact. Both questions, in a random order
  // from the seed; skipped in the flat world (only one size, nothing to rank)
  const rankingTrials = cfg.hier
    ? questionOrder(cfg.seed, cfg.lock).map((question, i) => ({
        type: RankingPlugin,
        config: cfg,
        question,
        position: i + 1,
        getSession: () => session,
        on_finish: () => {
          if (session) saveBackup(session, tasks, tutorial);
        },
      }))
    : [];

  // demographics: the last questions (src/ui/demographics.ts), answers logged in the main data file
  const demographics = {
    type: SurveyHtmlForm,
    preamble: DEMOGRAPHICS.preamble,
    html: DEMOGRAPHICS.html,
    button_label: DEMOGRAPHICS.button,
    data: { question_id: 'demographics' },
    on_finish: (data: { response: Record<string, unknown> }) => {
      data.response.age = Number(data.response.age);
      if (session) {
        session.log('demographics', data.response);
        saveBackup(session, tasks, tutorial);
      }
    },
  };

  const end = {
    type: HtmlButtonResponse,
    stimulus: () => `<div class="prose"><h1>Thank you!</h1>
      <p>That's the end of this test run. Please download your data file.</p>
      <p class="muted">A backup copy is also kept in this browser's local storage.</p>
      <p><button id="download-data" class="jspsych-btn">Download data</button></p>
      <p class="muted" id="download-name">${session ? fileName(session) : ''}</p></div>`,
    choices: [],
    on_load: () => {
      document.getElementById('download-data')?.addEventListener('click', () => {
        if (!session) return;
        session.log('download', { file: fileName(session) });
        saveBackup(session, tasks, tutorial);
        download(session, tasks, tutorial);
      });
    },
  };

  void jsPsych.run([consent, welcome, tutorialLoop, instructions, sandbox, genIntro, ...taskTrials, ...rankingTrials, demographics, end]);
  return jsPsych;
}
