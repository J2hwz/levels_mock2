# Levels sandbox (mockup v0)

A runnable mockup of a browser experiment on **how people come to see levels of organisation**.
Participants explore a 2D sandbox of made-up alien life (cells → organisms → herds), then group
what they saw and write rules about it. This is a click-through test build, not a finished study.

Stack: Vite + TypeScript (strict) · PixiJS v8 · jsPsych v8 · Vitest · Playwright (screenshots only).

## Run it

```bash
npm install
npm run dev          # opens on http://localhost:5173
npm test             # vitest: determinism, replay, conditions, layout, architecture
npm run build        # typecheck + production bundle in dist/

# optional
npx playwright install chromium   # once
npm run screenshots  # conditions + abstract skin + full scripted run-through (still world, move=0) -> screenshots/
npm run replay -- path/to/levels-sandbox-42-....json   # verify a downloaded file (main session + each task)
```

Quick test link: `http://localhost:5173/?seed=42&short=1&debug=1`

### Online demo (GitHub Pages)

Every push to `main` runs `.github/workflows/deploy.yml` (tests, build, publish `dist/`). One-time setup on GitHub:
Settings → Pages → Source: **GitHub Actions**. The demo is then at
`https://j2hwz.github.io/levels_mock2/?seed=42&short=1`, and any URL parameter below works there too. Data files still
download to the participant's own computer; nothing is sent anywhere.

## URL parameters

| param   | values                    | default    | meaning |
|---------|---------------------------|------------|---------|
| `hier`  | `1` \| `0`                | `1`        | hierarchy condition (cells/organisms/herds) vs flat (cells only) |
| `composition` | `yes` \| `no`     | `yes`      | **condition.** `yes`: organisms and herds show what they are made of on hover, and participants can combine, join and pull things apart; composites burst at once outside their size band. `no`: the same world (same seed, same parts behind the scenes), but parts are never shown or usable: hovering shows only the colour, clicks select only whole things, C, drop-to-join and pulling parts out do nothing, nothing bursts or falls apart, no health bars, the add strip offers every element at every size (they arrive whole) instead of cells only, and the instructions and Controls box leave out those abilities. Flash, catalysis and lock & key still work between whole things |
| `skin`  | `biology` \| `abstract`   | `biology`  | rendering only; the simulation is identical |
| `seed`  | integer                   | random     | world seed (the random default is logged in the header) |
| `eps`   | 0..1                      | `0.05`     | cross-unit leakage |
| `move`  | `1` \| `0`                | `1`        | `1`: things drift (self-propulsion, laws, noise). `0`: still world, nothing moves unless dragged |
| `movement` | `random` \| `laws`   | `random`   | **condition.** `random`: no laws. The interaction matrices, swimming and turning are zeroed. Every free-standing cell, organism and herd does a persistent random walk instead: it heads in a random direction that drifts (~3 s persistence) and bounces off walls, the same for every type. Contact, springs, downward causation and `lock`/`catalysis`/`similar` still apply. `laws`: seed-drawn laws decide how each type moves (attraction/repulsion matrices, swimming, turning). The starting world is identical in both for the same seed. In code and in the sim this is `SimConfig.laws` (`movement=laws` ⇔ `laws: true`) |
| `wander`| 0..5                      | `1`        | `movement=random` only: strength of the random walk. `0` = jiggle on the spot. At `1`, organisms from different units meet ~13 times per 2 min (with laws: ~17) |
| `reveal`| `1` \| `0`                | `1`        | `1`: organisms and herds show only their colour until hovered. `0`: contents always visible |
| `flash` | `1` \| `0`                | `1` (`0` with `lock=1`) | purple makes green **flash** for 3 s, at every level. Same chances as lock & key, so a seed keeps its numbers |
| `lock`  | `1` \| `0`                | `0`        | lock & key at every level (purple + green bind; same-size chance per encounter 90 % cells / 50 % organisms / 10 % herds; different sizes: see "Size-pair chances"). Every bond lets go after 12 s (`DYNAMICS.bondTicks`) |
| `catalysis` | `1` \| `0`            | `1`        | catalysis at every level (light blue makes red spin; same-size chance per encounter 50 % cells / 90 % organisms / 10 % herds; different sizes: see "Size-pair chances") |
| `similar` | levels                  | none       | similarity ("birds of a feather") at these levels |
| `org`   | `min-unstable`            | `2-5`      | membrane size band: holds together with 2–4 cells, bursts at once with 1 or 5+ |
| `herd`  | `min-unstable`            | `2-4`      | haze size band: holds together with 2–3 membranes, bursts at once with 1 or 4+ |
| `free`  | 0..600                    | `170`      | number of loose cells floating around at the start |
| `herds` | 0..12                     | `8`        | number of herds (hazes) at the start |
| `lone`  | 0..40                     | `22`       | number of lone organisms (membranes) at the start |
| `same`  | `0` \| `1`                | `0`        | `0`: same-colour cells never attract each other through the laws (same-colour repulsion and all other laws stay). `1`: the seed decides, as before |
| `chance` | `graded` \| `uniform` \| `none` | `graded` | how likely flash / lock & key and catalysis are per encounter. **condition (skew).** `graded`: the per-level tables `DYNAMICS.lockChance` / `catChance` (lock 90 / 50 / 10 %, catalysis 50 / 90 / 10 % for cells / organisms / herds). `uniform`: the mean of each table for every size and size pair (both 50 %). The chance of each size pair then follows `cross` (see "Size-pair chances"). `none`: 0 everywhere, no interactions at all (bumps still show a line, which always breaks), so composition is the only mechanism (also no pre-binding pull or bound-cell push). Laws and similarity are separate switches. Only used with `pairs=rule` |
| `cross` | 0..1                      | drawn from the seed | **condition (who interacts), w.** Only used, and only recorded, with `pairs=rule`. 0 = only same-size pairs interact (cell–cell, organism–organism, herd–herd); ½ = every size pair at its full chance; 1 = only different-size pairs (cell–organism, cell–herd, organism–herd). Without `cross=` each participant gets w drawn uniformly in [0, 1) from their seed (`crossFromSeed` in `src/config.ts`; `DEFAULTS.cross` can fix it for everyone). Recorded in the header as `cross`. See "Size-pair chances". The chances use it only with `pairs=rule` |
| `pairs` | `mixing` \| `draw` \| `rule` | `mixing` | **how size-pair chances are set.** `mixing` and `draw` draw six numbers from the seed, separately for purple + green (flash, or lock & key) and for catalysis; they **replace** `chance` and `cross` (see "Drawn size-pair chances"). `mixing`: the share between different sizes and the total are drawn first. `draw`: a fixed `total`, split over all six pairs. `rule`: the `chance` / `cross` rule ("Size-pair chances"). Recorded in the header |
| `tmin`, `tmax` | 1..3·`cap`      | `100`, `300` | `pairs=mixing`: each mechanism's total T is a whole number drawn evenly from this range; the mean chance per pair is T / 6 (17–50 %) |
| `total` | 0..6·`cap`                | `300`      | `pairs=draw`: what the six chances (in %) add up to; the mean chance per pair is `total` / 6 (300 → 50 %) |
| `cap`   | 1..100                    | `100`      | `pairs=mixing` / `draw`: the largest allowed chance L for one pair, in %. `tmin` and `tmax` are lowered to at most 3 × `cap`, `total` to at most 6 × `cap` |
| `short` | `1`                       | off        | Explore phase lasts 60 s instead of 6 min |
| `debug` | `1`                       | off        | HUD (the size-pair chance per encounter for flash (or lock & key) and catalysis, also printed to the browser console; tick, hash, fps), entity labels, `S` = swap realisation, "skip ▸" phase button, `window.__sandbox` test hook |

All parsed in `src/config.ts` and echoed into the session header.

## Size-pair chances

Flash, lock & key and catalysis can happen between any two sizes. **Flash always uses the lock & key chances**
(`lockChance`, `pairChance.lock`), so everything said below about lock & key's chances holds for flash. With `pairs=rule`, the chance that one encounter between a size-*i* and a
size-*j* thing fires is a 3 × 3 table built from two conditions, skew (`chance`) and who interacts (`cross` = w). An
interactive version with sliders is at https://claude.ai/artifact/A2KuEiTpp9duhL6t6CSk7k. The code is `chanceOf` in
`src/sim/world.ts`.

