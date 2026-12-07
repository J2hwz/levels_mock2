   # Code guide: TypeScript for JavaScript readers, and a tour of the code

This guide is for anyone who knows JavaScript and wants to read this repository comfortably.

- **Part 1** is a TypeScript cheat sheet. Every example in it comes from this codebase.
- **Part 2** is a lightly annotated tour of the main files: what each one does, and how the important functions work.

For URL parameters, the log format and defaults, see `README.md`. For the rules a change must follow, see `CLAUDE.md`.

---

# Part 1: TypeScript cheat sheet

## What TypeScript is

TypeScript (TS) is **JavaScript with type annotations**. You write `.ts` files that are ordinary modern JavaScript plus
labels saying what kind of value each thing holds. Two tools then handle those labels:

1. **The type checker (`tsc`).** `npm run build` runs `tsc --noEmit` first. It reads the labels and reports mistakes,
   such as a misspelled field, a missing argument, or a string passed where a number is expected. It does not produce
   any files.
2. **The bundler (Vite).** Vite strips the labels out and serves or bundles plain JavaScript to the browser.

So **types never change what the code does at runtime**. If you deleted every annotation by hand, the program would
behave exactly the same. The annotations exist for the reader, the editor and the checker.

> Rule of thumb when reading: **anything after a `:`, and any `interface` / `type` block, is a label.** You can skim
> past them and still read the logic as plain JS.

## Central elements

### 1. Annotations on variables, parameters and return values

```ts
// src/sim/world.ts
export function band(c: SimConfig, tier: Tier): readonly [number, number] {
  return tier === 1 ? (c.org ?? DEFAULT_ORG) : (c.herd ?? DEFAULT_HERD);
}
```

This reads as: `band` takes `c` (a `SimConfig`) and `tier` (a `Tier`), and returns a read-only pair of numbers.
In plain JS it would be `export function band(c, tier) { ... }`.

```ts
let selected = -1;               // type inferred: number (no annotation needed)
let layout: Layout = computeLayout(state);   // annotated explicitly
const events: SimEvent[] = [];   // an array of SimEvent
```

TS **infers** most types, so annotations appear mainly on function signatures and empty starting values like `[]`.

### 2. `interface`: the shape of an object

```ts
// src/sim/world.ts (shortened)
export interface Entity {
  id: number;
  tier: Tier;
  type: number;
  alive: boolean;
  x: number;
  y: number;
  /** -1 = belongs to nothing */
  parent: number;
  children: number[];
  bond: number;
  spin: number;
  // ...
}
```

An interface describes which fields an object has. It produces **no code at all**: it's documentation the checker
enforces. In JS you'd write a comment saying "an entity has id, tier, ...". Here the comment is checked. The
`/** ... */` comments above fields show up when you hover the field in VS Code.

### 3. `type` aliases, union types and literal types

```ts
export type Tier = 0 | 1 | 2;                               // only these three numbers
export type ChanceMode = 'graded' | 'uniform' | 'none';     // only these three strings
export type Layout = (DisplayNode | undefined)[];           // array of DisplayNode-or-undefined
```

`|` means **"one of"**. A literal type like `'graded'` means exactly that string. If you mistype `chance: 'gradded'`,
the checker reports it. This is how the conditions stay safe.

`type` and `interface` are nearly interchangeable for objects. `type` is also used for unions and other shapes.

### 4. Discriminated unions: `Action` and `SimEvent`

This is the most important TS pattern in the repo:

```ts
// src/sim/world.ts
export type Action =
  | { kind: 'select'; id: number | null }
  | { kind: 'dragStart'; id: number; x: number; y: number }
  | { kind: 'join'; id: number; parent: number }
  | { kind: 'combine'; ids: number[] }
  | { kind: 'spawn'; tier: Tier; type: number; x: number; y: number }
  | { kind: 'remove'; id: number }
  // ...
```

An `Action` is one of several object shapes, told apart by the `kind` field. In a `switch (a.kind)`, TS knows which
fields exist in each `case`:

```ts
switch (a.kind) {
  case 'join':    // here TS knows a.parent exists
  case 'combine': // here TS knows a.ids exists
}
```

At runtime these are plain objects such as `{ kind: 'join', id: 12, parent: 4 }`. They're exactly what appears in the
log file under `"type": "action"`.

### 5. Optional fields `?:`

```ts
export interface SimConfig {
  hier: boolean;      // required
  laws?: boolean;     // optional: may be missing (undefined)
  cross?: number;
}
```

