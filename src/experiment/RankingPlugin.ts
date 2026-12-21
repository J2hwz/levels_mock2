// jsPsych plugin for one ranking question (after the generalisation tasks; see src/ui/ranking.ts). Everything is
// logged into the main session's log: the pool order shown, every move, and the final ranking.

import { type JsPsych, type JsPsychPlugin, ParameterType, type TrialType } from 'jspsych';
import type { Config } from '../config';
import type { Session } from '../log/session';
import { SKINS, hex } from '../render/skins';
import { PhaseBanner } from '../ui/controls';
import { h } from '../ui/dom';
import { RANKING, RANKING_SALT, RankingPanel, type RankingQuestion, rankingItems, seededShuffle } from '../ui/ranking';

const info = <const>{
  name: 'levels-ranking',
  version: '0.0.1',
  parameters: {
    config: { type: ParameterType.OBJECT, default: undefined },
    /** returns the main Session (its log gets the ranking events) */
    getSession: { type: ParameterType.FUNCTION, default: undefined },
    /** 'flash' or 'lock' (purple + green) or 'catalysis' (light blue + red) */
    question: { type: ParameterType.STRING, default: undefined },
    /** 1 or 2: where this question came in the (random) order */
    position: { type: ParameterType.INT, default: 1 },
  },
  data: {
    question: { type: ParameterType.STRING },
    ranking: { type: ParameterType.STRING, array: true },
  },
};

type Info = typeof info;

export class RankingPlugin implements JsPsychPlugin<Info> {
  static info = info;

  constructor(private readonly jsPsych: JsPsych) {}

  trial(display_element: HTMLElement, trial: TrialType<Info>): void {
    const cfg = trial.config as Config;
    const session = (trial.getSession as () => Session | null)();
    const question = trial.question as RankingQuestion;
    const log = (type: string, payload: unknown) => session?.log(type, payload);

    const skin = SKINS[cfg.skin];
    const look = { colours: [skin.cell.map(hex), skin.species.map(hex), skin.herd.map(hex)], shapes: skin.wobble > 0 ? skin.nucleus : skin.glyph };
    const order = seededShuffle(rankingItems(question), cfg.seed, RANKING_SALT[question]);
    log('ranking_order', { question, position: trial.position, items: order.map((i) => i.pair) });

    const banner = new PhaseBanner(cfg.debug);
    banner.set(`${RANKING.bannerTitle} (${trial.position} of 2)`, RANKING.questions[question].title, false, RANKING.next);
    const panel = new RankingPanel(
      look,
      question,
      order,
      (e) => log('ranking', { question, ...e }),
      // Next only once all six are placed
      (done) => banner.set(`${RANKING.bannerTitle} (${trial.position} of 2)`, RANKING.questions[question].title, done, RANKING.next),
    );
    const shell = h('div', { class: `sandbox skin-${cfg.skin}` }, banner.el, h('div', { class: 'ranking-page' }, panel.el));
    display_element.append(shell);

    const finish = (skipped: boolean) => {
      const ranking = panel.state.ranking();
      log('ranking_final', { question, ranking, complete: panel.state.done(), skipped });
      shell.remove();
      this.jsPsych.finishTrial({ question, ranking });
    };
    banner.button.addEventListener('click', () => finish(false));
    banner.skip.addEventListener('click', () => finish(true)); // debug only
  }
}
