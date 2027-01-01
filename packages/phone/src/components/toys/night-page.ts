// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The drawing on the Toys page. The level is one stroke of light, hatched
// underneath. What is still to come is already there in pencil, and a small orb
// of light rides the tip. Behind it is the theme's own page color and a faint
// grid, and no scenery: it has to sit right in every look a house can wear.
//
// Plain canvas and no React, so it can run at 60 frames without the page.
import { playAt, type ToyPlay } from '@bytelight/shared';
import { mix, rgba, type Rgb, type ToyColors } from './toy-look';

export interface Playing { play: ToyPlay; /** performance.now() when it began. */ since: number; ends: number; came: number; scale: number }

export interface Scene {
  colors: ToyColors;
  /** The owner's ceiling, out of 20. The sheet is this high. */
  ceiling: number;
  /** What the toy was last told, as the phone reports it. */
  level: number;
  playing: Playing | null;
  /** The owner's finger, as a level, while it is on the page. */
  finger: number | null;
  awake: boolean;
  still: boolean;
}

const PAST_S = 13;
const AHEAD_S = 7;
const TIP = 0.66;
const LEFT = 34;

export class NightPage {
  private readonly ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private trail: Array<{ t: number; y: number }> = [];
  private now = 0;
  private shown = 0;
  private slope = 0;
  private wing = 0;
  private drift = 0;
  /** 0 on an empty sheet, 1 once somebody holds the pen. */
  private glow = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  size(w: number, h: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private get top(): number { return 58; }
  private get floor(): number { return this.h - 46; }
  yOf(level: number, ceiling: number): number { return this.floor - (this.floor - this.top) * Math.max(0, Math.min(1, level / ceiling)); }
  /** Where a finger is, as a level between the whole ones. */
  levelAt(y: number, ceiling: number): number {
    return Math.max(0, Math.min(1, (this.floor - y) / (this.floor - this.top))) * ceiling;
  }

  /** True while something still moves, so the page may rest when nothing does. */
  frame(ms: number, scene: Scene): boolean {
    const { ctx, w, h } = this;
    const dt = this.now ? Math.min(0.1, (ms - this.now) / 1000) : 0;
    this.now = ms;
    const { playing } = scene;

    // The phone says whole levels, a few times a second. Where the play it told
    // us about agrees with that, its curve is the truer line between two reports.
    let aim = scene.finger ?? scene.level;
    if (playing && scene.finger === null) {
      const drawn = playAt(playing.play, (ms - playing.since) / 1000, playing.came) * playing.scale;
      if (Math.abs(drawn - scene.level) <= 1.3) aim = drawn;
    }
    const before = this.shown;
    this.shown += (aim - this.shown) * (1 - Math.exp(-dt / 0.14));
    if (Math.abs(aim - this.shown) < 0.01) this.shown = aim;
    if (dt > 0) this.slope += ((this.shown - before) / dt - this.slope) * Math.min(1, dt * 6);
    const live = this.shown > 0.02 || !!playing || scene.finger !== null;
    if (dt > 0) {
      const last = this.trail[this.trail.length - 1];
      if (!last || ms - last.t > 80) this.trail.push({ t: ms, y: this.shown });
      while (this.trail.length && ms - this.trail[0].t > (PAST_S + 1) * 1000) this.trail.shift();
    }
    if (live && !scene.still) this.drift += dt;
    const glow = live || scene.awake ? 1 : 0;
    this.glow += scene.still ? glow - this.glow : (glow - this.glow) * Math.min(1, dt * 1.6);

    ctx.clearRect(0, 0, w, h);
    this.paper(scene);
    this.scale(scene);
    if (playing && scene.finger === null) this.pencil(ms, scene, playing);
    const drew = this.trail.some((p) => p.y > 0.02);
    if (live || drew) this.stroke(ms, scene);
    const x = w * TIP, y = this.yOf(this.shown, scene.ceiling);
    if (scene.finger !== null) this.measure(scene, x);
    this.wing += scene.still ? 0 : dt * (live ? 9 + this.shown * 0.7 : 1.5);
    this.orb(x, y, scene, live);
    return live || drew || Math.abs(glow - this.glow) > 0.02;
  }

  private paper(scene: Scene): void {
    const { ctx, w, h } = this;
    const { page, accent, ink, dark } = scene.colors;
    const back = ctx.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, rgba(page, 1));
    back.addColorStop(1, rgba(mix(page, accent, (dark ? 0.08 : 0.1) + this.glow * 0.06), 1));
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, w, h);