`?:` means the field may be absent. This repo has a convention: **missing means the old behaviour**, so old logs
without the field still replay. That's why the code checks things like `s.config.laws === false` rather than
`!s.config.laws`.

### 6. Tuples

```ts
export const DEFAULT_ORG: readonly [number, number] = [4, 6];
function slotPos(parent: Entity, k: number, n: number): [number, number] { ... }
```

`[number, number]` is an array of exactly two numbers, such as a point `[x, y]` or a band `[min, unstable)`.

### 7. `readonly`

```ts
lockPairs: [[1, 3]] as readonly (readonly [number, number])[],
export function step(s: WorldState, actions: readonly Action[] = []): SimEvent[]
```

`readonly` means "this code promises not to change it". Here, `step` won't modify the `actions` array you pass in.
It's checked only by the checker and doesn't freeze anything at runtime.

### 8. Classes with `private`, `readonly` and parameter properties

```ts
// src/log/logger.ts
export class Logger {
  readonly events: LogEvent[] = [];
  private readonly t0: number;

  constructor(
    readonly header: SessionHeader,
    private readonly tick: () => number,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.t0 = now();
  }
}
```

- `private`: only code inside the class may use it. This is a checker rule, unlike JS's `#private`.
- **Parameter properties**: writing `readonly header: SessionHeader` *inside the constructor's parameter list*
  creates the field and assigns it in one go. In JS this is:

```js
class Logger {
  events = [];
  constructor(header, tick, now = () => performance.now()) {
    this.header = header;
    this.tick = tick;
    this.now = now;
    this.t0 = now();
  }
}
```

The same pattern appears in `Session`, `InputController` (`private readonly canvas`, `private readonly host`) and the
jsPsych plugins.

### 9. Function types

```ts
private readonly tick: () => number              // a function with no arguments that returns a number
annotate: ((e: SimEvent) => Record<string, unknown>) | null = null;   // a function, or null
```

`(args) => ReturnType` in a type position describes a function's signature. It's not an arrow function.

### 10. Generics: types with a parameter

```ts
export function pick<T>(r: RngState, xs: readonly T[]): T { ... }   // works for any element type T
const contacts: Map<number, Encounter>                               // keys are numbers, values are Encounters
const done = new Promise<SandboxResult>((res) => (finish = res));   // a promise resolving to a SandboxResult
const partner = new Map<number, number>();
```

The `<...>` fills in a type parameter. Read `Map<number, Encounter>` as "a Map from number to Encounter". In JS these are
just `new Map()` and `new Promise(...)`.

### 11. `import type`

```ts
import type { Config } from '../config';
import { type Action, applyAction, createWorld } from '../sim/world';
```

`type` marks an import that's only a label. It's removed entirely from the JS. Here `applyAction` and `createWorld` are
real functions, and `Action` is only a type.

### 12. Casts: `as`, `as const`, `<const>`

```ts
const cfg = log.header.config as unknown as Config;   // "trust me, this is a Config"
const tier = (ms[0].tier + 1) as Tier;                // number -> Tier
crossMix: 'mean' as 'mean' | 'min' | 'max',           // widen the allowed values of a setting
(['graded', 'uniform', 'none'] as const)              // keep the exact strings, not just string[]
const info = <const>{ name: 'levels-sandbox', ... }   // same as `as const`, older spelling
```

`as` tells the checker to treat a value as a certain type. **It doesn't convert or check anything at runtime.**
`as unknown as X` is the "I know better" escape hatch. It's used where data comes from JSON, such as a replayed log.

### 13. Non-null assertion `!`

```ts
const [tx, ty] = pt.get(e.id)!;
```

A trailing `!` says "this isn't `undefined` or `null`, trust me". It's removed from the JS. Don't confuse it with the
JS `!x` (not), which comes *before* a value.

### 14. Type guards

```ts
function validId(s: WorldState, id: number | null | undefined): id is number {
  return typeof id === 'number' && id >= 0 && id < s.entities.length && s.entities[id].alive;
}
export function isTaskSuccess(task: TaskKey, e: SimEvent): e is Extract<SimEvent, { kind: 'encounter' }> { ... }
```

The return type `id is number` means: "if this returns true, treat `id` as a number from here on". At runtime it's an
ordinary function that returns a boolean.

### 15. Utility types

