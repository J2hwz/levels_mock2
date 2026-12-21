// Pixi drawing. Reads the world + display layout; never mutates the world.

import { Application, Container, Graphics, Text } from 'pixi.js';
import { type Entity, P, type WorldState, catalysisAnyOn, DYNAMICS, PAIR_KEY, RULE_CAT, RULE_FLASH, RULE_LOCK } from '../sim/world';
import { Camera } from './camera';
import { type Layout, openRoots } from './layout';
import { type Glyph, type SkinDef, lerpColor } from './skins';

export interface ViewState {
  selected: number;
  hovered: number;
  debug: boolean;
  /**
   * What participants see inside organisms and herds: 'hover' = solid colour unless hovered / selected,
   * 'always' = contents always drawn, 'never' = always solid colour, no health bars (composition=no)
   */
  contents: 'hover' | 'always' | 'never';
  skin: SkinDef;
  /** render-only clock in seconds, for cosmetic wobble */
  time: number;
  /** entity to ring in red (C found nothing to combine with), or -1 */
  flash: number;
}

export class Renderer {
  readonly camera = new Camera();
  private readonly world = new Container();
  private readonly gRegion = new Graphics();
  private readonly gHerd = new Graphics();
  private readonly gOrg = new Graphics();
  private readonly gCell = new Graphics();
  private readonly gOver = new Graphics();
  private readonly labels = new Container();
  private readonly labelPool = new Map<number, Text>();
  private hidden: (e: Entity) => boolean = () => false;

  private constructor(readonly app: Application) {
    this.world.addChild(this.gRegion, this.gHerd, this.gOrg, this.gCell, this.gOver, this.labels);
    app.stage.addChild(this.world);
  }

  static async create(parent: HTMLElement, skin: SkinDef): Promise<Renderer> {
    const app = new Application();
    await app.init({ resizeTo: parent, background: skin.bg, antialias: true, autoDensity: true, resolution: window.devicePixelRatio || 1 });
    parent.appendChild(app.canvas);
    const r = new Renderer(app);
    r.camera.setView(app.screen.width, app.screen.height); // fixed zoom, window at the world centre
    return r;
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  destroy(): void {
    this.app.destroy(true, { children: true });
  }

  draw(s: WorldState, layout: Layout, v: ViewState): void {
    const cam = this.camera;
    cam.setView(this.app.screen.width, this.app.screen.height); // re-applies the fixed zoom and the world bounds
    this.world.scale.set(cam.zoom);
    this.world.position.set(cam.viewW / 2 - cam.x * cam.zoom, cam.viewH / 2 - cam.y * cam.zoom);
    const px = 1 / cam.zoom; // one screen pixel in world units
    const sk = v.skin;


    // reveal: a top-level composite is closed (drawn as its colour only) unless something in it is
    // hovered or selected; everything inside a closed one is hidden
    const open = v.contents === 'hover' ? openRoots(s, [v.hovered, v.selected]) : v.contents === 'never' ? new Set<number>() : null;
    const bars = v.contents !== 'never';
    const rootOf = (e: Entity) => {
      let r = e;
      while (r.parent >= 0) r = s.entities[r.parent];
      return r;
    };
    const closed = (e: Entity) => open !== null && e.parent < 0 && e.tier > 0 && !open.has(e.id);
    const hidden = (e: Entity) => open !== null && e.parent >= 0 && !open.has(rootOf(e).id);
    this.hidden = hidden;

    for (const g of [this.gRegion, this.gHerd, this.gOrg, this.gCell, this.gOver]) g.clear();

    // world bounds
    this.gRegion.rect(0, 0, P.worldW, P.worldH).stroke({ width: 2 * px, color: sk.ui, alpha: 0.12 });

    // flat condition: health regions
    for (const r of s.regions) {
      this.gRegion.circle(r.x, r.y, r.r).stroke({ width: 1.5 * px, color: sk.ui, alpha: 0.15 });
      this.healthBar(this.gRegion, r.x, r.y - r.r - 10 * px, 60 * px, r.health, sk);
    }

    // lock & key bonds: a short link between bound partners, under everything else
    for (const e of s.entities) {
      if (!e.alive || e.bond < e.id || hidden(e)) continue;
      const a = layout[e.id];
      const b = layout[e.bond];
      if (!a || !b) continue;
      this.gRegion.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2 * px, color: sk.ui, alpha: 0.5 });
    }
    // catalysis turns things: show the orientation (cells: a handle; organisms and herds: a knob) at levels where it is on
    const spinMark = (t: number) => catalysisAnyOn(s.config, t);

