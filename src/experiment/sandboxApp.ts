// Mounts the sandbox (Pixi stage + HTML panels), runs the fixed-tick loop and the phases, and resolves when the
// participant finishes. Three modes:
//   main:      Explore (timed; drag pictures in to add things, Delete removes the selected one) -> Report (3 steps)
//   task:      one generalisation task in an empty world: drop things in from a palette, 1 minute (see generalisation.ts)
//   tutorial:  one practice step in a small practice world; Next unlocks once its action is done (see tutorial.ts)

import type { Config } from '../config';
import { HASH_EVERY_TICKS, type Session } from '../log/session';
import { InputController } from '../render/input';
import { type Layout, computeLayout } from '../render/layout';
import { Renderer } from '../render/renderer';
import { SKINS, TUTORIAL_SKIN, hex } from '../render/skins';
import { VIEW, eventInView, inRect, viewCounts } from '../render/view';
import { ViewMask } from '../render/viewMask';
import { hashWorld } from '../sim/hash';
import { type Action, DYNAMICS, P, type Tier, chanceOf } from '../sim/world';
import { ControlsLegend, InspectPanel, type InspectInfo, PhaseBanner } from '../ui/controls';
import { h } from '../ui/dom';
import { Notepad } from '../ui/notepad';
import { REPORT, ReportPanel } from '../ui/report';
import { PALETTE_SALT, type Token, parseKey, shuffledTokens, tokenKey, tokenName, tokenSvg } from '../ui/tokens';
import { GEN, type TaskKey, isTaskSuccess } from './generalisation';
import { saveBackup as saveMainBackup } from './storage';
import { TUT, type TutorialKey, emptyProgress, setupActions, stepDone, stepText } from './tutorial';

/** A tutorial step to run, and where it sits in the tutorial (for "Tutorial 2 of 7"). */
export interface TutorialRun {
  step: TutorialKey;
  index: number;
  count: number;
}

const TICK_MS = 1000 / P.ticksPerSecond;

const MAX_TICKS_PER_FRAME = 8;
const VIEW_SAMPLE_MS = 250;
const BACKUP_MS = 10_000;

export const PHASES = [
  {
    key: 'explore',
    title: 'Explore',
    text: 'Look around and try things out. Click, drag, and use the arrow keys to look around. Find out how this world works.',
  },
  {
    key: 'report',
    title: 'Report',
    text: REPORT.bannerText,
  },
] as const;

export interface SandboxResult {
  final_hash: string;
  final_tick: number;
  n_events: number;
  backup_saved: boolean;
}