| Written | Means |
|---|---|
| `Record<string, unknown>` | an object with string keys and values of any type |
| `Pick<Config, 'hier' \| 'eps' \| 'seed'>` | only these fields of `Config` |
| `Partial<Config>` | `Config` with every field optional |
| `Extract<SimEvent, { kind: 'encounter' }>` | only the encounter variant of `SimEvent` |
| `typeof info` (in a type position) | "the type of the value `info`" |
| `SessionHeader['screen']` | the type of the `screen` field of `SessionHeader` |
| `keyof HTMLElementEventMap` | the union of that object's key names (`'click' \| 'pointerdown' \| ...`) |

`simConfigOf` in `config.ts` combines several of these:
`Pick<Config, 'hier' | 'eps' | 'seed'> & Partial<Config> & { laws?: boolean }` means "must have hier, eps and seed;
may have any other Config field; may also have an old-style `laws` boolean".

### 16. `unknown` vs `any`

- `unknown`: "could be anything; you must check before using it". It's used for log payloads (`payload: unknown`).
- `any`: "could be anything; stop checking". This repo **doesn't use `any`**, which is part of why the checker can
  be trusted.

## How TypeScript adds to JavaScript: quick table

| TypeScript | Plain JavaScript equivalent |
|---|---|
| `function f(x: number): string { ... }` | `function f(x) { ... }` |
| `let a: number[] = []` | `let a = []` |
| `interface Entity { ... }` / `type Tier = 0 \| 1 \| 2` | *(nothing: a comment, at most)* |
| `import type { X } from './x'` | *(removed)* |
| `value as Config` / `value!` | `value` |
| `constructor(private readonly host: InputHost) {}` | `constructor(host) { this.host = host; }` |
| `private`, `readonly`, `public` | *(removed; `#private` is the JS feature for real privacy)* |
| `new Map<number, Encounter>()` | `new Map()` |
| `export const DYNAMICS = { ... }` | the same |
| *(the logic: loops, if, math, classes, async/await)* | the same |

Everything else in the files is JavaScript.

## Operators

### TypeScript-only (they appear in type positions and vanish from the JS)

| Operator | Meaning | Example |
|---|---|---|
| `x: T` | x has type T | `tier: Tier` |
| `f?: T` | optional field or parameter | `cross?: number` |
| `A \| B` | union: A or B | `number \| null` |
| `A & B` | intersection: both A and B | `Pick<...> & Partial<Config>` |
| `T[]` / `readonly T[]` | array of T | `number[]` |
| `[A, B]` | tuple | `[number, number]` |
| `<T>` | generic parameter | `pick<T>`, `Map<K, V>` |
| `x as T` | cast | `(ms[0].tier + 1) as Tier` |
| `x!` | not null / undefined | `pt.get(e.id)!` |
| `x is T` | type guard return | `id is number` |
| `keyof T`, `typeof x`, `T['f']` | type operators | see table above |
| `satisfies T` | check without casting | *(not used in this repo)* |

### Modern JavaScript you'll see a lot, which is easy to mistake for TS

These are **real JavaScript** and stay in the output:

| Operator | Meaning | Example from the repo |
|---|---|---|
| `a ?? b` | `b` if `a` is `null`/`undefined` (unlike `\|\|`, keeps `0` and `false`) | `c.org ?? DEFAULT_ORG` |
| `a?.b` | `undefined` instead of an error if `a` is null/undefined | `q.get('pairs')?.trim()` |
| `...x` | spread / rest | `{ ...cfg, herds: 0 }`, `events.push(...applyAction(s, a))` |
| `const [a, b] = ...` / `const { x } = ...` | destructuring | `const [x, y] = placeAwayFrom(...)`, `const { hier, eps } = s.config` |
| `(x) => ...` | arrow function | `(e) => e.alive` |
| `` `...${x}...` `` | template string | `` `Task ${i + 1} of ${n}` `` |
| `c ? a : b` | ternary (often chained) | `tier === 1 ? P.nSpecies : P.nHerdKinds` |
| `x >>> 0` | to an unsigned 32-bit integer | `seed >>> 0` in `rng.ts` |
| `x \| 0` | to a signed 32-bit integer | `(r.s + 0x6d2b79f5) \| 0` |
| `Math.imul(a, b)` | 32-bit integer multiply | random numbers and hashing |
| `a & B`, `a \|= B` | bit flags | `enc.rules \|= RULE_LOCK`, `if (enc.ok & RULE_LOCK)` |
| `1_000_000`, `60_000` | digit separators | `PAIR_KEY = 1_000_000` |
| `0x6d2b79f5` | hexadecimal number | constants in rng/hash |
| `for (const [k, v] of map)` | iterate a Map | `for (const [key, enc] of s.contacts)` |
| `class X { field = 1 }` | class fields | `x = P.worldW / 2` in `Camera` |