- **Inputs:** g = the per-size table (`DYNAMICS.lockChance` 0.9 / 0.5 / 0.1, `catChance` 0.5 / 0.9 / 0.1), with mean ḡ.
  Skew s = 1 for `chance=graded` and 0 for `chance=uniform`.
- **Same-size chance:** `d_i = (1 − s)·ḡ + s·g_i`. The mean of d is ḡ at every s, so skew moves chance between sizes
  without changing its average.
- **Starting chance of a pair:** `b_ii = d_i`. For different sizes, `b_ij = m(d_i, d_j)`, where m is the mean
  (`DYNAMICS.crossMix`: `'mean'` | `'min'` | `'max'`).
- **Who interacts:** same-size pairs × `α(w) = min(1, 2(1 − w))`, different-size pairs × `β(w) = min(1, 2w)`. So
  `P_ii = α·b_ii` and `P_ij = β·b_ij`.
- **Properties:**
  - w = 0 is the old sandbox (same size only);
  - at w = ½ every pair keeps its starting chance;
  - w = 1 is different sizes only;
  - the table is symmetric, and no chance exceeds max(g).
- **`chance=none`:** 0 everywhere.
- **Different-size pairs:** only **free-standing** things interact across sizes (a loose cell, a lone organism, a
  herd), never a part inside a whole.
  - They are near when the gap between their edges is below the **smaller** thing's `rangeMargin`, and apart above its
    `apartMargin`.
  - A cross-size bond is held by the larger thing's spring, and the pair is dragged as one.
  - It breaks when either joins or combines into something.
- **Timed bonds:** every lock & key bond, at any sizes and also inside wholes, lets go after `DYNAMICS.bondTicks` (360
  ticks = 12 s).
  - After that a pair still near can roll again (if neither is on cooldown, see "Bumps").
  - In logs without `bumps`, a free pair rolls again only after moving apart, and two parts of a whole only once.
- **With `pairs=mixing` (the default) or `pairs=draw`** this rule is replaced by the drawn tables (see "Drawn size-pair chances"); use
  `pairs=rule` to get it.
- **Logs recorded before `cross` existed** have none in their header. They replay with the old behaviour: same size
  only, permanent bonds.

These are chances per encounter, not interaction counts. Cells meet each other far more often than anything meets a
herd, so what participants see also depends on how often each pair meets.

## Drawn size-pair chances

With `pairs=mixing` (the default) or `pairs=draw`, each participant gets their own two 3 × 3 chance tables, drawn from
their seed. The code is `src/sim/pairs.ts`; `chanceOf` returns the drawn number / 100 and ignores `chance` and `cross`.
The six numbers are `x = (cc, oo, hh, co, ch, oh)` (cell–cell, organism–organism, herd–herd, cell–organism, cell–herd,
organism–herd). Each different-size pair is one number, used in both directions.

### `pairs=mixing` ("Mixing first", the default)

For purple + green first, then again for catalysis (each with its own w and T):

1. **Mixing w:** uniform in [0, 1). The share of the total that goes to different-size pairs.
2. **Total T:** a whole number from `tmin` to `tmax`, all equally likely.
3. **Divide it:** S = (1 − w) · T, rounded, for the same-size pairs; D = T − S for the different-size pairs.
4. **Split S into cc, oo, hh** and then **D into co, ch, oh:** three whole numbers from 0 to `cap`, every split equally
   likely (the N(k, s) method below, with 3 numbers).

- Nothing is ever redrawn: S and D are at most `tmax` ≤ 3 × `cap`, so they always fit.
- The header records the procedure and its settings (`pairs`, `tmin`, `tmax`, `cap`), the six numbers (`pairChance`) and
  how they came about: `pairDraw: { lock: {w, T, S, D, mixing, skew}, catalysis: {…} }`. `mixing` is D / T, i.e. w after
  rounding. `skew` is the activity skew: a size's activity is its share of T (each different-size number counts half for
  each of its two sizes), and skew is the largest minus the smallest. `pairDraw` is only a record; replay uses `pairChance`.
- w is even over 0–1 and unrelated to T. Skew falls with w (r ≈ −0.33) and with T (r ≈ −0.42).
- In about 23 % of draws a pair has chance 0, and in about 23 % two pairs tie, so the ranking questions then have no
  single right order.
- This is `proc_mixing_first` in `analysis/procedures_compared.ipynb`, which compares it with the alternatives.

### `pairs=draw` (a fixed total)

1. **Draw six numbers that add up to `total`** (each a whole number from 0 to L = `cap`). N(k, s) counts the ways to
   split s into k such numbers: N(0, s) = 1 if s = 0 else 0, N(k, s) = Σ_{v=0}^{min(L, s)} N(k−1, s−v). The numbers are
   drawn one at a time. Before step k there is R_k left (R_1 = `total`) and m = 6 − k numbers still to come:
   `P(y_k = v) = N(m, R_k − v) / N(m+1, R_k)` for max(0, R_k − L·m) ≤ v ≤ min(L, R_k). The sixth is what is left. So every
   way of splitting `total` into six numbers in [0, L] is equally likely, with nothing thrown away.
2. **Deal them to the six pairs** by a random ordering.

Averaged over participants, the raw share between different sizes ŵ = (x_co + x_ch + x_oh) / `total` is ½. Over 2000
seeds at the defaults it was 0.50 (range 0.14–0.90).

### Both procedures

- Lock & key and catalysis are drawn **independently** (their own six numbers).
- The draws use their own seeded stream (seed + a fixed salt), so the same seed always gives the same tables, and the
  world's random stream is unaffected.
- The six numbers are stored in the header as `pairChance: { lock: [...], catalysis: [...] }` (whole percentages in the
  order above), and replay uses exactly those.
- The `lock` list is also what flash uses.
- The `flash` / `lock` / `catalysis` switches still turn a mechanism off; a pair at 0 never fires.
- Bonds still let go after 12 s, and different sizes still interact only between free-standing things.
- `cross` is not recorded with drawn chances, as it does not affect them (files recorded before `pairs=mixing` do have it).
- `analysis/pair_chances.ipynb` re-implements `pairs=draw` independently (Python) and simulates many participants to show
  the distributions of skew (size activity, Gini, gradient) and mixing (ŵ, assortativity r), with `TOTAL` and `L` as
  parameters at the top and an interactive panel to vary them. Run it with Jupyter (numpy, pandas, matplotlib, scipy;
  ipywidgets for the sliders).
- `analysis/ordered_vs_unordered.ipynb` (plain Python, written to be read) explains `pairs=draw` step by step and compares it
  with drawing an unordered set of six numbers uniformly (partitions) and shuffling it onto the pairs: the probabilities
  of sequences and sets under each, and the resulting skew and mixing.
- `analysis/flat_skew_mixing.ipynb` (plain Python) shows how to make ŵ and the Gini flat and independent over a chosen
  range: pick a grid cell at random per participant, then redraw the usual way until a draw lands in it. Not used by
  the experiment.
- `analysis/ordered_skew_mixing.ipynb` (plain Python) shows the ordered draw on its own, with no filtering: the distribution
  of the sequences, and the two-dimensional distribution of skew G and mixing ŵ that results. Its last section simulates
  how evenly participants (× 2 mechanisms) cover the (ŵ, G) plane for different numbers of participants: the usual draw,
  the rectangle of `flat_skew_mixing.ipynb`, and targeting every reachable grid square (the "dome"), dealt at random or
  balanced. Not used by the experiment.

## Tuning the interactions

Every setting you can change is marked `TUNE:` in the code (search for `TUNE`). The URL only switches things on and off
for one run. To change a default, or to change *which* elements interact and *how strongly*, edit the code.

### Where things live