    // flash: a smooth pulse toward white. In sim ticks, so it starts dark and a repeated success continues the beat
    const pulse = (e: Entity) => {
      const left = e.flashUntil - s.tick;
      if (left <= 0) return 0;
      const t = (DYNAMICS.effectTicks - left) / P.ticksPerSecond;
      return 0.5 - 0.5 * Math.cos(2 * Math.PI * FLASH.hz * t);
    };
    const lit = (col: number, f: number) => lerpColor(col, sk.ui, FLASH.depth * f);
    // an opened composite is nearly see-through, so its background fills in with each pulse (behind its parts, which
    // keep their own colour: the whole flashes, not they)
    const fillAlpha = (shut: boolean, open: number, f: number) => (shut ? CLOSED_ALPHA : open + Math.max(0, FLASH.openFill - open) * f);
    const strokeAlpha = (a: number, f: number) => a + (1 - a) * f;
    const thick = (w: number, f: number) => w * (1 + (FLASH.outline - 1) * f);

    for (const e of s.entities) {
      if (!e.alive) continue;
      const n = layout[e.id];
      if (!n || hidden(e)) continue;
      const shut = closed(e);
      const f = pulse(e);
      if (f > 0) glow(e.tier === 2 ? this.gHerd : e.tier === 1 ? this.gOrg : this.gCell, n.x, n.y, n.r, f, sk.ui, px);
      if (e.tier === 2) {
        const col = lit(sk.herd[e.type], f);
        this.gHerd.circle(n.x, n.y, n.r).fill({ color: col, alpha: fillAlpha(shut, sk.herdFill, f) });
        // a double border (outer ring + thinner inner ring) so a herd reads as a distinct whole
        this.gHerd.circle(n.x, n.y, n.r).stroke({ width: thick(2.5 * px, f), color: col, alpha: strokeAlpha(Math.min(1, sk.herdStroke * 1.6), f) });
        this.gHerd.circle(n.x, n.y, Math.max(n.r - 5 * px, n.r * 0.9)).stroke({ width: thick(1.2 * px, f), color: col, alpha: strokeAlpha(sk.herdStroke, f) });
        if (spinMark(2)) rimMark(this.gHerd, n.x, n.y, n.r, e.angle, Math.max(n.r * 0.14, 5 * px), col, sk.ui, px);
        if (bars && e.health < 1) this.healthBar(this.gHerd, n.x, n.y - n.r - 6 * px, Math.max(n.r * 0.6, 20 * px), e.health, sk);
      } else if (e.tier === 1) {
        const col = lit(sk.species[e.type], f);
        blob(this.gOrg, n.x, n.y, n.r, sk.wobble, v.time * 1.3 + e.id, e.angle);
        this.gOrg.fill({ color: col, alpha: fillAlpha(shut, sk.membraneFill, f) });
        blob(this.gOrg, n.x, n.y, n.r, sk.wobble, v.time * 1.3 + e.id, e.angle);
        this.gOrg.stroke({ width: thick(Math.max(1.5 * px, n.r * 0.08), f), color: col, alpha: strokeAlpha(sk.membraneStroke, f) });
        if (spinMark(1)) rimMark(this.gOrg, n.x, n.y, n.r, e.angle, Math.max(n.r * 0.22, 3 * px), col, sk.ui, px);
        const w = Math.max(n.r * 1.3, 14 * px);
        if (bars) this.healthBar(this.gOrg, n.x, n.y - n.r - w * 0.15 - 2 * px, w, e.health, sk);
      } else {
        // stress: the cell darkens and flickers (red is an element colour, so no red tint)
        const stressT = Math.min(1, e.signal / 0.6);
        const col = lit(lerpColor(sk.cell[e.type], 0x000000, stressT * 0.55), f);
        const flicker = 1 - 0.4 * stressT * (0.5 + 0.5 * Math.sin(v.time * 12 + e.id));
        const r = Math.max(n.r, 0.6 * px);
        // each cell's handle starts at its own angle: all pointing one way, they look like links between neighbours
        if (spinMark(0)) handle(this.gCell, n.x, n.y, r, e.angle + e.id * 2.4, col, flicker, px);
        if (sk.wobble > 0) {
          this.gCell.circle(n.x, n.y, r).fill({ color: col, alpha: 0.3 * flicker });
          this.gCell.circle(n.x, n.y, r).stroke({ width: r * 0.22, color: col, alpha: sk.cellAlpha * flicker });
          glyph(this.gCell, sk.nucleus[e.type], n.x, n.y, r * 0.55, e.angle);
          this.gCell.fill({ color: col, alpha: flicker });
        } else {
          glyph(this.gCell, sk.glyph[e.type], n.x, n.y, r, e.angle);
          this.gCell.fill({ color: col, alpha: flicker });
        }
      }
    }

