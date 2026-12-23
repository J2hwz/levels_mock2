// Playwright: screenshots of the conditions (composition yes / no, flat; debug=1), plus a full
// scripted run-through whose downloaded log is saved as a replay fixture.
// Usage: npm run screenshots

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const OUT = 'screenshots';
mkdirSync(OUT, { recursive: true });
mkdirSync('tests/fixtures', { recursive: true });

const server = await createServer({ server: { port: 5179, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();
const errors = [];

/** Skip every tutorial step (debug skip button) until the quiz appears. */
async function skipTutorialSteps(page) {
  while (!(await page.locator('#jspsych-survey-html-form').isVisible())) {
    if (await page.locator('#phase-skip').isVisible()) await page.locator('#phase-skip').click();
    await page.waitForTimeout(150);
  }
}

/** The quiz's right answers (TUT.quiz in src/experiment/tutorial.ts; keep in step). */
const QUIZ = { click_then_drag: 'yes', arrows_zoom: 'no', white_line: 'yes', drop_stays: 'no', same_look: 'no' };

/** Answer the tutorial quiz: all right, or with question number `wrong` (1-5) answered wrongly. */
async function answerQuiz(page, { wrong = 0, shot = '' } = {}) {
  await page.waitForSelector('#jspsych-survey-html-form');
  let i = 0;
  for (const [id, answer] of Object.entries(QUIZ)) {
    i++;
    const pick = i === wrong ? (answer === 'yes' ? 'no' : 'yes') : answer;
    await page.locator(`input[name="${id}"][value="${pick}"]`).check();
  }
  if (shot) await page.screenshot({ path: `${OUT}/${shot}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Submit' }).click();
}

/**
 * Open the app and get to Explore. The tutorial steps are skipped with the debug skip button and the quiz answered
 * right, unless `practise` is given: then it does every step for real (see practiseTutorial), fails the quiz once,
 * redoes the tutorial and passes.
 */
async function openSandbox(query, practise = false) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('console', (m) => m.type() === 'error' && errors.push(`${query}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${query}: ${e.message}`));
  await page.goto(`${base}/${query}`);
  if (practise) await page.screenshot({ path: `${OUT}/consent.png`, fullPage: true });
  await page.getByRole('button', { name: 'Proceed' }).click();
  await page.getByRole('button', { name: 'Begin' }).click();
  if (practise) await page.screenshot({ path: `${OUT}/tutorial_0_intro.png` });
  await page.getByRole('button', { name: 'Start the tutorial' }).click();
  if (practise) {
    await practiseTutorial(page);
    // the run-through fails the quiz once on purpose (one wrong answer), redoes the tutorial (skipping its steps), then passes
    await answerQuiz(page, { wrong: 1, shot: 'tutorial_8_quiz' });
    console.log('quiz failed once -> feedback:', await page.locator('#jspsych-html-button-response-stimulus').innerText());
    await page.screenshot({ path: `${OUT}/tutorial_9_quiz_failed.png` });
    await page.getByRole('button', { name: 'Redo the tutorial' }).click();
    await page.getByRole('button', { name: 'Start the tutorial' }).click();
    await skipTutorialSteps(page);
    await answerQuiz(page);
    await page.screenshot({ path: `${OUT}/tutorial_10_quiz_passed.png` });
  } else {
    await page.waitForSelector('.phase-title');
    console.log(`${query}: ${await page.locator('.phase-title').innerText()} (${await page.locator('.phase-text').innerText()})`);
    await skipTutorialSteps(page);
    await answerQuiz(page);
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  for (let i = 0; i < 2; i++) await page.locator('#jspsych-instructions-next').click(); // "Your notepad", "Your first task"
  await page.waitForSelector('canvas.world-canvas');
  return page;
}

/** Do every practice step for real (hier=1, composition=yes: 7 steps) and check each one unlocks Next. */
async function practiseTutorial(page) {
  const things = () => page.evaluate(() => window.__sandbox.state.entities.filter((e) => e.alive).map((e) => ({ id: e.id, tier: e.tier, parent: e.parent })));
  const at = (id) => page.evaluate((id) => { const s = window.__sandbox; const n = s.layout()[id]; return s.worldToScreen(n.x, n.y); }, id);
  const ready = async () => { await page.waitForSelector('canvas.world-canvas'); await page.waitForTimeout(500); };
  const drag = async (x, y, tx, ty, opts = {}) => {
    await page.mouse.move(x, y);
    if (opts.shift) await page.keyboard.down('Shift');
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(x + ((tx - x) * i) / 12, y + ((ty - y) * i) / 12);
    if (opts.c) await page.keyboard.press('c');
    if (opts.hold) return;
    await page.mouse.up();
    if (opts.shift) await page.keyboard.up('Shift');
  };
  const results = [];
  const next = async (name) => {
    await page.waitForTimeout(250);
    const unlocked = await page.locator('#phase-continue').isVisible();
    results.push(`${name}:${unlocked ? 'done' : 'NOT DONE'}`);
    await page.screenshot({ path: `${OUT}/tutorial_${name}.png` });
    await page.locator(unlocked ? '#phase-continue' : '#phase-skip').click();
    await page.waitForTimeout(400);
  };
  let x, y;
  // 1 select: a small thing inside, then click again for the bigger one
  await ready();
  let part = (await things()).find((e) => e.parent >= 0);
  [x, y] = await at(part.id);
  await page.mouse.move(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  await page.waitForTimeout(100);
  await page.mouse.click(x, y);
  await next('1_select');
  // 2 drag
  await ready();
  [x, y] = await at((await things())[0].id);
  await page.mouse.click(x, y);
  await drag(x, y, x + 120, y + 60);
  await next('2_drag');
  // 3 arrow keys: the hidden thing is in the blur to the right
  await ready();
  await page.screenshot({ path: `${OUT}/tutorial_3_arrows_before.png` });
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1300);
  await page.keyboard.up('ArrowRight');
  await next('3_arrows');
  // 4 react: drag one bigger thing right next to the other and hold it there (the white line)
  await ready();
  const [a, b] = (await things()).filter((e) => e.parent < 0);
  [x, y] = await at(a.id);
  const [bx, by] = await at(b.id);
  const touch = await page.evaluate(([a, b]) => { const s = window.__sandbox; const L = s.layout(); return (L[a].r + L[b].r) * s.camera.zoom + 4; }, [a.id, b.id]);
  await page.mouse.click(x, y);
  await drag(x, y, bx - touch, by, { hold: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/tutorial_4_react_line.png` });
  await page.mouse.up();
  await next('4_react');
  // 5 add from the strip, then select it and press Delete
  await ready();
  await page.locator('#add-strip .pick').first().dragTo(page.locator('canvas.world-canvas'), { targetPosition: { x: 520, y: 420 } });
  await page.waitForTimeout(200);
  [x, y] = await at((await things())[0].id);
  await page.mouse.click(x, y);
  await page.keyboard.press('Delete');
  await next('5_add');
  // 6 combine: drag one small thing onto the other and press C while dragging
  await ready();
  const [c1, c2] = await things();
  [x, y] = await at(c1.id);
  const [x2, y2] = await at(c2.id);
  await page.mouse.click(x, y);
  await drag(x, y, x2 - 8, y2, { c: true });
  await next('6_combine');
  // 7 pull apart: select a small thing inside, Shift + drag it out
  await ready();
  part = (await things()).find((e) => e.parent >= 0);
  [x, y] = await at(part.id);
  await page.mouse.move(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  await drag(x, y, x - 100, y - 80, { shift: true });
  await next('7_detach');
  console.log('tutorial steps:', results.join(' '));
}

/** screen position of an entity's display centre */
async function screenPos(page, id) {
  return page.evaluate((id) => {
    const sb = window.__sandbox;
    const n = sb.layout()[id];
    return sb.worldToScreen(n.x, n.y);
  }, id);
}

async function stats(page) {
  return page.evaluate(() => {
    const s = window.__sandbox.state;
    const alive = s.entities.filter((e) => e.alive);
    return [0, 1, 2].map((t) => alive.filter((e) => e.tier === t).length);
  });
}

// ---- 1. conditions: composition yes / no (hierarchy), plus the flat world
for (const [name, q0] of [['hier1_composition_yes', 'hier=1&composition=yes'], ['hier1_composition_no', 'hier=1&composition=no'], ['hier0', 'hier=0']]) {
  const page = await openSandbox(`?${q0}&seed=42&debug=1&short=1`);
  await page.waitForTimeout(3000);
  const [c, o, h] = await stats(page);
  const file = `${OUT}/${name}.png`;
  await page.screenshot({ path: file });
  const strip = await page.locator('#add-strip .token').evaluateAll((els) => els.map((e) => e.dataset.token).join(' '));
  console.log(`${file}: cells=${c} organisms=${o} herds=${h} | add strip: ${strip}`);
  // view centred on the first herd (or the centre in flat), with the pointer hovering it: composition=no shows nothing inside
  const centre = await page.evaluate(() => {
    const sb = window.__sandbox;
    const herd = sb.state.entities.find((e) => e.alive && e.tier === 2);
    const n = herd ? sb.layout()[herd.id] : { x: 1200, y: 800 };
    sb.camera.x = n.x;
    sb.camera.y = n.y;
    return herd ? herd.id : -1;
  });
  await page.waitForTimeout(300);
  if (centre >= 0) {
    const [x, y] = await screenPos(page, centre);
    await page.mouse.move(x, y);
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}_hover.png` });
  await page.close();
}

// abstract skin, one shot per hierarchy condition
for (const hier of [1, 0]) {
  const page = await openSandbox(`?hier=${hier}&skin=abstract&seed=42&debug=1&short=1`);
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/hier${hier}_abstract.png` });
  await page.close();
}

// across sizes (cross=1: only different-size pairs interact): a purple cell dragged onto a green organism binds,
// then lets go after DYNAMICS.bondTicks (12 s)
{
  const page = await openSandbox('?seed=42&debug=1&short=1&reveal=0&cross=1&move=0&lock=1');
  await page.waitForTimeout(500);
  // a free green organism and the free purple cell nearest to it, both in view
  const ids = await page.evaluate(() => {
    const s = window.__sandbox.state;
    const org = s.entities.find((e) => e.alive && e.tier === 1 && e.parent < 0 && e.type === 3);
    const cells = s.entities.filter((e) => e.alive && e.tier === 0 && e.parent < 0 && e.type === 1);
    const cell = cells.reduce((best, c) => (Math.hypot(c.x - org.x, c.y - org.y) < Math.hypot(best.x - org.x, best.y - org.y) ? c : best));
    Object.assign(window.__sandbox.camera, { x: (org.x + cell.x) / 2, y: (org.y + cell.y) / 2 });
    return { org: org.id, cell: cell.id };
  });
  await page.waitForTimeout(200);
  // drop point: just off the organism's edge, on the cell's side (target[0..1]); pulled-away point (target[2..3])
  const target = await page.evaluate(({ org, cell }) => {
    const s = window.__sandbox.state;
    const o = s.entities[org];
    const c = s.entities[cell];
    const r = window.__sandbox.layout()[org].r;
    const d = Math.hypot(c.x - o.x, c.y - o.y) || 1;
    const k = r + 6 + 4;
    return [o.x + ((c.x - o.x) / d) * k, o.y + ((c.y - o.y) / d) * k, o.x + ((c.x - o.x) / d) * (k + 100), o.y + ((c.y - o.y) / d) * (k + 100)];
  }, ids);
  const [x, y] = await screenPos(page, ids.cell);
  await page.mouse.click(x, y);
  await page.waitForTimeout(200);
  /** drag the (selected) cell to world point (wx, wy) */
  const dragCell = async (wx, wy) => {
    const [x, y] = await screenPos(page, ids.cell);
    const [tx, ty] = await page.evaluate(([wx, wy]) => window.__sandbox.worldToScreen(wx, wy), [wx, wy]);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(x + ((tx - x) * i) / 12, y + ((ty - y) * i) / 12);
    await page.mouse.up();
  };
  // the cell-organism chance is below 1: on a failed roll, pull it away and try again (up to 5 times)
  for (let attempt = 0; attempt < 5; attempt++) {
    await dragCell(target[0], target[1]);
    await page.waitForTimeout(700);
    if ((await page.evaluate(({ cell }) => window.__sandbox.state.entities[cell].bond, ids)) >= 0) break;
    await dragCell(target[2], target[3]);
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: `${OUT}/cross_size_bond.png` });
  const bond = await page.evaluate(({ cell }) => window.__sandbox.state.entities[cell].bond, ids);
  await page.waitForTimeout(12500);
  const later = await page.evaluate(({ cell }) => window.__sandbox.state.entities[cell].bond, ids);
  console.log(`cross=1: purple cell #${ids.cell} next to green organism #${ids.org}: bond ${bond} (organism ${ids.org}); 12.5 s later: bond ${later}`);
  await page.close();
}

// bumps, flash and the cells' handles: an empty, still world where every rule succeeds, things dropped in from the strip
{
  const page = await openSandbox('?seed=42&debug=1&short=1&composition=no&herds=0&lone=0&free=0&move=0&pairs=draw&total=600&cap=100');
  const canvas = page.locator('canvas.world-canvas');
  const box = await canvas.boundingBox();
  const drop = async (token, x, y) => page.locator(`#add-strip .pick[data-token="${token}"]`).dragTo(canvas, { targetPosition: { x, y } });
  const [bx, by] = [box.width * 0.3, box.height * 0.5];
  // three pairs of each colour combination that matters: cells, organisms, and a herd with an organism
  await drop('0:1', bx, by); // purple + green cells: green flashes
  await drop('0:3', bx + 22, by);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/mech_flash_line.png` });
  await drop('0:1', bx, by + 70); // same colour: a line, no effect
  await drop('0:1', bx + 22, by + 70);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/mech_same_colour_line.png` });
  await drop('1:1', bx + 110, by + 60); // organisms
  await drop('1:3', bx + 168, by + 60);
  await drop('2:3', bx + 330, by + 60); // purple organism beside a green herd
  await drop('1:1', bx + 330, by + 165);
  await drop('0:0', bx + 90, by - 40); // light blue + red cells: red spins
  await drop('0:2', bx + 112, by - 40);
  const state = () => page.evaluate(() => {
    const s = window.__sandbox.state;
    return s.entities.filter((e) => e.alive && e.parent < 0).map((e) => `${e.tier}:${e.type}${e.spin > 0 ? ' spins' : ''}${e.flashUntil > s.tick ? ' flashes' : ''}`).join(', ');
  });
  // flashes pulse at 2 Hz: a few shots a fraction of a second apart catch both the bright and the dark part
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(i ? 130 : 700);
    await page.screenshot({ path: `${OUT}/mech_flash_${i}.png` });
  }
  console.log('all-100% world:', await state());
  await page.close();
}