| what you want to change | where | notes |
|---|---|---|
| change a condition's default (`hier`, `composition`, `movement`, `chance`) or turn a mechanism on/off by default (`same`, `flash`, `catalysis`, `lock`) | `DEFAULTS` in `src/config.ts` | the URL overrides it per run |
| turn similarity on by default at some levels | `parseConfig` in `src/config.ts`: `similar: levels(q.get('similar') ?? '0')` | `'0'` cells, `'0,1'` cells + organisms, `'all'` |
| size bands, starting counts, movement | `DEFAULTS` in `src/config.ts` (`org`, `herd`, `free`, `herds`, `lone`, `move`, `wander`) | |
| **how cells make organisms and organisms make herds (composition)** | `COMPOSITION` in `src/sim/world.ts` | see "Composition" below |
| which type makes which flash | `DYNAMICS.flashPairs` in `src/sim/world.ts` | `[causer, target]`; its chances are `lockChance` |
| time after a line before either thing can get another, how long spin and flash last | `DYNAMICS.cooldownTicks`, `DYNAMICS.effectTicks` | ticks (120 = 4 s, 90 = 3 s) |
| how a flash looks (speed, brightness, background of an opened thing, outline, glow), the cells' handle (length, width) | `FLASH`, `HANDLE` in `src/render/renderer.ts` | drawing only; keep the flash below 3 per second (photosensitivity) |
| which types bind (lock & key) | `DYNAMICS.lockPairs` in `src/sim/world.ts` | |
| how likely lock & key is at each level | `DYNAMICS.lockChance` `[cells, organisms, herds]` | `0` switches that level off |
| which type makes which spin (catalysis) | `DYNAMICS.catalysis` | `[catalyst, target]` |
| how likely catalysis is at each level | `DYNAMICS.catChance` `[cells, organisms, herds]` | `0` switches that level off |
| how near is "near" (what counts as a bump), how far is "apart" (only without `bumps`), how long the roll is shown | `DYNAMICS.rangeMargin`, `DYNAMICS.apartMargin`, `DYNAMICS.revealTicks` | per level `[cells, organisms, herds]`; ticks are 1/30 s |
| strengths of lock & key, catalysis, similarity | `DYNAMICS` (`bondK`, `lockAttract`, `lockRepel`, `catSpin`, `catDecay`, `simGain`, ...) | per level `[cells, organisms, herds]`; each has a comment |
| **exactly which pairs attract or repel (the laws)** | `PAIR_RULES.laws` in `src/sim/world.ts` | `null` = left to the seed |
| **exactly which types take part in similarity** | `PAIR_RULES.similarTypes`, `PAIR_RULES.similarRepel` | |
| ranges and overall strength of the laws, contact repulsion | `P.rmin`, `P.rmax`, `P.gain`, `P.repel` in `src/sim/world.ts` | per level `[cells, organisms, herds]` |

### Type numbers

There are four elements at every level, numbered the same way and grouped by colour. Both skins use these colours.
Only cells carry a shape; organisms and herds are just the colour.

| number | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| colour (every level) | light blue | purple | red | green |
| cell shape | circle | triangle | square | star |

### Composition

How cells make up organisms and organisms make up herds is set in **one place: `COMPOSITION` in `src/sim/world.ts`**
(marked `TUNE:`). Change `mode` to pick a rule:

| `mode` | rule | example |
|---|---|---|
| `'same'` (default) | a colour is made only of its own colour | a purple organism = 5 purple cells; a purple herd = 4 purple organisms |
| `'pairs'` | a colour is made of itself and its partner `pairs[colour]`, `pairShare` (60 %) own colour | `pairs: [3, 2, 1, 0]`: purple organism = 3 purple + 2 red cells |
| `'mostly'` | at least `mostlyShare` (60 %) own colour, the rest drawn at random by the seed | (the old rule) |
| `'custom'` | exactly the counts in `custom` | see below |

- **Sizes:** `sizes.organism = [5, 7]` and `sizes.herd = [4, 6]` are the members per recipe. Each colour has two recipes:
  recipe 0 is used to build the world, and recipe 1 only by the debug swap (`S`). Sizes are clamped into the size bands
  (`org`, `herd`).
- **Custom ratios:** `custom.organism[colour]` and `custom.herd[colour]` each list recipes as counts of
  `[light blue, purple, red, green]`. For example, purple organisms of 3 purple + 2 green cells (and a 7-cell second recipe):
  ```ts
  mode: 'custom',
  custom: {
    organism: [ [[5,0,0,0],[7,0,0,0]], [[0,3,0,2],[0,4,0,3]], [[0,0,5,0],[0,0,7,0]], [[0,0,0,5],[0,0,0,7]] ],
    herd:     [ [[4,0,0,0],[6,0,0,0]], [[0,4,0,0],[0,6,0,0]], [[0,0,4,0],[0,0,6,0]], [[0,0,0,4],[0,0,0,6]] ],
  },
  ```
- **What follows from the recipes:**
  - A thing can **join** a parent if its colour appears in a recipe of the parent's colour.
  - Loose things can **combine** if one colour's recipes accept all of them; the new parent takes that colour.
  - With `'same'`, only same-colour things join or combine, and a whole never contains two colours.
- **Starting world:** herds cycle through the four colours; lone organisms and loose cells get random colours.

### Specifying exactly who interacts with whom

- **Flash:** `DYNAMICS.flashPairs` lists `[causer, target]`, e.g. `[[1, 3]]` = purple makes green flash. Its chances are
  `DYNAMICS.lockChance`.
- **Lock & key** (off by default)**:** `DYNAMICS.lockPairs` lists the pairs that bind, e.g. `[[1, 3]]` = purple and green. Add pairs like
  `[[1, 3], [0, 2]]`. Each thing binds to at most one partner. `DYNAMICS.lockChance` sets how likely an encounter is to
  bind at each level.
- **Catalysis:** `DYNAMICS.catalysis` lists `[catalyst, target]`, e.g. `[[0, 2]]` = light blue makes red spin. Add more, e.g.
  `[[0, 2], [3, 1]]`. `DYNAMICS.catChance` sets how likely an encounter is to make the target spin at each level.
- **Laws (general attract/repel):** `PAIR_RULES.laws[level][i][j]` says how strongly type `i` is pulled toward type `j`.
  The row is the one that moves; the column is the one it reacts to. It is not symmetric, so set both `[i][j]` and `[j][i]`
  for a mutual effect.
  - `null` (default): drawn by the seed;
  - a number from `-1` to `1`: fixed for every seed (`+` attract, `-` repel, `0` no interaction);
  - the value is multiplied by `P.gain[level]` (150 / 60 / 70).
- **Similarity:** when `similar` is on at a level, `PAIR_RULES.similarTypes[level]` lists the types that take part.
  - Two listed types of the same kind attract.
  - Two different listed types repel, unless `PAIR_RULES.similarRepel[level]` is `false`.
  - Unlisted types ignore similarity entirely.
  - The default lists every type, so it acts on everyone.

Examples (edit `PAIR_RULES` in `src/sim/world.ts`):

```ts
// 1. at cell level, only purple and green attract each other; nothing else attracts or repels through the laws
laws: [
  [[0, 0, 0, 0], [0, 0, 0, 1], [0, 0, 0, 0], [0, 1, 0, 0]],   // cells
  /* organisms, herds unchanged */ ...
],

// 2. red organisms flee light blue ones (the rest left to the seed)
laws[1] = [[null, null, null, null], [null, null, null, null], [-1, null, null, null], [null, null, null, null]]   // row red (2), column light blue (0)

// 3. similarity only among light blue and red cells, and without the push-apart (run with ?similar=0)
similarTypes: [[0, 2], [0, 1, 2, 3], [0, 1, 2, 3]],
similarRepel: [false, true, true],
```

### Order of precedence (laws)

1. The seed draws every law entry.
2. `same=0` (default) removes same-colour attraction between cells.
3. `PAIR_RULES.laws` overwrites the entries it names, so an explicit entry wins over `same=0`.

`movement=random` zeroes every entry and ignores `PAIR_RULES.laws`. The flat condition (`hier=0`) always keeps its all-zero laws.

### Good to know

- **Old logs stop replaying.** Any change to `DYNAMICS`, `COMPOSITION`, `PAIR_RULES`, `P` or a default that alters the simulation does this.
  After changing them, run `npm run screenshots` (it re-records `tests/fixtures/browser-session.json`), then `npm test`.