## Practical reading tips

- **Hover** any name in VS Code to see its type and its `/** doc comment */`. **Cmd-click** (Go to Definition) jumps to
  where it's defined. **Shift-F12** (Find All References) shows who uses it.
- When an annotation is long, read only the parameter names and the function body.
- After editing a `// TUNE:` value or a default, run `npm run build`. If you made a typo or used the wrong kind of value,
  it tells you which line.
- Red squiggles in the editor are type errors. They show what `npm run build` would complain about.

---

# Part 2: Annotated tour of the code

## The big picture

```
src/main.ts               parseConfig(URL) -> run(cfg)
  experiment/timeline.ts  builds the jsPsych trial list; one Session (world + log) per sandbox trial
    SandboxPlugin.ts      jsPsych trial that calls runSandbox(...) and waits for it to finish
      sandboxApp.ts       mounts the screen, runs the fixed-tick loop and the phases
        render/input.ts       pointer + keys -> Action objects
        log/session.ts        Session.act(action) / Session.tick()  -> everything is logged here
          sim/world.ts        applyAction(state, action) / step(state)  -> the deterministic simulation
        render/layout.ts      world -> circles on screen
        render/renderer.ts    draws them with Pixi
        ui/*                  notepad, report questions, controls box, banner, ranking
replay.ts                 re-runs a saved log through sim/ and checks the hashes
```

**One pass through the loop** (about 30 times per second of sim time):

1. A click or drag becomes an `Action` object (`render/input.ts`).
2. `session.act(action)` logs it, then `applyAction` changes the world.
3. `session.tick()` calls `step`, which advances the world by 1/30 s and returns events (a bond formed, an organism
   died). Events are logged, and a hash of the whole world is logged once per second.
4. `computeLayout` turns the world into circles, and `renderer.draw` paints them. The renderer only **reads** the world.

The split that matters most: **`src/sim/` is pure.** It has no DOM, no graphics and no `Math.random`. Given the same
seed and the same actions it always gives exactly the same result. That's what makes replay possible.

---

## `src/main.ts`: entry point (8 lines)

```ts
const cfg = parseConfig(window.location.search);  // read ?seed=..&hier=.. from the URL
run(cfg);                                           // start the jsPsych timeline
```

---

## `src/config.ts`: the experiment's settings and URL parsing

- **`Config`** (interface): every setting the app uses, such as `hier`, `composition`, `movement`, `chance`, `cross`,
  `pairs`, `seed` and `short`. Hover a field to read what it does.
- **`DEFAULTS`** (`// TUNE:`): the values used when the URL doesn't give one. **This is the place to change a default.**
- **Small parsers** `count`, `bool`, `onOff`, `levels`, `band` turn a URL string into a safe value, or the default.
- **`parseConfig(search)`** reads each URL parameter with `URLSearchParams` and builds the `Config` object. Things to note:
  - no `seed` in the URL → a random seed (`seedFromUrl: false`);
  - `cross` not given → `DEFAULTS.cross`, or if that's `null`, drawn from the seed (`crossFromSeed`);
  - `pairs=draw` → the six size-pair chances are drawn here (`drawPairChances(seed, total, cap)`) and stored in the
    config, so they're written to the log header.
- **`simConfigOf(c)`** picks out the part the simulation needs and renames two fields: `movement` → `laws`
  (true/false) and `composition` → `compose`. It also accepts old log headers that still have `laws`, so they replay.

---

## `src/experiment/timeline.ts`: the order of the experiment

`run(cfg)` builds the list of jsPsych trials and starts it:

```ts
jsPsych.run([welcome, tutorialIntro, ...tutorialTrials, instructions, sandbox,
             genIntro, ...taskTrials, ...rankingTrials, end]);
```

- **`buildSession(cfg)`** creates a `Session` (a fresh world plus its log), with browser details for the log header.
- **Tutorial trials**: one per step from `tutorialSteps(cfg)`. Each creates its own small world in `on_start`
  (`herds: 0, lone: 0, free: 0, move: false, lock: false, catalysis: false`) and stores it in `tutorial[]` in
  `on_finish`.
- **`instructions`**: in `on_finish` the **main session** is created (`session = buildSession(cfg)`), so the
  6-minute world starts fresh when Explore starts.
- **`sandbox`**: the Explore + Report trial. It gets the session through `getSession: () => session`. A function is used
  because `session` doesn't exist yet when the list is built.