    // The sheet's grid, moving by as the pen stands still.
    const step = w / 11;
    const off = (this.drift * w * TIP / PAST_S) % step;
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(ink, dark ? 0.045 : 0.06);
    ctx.beginPath();
    for (let x = -off; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = this.floor; y > 0; y -= step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();

    ctx.strokeStyle = rgba(ink, 0.12);
    ctx.beginPath();
    ctx.moveTo(0, this.floor);
    ctx.lineTo(w, this.floor);
    ctx.stroke();
  }

  /** The measure along the side, up to her ceiling. */
  private scale(scene: Scene): void {
    const { ctx, w } = this;
    const { ink, accent, dark } = scene.colors;
    const { ceiling } = scene;
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(ink, 0.22);
    ctx.beginPath();
    ctx.moveTo(18, this.floor);
    ctx.lineTo(18, this.top);
    for (let n = 0; n <= ceiling; n++) {
      const y = this.yOf(n, ceiling), long = n % 5 === 0 || n === ceiling;
      ctx.moveTo(18, y);
      ctx.lineTo(18 + (long ? 8 : 4), y);
    }
    ctx.stroke();
    ctx.strokeStyle = rgba(accent, dark ? 0.35 : 0.6);
    ctx.setLineDash([2, 6]);
    ctx.beginPath();
    ctx.moveTo(LEFT, this.top);
    ctx.lineTo(w - 14, this.top);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = rgba(ink, dark ? 0.5 : 0.62);
    ctx.font = '500 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`your ceiling, ${ceiling}`, LEFT, this.top - 7);
  }

  private pencil(ms: number, scene: Scene, { play, since, ends, came, scale }: Playing): void {
    const { ctx, w } = this;
    const { ink, accent, dark } = scene.colors;
    const x0 = w * TIP, wide = w - x0;
    const at = (s: number) => (ms + s * 1000 >= ends ? 0 : playAt(play, (ms - since) / 1000 + s, came) * scale);
    const fade = ctx.createLinearGradient(x0, 0, w, 0);
    const pencil = mix(ink, accent, 0.5);
    fade.addColorStop(0, rgba(pencil, dark ? 0.7 : 0.85));
    fade.addColorStop(1, rgba(pencil, 0.08));
    ctx.strokeStyle = fade;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = ((ms - since) / 1000 / AHEAD_S * wide) % 9;
    ctx.beginPath();
    for (let i = 0; i <= 70; i++) {
      const s = (i / 70) * AHEAD_S, x = x0 + (i / 70) * wide, y = this.yOf(at(s), scene.ceiling);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    // A small cross where the next phase begins, as on a plan.
    const lap = play.phases.reduce((sum, p) => sum + p.seconds, 0);
    const into = ((ms - since) / 1000) % lap;
    ctx.lineWidth = 1;
    ctx.beginPath();
    let start = 0;
    for (let round = 0; round < 3; round++) {
      for (const p of play.phases) {
        const s = round * lap + start - into;
        start += p.seconds;
        if (s <= 0.2 || s >= AHEAD_S || ms + s * 1000 >= ends) continue;
        const x = x0 + (s / AHEAD_S) * wide, y = this.yOf(at(s), scene.ceiling);
        ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4);
      }
      start = 0;
    }
    ctx.stroke();
  }

  private stroke(ms: number, scene: Scene): void {
    const { ctx, w } = this;
    const { accent, ink, dark } = scene.colors;
    const x0 = w * TIP, y0 = this.yOf(this.shown, scene.ceiling);
    const points = this.trail.map((p) => [x0 - ((ms - p.t) / 1000 / PAST_S) * (x0 - LEFT), this.yOf(p.y, scene.ceiling)] as const).filter(([x]) => x >= LEFT - 4);
    points.push([x0, y0]);
    if (points.length < 2) return;

    const line = new Path2D();
    line.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i], [nx, ny] = points[i + 1];
      line.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
    line.lineTo(x0, y0);