    // hover + selection
    const ring = (id: number, alpha: number, width: number) => {
      const n = id >= 0 ? layout[id] : undefined;
      if (!n || !s.entities[id].alive || this.hidden(s.entities[id])) return;
      this.gOver.circle(n.x, n.y, n.r + 3 * px).stroke({ width: width * px, color: sk.ui, alpha });
    };
    if (v.hovered !== v.selected) ring(v.hovered, 0.45, 1.5);
    ring(v.selected, 0.95, 2.5);
    if (v.flash >= 0 && s.entities[v.flash]?.alive) {
      const n = layout[v.flash];
      if (n) this.gOver.circle(n.x, n.y, n.r + 5 * px).stroke({ width: 3 * px, color: sk.stress, alpha: 0.9 });
    }

    this.drawEncounters(s, layout, sk, px, hidden);
    this.drawLabels(s, layout, v, px);
  }

  /**
   * Encounters: when two things come within range, a white line links them while the dice roll is revealed. Then it stays
   * (lock & key: they are now bound), fades (the target starts spinning or flashing), or breaks (the roll failed, or
   * these colours have no rule). Always white, so the line itself says nothing about which colours react.
   */
  private drawEncounters(s: WorldState, layout: Layout, sk: SkinDef, px: number, hidden: (e: Entity) => boolean): void {
    const R = DYNAMICS.revealTicks;
    const AFTER = 15; // ticks the result stays visible (0.5 s)
    for (const [key, enc] of s.contacts) {
      const ea = s.entities[Math.floor(key / PAIR_KEY)];
      const eb = s.entities[key % PAIR_KEY];
      if (!ea?.alive || !eb?.alive || hidden(ea) || hidden(eb)) continue;
      if (ea.parent >= 0 && ea.parent === eb.parent) continue; // pairing inside a whole is not an encounter
      const age = s.tick - enc.tick;
      if (age > R + AFTER) continue;
      const na = layout[ea.id];
      const nb = layout[eb.id];
      if (!na || !nb) continue;
      const dx = nb.x - na.x;
      const dy = nb.y - na.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const ux = dx / d;
      const uy = dy / d;
      // centre to centre, drawn on top, so it is visible even when the two are nearly touching
      const span = [0, d];
      const at = (f: number): [number, number] => [na.x + ux * f, na.y + uy * f];
      const mid = (span[0] + span[1]) / 2;
      const half = (span[1] - span[0]) / 2;
      const width = Math.max(3 * px, Math.min(na.r, nb.r) * 0.3);
      const seg = (f0: number, f1: number, alpha: number, w = width) => {
        const [x0, y0] = at(f0);
        const [x1, y1] = at(f1);
        this.gOver.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: w, color: sk.ui, alpha });
      };
      if (age < R) {
        // the roll: the line grows out from the middle, then pulses until the result
        const grow = Math.min(1, (age + 1) / 4);
        seg(mid - half * grow, mid + half * grow, 0.65 + 0.35 * Math.sin(age * 1.6));
        continue;
      }
      const k = (age - R) / AFTER; // 0 -> 1 over the result
      const bound = (enc.ok & enc.done & RULE_LOCK) !== 0 && ea.bond === eb.id;
      const spun = (enc.ok & enc.done & (RULE_CAT | RULE_FLASH)) !== 0;
      if (bound) {
        seg(span[0], span[1], 1 - k, width * 1.6); // snaps tight; the bond line stays underneath
      } else if (spun) {
        seg(span[0], span[1], 0.9 * (1 - k)); // fades while the target turns
      } else {
        // broken: the two halves pull back toward their own ends and fade
        const keep = half * (1 - k) * 0.8;
        seg(span[0], span[0] + keep, 0.9 * (1 - k));
        seg(span[1] - keep, span[1], 0.9 * (1 - k));
      }
    }
  }

  private healthBar(g: Graphics, cx: number, y: number, w: number, health: number, sk: SkinDef): void {
    const h = Math.max(w * 0.12, 2 / this.camera.zoom);
    g.rect(cx - w / 2, y - h, w, h).fill({ color: sk.healthBg, alpha: 0.8 });
    const col = lerpColor(sk.stress, sk.health, health);
    g.rect(cx - w / 2, y - h, w * Math.max(0, health), h).fill({ color: col });
  }

  private drawLabels(s: WorldState, layout: Layout, v: ViewState, px: number): void {
    const seen = new Set<number>();
    if (v.debug) {
      for (const e of s.entities) {
        if (!e.alive || this.hidden(e)) continue;
        if (e.tier === 0 && this.camera.zoom < 2.5) continue;
        const n = layout[e.id];
        if (!n) continue;
        seen.add(e.id);
        let t = this.labelPool.get(e.id);
        if (!t) {
          t = new Text({ text: '', style: { fontSize: 11, fill: v.skin.text, fontFamily: 'monospace' } });
          this.labelPool.set(e.id, t);
          this.labels.addChild(t);
        }
        t.text =
          e.tier === 2
            ? `HERD#${e.id} k${e.type} r${e.realisation} ρ=${e.density.toFixed(2)}`
            : e.tier === 1
              ? `ORG#${e.id} sp${e.type} r${e.realisation} h=${e.hormone.toFixed(2)}`
              : `cell#${e.id} t${e.type}`;
        t.scale.set(px);
        t.position.set(n.x - t.width / 2, e.tier === 1 ? n.y + n.r + 2 * px : n.y - n.r - 14 * px);
      }
    }
    for (const [id, t] of this.labelPool) {
      if (!seen.has(id)) {
        t.destroy();
        this.labelPool.delete(id);
      }
    }
  }
}