- **Task trials**: one per `GEN.order` entry, each in an empty world with the same seed. After each, `saveBackup` stores
  everything in local storage.
- **Ranking trials**: only when `cfg.hier`, in an order from `questionOrder(cfg.seed)`.
- **`end`**: the Download button calls `download(session, tasks, tutorial)`, which builds the data file:
  the main log, plus `tutorial: [...]` and `generalisation: [...]`.

---

## `src/experiment/SandboxPlugin.ts`: connects jsPsych to the sandbox

A jsPsych plugin is a class with a static `info` (its parameters) and a `trial()` method. This one just waits for
the sandbox to finish:

```ts
async trial(display_element, trial) {
  const result = await runSandbox(display_element, trial.getSession(), trial.config, task, tutorial);
  display_element.innerHTML = '';
  this.jsPsych.finishTrial({ ...result });   // final_hash, final_tick, n_events, backup_saved
}
```

`RankingPlugin.ts` follows the same pattern for the ranking questions.

---

## `src/experiment/sandboxApp.ts`: the app itself (the screen, the loop and the phases)

`runSandbox(root, session, cfg, task?, tutorial?)` returns a **Promise** that resolves when the participant finishes.
It has three modes:

- **main**: Explore, then Report;
- **task**: a generalisation task (`task` set);
- **tutorial**: a practice step (`tutorial` set).

Reading it top to bottom:

1. **DOM skeleton.** It creates `<div>`s with the helper `h(tag, attrs, ...children)` from `ui/dom.ts`: stage, side
   panel, banner, Controls box, notepad, and the HUD (debug only).
2. **Renderer and viewing window.** `Renderer.create(stage, skin)` creates the Pixi canvas. `ViewMask` blurs
   everything outside the viewing window.
3. **`session.annotate`.** Every logged sim event gets `inView: true/false`. This is annotation only, and replay
   ignores it.
4. **`act(a)` and `select(id)`.** These wrap `session.act`. In tutorial mode they also record progress (dragged far
   enough, spawned something, ...) and call `checkTutorial()`.
5. **`InputController`.** It's given a `host` object of callbacks (`act`, `select`, `refused`, `setHover`, `viewKey`),
   so the input code never touches the world directly.
6. **Palettes and drop.** `shuffledTokens(seed, salt, tiers)` gives the picture order (logged as `palette_order`).
   Dropping a picture on the canvas converts the screen position to world coordinates
   (`camera.screenToWorld`), then calls `act({ kind: 'spawn', tier, type, x, y })`.
7. **Phases.**
   - `enterPhase(0)` starts Explore.
   - `enterPhase(1)` starts Report: `enterReportMode()` stops input, hides the world and opens the notepad.
   - `startTask()` and `startTutorial()` set up the other two modes. A tutorial step places its practice things with
     logged `spawn` actions from `setupActions(...)`.
   - `nextPhase()` runs when the banner button is clicked.
8. **The loop: `frame()`.** Pixi calls it once per screen frame:

   ```ts
   acc += dt;                                    // real time since the last frame (ms)
   while (acc >= TICK_MS && n < MAX_TICKS_PER_FRAME) {
     const evs = session.tick();                 // advance the sim exactly 1/30 s
     // once a second: log view_stats; in task mode: check isTaskSuccess(task, e) on the events
     acc -= TICK_MS; n++;
   }
   layout = computeLayout(state);
   renderer.draw(state, layout, { selected, hovered, ... });
   // timers: Explore ends after cfg.exploreMs, a task after GEN.durationMs
   ```

   This is a **fixed-timestep loop**. The simulation always moves in equal 1/30 s steps, whatever the screen's frame
   rate. That's why a replay gives identical results. If the browser falls behind, at most 8 ticks run per frame and
   the rest of the time is dropped.
9. **Timers.** `view` is logged every 250 ms, and a local-storage backup is saved every 10 s.
10. **`end(reason)`.** It logs the final events (`final_state`, `task_end`, ...), calls `session.end()` (final hash
    and snapshot), removes everything from the page, and resolves the Promise.

---

## `src/log/session.ts` and `src/log/logger.ts`: where everything gets logged

**`Logger`** holds a list of events, each `{ t_tick, t_ms, type, payload }`. `toJSON()` gives `{ header, events }`,
which is the shape of the data file.

**`Session`** owns the world and the logger. All changes go through it:

```ts
act(a)  { log('action', a); evs = applyAction(state, a); log each event; }
tick()  { evs = step(state, []); log each event;
          every 30 ticks  -> log('hash', hashWorld(state))
          every 300 ticks -> log('snapshot', snapshotWorld(state)) }
end()   { log('snapshot'); log('session_end', { tick, hash }) }
```

The constructor creates the world (`createWorld(simConfigOf(config))`) and writes the header: app version, git hash,
seed, the full config, user agent and screen size.

---

## `src/sim/world.ts`: the simulation (1,750 lines)

This file is a third of the code. It reads more easily in sections.

### a) Settings blocks (`// TUNE:`), roughly lines 80–425

| Block | Contents |
|---|---|
| `DYNAMICS` | lock & key pairs (`[[1, 3]]` purple + green), catalysis (`[[0, 2]]` light blue → red), chances per level, bond time (`bondTicks: 360` = 12 s), ranges (`rangeMargin`, `apartMargin`), spring strengths, spin speed |
| `COMPOSITION` | what makes up what (`mode: 'same'`), and how many members per recipe |
| `PAIR_RULES` | optional fixed entries for the "laws" matrices (`null` = drawn from the seed) |
| `P` | physics: world size 2400 × 1600, cell radius, damping, interaction ranges, springs, stress/hormone/density settings, random-walk strength |

Per-level arrays are always `[cells, organisms, herds]`.

### b) Data types

- **`Entity`**: one struct for cells, organisms and herds alike. `tier` says which, `parent` / `children` link the
  levels, and `bond` is the lock & key partner (-1 = none).
- **`WorldState`**: everything the future depends on: `tick`, `rng`, `entities` (the index equals the id; dead ones stay
  with `alive: false`), `grammar` (recipes), `laws` (interaction matrices), `drag`, and `contacts` (encounters already
  rolled for).
- **`Encounter`**: `{ rules, ok, done, tick }`. These are bit flags: `RULE_LOCK = 1` and `RULE_CAT = 2`.
- **`Action`** and **`SimEvent`**: the discriminated unions described in Part 1.

### c) Helpers

- `ringRadius`, `naturalRadius`: how big a thing is (it grows with its number of members).
- `ringUnits`, `memberTargets`: where each member sits on its parent's ring. Bound pairs and catalyst + target pairs
  share one place.
- `descendants`, `ancestors`: walk down or up the parent links.
- **`chanceOf(c, rule, ta, tb)`**: the chance that an encounter between a size-`ta` and a size-`tb` thing fires
  `rule`. With drawn pair chances it's just a table lookup:
  `c.pairChance[rule][pairIndex(ta, tb)] / 100`. Otherwise it uses the `chance` / `cross` formula in the comment above
  the function.
- `lockOn`, `catalysisOn`, `crossOn`: is this mechanism active at this level, or across sizes?

### d) `createWorld(config)`: building the starting world

```ts
const rng = makeRng(config.seed);          // the one random stream
const grammar = makeGrammar(rng, config);  // recipes: which cells make which organism, etc.
const laws = ... makeLaws(rng) ...;        // always drawn (keeps the random stream identical), zeroed if laws=false
// place herds (cycling through the 4 colours), then lone organisms, then loose cells, all from rng
if (config.hier) return s;
// flat condition: the same cells, scattered, no parents, plus fixed health regions
```

Note that the laws are **always drawn** and then switched off if needed. If they weren't, the random numbers that
follow would shift, and the same seed would give a different world in the two movement conditions.

### e) `applyAction(s, a)`: a participant's action

A `switch (a.kind)` with one case per action:

| `kind` | What it does |
|---|---|
| `dragStart` / `dragMove` / `dragEnd` | sets `s.drag`, moves the thing (and everything inside it, and its bond partner) to the pointer |
| `detach` (Shift-drag) | a part leaves its whole, taking a bound partner along; a free thing lets go of its partner |
| `join` | the dragged thing becomes a member of the whole it touches (`adopt`), then `pairWithin` rolls lock & key among the members |
| `combine` (C) | `foundParent`: creates a new organism or herd at the group's centre and adopts the group |
| `spawn` | adds a new element; a larger one arrives already made of its recipe parts |
| `remove` (Delete) | kills the thing and everything inside it; a whole left empty dissolves |
| `select` | nothing (it's logged, but doesn't change the world) |

`composition=no` (`s.config.compose === false`) blocks `detach`, `join`, `combine` and removing a part.

### f) `step(s)` → `advance(s, events)`: one tick (1/30 s)

