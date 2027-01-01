// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The house's colors as numbers, for the canvas and for Android's pill. App.tsx
// keeps them as CSS variables; only the browser can say what they come to.
export type Rgb = readonly [number, number, number];
export interface ToyColors { page: Rgb; ink: Rgb; accent: Rgb; dark: boolean }

let probe: CanvasRenderingContext2D | null = null;
/** Any CSS color, laid over another when it is see-through. */
export function toRgb(css: string, over: Rgb): Rgb {
  if (!probe) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    probe = c.getContext('2d', { willReadFrequently: true });
  }
  if (!probe) return over;
  probe.fillStyle = `rgb(${over.join(' ')})`;
  probe.fillRect(0, 0, 1, 1);
  probe.fillStyle = css; // stays as it was when the browser can't read it
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

export function readColors(mode: 'light' | 'dark'): ToyColors {
  const dark = mode === 'dark';
  const from = getComputedStyle(document.documentElement);
  const read = (name: string, over: Rgb, otherwise: string) => {
    // var() inside a variable only resolves on an element.
    const el = document.createElement('i');
    el.style.color = `var(${name}, ${otherwise})`;
    document.body.appendChild(el);
    const css = getComputedStyle(el).color || from.getPropertyValue(name) || otherwise;
    el.remove();
    return toRgb(css, over);
  };
  const page = read('--bytelight-page', dark ? [0, 0, 0] : [255, 255, 255], dark ? '#0b1119' : '#f4f7fb');
  return { page, ink: read('--bytelight-text', page, dark ? '#e8eef6' : '#101722'), accent: read('--bytelight-accent', page, '#8fb3d9'), dark };
}

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as unknown as Rgb;
export const rgba = (c: Rgb, a: number): string => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
export const hex = (c: Rgb): string => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