// a flash while hovered over (composition=yes, so its parts show): the whole must still flash clearly. The flash is set
// by hand here (screenshots only, this world is never saved)
{
  const page = await openSandbox('?seed=42&debug=1&short=1&composition=yes&free=0&move=0');
  for (const [name, tier] of [['organism', 1], ['herd', 2]]) {
    const id = await page.evaluate((t) => {
      const sb = window.__sandbox;
      const e = sb.state.entities.find((x) => x.alive && x.parent < 0 && x.tier === t && x.type === 3);
      Object.assign(sb.camera, { x: e.x, y: e.y });
      return e.id;
    }, tier);
    await page.waitForTimeout(200);
    const [hx, hy] = await screenPos(page, id);
    await page.mouse.move(hx, hy);
    await page.evaluate((i) => { const s = window.__sandbox.state; s.entities[i].flashUntil = s.tick + 90; }, id);
    for (let i = 0; i < 5; i++) await page.screenshot({ path: `${OUT}/mech_flash_hover_${name}_${i}.png`, clip: { x: hx - 110, y: hy - 110, width: 220, height: 220 } });
  }
  await page.close();
}

// mechanisms (lock & key: purple + green; catalysis: light blue makes red spin; every level, by chance), contents always shown
{
  const page = await openSandbox('?seed=42&debug=1&short=1&reveal=0&cross=0&move=0&lock=1&pairs=draw&total=600&cap=100');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${OUT}/hier1_dynamics.png` });

  /** centre the viewing window on a world point (the zoom is fixed; the camera keeps the window inside the world) */
  const look = (x, y) => page.evaluate(([x, y]) => window.__sandbox.camera.moveBy(x - window.__sandbox.camera.x, y - window.__sandbox.camera.y), [x, y]);
  /** drag entity `id` (already selected) so its centre lands on world point (wx, wy); press C before letting go if asked */
  const dragTo = async (id, wx, wy, pressC = false) => {
    const [x, y] = await screenPos(page, id);
    const [tx, ty] = await page.evaluate(([wx, wy]) => window.__sandbox.worldToScreen(wx, wy), [wx, wy]);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x + ((tx - x) * i) / 10, y + ((ty - y) * i) / 10);
    if (pressC) await page.keyboard.press('c');
    await page.mouse.up();
  };
  /** drag entity `id` (already selected) onto world point (wx, wy) and keep holding it; returns a release function */
  const dragHold = async (id, wx, wy) => {
    const [x, y] = await screenPos(page, id);
    const [tx, ty] = await page.evaluate(([wx, wy]) => window.__sandbox.worldToScreen(wx, wy), [wx, wy]);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x + ((tx - x) * i) / 10, y + ((ty - y) * i) / 10);
    return () => page.mouse.up();
  };
  const ent = (id) => page.evaluate((id) => {
    const e = window.__sandbox.state.entities[id];
    return { x: e.x, y: e.y, parent: e.parent, bond: e.bond, spin: e.spin, alive: e.alive };
  }, id);

  // an organism with a lock & key pair inside, and a herd with a catalyst + target pair (only with mixed recipes)
  const inside = await page.evaluate(() => {
    const s = window.__sandbox.state;
    const org = s.entities.find((e) => e.alive && e.tier === 1 && e.children.some((c) => s.entities[c].bond >= 0));
    const herd = s.entities.find((h) => h.alive && h.tier === 2 && h.children.some((c) => s.entities[c].spin > 0));
    return { org: org && { id: org.id, x: org.x, y: org.y }, herd: herd && { id: herd.id, x: herd.x, y: herd.y, spin: herd.children.map((c) => s.entities[c].spin.toFixed(2)) } };
  });
  if (inside.org) {
    await look(inside.org.x, inside.org.y);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/mech_lock_inside_organism.png` });
  }
  if (inside.herd) {
    await look(inside.herd.x, inside.herd.y);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/mech_catalysis_in_herd.png` });
  }
  console.log('organism with a lock pair inside:', inside.org?.id, '| herd with a spinning target, member spins:', inside.herd?.spin);

  // drag a loose purple cell into range of a loose green one (time running): a line links them while the roll is
  // revealed, then they snap together and the green follows the drag (90% of encounters at cell level)
  const pair = await page.evaluate(() => {
    const s = window.__sandbox.state;
    const free = s.entities.filter((e) => e.alive && e.tier === 0 && e.parent < 0 && e.bond < 0);
    let best = null;
    for (const a of free.filter((e) => e.type === 1))
      for (const b of free.filter((e) => e.type === 3)) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (!best || d < best.d) best = { a: a.id, b: b.id, d };
      }
    return best;
  });
  let A = await ent(pair.a);
  let B = await ent(pair.b);
  await look((A.x + B.x) / 2, (A.y + B.y) / 2);
  await page.waitForTimeout(200);
  const [ax, ay] = await screenPos(page, pair.a);
  await page.mouse.click(ax, ay);
  B = await ent(pair.b);
  let release = await dragHold(pair.a, B.x - 16, B.y);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/mech_lock_roll.png` });
  await page.waitForTimeout(700);
  A = await ent(pair.a);
  await page.screenshot({ path: `${OUT}/mech_lock_bound_pair.png` });
  console.log(`dragged purple #${pair.a} into range of green #${pair.b} (still held): bond ${A.bond}`);
  await release();

  // drag a lone light blue organism into range of a lone red one (time running): a line, then the red one spins (90%)
  const orgs = await page.evaluate(() => {
    const s = window.__sandbox.state;
    const lone = s.entities.filter((e) => e.alive && e.tier === 1 && e.parent < 0);
    // a catalyst with no loose cell over its centre, so one click there selects the organism itself
    const clear = (o) => !s.entities.some((c) => c.alive && c.tier === 0 && c.parent < 0 && Math.hypot(c.x - o.x, c.y - o.y) < 15);
    // the closest such pair, so both fit on screen
    let best = null;
    for (const cat of lone.filter((e) => e.type === 0 && clear(e)))
      for (const tgt of lone.filter((e) => e.type === 2)) {
        const d = Math.hypot(cat.x - tgt.x, cat.y - tgt.y);
        if (!best || d < best.d) best = { cat: cat.id, tgt: tgt.id, d };
      }
    return best;
  });
  if (orgs) {
    const T = await ent(orgs.tgt);
    const Cg = await ent(orgs.cat);
    // only the viewing window can be touched and it is smaller than the gap between them: centre the window on the
    // catalyst and select it, then carry it towards the target in short hops, re-centring the window each time
    await look(Cg.x, Cg.y);
    await page.waitForTimeout(200);
    const [cx, cy] = await screenPos(page, orgs.cat);
    // select the catalyst organism: its centre has no cell on it, so one click selects the organism itself
    await page.mouse.click(cx, cy);
    for (let hop = 0; hop < 10; hop++) {
      const C = await ent(orgs.cat);
      const Tn = await ent(orgs.tgt);
      const d = Math.hypot(Tn.x - C.x, Tn.y - C.y);
      if (d < 250) break;
      await look(C.x, C.y);
      await page.waitForTimeout(100);
      await dragTo(orgs.cat, C.x + ((Tn.x - C.x) * 200) / d, C.y + ((Tn.y - C.y) * 200) / d);
    }
    {
      const C = await ent(orgs.cat);
      const Tn = await ent(orgs.tgt);
      await look((C.x + Tn.x) / 2, (C.y + Tn.y) / 2);
      await page.waitForTimeout(150);
    }
    const rT = await page.evaluate(({ c, t }) => {
      const s = window.__sandbox.state;
      const r = (e) => 6 + 2.4 * e.children.length + 9;
      return r(s.entities[c]) + r(s.entities[t]) + 4;
    }, { c: orgs.cat, t: orgs.tgt });
    const T2 = await ent(orgs.tgt);
    release = await dragHold(orgs.cat, T2.x - rT, T2.y);
    // the target keeps wandering while time runs: finish the drag where it is now
    const T3 = await ent(orgs.tgt);
    const [fx, fy] = await page.evaluate(([wx, wy]) => window.__sandbox.worldToScreen(wx, wy), [T3.x - rT, T3.y]);
    await page.mouse.move(fx, fy);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/mech_catalysis_roll.png` });
    // on the way they may have met something else: then it takes up to the 4 s cooldown
    await page.waitForFunction((t) => window.__sandbox.state.entities[t].spin > 0, orgs.tgt, { timeout: 6000 }).catch(() => {});
    const during = (await ent(orgs.tgt)).spin;
    const dbg = await page.evaluate(({ c, t }) => {
      const s = window.__sandbox.state;
      const C = s.entities[c];
      const T = s.entities[t];
      return { sel: document.querySelector('.inspect')?.textContent?.slice(0, 40), cat: [C.x | 0, C.y | 0, C.parent], tgt: [T.x | 0, T.y | 0, T.parent], d: Math.hypot(C.x - T.x, C.y - T.y) | 0 };
    }, { c: orgs.cat, t: orgs.tgt });
    console.log('catalysis demo debug', JSON.stringify(dbg), 'aimed gap', rT);
    await page.screenshot({ path: `${OUT}/mech_catalysis_touch.png` });
    await release();
    console.log(`light blue #${orgs.cat} dragged into range of red #${orgs.tgt} (still held): red spin ${during.toFixed(2)} rad/s`);
  } else {
    console.log('no lone light blue + red organisms in this seed: catalysis touch demo skipped');
  }

  // drop a loose cell onto the middle of a herd: collision between levels pushes it back out
  const hc = await page.evaluate(() => {
    const s = window.__sandbox.state;
    const herd = s.entities.find((e) => e.alive && e.tier === 2);
    const cell = s.entities.filter((e) => e.alive && e.tier === 0 && e.parent < 0 && e.bond < 0)
      .sort((a, b) => Math.hypot(a.x - herd.x, a.y - herd.y) - Math.hypot(b.x - herd.x, b.y - herd.y))[0];
    return { herd: herd.id, cell: cell.id };
  });
  const H = await page.evaluate((id) => {
    const e = window.__sandbox.state.entities[id];
    return { x: e.x, y: e.y, r: window.__sandbox.layout()[id].r };
  }, hc.herd);
  const C0 = await ent(hc.cell);
  await look((H.x + C0.x) / 2, (H.y + C0.y) / 2);
  await page.waitForTimeout(200);
  const [hx, hy] = await screenPos(page, hc.cell);
  await page.mouse.click(hx, hy);
  await dragTo(hc.cell, H.x + H.r * 0.5, H.y);
  await page.waitForTimeout(1500);
  const C1 = await ent(hc.cell);
  const Hn = await page.evaluate((id) => {
    const e = window.__sandbox.state.entities[id];
    return { x: e.x, y: e.y, r: window.__sandbox.layout()[id].r };
  }, hc.herd);
  console.log(`cell #${hc.cell} dropped inside herd #${hc.herd}: now ${(Math.hypot(C1.x - Hn.x, C1.y - Hn.y) - Hn.r).toFixed(1)} units outside its edge`);
  await look(C1.x, C1.y);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/mech_collision_herd_edge.png` });
  await page.close();
}

// ---- 2. full run-through (hier=1, proxy) through every phase, then download the log
{
  const page = await openSandbox('?hier=1&seed=7&debug=1&short=1&cross=0&move=0', true);
  await page.waitForTimeout(1000);
  // centre the window on a herd
  const ids = await page.evaluate(() => {
    const sb = window.__sandbox;
    const s = sb.state;
    const herd = s.entities.find((e) => e.alive && e.tier === 2);
    const org = s.entities[herd.children[0]];
    // centre on the organism (not the herd), so the controls legend never covers it
    sb.camera.x = org.x;
    sb.camera.y = org.y;
    return { herd: herd.id, org: org.id, cell: org.children[0], cell2: org.children[1] };
  });
  await page.waitForTimeout(200);
  await page.keyboard.press('Digit1'); // harmless key
  // pause so positions are stable for clicking
  await page.waitForTimeout(200);

  // the inspect panel redraws on the next frame: wait for it before reading
  const sel = async () => (await page.waitForTimeout(100), page.evaluate(() => document.querySelector('.inspect')?.textContent ?? ''));
  let [x, y] = await screenPos(page, ids.cell);
  await page.mouse.click(x, y);
  const s1 = await sel();
  await page.mouse.click(x, y); // climb to organism
  const s2 = await sel();
  await page.mouse.click(x, y); // climb to herd
  const s3 = await sel();
  console.log('click-climb inspect:', [s1, s2, s3].map((t) => t.replace(/\s+/g, ' ').slice(0, 60)));

  // select the organism again and drag it
  await page.keyboard.press('Escape');
  await page.mouse.click(x, y);
  await page.mouse.click(x, y);
  [x, y] = await screenPos(page, ids.org);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x + i * 8, y + i * 4);
  await page.mouse.up();
  await page.waitForTimeout(800);

  // shift-drag a cell out of its organism
  // at the fixed zoom a cell is only ~12 px across and drifts inside its organism: read its position right before
  // each press, and retry the click until the cell itself is selected
  await page.keyboard.press('Escape');
  for (let i = 0; i < 5; i++) {
    [x, y] = await screenPos(page, ids.cell2);
    await page.mouse.click(x, y);
    if ((await sel()).includes(`id ${ids.cell2} `)) break;
    await page.keyboard.press('Escape');
  }
  [x, y] = await screenPos(page, ids.cell2);
  await page.keyboard.down('Shift');
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x - i * 12, y - i * 10);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const detached = await page.evaluate((id) => window.__sandbox.state.entities[id].parent, ids.cell2);
  console.log('shift-drag detached cell parent =', detached);

  // drag it back onto its old organism: dropping alone does not re-join; pressing C while dragging does
  const dragOnto = async (id, ontoId, pressC) => {
    const [fx, fy] = await screenPos(page, id);
    const [ox, oy] = await screenPos(page, ontoId);
    // land just off the target's centre (and never a zero-length drag)
    const [tx, ty] = [ox + 14, oy + 6];
    await page.mouse.move(fx, fy);
    await page.mouse.down();
    // go out and come back in, so the drag always registers even if it starts at the target
    await page.mouse.move(fx + 60, fy - 40, { steps: 4 });
    await page.mouse.move(tx, ty, { steps: 8 });
    if (pressC) await page.keyboard.press('c');
    await page.mouse.up();
  };
  const parentOf = (id) => page.evaluate((id) => window.__sandbox.state.entities[id].parent, id);
  // centre on the organism so nothing (e.g. the controls legend) covers the drop point
  await page.evaluate((id) => { const sb = window.__sandbox; const n = sb.layout()[id]; sb.camera.x = n.x; sb.camera.y = n.y; }, ids.org);
  await page.waitForTimeout(150);
  await dragOnto(ids.cell2, ids.org, false);
  const droppedOnly = await parentOf(ids.cell2);
  // the world keeps running: a cell dropped inside the organism is pushed back out (collision between levels), so let it
  // settle before picking it up again
  await page.waitForTimeout(1000);
  await dragOnto(ids.cell2, ids.org, true);
  const rejoined = await parentOf(ids.cell2);
  console.log(`re-join: drop alone -> parent ${droppedOnly}; with C -> parent ${rejoined} (organism ${ids.org})`);

  // drop one loose cell onto another: nothing is built; then C while dragging combines them into a new organism
  const pair = await page.evaluate(() => {
    const sb = window.__sandbox;
    const s = sb.state;
    const fits = (a, b) => s.grammar.species.some((rs) => [a, b].every((t) => rs.some((rc) => rc.includes(t))));
    const free = s.entities.filter((e) => e.alive && e.tier === 0 && e.parent < 0);
    const others = s.entities.filter((e) => e.alive && e.tier > 0);
    let best = null;
    for (const a of free) {
      for (const b of free) {
        if (a.id >= b.id || !fits(a.type, b.type)) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        // away from wholes and the world's edge, so the camera can centre on it and the controls legend covers nothing
        if (mx < 700 || mx > 1700 || my < 500 || my > 1100) continue;
        if (others.some((o) => Math.hypot(o.x - mx, o.y - my) < 160)) continue;
        if (!best || d < best.d) best = { a: a.id, b: b.id, d, mx, my };
      }
    }
    sb.camera.x = best.mx;
    sb.camera.y = best.my;
    return best;
  });
  await page.waitForTimeout(200);
  [x, y] = await screenPos(page, pair.b);
  await page.mouse.click(x, y);
  await dragOnto(pair.b, pair.a, false);
  console.log('drop one loose cell onto another without C -> parents', await parentOf(pair.a), await parentOf(pair.b));
  await dragOnto(pair.b, pair.a, true);
  const founded = await page.evaluate(({ a, b }) => {
    const s = window.__sandbox.state;
    const p = s.entities[a].parent;
    return p >= 0 && s.entities[b].parent === p ? { id: p, tier: s.entities[p].tier, children: s.entities[p].children } : null;
  }, pair);
  console.log('drop combined two loose cells into', founded);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/runthrough_1b_combine.png` });

  // add a cell from the strip (composition=yes: cells only), then select it and press Delete
  const canvasEl = page.locator('canvas.world-canvas');
  const nBefore = await page.evaluate(() => window.__sandbox.state.entities.length);
  await page.locator('#add-strip .token').first().dragTo(canvasEl, { targetPosition: { x: 520, y: 600 } });
  await page.waitForTimeout(300);
  const added = await page.evaluate((n) => {
    const s = window.__sandbox.state;
    return s.entities.slice(n).map((e) => ({ id: e.id, tier: e.tier, type: e.type, alive: e.alive }));
  }, nBefore);
  await page.screenshot({ path: `${OUT}/runthrough_1d_add.png` });
  let deleted = null;
  if (added.length) {
    const [ax, ay] = await screenPos(page, added[0].id);
    await page.mouse.click(ax, ay);
    await page.waitForTimeout(100);
    await page.keyboard.press('Delete');
    await page.waitForTimeout(100);
    deleted = await page.evaluate((id) => !window.__sandbox.state.entities[id].alive, added[0].id);
  }
  console.log('add from strip ->', JSON.stringify(added), '| deleted with Delete key:', deleted);

  // viewing window: the wheel doesn't zoom, a click in the blurred surround selects nothing, the arrow keys scroll
  const camBefore = await page.evaluate(() => ({ ...window.__sandbox.camera.state(), zoom: window.__sandbox.camera.zoom }));
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, 300);
  await page.mouse.click(40, 860); // bottom left: outside the window
  await page.waitForTimeout(150);
  const afterWheel = await page.evaluate(() => ({ zoom: window.__sandbox.camera.zoom }));
  const selOutside = await page.locator('.inspect', { hasText: 'id ' }).count();
  await page.screenshot({ path: `${OUT}/runthrough_1a_window.png` });
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('ArrowUp');
  const camAfter = await page.evaluate(() => window.__sandbox.camera.state());
  console.log('window: zoom before / after wheel', camBefore.zoom, afterWheel.zoom, '| selected after clicking outside:', selOutside,
    '| window before / after arrows', JSON.stringify(camBefore), JSON.stringify(camAfter));
  // I does nothing any more (no isolation)
  const aliveBeforeI = await page.evaluate(() => window.__sandbox.state.entities.filter((e) => e.alive).length);
  await page.keyboard.press('i');
  await page.waitForTimeout(300);
  console.log('time buttons present:', await page.locator('[data-speed]').count(), '| Controls rows mentioning freeze:', await page.locator('#controls-legend', { hasText: 'freeze' }).count());
  await page.screenshot({ path: `${OUT}/runthrough_1_explore.png` });

  // notepad: open it, type (the letter c must not combine), pause so it is logged, hide it
  await page.locator('#notepad-open').click();
  await page.locator('#notepad-text').pressSequentially('pink blobs circle each other; cells inside a blob stick together');
  const aliveAfterTyping = await page.evaluate(() => window.__sandbox.state.entities.filter((e) => e.alive).length);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/runthrough_1c_notepad.png` });
  await page.locator('#notepad-hide').click();
  console.log('notepad typed; things alive before pressing I / after typing:', aliveBeforeI, aliveAfterTyping);

  // phase 2: report. The world is hidden and stopped; the notepad is shown open. Step 1: open description only
  await page.locator('#phase-skip').click();
  await page.waitForTimeout(400);
  const reportStart = await page.evaluate(() => ({
    tick: window.__sandbox.state.tick,
    canvasVisible: document.querySelector('canvas.world-canvas').offsetParent !== null,
    notepadOpen: document.querySelector('#notepad').classList.contains('open'),
  }));
  await page.locator('#report-describe').fill('There are coloured blobs made of little dots, and big hazes made of blobs. Purple and green stick together.');
  await page.locator('#report-describe').blur();
  await page.screenshot({ path: `${OUT}/runthrough_2_report_describe.png` });
  await page.locator('#phase-continue').click(); // Next

  // step 2: fill-in-the-blank rules, by dragging picture tokens (and one by click-to-place)
  const tok = (tier, type) => page.locator(`.palette .pick[data-token="${tier}:${type}"]`);
  await page.locator('#report-add-interaction').click();
  await tok(0, 1).dragTo(page.locator('[data-rule="q1"] [data-blank="a"]'));
  await tok(0, 3).dragTo(page.locator('[data-rule="q1"] [data-blank="b"]'));
  await page.locator('[data-rule="q1"] [data-field="outcome"]').fill('they stick together');
  await page.locator('[data-rule="q1"] [data-field="outcome"]').blur();
  await page.locator('#report-add-makeup').click();
  await page.locator('[data-rule="q2"] [data-field="n"]').fill('4');
  await page.locator('[data-rule="q2"] [data-field="n"]').blur();
  await tok(1, 0).click(); // click-to-place
  await page.locator('[data-rule="q2"] [data-blank="member"]').click();
  await tok(2, 0).dragTo(page.locator('[data-rule="q2"] [data-blank="whole"]'));
  await page.locator('#report-add-other').click();
  await page.locator('[data-rule="q3"] [data-field="text"]').fill('light blue things make red things spin');
  await page.locator('[data-rule="q3"] [data-field="text"]').blur();
  // the notes are already open in the world's place: add a line, then hide and reopen them
  await page.locator('#notepad-text').press('End');
  await page.locator('#notepad-text').pressSequentially('\nthe hazes drift in circles');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/runthrough_3_report_rules.png` });
  await page.locator('#notepad-hide').click();
  await page.locator('#notepad-open').click();
  await page.locator('#phase-continue').click(); // Next

  // step 3: open organisation question, then Finish
  await page.locator('#report-organise').fill('By size: dots, blobs and hazes; then by colour within each size.');
  await page.locator('#report-organise').blur();
  await page.screenshot({ path: `${OUT}/runthrough_4_report_organise.png` });
  const reportEndTick = await page.evaluate(() => window.__sandbox.state.tick);
  console.log('report: world canvas visible =', reportStart.canvasVisible, '| notepad open =', reportStart.notepadOpen, '| tick at start / before Finish =', reportStart.tick, reportEndTick);
  await page.locator('#phase-continue').click(); // Finish

  // generalisation: intro page, then two 1-minute tasks in an empty world. Drop the target pair from the palette
  // next to each other; a roll can fail (the drawn chance can be low), so drop a fresh pair elsewhere and try again
  // (up to 12 pairs, on a 4 x 3 grid).
  await page.getByRole('button', { name: 'Start' }).click();
  const canvas = page.locator('canvas.world-canvas');
  const doTask = async (name, a, b, gapPx, shot) => {
    await canvas.waitFor();
    await page.waitForTimeout(300);
    const box = await canvas.boundingBox();
    let ok = false;
    for (let i = 0; i < 12 && !ok; i++) {
      // clear of the controls legend (top right) and the inspect panel (bottom left)
      const cx = 340 + (i % 4) * 110;
      const cy = box.height * 0.6 - Math.floor(i / 4) * 90;
      await page.locator(`.palette .pick[data-token="${a}"]`).dragTo(canvas, { targetPosition: { x: cx, y: cy } });
      await page.locator(`.palette .pick[data-token="${b}"]`).dragTo(canvas, { targetPosition: { x: cx + gapPx, y: cy } });
      await page.waitForTimeout(1200);
      ok = (await page.locator('#task-status.done').count()) > 0;
    }
    await page.screenshot({ path: `${OUT}/${shot}` });
    console.log(`task ${name}: success shown = ${ok}`);
    if (ok) await page.locator('#phase-continue').click();
    else await page.locator('#phase-skip').click();
  };
  await doTask('flash', '0:1', '0:3', 16, 'runthrough_5_task_flash.png'); // purple + green cells (zoom 0.85: ~12 world units apart)
  await doTask('catalysis', '1:0', '1:2', 53, 'runthrough_6_task_catalysis.png'); // light blue + red organisms

  // ranking questions (after the tasks): drag every pair from the pool into a place; Next must stay locked until all six
  // are placed. The first question is answered by dragging, the second by clicking a pair, then a place.
  for (let q = 0; q < 2; q++) {
    await page.waitForSelector('.ranking');
    const question = await page.locator('.ranking').getAttribute('data-question');
    const poolOrder = await page.locator('#ranking-pool .ranking-item').evaluateAll((els) => els.map((e) => e.dataset.pair));
    await page.screenshot({ path: `${OUT}/runthrough_7_ranking_${question}_empty.png` });
    let lockedUntilLast = true;
    for (let i = 0; i < 6; i++) {
      if (await page.locator('#phase-continue').isVisible()) lockedUntilLast = false;
      const item = page.locator('#ranking-pool .ranking-item').first();
      const slot = page.locator(`.ranking-slot[data-slot="${i}"]`);
      if (q === 0) await item.dragTo(slot);
      else {
        await item.click();
        await slot.click();
      }
    }
    // move the last place to the top (a swap through the slots)
    await page.locator('.ranking-slot[data-slot="5"] .ranking-item').dragTo(page.locator('.ranking-slot[data-slot="0"]'));
    const unlocked = await page.locator('#phase-continue').isVisible();
    const ranked = await page.locator('.ranking-slot .ranking-item').evaluateAll((els) => els.map((e) => e.dataset.pair));
    console.log(`ranking ${question}: pool order ${poolOrder.join(' ')} | ranked ${ranked.join(' ')} | Next locked until all placed: ${lockedUntilLast}, unlocked after: ${unlocked}`);
    await page.screenshot({ path: `${OUT}/runthrough_7_ranking_${question}_done.png` });
    await page.locator('#phase-continue').click();
  }

  // demographics: Finish must not advance while required fields are empty; then fill everything and finish
  await page.waitForSelector('#jspsych-survey-html-form');
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.waitForTimeout(300);
  console.log('demographics: empty form blocked:', await page.locator('#jspsych-survey-html-form').isVisible());
  await page.locator('input[name="age"]').fill('30');
  await page.locator('input[name="gender"][value="Female"]').check();
  await page.locator('input[name="games"][value="4"]').check();
  await page.locator('input[name="ease"][value="5"]').check();
  await page.locator('textarea[name="strategy"]').fill('I watched which colours stuck together.');
  await page.locator('input[name="concentration"][value="Yes"]').check();
  await page.screenshot({ path: `${OUT}/runthrough_8_demographics.png`, fullPage: true });
  await page.getByRole('button', { name: 'Finish' }).click();

  // end screen: download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#download-data').click()]);
  const path = 'tests/fixtures/browser-session.json';
  await dl.saveAs(path);
  console.log('downloaded', dl.suggestedFilename(), '->', path);
  {
    const { readFileSync } = await import('node:fs');
    const log = JSON.parse(readFileSync(path, 'utf8'));
    const notes = log.events.filter((e) => e.type === 'notepad' || e.type === 'notepad_toggle').map((e) => `${e.type}:${e.payload.reason ?? e.payload.open}`);
    console.log('demographics logged:', JSON.stringify(log.events.find((e) => e.type === 'demographics')?.payload));
    const final = log.events.find((e) => e.type === 'final_state');
    console.log('notepad events:', notes.join(' '), '| final notes:', JSON.stringify(final.payload.notes));
    console.log('final report:', JSON.stringify(final.payload.report));
    const reportAt = log.events.findIndex((e) => e.type === 'phase' && e.payload.to === 'report');
    const worldAfter = log.events.slice(reportAt).filter((e) => ['view', 'view_stats', 'hash', 'hover'].includes(e.type)).length;
    console.log('view/view_stats/hash/hover events after the report started:', worldAfter);
    const count = (t) => log.events.filter((e) => e.type === t).length;
    const tagged = log.events.filter((e) => typeof e.payload?.inView === 'boolean');
    console.log('window log: view', count('view'), '| view_setup', count('view_setup'), '| view_key', count('view_key'), '| view_stats', count('view_stats'),
      '| camera (should be 0)', count('camera'), '| sim events tagged inView', tagged.length, `(${tagged.filter((e) => e.payload.inView).length} in view)`);
    console.log('first view_setup:', JSON.stringify(log.events.find((e) => e.type === 'view_setup')?.payload), '| a view_stats:', JSON.stringify(log.events.find((e) => e.type === 'view_stats')?.payload));
    const finals = log.events.filter((e) => e.type === 'ranking_final').map((e) => `${e.payload.question}: ${e.payload.ranking.join(' ')} (complete ${e.payload.complete})`);
    console.log('ranking_final:', finals.join(' | '), '| ranking moves logged:', log.events.filter((e) => e.type === 'ranking').length);
    for (const t of log.tutorial ?? []) {
      const end = t.events.find((e) => e.type === 'tutorial_end');
      const att = t.events.find((e) => e.type === 'tutorial_attempt')?.payload.attempt;
      console.log(`tutorial ${t.header.config.tutorial} (attempt ${att}):`, JSON.stringify(end?.payload));
    }
    console.log('tutorial_quiz:', log.events.filter((e) => e.type === 'tutorial_quiz').map((e) => `attempt ${e.payload.attempt} passed ${e.payload.passed} [${e.payload.correct.map((c) => (c ? 1 : 0)).join('')}]`).join(' | '));
    for (const g of log.generalisation ?? []) {
      const end = g.events.find((e) => e.type === 'task_end');
      console.log(`generalisation ${g.header.config.task}:`, JSON.stringify(end?.payload), 'spawns logged:', g.events.filter((e) => e.type === 'action' && e.payload.kind === 'spawn').length);
    }
  }
  const backup = await page.evaluate(() => {
    const k = localStorage.getItem('levels-sandbox-last');
    return k ? (localStorage.getItem(k)?.length ?? 0) : 0;
  });
  console.log('localStorage backup bytes:', backup);
  await page.screenshot({ path: `${OUT}/runthrough_8_end.png` });
  await page.close();
}

await browser.close();
await server.close();
if (errors.length) {
  console.error('BROWSER ERRORS:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('ok');