`advance` collects a **force** `(fx, fy)` for every entity, then moves them all at once. The numbered comments in the
code match these steps:

| Step | What happens |
|---|---|
| **0** | Bonds whose time is up let go (`bondUntil`). |
| **0a** | Forget encounters that are over, because the pair moved apart beyond `apartMargin` or one joined a whole. They can roll again later. |
| **0b** | Lock & key inside wholes: unbound purple + green members of the same whole roll once (`pairWithin`). |
| **0c** | **New encounters.** Every pair that just came within `rangeMargin` and qualifies (lock pair, or catalyst + target) rolls `rand(s.rng) < chanceOf(...)` once. The result goes into `s.contacts`. First same-size pairs, level by level, then different-size pairs of free-standing things. Pairs are visited in ascending id order, so a replay rolls identically. |
| **0d** | **Results take effect** after `revealTicks` (0.4 s, while the link line shows). A successful lock binds and snaps the two together. A successful catalysis marks the target as "touched" so it spins. An `encounter` event is logged either way (`ok: true/false`). |
| **1** | **Same-level forces**: contact repulsion when too close, the seed-drawn laws (`K[a.type][b.type]`; things in different wholes feel only `eps` of it), similarity, the gentle pull between lock partners, and crowding for cells. |
| **1b** | **Collisions between levels**: a loose cell can't pass through an organism, and the push is shared by mass. |
| **2–3** | **Causation across levels.** Cell stress (crowding) → the organism's hormone (the mean of its cells) → each cell reads a *noisy* copy of the hormone and jitters if it's high (**downward causation**). Herd density → each organism reads a noisy copy and drifts in or out. |
| **4** | **Springs** pull each member toward its place on the parent's ring (the parent feels `eps` back). Bound pairs are held touching by a spring. |
| **5** | Self-propulsion of free organisms and herds (laws on), random walk (free cells always; everything with `movement=random`), and soft walls. |
| **6** | **Integrate**: spin (full speed while catalysed, then decaying), `velocity = velocity * damping + force * dt`, a speed cap, `position += velocity * dt`. Things held by the pointer don't move on their own. |
| **7** | **Health**: an organism or herd outside its size band (or an organism under stress) loses health, and falls apart at 0 (`organism_death` / `herd_dissolved` events). Flat condition: region health instead. |

Finally `s.tick++`.

### g) `snapshotWorld(s)`

A deep copy of the world as plain JSON, written into the log every 10 s and at the end.

---

## `src/sim/rng.ts`: the only source of randomness

`makeRng(seed)` returns `{ s: seed }`. `rand(r)` is the *mulberry32* generator: a few integer operations update `r.s` and
return a number in [0, 1). Because the state is one number stored in the world, the hash covers it, and a replay that
starts from the same seed draws the same numbers. Also in this file:

- `randInt`, `randRange`, `gauss` (approximately normal);
- `hash01(seed, salt)`: one random number from the seed **without** using up the world's stream. It's used for `cross`
  and palette orders.

## `src/sim/dmath.ts`: deterministic sin/cos

`Math.sin` can differ in the last digit between Chrome and Node, which would make browser logs fail to replay.
`dsin`, `dcos` and `dhypot` use only `+ - * /` and `Math.sqrt`, which every engine computes identically.
**Inside `sim/` always use these.** A test enforces it.

## `src/sim/hash.ts`: fingerprint of the world