/** fill alpha of a closed composite: it shows as its colour, hiding its parts */
const CLOSED_ALPHA = 0.85;

// TUNE: how a flashing thing looks (all but `hz` are values at the bright peak of a pulse)
const FLASH = {
  /** pulses per second; keep below 3 (photosensitivity) */
  hz: 2,
  /** how far its colour turns white (0..1) */
  depth: 0.9,
  /** opacity of the background of an opened (hovered / selected) organism or herd (0..1) */
  openFill: 0.55,
  /** outline of organisms and herds: this many times thicker */
  outline: 2,
  /** glow around the rim: reach as a share of the radius (at least 5 px, at most 16 px), and strength next to the rim (0..1) */
  glowWidth: 0.45,
  glowAlpha: 0.5,
};

// TUNE: the cell's handle, a short line sticking out of the rim that turns with it: length and width as shares of the radius
const HANDLE = { length: 0.55, width: 0.3 };

/** drawn only: it is not part of the cell for collisions or clicks */
function handle(g: Graphics, x: number, y: number, r: number, angle: number, color: number, alpha: number, px: number): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const end = r * (1 + HANDLE.length);
  g.moveTo(x + r * c, y + r * s).lineTo(x + end * c, y + end * s).stroke({ width: Math.max(r * HANDLE.width, 2 * px), color, alpha, cap: 'round' });
}

/** soft band just outside the rim of a flashing thing, fading outward; f = pulse strength 0..1 */
function glow(g: Graphics, x: number, y: number, r: number, f: number, color: number, px: number): void {
  const reach = Math.min(16 * px, Math.max(5 * px, r * FLASH.glowWidth));
  const N = 5;
  for (let i = 0; i < N; i++) {
    const w = reach / N;
    g.circle(x, y, r + (i + 0.5) * w).stroke({ width: w, color, alpha: FLASH.glowAlpha * f * (1 - i / N) });
  }
}

/** knob on the rim at the entity's orientation (so turning is visible), outlined to stand out against the membrane */
function rimMark(g: Graphics, x: number, y: number, r: number, angle: number, size: number, color: number, outline: number, px: number): void {
  g.circle(x + r * Math.cos(angle), y + r * Math.sin(angle), size).fill({ color }).stroke({ width: 1.2 * px, color: outline, alpha: 0.8 });
}

function blob(g: Graphics, x: number, y: number, r: number, wob: number, phase: number, angle = 0): void {
  if (wob <= 0) {
    g.circle(x, y, r);
    return;
  }
  const pts: number[] = [];
  const N = 28;
  for (let i = 0; i < N; i++) {
    const th = (2 * Math.PI * i) / N;
    // the wobble pattern turns with the organism, so rotation is visible
    const rel = th - angle;
    const rr = r * (1 + wob * Math.sin(3 * rel + phase) + wob * 0.5 * Math.sin(5 * rel - phase * 1.3));
    pts.push(x + rr * Math.cos(th), y + rr * Math.sin(th));
  }
  g.poly(pts, true);
}

function glyph(g: Graphics, kind: Glyph, x: number, y: number, r: number, angle = 0): void {
  if (kind === 'circle') {
    g.circle(x, y, r);
    return;
  }
  const pts: number[] = [];
  if (kind === 'star') {
    // five points, alternating outer and inner radius
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? r * 1.3 : r * 0.55;
      const th = -Math.PI / 2 + angle + (Math.PI * i) / 5;
      pts.push(x + rr * Math.cos(th), y + rr * Math.sin(th));
    }
    g.poly(pts, true);
    return;
  }
  const k = kind === 'triangle' ? 3 : kind === 'square' ? 4 : 6;
  const rr = kind === 'triangle' ? r * 1.25 : kind === 'square' ? r * 1.15 : r * 1.05;
  const start = kind === 'square' ? -Math.PI / 4 : -Math.PI / 2; // square sits flat
  for (let i = 0; i < k; i++) {
    const th = start + angle + (2 * Math.PI * i) / k;
    pts.push(x + rr * Math.cos(th), y + rr * Math.sin(th));
  }
  g.poly(pts, true);
}