- **Tests don't follow your defaults.** They build their own worlds, so a changed default doesn't change what they check.
  They read `DYNAMICS` values rather than hard-coding them, but behaviour tests (e.g. "a bound pair stays touching", "similarity
  gathers like cells") can fail if you change a strength a lot. That tells you the behaviour itself changed.
- **The URL can't change pair tables.** It switches mechanisms on and off; the tables are edited in code. A changed table applies
  to every run, but it is not recorded in the log header, so note what you changed alongside the data.

## Participant controls

| input | effect |
|---|---|
| hover | (inside the viewing window only) highlight the deepest thing under the cursor; with `reveal=1` this also opens the thing it sits in to show everything inside |
| click | select it; **click again on the same spot** → its parent (cell → organism → herd → back to cell) |
| Esc / click empty space | clear selection |
| drag the selected thing (or any part of it) | move it with all its parts (and its lock & key partner) |
| Shift + drag | a member leaves its parent, taking its lock & key partner along (the pair stays attached); a free bound cell is pulled off its partner |
| drop things together | nothing is built: they just meet (so flashing, spinning and sticking can be seen) |
| C while dragging | join the compatible parent it touches, else combine it with every loose same-level thing touching it into a new parent one level up (2+ cells → organism, 2+ organisms → herd, if the grammar allows); the drag continues with the result |
| drag a picture from the add strip onto the world | add that element there (Explore; `spawn` action). The strip sits at the bottom of the world. composition=yes and the flat world: the 4 cells only, so anything bigger must be built by hand. composition=no: all 12 elements, cells, membranes and hazes (they arrive whole, made of their recipe-0 parts). No limit. The pictures are in a random order from the seed (`palette_order` `where: "explore"`) |
| Delete (or Backspace) | remove the selected thing and everything inside it (`remove` action). A selected part leaves its whole, which bursts if only one part is left; the last part takes its empty whole with it. composition=no: only whole things can be selected, so a membrane or haze goes with its hidden parts. Also works in the generalisation tasks (it does not give back a drop) |
| ← ↑ → ↓ (arrow keys) | scroll the world under the viewing window (see "Viewing window"). There is no zoom, and dragging the background does nothing |
| S (debug only) | `swapRealisation` on the selection |

A **controls legend** (top right of the world) lists all of these throughout the sandbox, so participants
don't have to remember them. Participants can't change the speed of time or freeze parts of the world: it always runs at
normal speed. The legend can be collapsed with "hide";
each toggle is logged as a `legend` event `{open}`.

A **notepad** (bottom right of the world) lets participants write notes at any time, in every phase; the same text
carries through Explore and Report. It starts closed as a small "✎ notepad" button and is hidden again with
"hide". Typing in it never triggers sandbox keys (I, C, S, Esc). The text is logged as a `notepad` event when typing
pauses for 2 s, when it is hidden, and at the end (only if it changed); each show/hide is a `notepad_toggle` event. The
instruction page mentions it. Code: `src/ui/notepad.ts`.

The inspect panel (bottom left: colour, size, speed, number of visible parts, and id / tier / type / health) is shown
only with `debug=1`. Participants see only the selection ring.

## Viewing window

Participants see the world through a **fixed-size window** in the middle of the stage. Everything around it is blurred
and dimmed but still faintly visible. The **arrow keys** scroll the world under the window, and the window never leaves
the world. There is no zoom. Every participant sees the same patch of world (940 × 624 world units, about 40 % of the
world each way) at the same on-screen size (0.85 px per world unit, so about 800 × 530 px), whatever their screen: a bigger screen only shows more
blurred surround. On a screen too small for it, the window shrinks just enough to fit; the actual zoom is logged in
`view_setup`.

Outside the window is **look only**: nothing there can be hovered, clicked or dropped on, and a dragged thing's centre
can't leave the window. It applies in Explore and in both generalisation tasks (each starts with the window at the world
centre); during the report the world is hidden anyway.

**Where to change it:** `VIEW` in `src/render/view.ts` (each line is marked `// TUNE:`):

| setting | default | what it does |
|---|---|---|
| `peek` | `0.3` | **how visible the blurred surround is**, 0..1: 0 = hidden entirely, 1 = no blur or dimming (still look-only). The blur is `blurPx · (1 − peek)` and the dimming `1 − peek` |
| `blurPx` | `10` | blur at `peek` 0, screen px |
| `w`, `h` | `940`, `624` | window size, world units (the world is 2400 × 1600) |
| `zoom` | `0.85` | screen px per world unit at full size (so the window is about 800 × 530 px) |
| `margin` | `24` | least blurred surround on each side before the window shrinks to fit, px |
| `speed` | `450` | arrow-key scroll speed, world units per second |

These are not URL parameters; the values in use are recorded in each log (`view_setup`). Code: `src/render/view.ts`
(pure window maths, unit-tested), `src/render/viewMask.ts` (the blurred panels), `src/render/camera.ts`.

**What is logged about the window** (see "Data format"): its position (`view`, every 250 ms), its on-screen size
(`view_setup`), arrow-key presses (`view_key`), whether each world event happened in it (`inView` on every sim event),
and a per-second summary (`view_stats`: what is in the window by size and colour, and how many events happened in it vs
elsewhere). The window is not world state, so it doesn't affect replay: old and new data files replay the same.

## Tutorial

Before exploring, participants practise each control in a small practice world of their own (`src/experiment/tutorial.ts`,
settings in `TUT`, marked `TUNE:`). Each step is its own short sandbox trial: an empty, still world (`herds/lone/free 0`,
`move` off) with **flash, lock & key and catalysis off**, a few practice things placed by ordinary logged `spawn` actions, the
step's text in a panel on the right, and **Next** once the step's action is done. A "Skip this step" link appears after
45 s (`TUT.skipAfterMs`), so nobody gets stuck.

Participants see it called the **tutorial** ("Tutorial 1 of 7"). The intro page says a quiz follows. The "Moving things"
step also says that the world has simple physics: you can drag one thing over another, but when you let go they are
pushed apart (true in every condition; tested in `tests/tutorial.test.ts`).

**Comprehension quiz.** After the last step comes a 5-question yes/no quiz (`TUT.quiz`, marked `TUNE:`), the same in
every condition: click before dragging (yes), arrow keys zoom (no), white line when things bump into each other (yes), dropped things
stay on top of each other (no), tutorial things look like the real ones (no). All five are required. Any wrong answer
shows "Some of your answers were not correct" (not which ones), and the participant goes through the **whole tutorial
again**, with no limit, until all five are right. Every attempt is recorded (`tutorial_quiz`, `tutorial_attempt` under
"Data format").

| # | step | practice world | done when |
|---|---|---|---|
| 1 | Looking and selecting | one bigger thing made of small ones | a small thing, then the bigger one it is part of, was selected (without parts: something was selected, then the selection cleared) |
| 2 | Moving things | one small thing | a drag moved it at least `TUT.minDragUnits` (40) |
| 3 | Looking around | one thing just past the window's right edge, faint in the blur | the arrow keys brought it into the window |
| 4 | Things can react | two things apart (bigger ones where they exist) | dragged next to each other, a **white line** linked them (and broke) |
| 5 | Adding and removing | empty, with a strip of one grey practice picture | it was dragged in and a thing deleted |
| 6 | Combining | two loose small things | C while dragging made a new whole |
| 7 | Pulling apart | one bigger thing | a small thing was Shift-dragged out |

- Steps 6–7 run only where wholes and parts can be used (hier=1, composition=yes); otherwise there are 5 steps.
- **Nothing about the real world is revealed.** Every practice thing is white / grey, and small ones are hexagons
  (`TUTORIAL_SKIN` in `src/render/skins.ts`), and the texts never name levels or mechanisms; the
  intro page says the practice things look different from the real ones.
- **The white line in step 4 is a real bump line** (see "Bumps"), the same as in the experiment. All mechanisms are off,
  so it always breaks. The text says that sometimes something then happens and sometimes nothing does.
- The Controls box (Explore) still lists every control, and the "Your first task" page points to it.

## Phases (inside `SandboxPlugin`)