`hashWorld(s)` feeds every number that matters (tick, rng state, every entity's fields, contacts, regions) into two FNV
hash lanes and returns 16 hex characters. If anything differs by even one bit, the hash differs. The `if` lines for
`bondUntil` and `heading` hash those fields only in worlds that use them, so old logs keep their hashes.

## `src/sim/pairs.ts`: drawn size-pair chances (`pairs=draw`)

There are six size pairs: cc, oo, hh, co, ch, oh (`PAIR_ORDER`).

- `drawSix(r, total, L)` draws six whole numbers that add up to `total`, each at most `L`, with every such split
  equally likely. It uses a counting table from `countSplits`.
- `deal` shuffles them onto the six pairs.
- `drawPairChances(seed, total, cap)` does this once for lock & key and once for catalysis, from its own stream.
- `pairIndex(ta, tb)` maps two sizes to their position in `PAIR_ORDER`.

The analysis notebooks explain the maths.

## `src/replay.ts`: checking a log

```ts
const state = createWorld(simConfigOf(log.header.config));   // same start
// group logged actions by tick, collect logged hashes by tick
for (let t = 0; t < end.tick; t++) {
  step(state, actionsAt.get(t) ?? []);                       // same actions at the same ticks
  if (a hash was logged at state.tick) compare hashWorld(state) with it
}
```

`npm run replay -- file.json` runs this for the main session, each tutorial step and each task, and reports any
mismatches.

---

## `src/render/`: drawing and input (reads the world, never changes it directly)

- **`layout.ts`**: `computeLayout(s)` gives every live entity a circle `{ x, y, r }`. `hitChain` finds what's under the
  pointer, from the smallest thing to the largest whole.
- **`renderer.ts`**: the `Renderer` class (Pixi). `draw(state, layout, viewState)` clears and redraws every frame:
  bond lines, encounter link lines (`drawEncounters`), herds, organisms, cells (wobbly blobs and shapes), health bars,
  and debug labels. Whether a whole shows its insides depends on `contents: 'hover' | 'always' | 'never'`.
- **`input.ts`**: `InputController` turns pointer and key events into `Action`s through `host.act(...)`:
  - pointer down + move → `dragStart` / `dragMove` (moves are batched once per frame in `flush`);
  - Shift-drag → `detach` first;
  - **C** while dragging → `join` if `findJoinTarget` finds a whole, else `combine` with `findCombineGroup`,
    else `refused`;
  - Delete → `remove`;
  - arrow keys → move the camera (not the world).
- **`camera.ts` / `view.ts`**: `Camera` holds the window centre `(x, y)` and the fixed zoom, and has
  `screenToWorld` / `worldToScreen`. `VIEW` (`// TUNE:`) sets the window size, zoom, blur and scroll speed.
  `eventInView` and `viewCounts` feed the `inView` and `view_stats` log fields.
- **`skins.ts`**: colours, shapes and names per skin (biology / abstract / tutorial).

## `src/ui/`: participant-facing panels

| File | Contents |
|---|---|
| `report.ts` | `REPORT` texts and `ReportPanel`: the three report steps (describe → picture-token rules → organise) |
| `tokens.ts` | the picture tokens (an SVG per element), `shuffledTokens` (seeded order), `tokenKey` / `parseKey` |
| `ranking.ts` | `RANKING` texts, `questionOrder(seed)`, `RankingState` (the ordering logic) and `RankingPanel` (the drag UI) |
| `notepad.ts` | the notepad; logs its text and open/close |
| `controls.ts` | the Controls box, the phase banner (title, timer, Next button), the debug inspect panel |
| `dom.ts` | `h(tag, attrs, ...children)`: a tiny helper for creating elements |

## Other `src/experiment/` files

| File | Contents |
|---|---|
| `tutorial.ts` | `TUT` texts; `tutorialSteps(cfg)` (which steps apply), `setupActions` (what each practice world contains), `stepDone` (when Next unlocks) |
| `generalisation.ts` | `GEN` (task order, 60 s, prompts); `isTaskSuccess` = a successful `encounter` event of the task's rule |
| `storage.ts` | `dataFile` (main log + tutorial + generalisation), `saveBackup` (local storage), `download`, `fileName` |
| `RankingPlugin.ts` | jsPsych plugin for one ranking question; writes `ranking_*` events into the main log |

---

## How do I…

- **…change a setting?** Search for `// TUNE:`. Most settings are in `DEFAULTS` (`src/config.ts`) and in `DYNAMICS` / `P`
  (`src/sim/world.ts`). Texts are in `TUT`, `GEN`, `REPORT` and `RANKING`. Then run `npm run build` and `npm test`. A
  change in `sim/` also needs the fixture re-recorded: see CLAUDE.md, rule 4.
- **…follow one click through the code?** Start at `InputController.onDown` / `onMove` in `render/input.ts`. These call
  `host.act({ kind: 'dragStart', ... })`, which is `act` in `sandboxApp.ts`, then `Session.act` in `log/session.ts`,
  then `applyAction` in `sim/world.ts` (case `'dragStart'`).
- **…see what the world is doing?** Run `npm run dev` and open `http://localhost:5173/?seed=42&short=1&debug=1`. You'll
  see a HUD with the tick, hash and chance matrix, labels on every entity, and a skip button. In the browser console,
  `__sandbox.state.entities` shows the live world. In DevTools → Sources you can set breakpoints in the original `.ts`
  files (for example inside `advance`) and step through.
- **…see how a mechanism should behave?** Read its test in `tests/sim.test.ts`. The tests are small, exact scenarios
  built with helpers like `meetPair`, `place` and `ticks`.
