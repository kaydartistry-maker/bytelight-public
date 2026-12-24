// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Doubles & Dice d20, drawn on a canvas: a chunky clear icosahedron with a
// round core of pink and holo glitter swirling inside. It starts tumbling the
// moment she taps, while the server is still rolling. Once the faces come
// back (lib/d20.ts tumblePlan), it tumbles once per face, the first about 2
// seconds and the rest quicker, and lands with the last number facing her.
// The glitter drifts on for about a second after the die stops, then every
// frame stops. Leaving the screen stops it too. With reduced motion on, the
// die just shows where it landed.
import { useEffect, useRef, useState } from 'react';
import { FACES, VERTICES, axisAngle, easeOut, quatAngle, quatMul, restingOn, rotate, slerp, tumbleDurations, type Quat, type Vec } from '../../lib/d20';

const GLITTER_AFTER_MS = 1000;
const REST_MS = 170; // a beat on each reroll, so she can read the face before it goes again
const LIGHT: Vec = [-0.35, 0.55, 0.76];

function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(() =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduce(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduce;
}

interface Sparkle { r: number; a: number; y: number; speed: number; size: number; hue: number; light: number; twinkle: number }
function makeGlitter(count: number): Sparkle[] {
  // Mostly pinks and magentas, with lilac, aqua and gold flecks for the holo shimmer.
  const hues = [322, 330, 338, 345, 312, 300, 285, 190, 48];
  return Array.from({ length: count }, (_, i) => ({
    r: Math.sqrt(Math.random()) * 0.92,
    a: Math.random() * Math.PI * 2,
    y: (Math.random() * 2 - 1) * 0.85,
    speed: 0.55 + Math.random() * 0.9,
    size: 0.6 + Math.random() * 1.5,
    hue: hues[i % hues.length] + (Math.random() * 10 - 5),
    light: 62 + Math.random() * 22,
    twinkle: Math.random() * Math.PI * 2,
  }));
}

function randomAxis(): Vec {
  const z = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
}

interface Tumble { from: Quat; to: Quat; axis: Vec; turns: number; start: number; length: number; value: number }

export function DiceRoll({ plan, accent, size = 176, onTumble, onSettled }: {
  /** The faces to land on, in order; null while the server is still rolling. */
  plan: number[] | null;
  accent: string;
  size?: number;
  /** Each tumble after the first, as it starts (for the sound). */
  onTumble?: (index: number) => void;
  /** Once, when the last die has stopped. */
  onSettled: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  const planRef = useRef(plan);
  planRef.current = plan;
  const landedRef = useRef(false);
  const callbacks = useRef({ onTumble, onSettled });
  callbacks.current = { onTumble, onSettled };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const glitter = makeGlitter(70);
    const R = size * 0.33;
    const cx = size / 2;
    const cy = size * 0.47;

    let q: Quat = axisAngle([0.6, 1, 0.25], 0.9);
    let spinAxis = randomAxis();
    let frame = 0;
    let last = performance.now();
    const began = last;
    let tumbles: Tumble[] | null = null;
    let settledAt: number | null = null;
    let swirl = 0;
    let lift = 0;
    let told = -1;
    let stopped = false;

    const settle = (now: number) => {
      if (settledAt !== null) return;
      settledAt = now;
      if (landedRef.current) return;
      landedRef.current = true;
      callbacks.current.onSettled();
    };

    const planTumbles = (faces: number[], now: number) => {
      const lengths = tumbleDurations(faces.length);
      // The first tumble started at the tap; give it its 2 seconds from then, and never snap.
      let start = now;
      let from = q;
      return faces.map((value, i) => {
        const length = i === 0 ? Math.max(650, began + lengths[0] - now) : lengths[i];
        const t: Tumble = { from, to: restingOn(value), axis: randomAxis(), turns: i === 0 ? 2 : 1, start, length, value };
        from = t.to;
        start += length;
        return t;
      });
    };

    const draw = (dieSpeed: number, dt: number, now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const y0 = cy - lift;

      // Shadow on the table, smaller while she's in the air.
      ctx.save();
      ctx.globalAlpha = 0.22 * (1 - Math.min(0.7, lift / (size * 0.25)));
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(cx, cy + R * 1.18, R * (0.95 - lift / size), R * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const pts = VERTICES.map((v) => rotate(q, v));
      const screen = pts.map((p) => {
        const k = 1 + p[2] * 0.12; // a little perspective: nearer corners sit bigger
        return [cx + p[0] * R * k, y0 - p[1] * R * k] as [number, number];
      });
      const faces = FACES.map((f) => ({ f, n: rotate(q, f.normal), c: rotate(q, f.centroid) }))
        .sort((a, b) => a.c[2] - b.c[2]);

      const facePath = (corners: [number, number, number]) => {
        ctx.beginPath();
        ctx.moveTo(...screen[corners[0]]);
        ctx.lineTo(...screen[corners[1]]);
        ctx.lineTo(...screen[corners[2]]);
        ctx.closePath();
      };
      const tint = (alpha: number) => {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#ff7ac8';
        ctx.fillStyle = accent; // a colour the canvas can't read leaves the pink in place
      };

      // The far side, seen through the clear body.
      for (const { f, n } of faces) {
        if (n[2] >= 0) continue;
        facePath(f.corners);
        tint(0.08); ctx.fill();
        ctx.globalAlpha = 0.18; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.8; ctx.stroke();
      }

      // The liquid core and its glitter.
      ctx.globalAlpha = 1;
      const coreR = R * 0.52;
      const core = ctx.createRadialGradient(cx - coreR * 0.3, y0 - coreR * 0.35, coreR * 0.1, cx, y0, coreR);
      core.addColorStop(0, 'rgba(255, 214, 240, 0.55)');
      core.addColorStop(0.6, 'rgba(255, 105, 190, 0.32)');
      core.addColorStop(1, 'rgba(190, 80, 255, 0.12)');
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(cx, y0, coreR, 0, Math.PI * 2); ctx.fill();
      swirl += dt * (0.7 + Math.min(14, dieSpeed) * 0.35);
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, y0, coreR, 0, Math.PI * 2); ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      for (const s of glitter) {
        s.a += dt * s.speed * (0.4 + Math.min(14, dieSpeed) * 0.25) * (settledAt === null ? 1 : Math.max(0, 1 - (now - settledAt) / GLITTER_AFTER_MS));
        const depth = Math.cos(s.a + swirl * 0.2);
        const x = cx + Math.cos(s.a) * s.r * coreR;
        const y = y0 + (s.y * 0.8 + Math.sin(s.a * 0.7 + s.twinkle) * 0.12) * coreR * Math.sqrt(1 - s.r * s.r * 0.5);
        const glint = 0.45 + 0.55 * Math.abs(Math.sin(s.twinkle + s.a * 2));
        ctx.globalAlpha = (0.35 + 0.45 * (depth + 1) / 2) * glint;
        ctx.fillStyle = `hsl(${s.hue}, 95%, ${s.light}%)`;
        const sz = s.size * (0.8 + 0.3 * (depth + 1));
        ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }
      ctx.restore();

      // The near side: glossy clear faces, edges, and their numbers.
      for (const { f, n } of faces) {
        if (n[2] < 0) continue;
        const shade = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
        facePath(f.corners);
        tint(0.1 + 0.12 * n[2]); ctx.fill();
        ctx.globalAlpha = 0.06 + 0.22 * Math.pow(shade, 3);
        ctx.fillStyle = '#ffffff'; ctx.fill();
        ctx.globalAlpha = 0.55 + 0.35 * n[2];
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.lineJoin = 'round'; ctx.stroke();
        tint(0.5 * n[2]); ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.8; ctx.stroke();
      }
      for (const { f, n, c } of faces) {
        if (n[2] < 0.3) continue;
        const up = rotate(q, f.up);
        const right = rotate(q, f.right);
        const k = 1 + c[2] * 0.12;
        const px = cx + c[0] * R * k;
        const py = y0 - c[1] * R * k;
        const unit = (R * k) / 100; // text is set at 100 units to the die's radius, then shrunk onto the face
        ctx.setTransform(dpr * right[0] * unit, dpr * -right[1] * unit, dpr * -up[0] * unit, dpr * up[1] * unit, dpr * px, dpr * py);
        ctx.globalAlpha = Math.min(1, (n[2] - 0.3) * 2.2);
        ctx.font = '700 30px ui-rounded, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(70, 10, 60, 0.75)';
        ctx.strokeText(String(f.value), 0, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(f.value), 0, 4);
        if (f.value === 6 || f.value === 9) ctx.fillRect(-9, 22, 18, 3.5); // so 6 and 9 can't be mixed up
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      if (stopped) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const before = q;
      const faces = planRef.current;

      if (landedRef.current && faces && faces.length) {
        // Drawn again after she already landed (the theme changed): show the landing, never replay it.
        q = restingOn(faces[faces.length - 1]); lift = 0; draw(0, 0, now); stopped = true; return;
      }
      if (reduce) {
        // No tumble: show where she lands, once, and stop.
        if (faces && faces.length) { q = restingOn(faces[faces.length - 1]); lift = 0; draw(0, 0, now); settle(now); stopped = true; return; }
        draw(0, 0, now);
        frame = window.requestAnimationFrame(tick);
        return;
      }

      if (!tumbles && faces && faces.length) tumbles = planTumbles(faces, now);
      if (!tumbles) {
        // Still waiting on the server: keep rolling, with a little hop.
        q = quatMul(axisAngle(spinAxis, dt * 11), q);
        lift = Math.abs(Math.sin((now - began) / 260)) * size * 0.08;
      } else if (settledAt === null) {
        const i = tumbles.findIndex((t) => now < t.start + t.length);
        if (i === -1) {
          const end = tumbles[tumbles.length - 1];
          q = end.to; lift = 0;
          settle(now);
        } else {
          const t = tumbles[i];
          if (i > told) { told = i; if (i > 0) callbacks.current.onTumble?.(i); }
          const isLast = i === tumbles.length - 1;
          const moving = Math.max(1, t.length - (isLast ? 0 : REST_MS));
          const p = Math.min(1, (now - t.start) / moving);
          const e = easeOut(p);
          q = quatMul(axisAngle(t.axis, t.turns * Math.PI * 2 * (1 - e)), slerp(t.from, t.to, e));
          lift = Math.abs(Math.sin(p * Math.PI * (t.turns + 1))) * (1 - p) * (1 - p) * size * (i === 0 ? 0.16 : 0.09);
          spinAxis = t.axis;
        }
      }

      const speed = quatAngle(before, q) / Math.max(dt, 1e-3);
      draw(speed, dt, now);
      if (settledAt !== null && now - settledAt >= GLITTER_AFTER_MS) { stopped = true; return; } // the glitter has settled: nothing left running
      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => { stopped = true; window.cancelAnimationFrame(frame); };
  }, [size, accent, reduce]);

  return <canvas ref={canvasRef} style={{ width: size, height: size }} role="img" aria-label="The d20" />;
}