1. **Explore**: timed (6 min, or 60 s with `short=1`). The instructions never mention levels.
2. **Report**: untimed. The **world is hidden and stopped** for the whole report: no ticks, no input, no `view`
   samples. The questions fill most of the screen, and the participant's **notepad is shown open** in a narrow column on
   the right, where they can still read, edit, hide and reopen it. The notepad instructions say beforehand that only the notes will be available while answering. Three steps in a fixed order; **Next** hides a step for good, so later steps can't
   change earlier answers (and the structured step can't prime the open ones):
   1. *Describe the world* (open): "Suppose you are describing this world to another player who has never seen it.
      What would you tell them?" Nothing else is shown yet.
   2. *Rules* (fill in the blanks): a palette of picture tokens of all 12 elements (4 colours × 3 sizes, drawn as in the
      world, no names, in a **random order** drawn from the seed and laid out 4 to a row, so nothing is grouped by size or
      colour; the only word used for levels is "scale"). Participants drag a token into a
      blank (or click a token, then a blank; click a filled blank to empty it) and add as many rules as they like:
      - "When [ ] is near [ ], ______" (outcome in free text, so nothing about binding or spinning is suggested);
      - "[n] × [ ] make up [ ]";
      - "Other rule" (free text).
      A greyed worked example comes first. It shows the format only: "5 × [?] make up [?]", with grey placeholder
      pictures (the number is `REPORT.exampleN`). It states no fact about the world, so it is the same in every
      condition and tells `composition=no` participants nothing about what things are made of.
   3. *Organising the world* (open): "If you had to sort everything in this world into groups, how would you do it?
      Explain your groups." **Finish** ends the sandbox.

   All report text (titles, questions, sentence parts, palette header) is in `REPORT` in `src/ui/report.ts` (`TUNE:`).
   Not scored in this mockup.

3. **Generalisation**: after the Report (so its prompts can't prime the report), an intro page and two tasks of
   1 minute each. Each task is a **fresh, empty world** with the same seed, so it has the same laws and recipes as the
   exploration world, and participants drag elements into it from a palette of all 12 pictures (the report's pictures, each task in its own random order;
   only cells in the flat condition). A dropped larger thing arrives already made of its recipe-0 parts. The prompt
   describes only the effect:
   - **Task 1:** "Make something start flashing." Success = anything is made to flash, at any sizes. (With `lock=1`:
     "Make two things stick together." Success = any two things bind by lock & key.)
   - **Task 2:** "Make something start spinning." Success = anything is made to spin by catalysis, at any sizes.

   Combining with C doesn't count. Which sizes did it is logged (`tiers`). On success a
   "Done!" message appears and **Continue** is enabled; otherwise the task ends when the minute is up. The chances are
   the participant's own (with `pairs=rule&chance=none` the tasks can't succeed). At most 30 drops per task; no notepad.
   Text, duration, drop limit and the target `{rule}` of each task are in `GEN`, and the order in `taskOrder`, in
   `src/experiment/generalisation.ts` (`TUNE:`).
4. **Ranking questions**: after the tasks (they show which colours interact, so they must not come before the tasks), two
   questions, one per interacting colour pair, in a random order drawn from the seed:
   - **purple + green**: "When these two meet, how likely is one of them to **start flashing**?" (with `lock=1`: "how
     likely are they to **stick together**?")
   - **light blue + red**: "When these two meet, how likely is one of them to **start spinning**?"

   Each lists the six size pairs as pictures, each side showing that size in both colours, e.g.
   `[small purple / small green] + [large purple / large green]` (same-size pairs show the same side twice). The pairs
   start in a pool in a random order from the seed; participants drag each into one of six places, from **most likely**
   (1) to **least likely** (6), or click a pair and then a place. Dropping onto a filled place swaps the two (or sends
   the one there back to the pool). **Next** unlocks once all six are placed. Skipped in the flat condition (one size
   only). Text in `RANKING` in `src/ui/ranking.ts` (`TUNE:`); the page is `src/experiment/RankingPlugin.ts`. The answers
   use the `PAIR_ORDER` keys (`cc oo hh co ch oh`), so they line up with the participant's drawn `pairChance`.

jsPsych timeline: consent form → welcome → tutorial intro → tutorial steps → comprehension quiz (repeats until all
correct; see "Tutorial") → 2 instruction pages (your notepad, your
first task) → sandbox (Explore + Report) → generalisation intro → task flash (or lock) → task catalysis → 2 ranking questions (random
order) → demographics → end screen with a download button. The consent form (one **Proceed** button, plus a print button) is the
IRB-approved text of `levels_consent.docx`, in `CONSENT` in `src/ui/consent.ts`; change its wording only with IRB approval.

## Architecture

```
src/
  config.ts        dials + URL parsing
  sim/             pure, deterministic; imports nothing outside sim/ (enforced by tests)
    rng.ts         mulberry32; the only randomness
    dmath.ts       cross-engine deterministic sin/cos/hypot (see "Determinism")
    world.ts       entity types, grammar + generation, applyAction, step
    hash.ts        64-bit FNV-style hash of the exact float64 state
  render/          Pixi renderer, camera + viewing window (view.ts, viewMask.ts), skins, pure layout/hit-testing, pointer→Action input
  log/             logger (event stream) + Session (world + log; used by the app and by tests)
  ui/              report (questions), picture tokens (tokens.ts), notepad, inspect panel, controls legend, phase banner
  experiment/      jsPsych timeline, SandboxPlugin, sandbox app loop (main, task and tutorial mode), tutorial.ts (TUT), generalisation.ts (GEN), download/backup
  replay.ts        replay a log through sim/ and check every logged hash
scripts/           screenshots.mjs (Playwright), replay.mjs (CLI)
tests/             vitest; fixtures/browser-session.json is a real Chromium run-through log
```

The simulation runs at a fixed 30 ticks/s, decoupled from the frame rate (an accumulator,
at most 8 ticks per frame). Every participant action is an `Action` applied at the current tick;
`step(state, actions)` applies them and advances one tick. All tiers update every tick.

### How each mechanic maps to a property of levels

| property | mechanic (hier=1) |
|---|---|
| composition / near-decomposability | members are held by springs to slots around their parent's centre; same-tier type matrices act at full strength between **siblings** and at `eps` between non-siblings; members push back on their parent at `eps` |
| level-specific laws | organism centres move by the organism matrix, herd centres by the herd matrix, plus a per-kind cruise and turn rate, so herd motion is predictable from herd-level laws alone |
| multiple realisation | each species and herd kind has 2 recipes from the grammar; `swap` rebuilds with the other recipe and the trajectory is unchanged (tested) |
| downward causation, organism → cell | hormone = smoothed mean stress of the organism's cells (stress = crowding by cells of *other* organisms). Each cell reads a **noisy** copy of its own organism's hormone; above threshold it jitters and repels neighbours, and it darkens and flickers |
| downward causation, herd → organism | density = expected slot spacing / mean nearest-neighbour distance of its organisms. Each organism reads a noisy copy and drifts outward when density > 1, inward when < 1 |
| light goal | organism health falls while the hormone is above threshold and recovers otherwise; at 0 the organism falls apart into free cells (`organism_death` event) |

**Flat (hier=0):** the same cells (count and types) scattered at random, no parents or springs, one uniform matrix for
all cell pairs, no hormone or density. Health belongs to 6 fixed circular regions and falls when a region is overcrowded.

## Data format

Download: `levels-sandbox-<seed>-<ISO timestamp>.json`. A copy is kept in `localStorage` (key in
`levels-sandbox-last`), refreshed every 10 s, at each phase change, after each task and at the end.

The file is the main session's log (`header`, `events`) plus `tutorial`: one ordinary log per practice step (its `config`
adds `tutorial: <step>` and `herds: 0, lone: 0, free: 0, move: false, flash: false, lock: false, catalysis: false`), plus
`generalisation`: one ordinary log per task (its `config` adds `task` and `herds: 0, lone: 0, free: 0`). Each has its own
`header` and `events`, so every practice world and task world replays on its own (`npm run replay` checks them all).
Practice logs have the usual event types (spawns of the set-up, then the participant's actions), plus
`tutorial_done {step, tick}` (the step's action was done; Next unlocked), `tutorial_skip {step, tick}`,
`tutorial_end {step, done, reason: "continue"|"skip"}`, `final_state {tutorial, done}`, and `tutorial_attempt {attempt}`
(1, 2, …: a failed quiz repeats the whole tutorial, so `tutorial` holds the step logs of every attempt, in order).

The ranking questions are logged in the **main** log, after its `session_end` (they come after the tasks; replay reads
only actions and hashes, so they don't affect it): `ranking_order {question: "flash"|"lock"|"catalysis", position: 1|2, items}`
(the pool order shown), `ranking {question, op: "place"|"remove"|"swap", pair, slot, …}` for every move (slots 0–5,
0 = most likely), and `ranking_final {question, ranking, complete, skipped}` (`ranking`: the pair keys from most to least
likely).
Task logs have the same event types, plus `task_success {task, tick, tiers}`, `task_end {task, success, success_tick, tiers, reason:
"continue"|"time", spawns}` (`tiers`: the two sizes of the pair that did it, or `null`), and `final_state {task, success, spawns}`.

```jsonc
{
  "header": {
    "app": "levels-sandbox", "version": "0.0.1", "git_hash": "7c6c013",
    "started_at": "2026-10-19T05:05:46.123Z", "seed": 42,
    "config": { "hier": true, "composition": true, "movement": "random", "chance": "graded", "pairs": "mixing", "cap": 100, "tmin": 100, "tmax": 300, "pairDraw": {"lock": {"w": 0.422, "T": 177, "S": 102, "D": 75, "mixing": 0.424, "skew": 0.082}, "catalysis": {"w": 0.162, "T": 215, "S": 180, "D": 35, "mixing": 0.163, "skew": 0.081}}, "pairChance": {"lock": [39, 40, 23, 22, 27, 26], "catalysis": [59, 73, 48, 5, 20, 10]}, "skin": "biology", "seed": 42, "eps": 0.05, "short": false, "debug": false, "exploreMs": 360000, "seedFromUrl": true },
    "user_agent": "...", "screen": { "width": 1920, "height": 1080, "dpr": 1, "viewport_w": 1400, "viewport_h": 900 }
  },
  "events": [ { "t_tick": 0, "t_ms": 0.1, "type": "session_start", "payload": { "hash": "..." } }, ... ]
}
```

`t_tick` = sim tick when logged; `t_ms` = ms since the session started (wall clock).

| type | payload |
|---|---|
| `session_start` | `{hash}` of the generated world |
| `tutorial_quiz` | `{attempt, answers, correct, passed}`: one per quiz attempt, in order (`answers`: question id → "yes"/"no"; `correct`: one flag per question in `TUT.quiz` order). Logged right after the session starts, since the tutorial comes before it. A participant who needed *n* attempts has *n* events, the last one passed |
| `consent` | `{form, agreed_at}`: the consent form agreed to (its CPHS number) and when **Proceed** was clicked (ISO time). Logged right after the session starts, since the consent page comes before it |
| `action` | an `Action`: `select{id}`, `dragStart{id,x,y}`, `dragMove{id,x,y}`, `dragEnd{id}`, `detach{id}`, `join{id,parent}`, `combine{ids}` (2+, dragged first), `swap{id}`, `spawn{tier, type, x, y}` (a picture dropped onto the world, in Explore or a generalisation task), `remove{id}` (Delete: the selected thing and everything inside it). Coordinates are sim/world units |
| `hover` | `{id}` on every hover-target change (`null` = nothing) |
| `view` | `{x, y, w, h}`: the viewing window (top-left corner and size, world units), at the start and every 250 ms during Explore and the tasks. None during the report: the world is hidden and stopped, so `view_stats`/`hash`/`snapshot`/`hover` events also stop, and report events carry the frozen `t_tick`, plus `t_ms`. (Files from before the viewing window have `camera {x, y, zoom}` instead, with x, y the centre) |
| `view_setup` | `{w, h, zoom, peek, stage_w, stage_h}`: the window size (world units), the zoom actually used (px per world unit; below `VIEW.zoom` only on a small screen), `VIEW.peek`, and the stage size in px. At the start and whenever the stage is resized |
| `view_key` | `{key, down}`: an arrow key pressed (`down: true`) or released |
| `view_stats` | every 30 ticks (1 s of sim time, alongside `hash`): `{x, y, w, h, counts, events_in, events_out}`. `counts` = alive things whose centre is in the window, `[cells[4], organisms[4], herds[4]]` by colour (0 light blue, 1 purple, 2 red, 3 green; parts inside wholes count too); `events_in` / `events_out` = sim events in that second that did / didn't happen in the window |
| `inView` (field) | on every sim event (`encounter`, `founded`, `organism_death`, `herd_dissolved`, `removed`, `swapped`, `region_depleted`): true if any thing it involves (its drawn circle) overlaps the window at that moment. Actions need no flag: they can only happen inside the window |
| `hash` | `{hash}` every 30 ticks (1 s of sim time) |
| `snapshot` | full world (all live entities, every field; `spinUntil`, `flashUntil`, `coolUntil` only while still ahead) every 300 ticks (10 s of sim time), plus at start and end |
| `organism_death` | `{id, cause: "health"\|"empty"\|"size", cells}` (`size`: it fell apart outside its size band) |
| `founded` | `{id, tier, type, realisation, members}` when a `combine` creates a new organism/herd |
| `herd_dissolved` | `{id}` when emptied; `{id, cause: "size", organisms}` when it fell apart outside its size band |
| `encounter` | `{rule: "flash"\|"lock"\|"catalysis", tier, tierB, a, b, ok}` (`tier`/`tierB`: the levels of `a`/`b`; different for a cross-size pair): a roll took effect after its reveal; `ok` = the target started flashing or spinning / they bound (false if the roll failed or they left range in time). Bumps between colours without a rule are **not logged** (nor counted in `view_stats`), to keep files small; the sim emits them as `rule: "none"` and a replay reproduces them |
| `removed` | `{id, tier, ids}` after a `remove` action: `ids` lists every entity removed (`id` first, then everything inside it) |
| `region_depleted`, `swapped` | sim events |
| `phase` | `{from, to, index}` |
| `palette_order` | `{where: "report"\|"explore"\|"flash"\|"lock"\|"catalysis", order}`: the palette's pictures in display order, as token keys `"tier:type"` (random per palette, from the seed and `PALETTE_SALT` in `src/ui/tokens.ts`); logged when the palette is built |
| `report` | `step{step}` (0 describe, 1 rules, 2 organise); `answer{q: "describe"\|"organise", from, to}`; `rule_add{id, kind: "interaction"\|"makeup"\|"other"}`; `rule_set{id, field, from, to}`; `rule_delete{id, rule}`. Tokens are `{tier, type}` (level and colour) |
| `notepad` | `{text, reason: "pause"\|"hide"\|"end"}`: the full notepad text, when typing paused for 2 s, when it was hidden, or at the end (only if it changed since the last report) |
| `notepad_toggle` | `{open}` when the notepad is shown/hidden; one `{open: true}` when the report starts, as the notepad is opened for them |
| `final_state` | `{report: {describe, rules, organise}, notes}` (`notes` = the notepad text). Rules: `{kind: "interaction", a, b, outcome}`, `{kind: "makeup", n, member, whole}`, `{kind: "other", text}` |
| `session_end` | `{tick, hash}`, the hash the replay must reproduce |
| `legend` | `{open}` when the controls legend is hidden/shown |
| `demographics` | `{age, gender, games, ease, strategy, concentration}`: the demographics form (`src/ui/demographics.ts`, from `demographics.js`), all required. `age` is a number; `games` (experience with 2D computer games) and `ease` are "1"–"7" strings; `gender`, `strategy` and `concentration` are the option or free text |
| `download` | `{file}` |

### Determinism and replay

`replay(log)` rebuilds the world from `header.config`, applies each logged action at its `t_tick` (actions logged at tick
*t* were applied before the step *t → t+1*), checks every `hash` event and the final hash. `npm run replay -- file.json`
does this from the command line, for the main session and every `generalisation` task log.
Data files recorded before the conditions were renamed (header `config` with `laws` and `size`, no `movement` or
`composition`) still replay: `simConfigOf` reads the old `laws` value when `movement` is missing, `size` only ever
affected drawing, and a missing `composition` means `yes`.

Same-engine determinism was not enough: **Chromium 156 and Node 26 disagree in the last bit of `Math.sin`/`Math.cos`**,
so a browser log diverged in Node by tick 4. `sim/` therefore uses `sim/dmath.ts` (polynomial sin/cos and
`sqrt(x²+y²)`), built only from IEEE-754 correctly rounded operations. A test bans the other `Math.*` functions in `sim/`,
and `tests/fixtures/browser-session.json` (recorded by Playwright in Chromium) must replay exactly. **Any change to the sim
invalidates old logs:** re-run `npm run screenshots` to refresh the fixture.

## Defaults chosen

Where the brief left something open, I chose the following.

**World**
- World is 2400 × 1600 units with soft walls. Participants see it through the viewing window (see "Viewing window"), which starts at the world centre.
- **Sizes** (physical: what you see is what collides and what you click). Cells have radius 10.5 (`P.cellR`; cells touch at
  `P.rmin[0]` = 22). Organisms hold their cells on a ring of `6 + 2.8n` (`ringRadius`), so a 4-cell organism has radius ~31.7;
  organisms touch at `P.rmin[1]` = 68. Herds hold their organisms on a ring of `11 + 11n` with a padding of 4, so a 3-organism
  herd has radius ~80 (with 4-cell organisms); herds touch at `P.rmin[2]` = 180.
  Herds are drawn with a **double border** (outer ring plus a thinner inner ring). Where catalysis can turn them, organisms and
  herds carry an outlined **rotation knob** on the rim (organisms ~22 % of their radius, herds ~14 %), and every cell, of
  any colour, a **handle**: a short line sticking out of the rim (`HANDLE` in `src/render/renderer.ts`). Handles are only
  drawn: they don't collide and can't be clicked.
- Grammar: 4 colours at every level (light blue, purple, red, green). Each colour of organism and herd has 2 recipes (realisations), built from `COMPOSITION` (default `'same'`: own colour only, 4 / 3 cells and 3 / 2 organisms). **Generation always uses recipe 0**; recipe 1 appears only via the debug swap.
- `herds` herds (default 8; they cycle through the four colours), `lone` lone organisms (default 22; skipped if cells inside organisms would exceed 380), then `free` loose cells (default 170). Defaults live in `DEFAULTS` in `src/config.ts`. Each starting herd has 3 organisms of 4 cells (recipe 0 of `COMPOSITION`). With 8 herds that gives 46 organisms (24 in herds, 22 lone) and ~354 cells at the start (seed 42: 354 cells, 46 organisms). Tests check the loose-cell count and the cap over 32 seeds. More loose cells means more crowding: at seed 42 about 5 organisms died in 3 min with 120 loose cells (2 with 50, 9 with 200), measured with the earlier, larger organisms and smaller cells.
- The laws (3×3 cell, 3×3 organism, 2×2 herd matrices, cruise speeds and turn rates) are drawn from the seed, so each seed is a different "physics".
- **Same-colour attraction (`same`):** the cell law matrix is drawn per seed, so for roughly half the seeds' cell types same-colour cells attract (the values depend on the seed). With `same=0` (default) any positive same-colour entry is set to 0. Similarity (`similar`) is a separate, opt-in attraction and is not affected.
- Interaction kernel is particle-life style: repulsive core below `rmin`, matrix-weighted triangular kernel up to `rmax`.
- **Free cells feel all cells at full strength.** They sit in no unit, so there is no boundary to leak across. This makes them drift into organisms and cause crowding. Without it nothing ever got stressed and the goal never came into play.
- Collision repulsion is always full strength (it is physical contact, not a "law"). It also acts **between levels** (see Mechanisms).
- `eps` scales (a) the matrix between non-sibling same-tier entities and (b) the push-back of members on their parent. There is no direct cell ↔ organism-centre force.
- Only free (top-level) organisms and herds self-propel (cruise along their heading, which turns at a per-kind rate). Members are carried by springs.
- The hormone threshold is 0.25. Health decays at 0.15 × excess per s and recovers at 0.03 per s. In a 3-min probe (seed 42, no interaction) about 3 organisms died.
- A herd dissolves when it has no organisms left. An organism emptied by detaching dies with `cause: "empty"`.
- **Size bands** (`org`, `herd`): a membrane holds together with `[min, unstable)` cells (default 2–4), a haze with
  `[min, unstable)` membranes (default 2–3). Outside its band (a part too many, or only one left) a composite **bursts at once**,
  in the same tick, into its free parts (`cause: "size"`). There is no size-based health drain: organism health still falls with
  the hormone, and herd health stays full. Generated sizes (`COMPOSITION.sizes`) are clamped into the bands; `'custom'` counts are
  not, so keep them inside the bands or those wholes burst at the start. If a dragged whole bursts, the drag ends.
- **Join rule:** a free entity can join a parent one tier up if the parent is below its unstable size (5 cells / 4 organisms by default, so a participant can over-fill it by one and make it burst) and the entity's type appears in *any* recipe of the parent's species/kind. A bound pair joins together, so there must be room and a fitting type for both. It joins the nearest such parent within the two radii + 25 units. The join happens only when C is pressed while dragging (via the pure `findJoinTarget`) and is logged as an explicit `join` action.
- **Combine rule:** on C, if no parent takes the dragged entity, it and the loose same-tier things touching it (`findCombineGroup`, logged as `combine`) found a new parent one tier up, at their
  centroid. A bound member's partner must be in the group (pairs are never split). Its species/herd kind must accept every type (each type appears in some recipe, as for join); among those, the
  recipe covering most of the founders' types wins, with ties going to the lowest kind and then the lowest recipe. Two or more founders are within the band by default; founding with more than the maximum (5+ cells, 4+ organisms) bursts at once. Combining is off in the flat condition.
- Dragging translates the entity and its whole subtree to the pointer. The dragged entity is held still (velocity 0) while held. At most one `dragMove` is logged per frame.
- Selection is logged as an action but does not change the world. There are no time controls (pause / speed) or
  isolation; they were removed, along with their `speed` and `isolate` actions. Data files recorded before that removal no
  longer replay (the world state lost its `isolated` field).
- **Flat condition:** cells are re-scattered at random (not at their hierarchical positions). The "single uniform matrix" is **all zeros**: a probe showed that any positive uniform attraction (even 0.02–0.05) makes clumps where 77–100 % of close pairs persist over 20 s, contradicting "groups never stabilise". At 0, pairings are transient (~40 %). Flat cells get more random motion (60 vs 30).
- Flat health regions: 6 circles (r = 230) on a 3 × 2 grid. Region stress is the smoothed cell count inside divided by the count expected under uniform spread. Health falls when that ratio exceeds 1.5.

**Mechanisms** (`flash` and `catalysis` on by default; `lock` and `similar` off by default)

The rules are kept in `DYNAMICS` in `src/sim/world.ts`. Lock & key and catalysis act at **every level** and, depending
on the size-pair chances, also between free-standing things of **different** sizes (see "Size-pair chances"). Below, "same level"
describes same-size pairs; different-size pairs follow the same encounter rules.

**Bumps** (`bumps`, always on in the app: `DEFAULTS.bumps`). Two free-standing things of **any colours and sizes** are
**near** when the gap between their edges is below `rangeMargin` of the smaller one (10 / 20 / 60 units for cells /
organisms / herds). The moment they come near, also while one is being dragged, a **white line links them**. If their
colours have a rule (purple + green, light blue + red), the dice are rolled with the chance of their size pair; for other
colours nothing can happen.
- **Cooldown, per thing:** after a line, whatever its result, **neither of the two** can get another line for
  `cooldownTicks` (4 s), with each other or with anything else. After that they roll again if still near. A thing near
  several others meets the **nearest** one. A thing's cooldown doesn't apply to its parts. A bound lock & key pair gets no
  lines with each other.
- **Parts of a whole** always touch, so they get no line. If their colours have a rule (mixed recipes only), they roll
  every 4 s too. A part never interacts with a loose thing or with a part of another whole.
- Rolls use the seeded random generator in a fixed order, so runs replay exactly.

**What participants see.** The line grows out from the middle and pulses for `revealTicks` (0.4 s), then the result shows:
- **flash:** the line fades and the green thing **flashes** (pulses toward white, twice a second, with a glow around it) for `effectTicks` (3 s);
- **catalysis:** the line fades and the red thing **spins** for `effectTicks` (3 s), then stops;
- **lock & key:** they **snap together** and the line tightens into the bond. A dragged one's partner comes along;
- **failure**, no rule, or the pair left range before the reveal ended: the line **breaks**. The two halves pull back and fade.

When an organism or herd that is hovered over (so its parts show) flashes, its background, outline and the glow pulse. Its
parts keep their colour: the whole flashes, not they.

Lines are always white (black in the `abstract` skin, whose background is light), so they don't give away which colours
react. Flash and spin run their full time even if the two separate. The cooldown is
longer than the effect, so there is always a pause of at least 1 s before the same thing can flash or spin again.

Each result is logged as an `encounter` event, except bumps between colours without a rule.

**Logs recorded before `bumps`** have none in their header and replay with the old rule: only colours with a rule meet, a
pair rolls once and must move apart (`apartMargin`: 20 / 40 / 120) before it can roll again, siblings roll once, and spin
lasts while the two stay near and then winds down over ~2 s.

| mechanism | rule | chance per encounter (cells / organisms / herds) | other settings |
|---|---|---|---|
| flash | A purple thing makes a green one **flash** for 3 s, if the roll succeeds. Never the reverse; no pull beforehand, no sticking | **90 % / 50 % / 10 %** (lock & key's; same size, w ≤ ½) | – |
| lock & key | A purple and a green thing **bind** when two free, unbound ones of the same level come near and the roll succeeds. Before that, two free, unbound ones **pull gently together** (within 40 / 90 / 260 units; strength 50 / 20 / 8 at contact; needs `move=1`). The pull stops once their encounter has been rolled. A spring holds a bound pair touching, and it is dragged as one. It lets go after 12 s, or earlier with Shift-drag. Inside a whole (possible only with mixed recipes), unbound purple and green members pair up. A pair stays attached when it joins or combines, and sits together on its parent's ring. A bound cell **mildly pushes away other cells** within 30 units, so pairs don't clump | **90 % / 50 % / 10 %** (same size, w ≤ ½) | bond spring 60 / 30 / 8; every bond lasts 12 s |
| catalysis | A light blue thing near a red one of the same level makes the red one **spin** for 3 s, if the roll succeeds. A spinning cell turns its shape and handle; a spinning organism or herd turns its ring of members, with a rim dot showing its orientation. Inside a whole (mixed recipes only), a catalyst and its target sit together | **50 % / 90 % / 10 %** (same size, w ≤ ½) | spin 3 / 3 / 1 rad/s |
| similarity | like types attract, unlike types repel, with the same kernel as the laws. Purple–green pairs are exempt from the repulsion while lock is on | – (a force, always on where switched on) | gain 45 / 18 / 20 |

The encounters already rolled for are world state (`contacts`). Like `bond` and `spin`, they are hashed and in snapshots.
Bond, spin and the ends of the effects are entity state (`bond`, `spin`, `spinUntil`, `flashUntil`, `coolUntil`) and are hashed.
Similarity needs `move=1` (it is a force); flash, lock & key and catalysis also work with `move=0`.

**Building only on C.** Dropping things together never builds anything. It just lets them meet, so a participant can see
whether two cells lock, or whether one organism sets another spinning. Pressing **C while dragging** builds:
1. if the dragged thing touches a compatible parent one level up (`findJoinTarget`, within the two radii + 25), it joins it;
2. otherwise it and every loose same-level thing touching it, and so on outward (`findCombineGroup`; gap < 8 for cells,
   < 20 for organisms), each with its bond partner, found a new parent one level up (`combine{ids}`);
3. otherwise nothing happens; the dragged thing flashes red and `combine_refused` is logged.
After a successful C the drag carries on with the whole it is now part of.

**Collision between levels.** Free-standing things of different levels can't overlap: a loose cell can't pass through an
organism or a herd, and a lone organism can't pass through a herd. The push (40 per unit of overlap) is shared by mass
(number of cells inside), so a cell bounces off a herd rather than shoving it. Members are protected by their
free-standing ancestor's outline. Same-level collision is unchanged.

**What this does to the rest of the world** (probe: 10 seeds × 2 min, default dials, laws on, before → after this change; measured with the earlier, smaller starting world of 6 lone organisms and 120 loose cells):
- loose cells can no longer get into organisms or herds, so crowding mostly stops. Organism deaths fell from 3.6 to 0.6 per
  seed and time above the hormone threshold from 7.9 % to 0.8 %, so the health goal is now mostly quiet;
- organisms from different units met 13.6 times per seed (was 18.6), as lone organisms now stop at herd edges
  (`movement=random`: 6.9, was 12.2);
- with lock on, the largest loose-cell clump averaged 3.3 cells, max 10 (was 6.4, max 32).

**Still world and reveal**
- `move=0` (optional; drifting is the default) turns off everything that makes things wander: self-propulsion and turning, the same-tier law matrices, free-cell
  noise, stress jitter and repulsion, and herd-density drift. Contact repulsion, springs, walls and damping stay, so joined or
  combined members still slide into their slots and things don't overlap. Stress, hormone and health are still computed, so
  crowding that participants cause can still harm organisms. The `move=0` world is still a deterministic mode with its own
  hashes.
- `reveal=1` (default): a top-level organism or herd is drawn as a solid patch of its colour, and its parts aren't drawn. It opens and shows
  everything inside it while anything in it is hovered or selected. Hit-testing is unchanged. Cell stress colouring
  is only visible on open things.

**Display**
- Size always tracks level: what is drawn is the physical size (the old `size=irrelevant` condition was removed). Herds have a faint solid boundary.
- Stress cue: a stressed cell darkens (up to 55 % toward black) and flickers as the noisy hormone signal approaches 0.6. It no longer turns red, because red is now an element colour.
- Health bar above each organism (green → red), and above each region in the flat condition. None on organisms or herds in `composition=no`.
- Biology skin: dark background, translucent cells with a type-specific nucleus (dot / triangle / hexagon), wobbly membranes. Abstract skin: light background, solid circle / triangle / hexagon glyphs, plain outlines.
- Membrane wobble is cosmetic and render-only (it does not touch the sim).

**Interaction and UI**
- Selection: the first click selects the deepest hit (lowest tier, nearest centre). Clicking the same spot again climbs to the parent; past the top it wraps back to the deepest. Clicking empty space clears the selection.
- A click becomes a drag after 4 px of movement. Dragging starts only if the pointer went down on the selection or one of its parts; otherwise it does nothing (no panning: the arrow keys move the view).
- Inspect panel (debug only) "size" is the on-screen radius in world units; "speed" is world units per second.
- Report text edits are logged on `change` (blur / Enter), not per keystroke. The notepad is logged when typing pauses for 2 s, when it is hidden, and at the end.
- Report is untimed (Next / Finish buttons). Explore uses wall-clock time and keeps counting while paused.
- Hash every 1 s and snapshots every 10 s are in **sim time** (ticks), so pausing does not create redundant snapshots.
- The session (world + log) is created when the instructions finish, so `t_ms = 0` is the start of the sandbox.
- The default seed is random (`Math.random` in `config.ts`, not in `sim/`) and is recorded in the header.

## Known limitations

- `localStorage` is ~5 MB; a long session with many snapshots may exceed it. The backup then fails silently (the download still works; the jsPsych trial records `backup_saved`).
- Tested headless in Chromium only (Playwright). Not yet checked in Firefox/Safari, on touch devices or on small screens.
- Headless Chromium draws at ~30–50 fps with software rendering. A normal GPU browser should be at 60.

## Next steps

- Server/database for data upload; Prolific integration (PID, completion code, return URL).
- Scoring of the report (coding scheme for the open answers; automated matching of the token rules to `DYNAMICS` / `COMPOSITION`).
- Prediction challenges (e.g. "where will this herd be in 5 s?") to measure level-specific understanding.
- Audio, gaze tracking (out of scope for v0).
- Art polish; accessibility (colour-blind-safe palettes, keyboard selection).
- Tune dynamics per seed (some seeds are calmer than others) and pick a fixed seed set for the study.
- Richer join/combine recipes (e.g. recipe-exact founding).
- Seed-drawn or URL-configurable dynamics tables (currently fixed in `DYNAMICS`).
- Compress logs (delta snapshots) to stay within storage limits for longer sessions.