    // Hatching under the line, the way a cut wall is drawn.
    const under = new Path2D(line);
    under.lineTo(x0, this.floor);
    under.lineTo(points[0][0], this.floor);
    under.closePath();
    ctx.save();
    ctx.clip(under);
    const wash = ctx.createLinearGradient(LEFT, 0, x0, 0);
    wash.addColorStop(0, rgba(accent, 0));
    wash.addColorStop(1, rgba(accent, dark ? 0.2 : 0.24));
    ctx.fillStyle = wash;
    ctx.fillRect(LEFT, 0, x0 - LEFT, this.floor);
    ctx.strokeStyle = wash;
    ctx.lineWidth = 1;
    const off = (this.drift * (x0 - LEFT) / PAST_S) % 9;
    ctx.beginPath();
    for (let x = LEFT - this.floor - off; x < x0; x += 9) { ctx.moveTo(x, this.floor); ctx.lineTo(x + this.floor, 0); }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (dark) ctx.globalCompositeOperation = 'lighter';
    const light = dark ? mix(accent, [255, 255, 255], 0.45) : mix(accent, ink, 0.35);
    const passes: ReadonlyArray<readonly [number, number, Rgb]> = dark
      ? [[11, 0.13, accent], [3.6, 0.6, accent], [1.7, 1, light]]
      : [[9, 0.12, accent], [3.2, 0.6, accent], [1.6, 1, light]];
    for (const [width, a, color] of passes) {
      const along = ctx.createLinearGradient(LEFT, 0, x0, 0);
      along.addColorStop(0, rgba(color, 0));
      along.addColorStop(0.35, rgba(color, a * 0.45));
      along.addColorStop(1, rgba(color, a));
      ctx.strokeStyle = along;
      ctx.lineWidth = width;
      ctx.stroke(line);
    }
    ctx.restore();
  }

  /** Her finger's level, as a dimension line. */
  private measure(scene: Scene, x: number): void {
    const { ctx } = this;
    const { ink, accent } = scene.colors;
    const y = this.yOf(scene.finger!, scene.ceiling);
    ctx.strokeStyle = rgba(accent, 0.8);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(18, y);
    ctx.lineTo(x - 26, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = rgba(ink, 0.96);
    ctx.font = '600 24px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(Math.round(scene.finger!) ? String(Math.round(scene.finger!)) : 'off', LEFT + 2, y - 8);
  }

  /** The light at the tip. It breathes at rest, and swells and brightens with the level. */
  private orb(x: number, y: number, scene: Scene, live: boolean): void {
    const { ctx } = this;
    const { accent, ink, dark } = scene.colors;
    const strong = Math.max(0, Math.min(1, this.shown / Math.max(1, scene.ceiling)));
    const breath = scene.still ? 0 : Math.sin(this.wing);
    const core = (live ? 6.5 + 4.5 * strong : 6) + breath * (live ? 0.7 : 0.4);
    const reach = core * (live ? 6 + 2 * strong : 4.5);
    const white: Rgb = [255, 255, 255];
    const halo = ctx.createRadialGradient(x, y, 0, x, y, reach);
    halo.addColorStop(0, rgba(accent, live ? 0.5 + 0.2 * strong : 0.26));
    halo.addColorStop(0.35, rgba(accent, live ? 0.2 : 0.09));
    halo.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
    const body = ctx.createRadialGradient(x - core * 0.3, y - core * 0.35, 0, x, y, core);
    body.addColorStop(0, rgba(dark ? white : mix(accent, white, 0.75), 1));
    body.addColorStop(0.45, rgba(dark ? mix(accent, white, 0.72) : mix(accent, white, 0.25), 1));
    body.addColorStop(1, rgba(dark ? accent : mix(accent, ink, 0.3), 1));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, core, 0, Math.PI * 2);
    ctx.fill();
  }
}