export async function runSandbox(root: HTMLElement, session: Session, cfg: Config, task?: TaskKey, tutorial?: TutorialRun): Promise<SandboxResult> {
  // Explore + Report (the main session), as opposed to a generalisation task or a tutorial step
  const mainMode = !task && !tutorial;
  // wholes and their parts exist and can be used (decides which tutorial texts and set-ups apply)
  const parts = cfg.hier && cfg.composition;
  // the tutorial uses its own colours and shape, never the real ones
  const skin = tutorial ? TUTORIAL_SKIN : SKINS[cfg.skin];
  const state = session.state;
  // task and tutorial sessions are backed up together with the main one by the timeline, not on their own
  const saveBackup = (s: Session) => (mainMode ? saveMainBackup(s) : false);

  // ---- DOM skeleton
  const stage = h('div', { class: 'stage' });
  const side = h('aside', { class: 'side', style: 'display:none' });
  const hud = h('pre', { class: 'hud' });
  const inspect = new InspectPanel();
  const banner = new PhaseBanner(cfg.debug);
  const main = h('div', { class: 'main' }, stage, side);
  const shell = h('div', { class: `sandbox skin-${cfg.skin}` }, banner.el, main);
  const legend = new ControlsLegend(cfg.debug, cfg.reveal, cfg.lock, cfg.composition, (open) => session.log('legend', { open }));
  // participant notes, available in every phase of the main sandbox (starts closed; bottom right of the world)
  const notepad = new Notepad(
    (open) => session.log('notepad_toggle', { open }),
    (text, reason) => session.log('notepad', { text, reason }),
  );
  // the inspect panel (colour, size, speed, parts of the selected thing) is for debugging only
  // the tutorial teaches the controls itself, so it has no Controls box; only the main session has the notepad
  stage.append(...(cfg.debug ? [inspect.el] : []), ...(tutorial ? [] : [legend.el]), ...(mainMode ? [notepad.el] : []));
  if (cfg.debug) stage.append(hud);
  root.append(shell);

  const renderer = await Renderer.create(stage, skin);
  renderer.canvas.classList.add('world-canvas');
  // the viewing window (fixed size, starts at the world centre): the surround is blurred and can't be touched
  const mask = new ViewMask(hex(skin.bg));
  renderer.canvas.after(mask.el);
  let stageSize = '';
  /** the on-screen size of the window, logged at the start and whenever the stage is resized */
  const logViewSetup = () => {
    const c = renderer.camera;
    const key = `${c.viewW}x${c.viewH}`;
    if (key === stageSize) return;
    stageSize = key;
    session.log('view_setup', { w: VIEW.w, h: VIEW.h, zoom: Math.round(c.zoom * 1e4) / 1e4, peek: VIEW.peek, stage_w: c.viewW, stage_h: c.viewH });
  };
  // every logged sim event says whether it happened in the window; counted for the per-second view_stats
  let eventsIn = 0;
  let eventsOut = 0;
  session.annotate = (e) => {
    const inView = eventInView(state, layout, e, renderer.camera.rect());
    if (inView) eventsIn++;
    else eventsOut++;
    return { inView };
  };

  // ---- interaction state
  let selected = -1;
  let hovered = -1;
  let layout: Layout = computeLayout(state);

  // tutorial: what the participant has done in this step (fed from actions, selections and sim events)
  const progress = emptyProgress();
  let partOf = -1; // the whole whose part was selected last
  let dragFrom: [number, number] | null = null;
  const act = (a: Action) => {
    if (tutorial) {
      if (a.kind === 'dragStart' && state.entities[a.id]) dragFrom = [state.entities[a.id].x, state.entities[a.id].y];
      if (a.kind === 'detach' && state.entities[a.id]?.parent >= 0) progress.detachedPart = true;
    }
    const evs = session.act(a);
    if (tutorial) {
      if (a.kind === 'dragEnd' && dragFrom && state.entities[a.id]) {
        const e = state.entities[a.id];
        progress.dragged = Math.max(progress.dragged, Math.hypot(e.x - dragFrom[0], e.y - dragFrom[1]));
        dragFrom = null;
      }
      if (a.kind === 'spawn') progress.spawns++;
      if (a.kind === 'remove') progress.removes++;
      if (evs.some((e) => e.kind === 'founded')) progress.founded = true;
      checkTutorial();
    }
  };
  const select = (id: number | null) => {
    selected = id ?? -1;
    act({ kind: 'select', id });
    if (!tutorial) return;
    const e = id === null ? null : state.entities[id];
    if (e) {
      progress.selectedAny = true;
      if (e.parent >= 0) {
        progress.selectedPart = true;
        partOf = e.parent;
      } else if (progress.selectedPart && e.id === partOf) {
        progress.selectedWhole = true;
      }
    } else if (progress.selectedAny) {
      progress.cleared = true;
    }
    checkTutorial();
  };

  // a brief red ring when C finds nothing it can combine
  let flash = { id: -1, until: 0 };
  const input = new InputController(renderer.canvas, {
    state,
    camera: renderer.camera,
    debug: cfg.debug,
    layout: () => layout,
    selected: () => selected,
    act,
    select,
    refused: (id) => {
      session.log('combine_refused', { id });
      flash = { id, until: performance.now() + 600 };
    },
    setHover: (id) => {
      if (id === hovered) return;
      hovered = id;
      session.log('hover', { id: id >= 0 ? id : null });
    },
    viewKey: (key, down) => session.log('view_key', { key, down }),
  });

  const colourOf = (id: number): { css: string; name: string } | null => {
    const e = state.entities[id];
    if (!e || !e.alive) return null;
    if (e.tier === 0) return { css: hex(skin.cell[e.type]), name: skin.cellNames[e.type] };
    if (e.tier === 1) return { css: hex(skin.species[e.type]), name: skin.speciesNames[e.type] };
    return { css: hex(skin.herd[e.type]), name: skin.herdNames[e.type] };
  };

  // ---- report (phase 2): its worked example is a format-only placeholder, the same in every condition
  // each palette shows the elements in its own random order, drawn from the seed and logged
  const reportOrder = shuffledTokens(cfg.seed, PALETTE_SALT.report, 3);
  if (mainMode) session.log('palette_order', { where: 'report', order: reportOrder.map(tokenKey) });
  const report = new ReportPanel(
    {
      colours: [skin.cell.map(hex), skin.species.map(hex), skin.herd.map(hex)],
      shapes: skin.wobble > 0 ? skin.nucleus : skin.glyph,
    },
    reportOrder,
    (e) => {
      session.log('report', e);
      if (e.op === 'step') showReportStep();
    },
  );

  // ---- palettes of pictures that participants drag onto the world to add that element (the sim's spawn action)
  const look = { colours: [skin.cell.map(hex), skin.species.map(hex), skin.herd.map(hex)], shapes: skin.wobble > 0 ? skin.nucleus : skin.glyph };
  const tokenPick = (t: Token) => {
    const el = h('span', { class: 'token pick', draggable: 'true', title: tutorial ? 'tutorial thing' : tokenName(t), 'data-token': tokenKey(t) });
    el.innerHTML = tokenSvg(t, look);
    el.addEventListener('dragstart', (e) => e.dataTransfer?.setData('text/plain', tokenKey(t)));
    return el;
  };

  // generalisation task: all elements (only cells in the flat condition), at most GEN.maxSpawns drops
  let spawns = 0;
  let success: { tick: number; tiers: [number, number] } | null = null;
  const taskStatus = h('p', { class: 'task-status', id: 'task-status' });
  const taskPalette = h('div', { class: 'palette grid' });
  if (task) {
    const order = shuffledTokens(cfg.seed, PALETTE_SALT[task], cfg.hier ? 3 : 1);
    session.log('palette_order', { where: task, order: order.map(tokenKey) });
    taskPalette.append(...order.map(tokenPick));
  }
  const taskPanel = h('section', { class: 'panel report task' }, h('h3', {}, GEN.palette), taskPalette, taskStatus);

  // Explore: a strip over the world, no limit. composition=no: every element at every size (they arrive whole, parts
  // never shown); composition=yes: cells only, so anything bigger has to be built by hand
  const addStrip = h('div', { class: 'add-strip', id: 'add-strip' });
  const stripTiers = cfg.hier && !cfg.composition ? 3 : 1;
  if (mainMode) {
    const order = shuffledTokens(cfg.seed, PALETTE_SALT.explore, stripTiers);
    session.log('palette_order', { where: 'explore', order: order.map(tokenKey) });
    addStrip.append(h('span', { class: 'muted' }, 'drag in to add'), ...order.map(tokenPick));
    stage.append(addStrip);
  } else if (tutorial?.step === 'add') {
    // a single grey practice picture: enough to learn the move, without previewing what the real strip offers
    addStrip.append(h('span', { class: 'muted' }, 'drag in to add'), tokenPick({ tier: 0, type: 0 }));
    stage.append(addStrip);
  }

  // dropping a picture on the world adds that element where it was dropped
  renderer.canvas.addEventListener('dragover', (e) => e.preventDefault());
  renderer.canvas.addEventListener('drop', (e) => {
    e.preventDefault();
    const t = parseKey(e.dataTransfer?.getData('text/plain') ?? '');
    if (!t) return;
    if (task ? spawns >= GEN.maxSpawns : tutorial ? tutorial.step !== 'add' : phase !== 0) return; // main mode: Explore only
    const r = renderer.canvas.getBoundingClientRect();
    const [x, y] = renderer.camera.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    if (!inRect(renderer.camera.rect(), x, y)) return; // only inside the viewing window
    act({ kind: 'spawn', tier: t.tier as Tier, type: t.type, x, y });
    if (!task) return;
    spawns++;
    if (spawns >= GEN.maxSpawns) {
      taskPalette.classList.add('spent');
      if (!success) taskStatus.textContent = GEN.outOfSpawns;
    }
  });

  // ---- phases
  let phase = -1;
  let phaseStart = performance.now();
  let finish: (r: SandboxResult) => void = () => {};
  const done = new Promise<SandboxResult>((res) => (finish = res));

  const startTask = () => {
    if (!task) return;
    phase = 0;
    phaseStart = performance.now();
    session.log('phase', { from: null, to: `task_${task}`, index: 0 });
    side.style.display = '';
    side.replaceChildren(taskPanel);
    banner.set(`Task ${GEN.order.indexOf(task) + 1} of ${GEN.order.length}`, GEN.tasks[task].prompt, false, 'Continue');
    saveBackup(session);
  };
  // ---- tutorial step: practice things placed by logged spawn actions, the step's text on the right, Next once done
  const tutorialStatus = h('p', { class: 'task-status', id: 'tutorial-status' }, TUT.status);
  const tutorialSkip = h('button', { class: 'link', id: 'tutorial-skip', style: 'display:none' }, TUT.skip);
  let setupIds: number[] = [];
  let tutorialDone = false;
  const startTutorial = () => {
    if (!tutorial) return;
    const text = stepText(tutorial.step, parts);
    phase = 0;
    phaseStart = performance.now();
    session.log('phase', { from: null, to: `tutorial_${tutorial.step}`, index: 0 });
    const before = state.entities.length;
    for (const a of setupActions(tutorial.step, parts, cfg.hier)) session.act(a); // set-up: not the participant's doing
    setupIds = [];
    for (let id = before; id < state.entities.length; id++) if (state.entities[id].parent < 0) setupIds.push(id);
    const body = h('p', {});
    body.innerHTML = text.text; // fixed text from tutorial.ts (may contain <b>)
    side.style.display = '';
    side.replaceChildren(h('section', { class: 'panel report task tutorial' }, h('h3', {}, text.title), body, tutorialStatus, tutorialSkip));
    banner.set(`Tutorial ${tutorial.index + 1} of ${tutorial.count}`, text.title, false, 'Next');
    tutorialSkip.addEventListener('click', () => {
      session.log('tutorial_skip', { step: tutorial.step, tick: state.tick });
      end('skip');
    });
  };
  /** has the step's action been done? Then say so and unlock Next (once) */
  function checkTutorial(): void {
    if (!tutorial || tutorialDone || !stepDone(tutorial.step, progress, parts)) return;
    tutorialDone = true;
    session.log('tutorial_done', { step: tutorial.step, tick: state.tick });
    tutorialStatus.textContent = TUT.done;
    tutorialStatus.classList.add('done');
    tutorialSkip.style.display = 'none';
    banner.set(`Tutorial ${tutorial.index + 1} of ${tutorial.count}`, stepText(tutorial.step, parts).title, true, 'Next');
  }
  const enterPhase = (i: number) => {
    const from = phase >= 0 ? PHASES[phase].key : null;
    phase = i;
    phaseStart = performance.now();
    const p = PHASES[i];
    session.log('phase', { from, to: p.key, index: i });
    side.style.display = i > 0 ? '' : 'none';
    side.replaceChildren(...(i === 1 ? [report.el] : []));
    if (i === 1) {
      enterReportMode();
      session.log('report', { op: 'step', step: report.step });
      showReportStep();
    } else {
      banner.set(`1/2 · ${p.title}`, p.text, false); // Explore ends on its timer
    }
    saveBackup(session);
  };
  /**
   * Report: the world is hidden and stops (no ticks, no camera samples, no input); only the notes stay, shown open
   * where the world was. Participants were told in the instructions that this would happen.
   */
  function enterReportMode(): void {
    input.dispose();
    window.clearInterval(camTimer);
    selected = -1;
    hovered = -1;
    stage.classList.add('report-mode');
    main.classList.add('report-layout'); // questions fill most of the screen; the notes are a column on the right
    notepad.show();
  }
  /** banner for the current report step: Next until the last step, then Finish */
  function showReportStep(): void {
    const last = report.step === REPORT.steps.length - 1;
    banner.set(`2/2 · ${PHASES[1].title} · step ${report.step + 1} of ${REPORT.steps.length}`, PHASES[1].text, true, last ? 'Finish' : 'Next');
    saveBackup(session);
  }
  const nextPhase = () => {
    if (task || tutorial) end('continue');
    else if (phase === 0) enterPhase(1);
    else if (!report.next()) end();
  };
  banner.button.addEventListener('click', nextPhase);
  banner.skip.addEventListener('click', nextPhase);

  // ---- loop
  let acc = 0;
  let fps = 60;
  const t0 = performance.now();
  const frame = () => {
    const dt = Math.min(renderer.app.ticker.deltaMS, 100);
    fps = fps * 0.95 + (1000 / Math.max(1, renderer.app.ticker.deltaMS)) * 0.05;
    if (mainMode && phase === 1) return; // report: the world is hidden and stopped
    input.flush(dt);
    acc += dt;
    let n = 0;
    while (acc >= TICK_MS && n < MAX_TICKS_PER_FRAME) {
      const evs = session.tick();
      if (state.tick % HASH_EVERY_TICKS === 0) {
        // once a second (sim time): what is in the window, and how many events happened in it vs elsewhere
        session.log('view_stats', { ...renderer.camera.state(), counts: viewCounts(state, layout, renderer.camera.rect()), events_in: eventsIn, events_out: eventsOut });
        eventsIn = 0;
        eventsOut = 0;
      }
      const hit = task && !success ? evs.find((e) => isTaskSuccess(task, e)) : undefined;
      if (task && hit && hit.kind === 'encounter') {
        // the target mechanism happened (any sizes): say so, and let them move on
        success = { tick: state.tick, tiers: [hit.tier, hit.tierB] };
        session.log('task_success', { task, tick: state.tick, tiers: success.tiers });
        taskStatus.textContent = GEN.success;
        taskStatus.classList.add('done');
        banner.set(`Task ${GEN.order.indexOf(task) + 1} of ${GEN.order.length}`, GEN.tasks[task].prompt, true, 'Continue');
      }
      acc -= TICK_MS;
      n++;
    }
    if (n === MAX_TICKS_PER_FRAME) acc = 0; // fell behind: drop time rather than spiral
    if (selected >= 0 && !state.entities[selected]?.alive) selected = -1;
    if (hovered >= 0 && !state.entities[hovered]?.alive) hovered = -1;

    // Pixi only re-measures the stage when the browser window resizes; the side panel appearing (tasks, tutorial)
    // shrinks the stage without that, which would leave the canvas too wide and the window off-centre
    if (stage.clientWidth !== renderer.app.screen.width || stage.clientHeight !== renderer.app.screen.height) renderer.app.resize();
    layout = computeLayout(state);
    // tutorial: the hidden thing is in the window (step "arrows"); a white line while the two things are near ("react")
    let links: [number, number][] | undefined;
    if (tutorial?.step === 'arrows' && setupIds.length) {
      const e = state.entities[setupIds[0]];
      progress.targetInView = !!e?.alive && inRect(renderer.camera.rect(), e.x, e.y);
    }
    if (tutorial?.step === 'react' && setupIds.length >= 2) {
      const [a, b] = setupIds;
      const na = layout[a];
      const nb = layout[b];
      // the same "near" as a real encounter: edges within the smaller thing's range margin
      const tier = Math.min(state.entities[a].tier, state.entities[b].tier);
      const near = !!na && !!nb && Math.hypot(na.x - nb.x, na.y - nb.y) - na.r - nb.r <= DYNAMICS.rangeMargin[tier];
      progress.linkMs = near ? progress.linkMs + dt : 0;
      if (near) links = [[a, b]];
    }
    if (tutorial) {
      checkTutorial();
      if (!tutorialDone && performance.now() - phaseStart > TUT.skipAfterMs) tutorialSkip.style.display = '';
    }
    renderer.draw(state, layout, { selected, hovered, debug: cfg.debug, contents: !cfg.composition ? 'never' : cfg.reveal ? 'hover' : 'always', skin, time: (performance.now() - t0) / 1000, flash: performance.now() < flash.until ? flash.id : -1, links });
    mask.update(renderer.camera); // after draw: it has re-read the stage size
    logViewSetup();
    if (cfg.debug) inspect.update(inspectInfo());

    if (tutorial) {
      banner.setTimer(null); // no time limit
    } else if (task) {
      const left = GEN.durationMs - (performance.now() - phaseStart);
      banner.setTimer(left);
      if (left <= 0) end('time');
    } else if (phase === 0) {
      const left = cfg.exploreMs - (performance.now() - phaseStart);
      banner.setTimer(left);
      if (left <= 0) nextPhase();
    } else {
      banner.setTimer(null);
    }
    if (cfg.debug) {
      hud.textContent =
        chanceText +
        `tick ${state.tick}  hash ${hashWorld(state)}  fps ${fps.toFixed(0)}\n` +
        `hier=${cfg.hier ? 1 : 0} composition=${cfg.composition ? 'yes' : 'no'} movement=${cfg.movement} chance=${cfg.chance} cross=${cfg.cross.toFixed(2)} skin=${cfg.skin} seed=${cfg.seed} eps=${cfg.eps}\n` +
        `alive: ${[0, 1, 2].map((t) => state.entities.filter((e) => e.alive && e.tier === t).length).join('/')} (cells/organisms/herds)` +
        `  events=${session.logger.events.length}\n` +
        `view x=${renderer.camera.state().x} y=${renderer.camera.state().y} ${VIEW.w}×${VIEW.h} zoom=${renderer.camera.zoom.toFixed(2)} peek=${VIEW.peek}  events this second in/out ${eventsIn}/${eventsOut}\n` +
        `keys: arrows move · Esc clear · S swap realisation (debug)`;
    }
  };

  // debug: the size-pair chance per encounter (chanceOf) for this world's config, fixed for the session
  const SIZES = ['cell', 'org', 'herd'];
  const matrix = (rule: 'lock' | 'catalysis') => [0, 1, 2].map((a) => [0, 1, 2].map((b) => chanceOf(state.config, rule, a, b)));
  const chanceText = (() => {
    const on = { lock: state.config.dyn?.lock === true, catalysis: state.config.dyn?.catalysis === true };
    const head = (rule: 'lock' | 'catalysis') => `${(rule === 'lock' ? 'lock & key' : 'catalysis') + (on[rule] ? '' : ' (off)')}`.padEnd(18) + SIZES.map((x) => x.padStart(6)).join('');
    const row = (rule: 'lock' | 'catalysis', a: number) => SIZES[a].padEnd(18) + matrix(rule)[a].map((p) => p.toFixed(2).padStart(6)).join('');
    const lines = [`${head('lock')}    ${head('catalysis')}`];
    for (const a of [0, 1, 2]) lines.push(`${row('lock', a)}    ${row('catalysis', a)}`);
    const how = cfg.pairChance ? `pairs=draw total=${cfg.total} cap=${cfg.cap}` : `chance=${cfg.chance}, cross w=${cfg.cross.toFixed(3)}`;
    return `chance per encounter (${how})\n${lines.join('\n')}\n`;
  })();
  if (cfg.debug) {
    console.log(chanceText);
    console.table(Object.fromEntries(['lock', 'catalysis'].flatMap((rule) => [0, 1, 2].map((a) => [`${rule} ${SIZES[a]}`, Object.fromEntries(SIZES.map((x, b) => [x, +matrix(rule as 'lock' | 'catalysis')[a][b].toFixed(3)]))]))));
  }

  const inspectInfo = (): InspectInfo | null => {
    if (selected < 0) return null;
    const e = state.entities[selected];
    const n = layout[selected];
    const c = colourOf(selected);
    if (!e || !n || !c) return null;
    return {
      colour: c.css,
      colourName: c.name,
      size: n.r,
      speed: Math.round(Math.hypot(e.vx, e.vy)),
      parts: cfg.composition ? e.children.length : 0, // composition=no: parts are never visible
      debug: cfg.debug ? `id ${e.id} · tier ${e.tier} · type ${e.type} · r${e.realisation} · health ${e.health.toFixed(2)}` : undefined,
    };
  };

  const camTimer = window.setInterval(() => session.log('view', renderer.camera.state()), VIEW_SAMPLE_MS);
  const backupTimer = window.setInterval(() => saveBackup(session), BACKUP_MS);
  renderer.app.ticker.add(frame);

  let ended = false;
  function end(reason: 'continue' | 'time' | 'skip' = 'continue'): void {
    if (ended) return;
    ended = true;
    renderer.app.ticker.remove(frame);
    window.clearInterval(camTimer);
    window.clearInterval(backupTimer);
    notepad.dispose();
    if (tutorial) {
      session.log('tutorial_end', { step: tutorial.step, done: tutorialDone, reason });
      session.log('phase', { from: `tutorial_${tutorial.step}`, to: 'end', index: 1 });
      session.log('final_state', { tutorial: tutorial.step, done: tutorialDone });
    } else if (task) {
      session.log('task_end', { task, success: success !== null, success_tick: success?.tick ?? null, tiers: success?.tiers ?? null, reason, spawns });
      session.log('phase', { from: `task_${task}`, to: 'end', index: 1 });
      session.log('final_state', { task, success: success !== null, spawns });
    } else {
      notepad.flush('end');
      session.log('phase', { from: PHASES[phase].key, to: 'end', index: PHASES.length });
      session.log('final_state', { report: report.answers(), notes: notepad.text });
    }
    const hash = session.end();
    const saved = saveBackup(session);
    input.dispose();
    renderer.destroy();
    shell.remove();
    finish({ final_hash: hash, final_tick: state.tick, n_events: session.logger.events.length, backup_saved: saved });
  }

  if (cfg.debug) {
    // test hook (debug only): lets automated run-throughs find entities on screen
    (window as unknown as Record<string, unknown>).__sandbox = {
      state,
      layout: () => layout,
      camera: renderer.camera,
      worldToScreen: (x: number, y: number) => {
        const c = renderer.camera;
        const r = renderer.canvas.getBoundingClientRect();
        return [r.left + (x - c.x) * c.zoom + c.viewW / 2, r.top + (y - c.y) * c.zoom + c.viewH / 2];
      },
    };
  }

  logViewSetup();
  session.log('view', renderer.camera.state());
  if (tutorial) startTutorial();
  else if (task) startTask();
  else enterPhase(0);
  return done;
}
