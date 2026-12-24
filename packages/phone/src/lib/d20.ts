// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The d20's shape and its rolls, kept apart from the drawing so it can be
 * tested. The server picks every number (services/doubles.ts rollD20); this
 * only decides which faces the die tumbles onto, in order, and how to turn
 * the die so a face looks straight at her with its number upright.
 */

export type Vec = [number, number, number];
/** A rotation as a unit quaternion [w, x, y, z]. */
export type Quat = [number, number, number, number];

const PHI = (1 + Math.sqrt(5)) / 2;

// ── Vectors and rotations ─────────────────────────────────────────────────────
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s, a[2] * s];
export const norm = (a: Vec): Vec => scale(a, 1 / Math.hypot(a[0], a[1], a[2]));

export function quatMul(a: Quat, b: Quat): Quat {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}
export function axisAngle(axis: Vec, angle: number): Quat {
  const [x, y, z] = norm(axis);
  const s = Math.sin(angle / 2);
  return [Math.cos(angle / 2), x * s, y * s, z * s];
}
export function rotate(q: Quat, v: Vec): Vec {
  const [w, x, y, z] = q;
  const t = scale(cross([x, y, z], v), 2);
  return [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
}
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let end = b;
  if (d < 0) { d = -d; end = [-b[0], -b[1], -b[2], -b[3]]; }
  if (d > 0.9995) {
    const q: Quat = [a[0] + (end[0] - a[0]) * t, a[1] + (end[1] - a[1]) * t, a[2] + (end[2] - a[2]) * t, a[3] + (end[3] - a[3]) * t];
    const l = Math.hypot(...q);
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  }
  const theta = Math.acos(d);
  const s = Math.sin(theta);
  const ka = Math.sin((1 - t) * theta) / s;
  const kb = Math.sin(t * theta) / s;
  return [a[0] * ka + end[0] * kb, a[1] * ka + end[1] * kb, a[2] * ka + end[2] * kb, a[3] * ka + end[3] * kb];
}
/** The angle, in radians, between two orientations. */
export function quatAngle(a: Quat, b: Quat): number {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}
/** The rotation whose matrix has these three rows. */
function fromRows(r0: Vec, r1: Vec, r2: Vec): Quat {
  const [m00, m01, m02] = r0; const [m10, m11, m12] = r1; const [m20, m21, m22] = r2;
  const tr = m00 + m11 + m22;
  let q: Quat;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [(m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s]; }
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

// ── The shape ────────────────────────────────────────────────────────────────
export interface Face {
  /** Its three corners, as indexes into VERTICES, wound outward. */
  corners: [number, number, number];
  centroid: Vec;
  /** Points straight out of the face. */
  normal: Vec;
  /** In the face, from its middle toward its first corner: "up" for the number. */
  up: Vec;
  /** Along the face, to the right of up as she reads it. */
  right: Vec;
  value: number;
}

/** The 12 corners of an icosahedron, on a sphere of radius 1. */
export const VERTICES: Vec[] = ([
  [0, 1, PHI], [0, -1, PHI], [0, 1, -PHI], [0, -1, -PHI],
  [1, PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [-1, -PHI, 0],
  [PHI, 0, 1], [-PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, -1],
] as Vec[]).map(norm);

function buildFaces(): Face[] {
  const edge = Math.hypot(...sub(VERTICES[0], VERTICES[1]));
  const near = (a: number, b: number) => Math.abs(Math.hypot(...sub(VERTICES[a], VERTICES[b])) - edge) < 1e-6;
  const found: Array<Omit<Face, 'value'>> = [];
  for (let i = 0; i < 12; i += 1) for (let j = i + 1; j < 12; j += 1) for (let k = j + 1; k < 12; k += 1) {
    if (!near(i, j) || !near(j, k) || !near(i, k)) continue;
    let corners: [number, number, number] = [i, j, k];
    const centroid = scale([0, 1, 2].reduce<Vec>((s, n) => [s[0] + VERTICES[corners[n]][0], s[1] + VERTICES[corners[n]][1], s[2] + VERTICES[corners[n]][2]], [0, 0, 0]), 1 / 3);
    let normal = norm(cross(sub(VERTICES[j], VERTICES[i]), sub(VERTICES[k], VERTICES[i])));
    if (dot(normal, centroid) < 0) { corners = [i, k, j]; normal = scale(normal, -1); }
    const up = norm(sub(VERTICES[corners[0]], centroid));
    found.push({ corners, centroid, normal, up, right: cross(up, normal) });
  }
  // Number them the way a real d20 is: every pair of opposite faces adds up to 21.
  const order = found.map((f, i) => ({ f, i })).sort((a, b) => b.f.normal[1] - a.f.normal[1] || Math.atan2(a.f.normal[2], a.f.normal[0]) - Math.atan2(b.f.normal[2], b.f.normal[0]));
  const values = new Array<number>(found.length).fill(0);
  let next = 1;
  for (const { f, i } of order) {
    if (values[i]) continue;
    const opposite = found.findIndex((g) => dot(g.normal, f.normal) < -0.999);
    values[i] = next; values[opposite] = 21 - next;
    next += 1;
  }
  return found.map((f, i) => ({ ...f, value: values[i] }));
}

export const FACES: Face[] = buildFaces();

/** How to hold the die so this number faces her, upright. */
export function restingOn(value: number): Quat {
  const face = FACES.find((f) => f.value === value) ?? FACES[0];
  return fromRows(face.right, face.up, face.normal);
}

// ── The roll ─────────────────────────────────────────────────────────────────
/**
 * The faces to tumble onto, in order. This replays the server's house rules on
 * the faces it already rolled (14 rerolls, 11 rerolls unless the partner is a
 * human friend, 17 rolls twice more), so it never picks a number itself. When
 * a chain runs out the server gives her pick, 15, without rolling it; the die
 * tumbles onto 15 there too, so what she sees matches what she gets. If the
 * faces don't replay cleanly, it falls back to the faces as they came.
 */
export function tumblePlan(faces: number[], partner: string): number[] {
  const plan: number[] = [];
  let used = 0;
  let clean = true;
  const land = (budget: number): void => {
    if (used >= 8 || budget <= 0) { plan.push(15); return; }
    if (used >= faces.length) { clean = false; return; }
    const face = faces[used];
    used += 1;
    plan.push(face);
    if (face === 14) return land(budget - 1);
    if (face === 11 && partner !== 'human') return land(budget - 1);
    if (face === 17) { land(budget - 1); land(budget - 1); }
  };
  land(4);
  return clean && used === faces.length ? plan : faces.slice();
}

/** How long each tumble takes: about 2 seconds for the first, quicker after, never past 6 in all. */
export function tumbleDurations(count: number): number[] {
  if (count <= 0) return [];
  const rest = count > 1 ? Math.min(1100, 4000 / (count - 1)) : 0;
  return Array.from({ length: count }, (_, i) => (i === 0 ? 2000 : rest));
}

/** Ease out: quick at first, slowing into the landing. */
export const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);
