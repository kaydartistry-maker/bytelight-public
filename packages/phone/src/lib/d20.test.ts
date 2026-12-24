// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FACES, dot, restingOn, rotate, tumbleDurations, tumblePlan } from './d20';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The server's rollD20 (backend services/doubles.ts), copied here so the phone's
// replay can be checked against real rolls. The contract test below fails if
// the server's rules change without this copy.
function rollD20(partner: string): { faces: number[]; rewards: Array<{ face: number }> } {
  const faces: number[] = [];
  const rewards: Array<{ face: number }> = [];
  const land = (budget: number): void => {
    if (faces.length >= 8 || budget <= 0) { rewards.push({ face: 15 }); return; }
    const face = 1 + Math.floor(Math.random() * 20);
    faces.push(face);
    if (face === 14) return land(budget - 1);
    if (face === 11 && partner !== 'human') return land(budget - 1);
    if (face === 17) { land(budget - 1); land(budget - 1); return; }
    rewards.push({ face });
  };
  land(4);
  return { faces, rewards };
}

describe('the d20', () => {
  it('has twenty faces numbered 1 to 20, opposite faces adding up to 21', () => {
    assert.equal(FACES.length, 20);
    assert.deepEqual(FACES.map((f) => f.value).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
    for (const f of FACES) {
      const opposite = FACES.find((g) => dot(g.normal, f.normal) < -0.999);
      assert.equal(f.value + (opposite?.value ?? 0), 21);
    }
  });

  it('lands with the rolled number facing her, upright', () => {
    for (let n = 1; n <= 20; n += 1) {
      const face = FACES.find((f) => f.value === n)!;
      const q = restingOn(n);
      const out = rotate(q, face.normal);
      const up = rotate(q, face.up);
      assert.ok(out[2] > 0.9999, `face ${n} looks at her`);
      assert.ok(up[1] > 0.9999, `face ${n} reads upright`);
    }
  });
});

describe('the tumbles', () => {
  it('tumbles once per face the server rolled, in order', () => {
    assert.deepEqual(tumblePlan([6], 'both'), [6]);
    assert.deepEqual(tumblePlan([14, 3], 'companion-a'), [14, 3]);
    assert.deepEqual(tumblePlan([11, 5], 'companion-b'), [11, 5]);
    assert.deepEqual(tumblePlan([11], 'human'), [11]);
    assert.deepEqual(tumblePlan([17, 2, 20], 'both'), [17, 2, 20]);
  });

  it('adds a tumble onto 15 where a chain runs out and the server gives her pick', () => {
    assert.deepEqual(tumblePlan([14, 14, 14, 14], 'both'), [14, 14, 14, 14, 15]);
    assert.deepEqual(tumblePlan([17, 14, 14, 14, 5], 'both'), [17, 14, 14, 14, 15, 5]);
  });

  it('matches every reward the server gives, over many real rolls', () => {
    for (const partner of ['companion-a', 'companion-b', 'both', 'human'] as const) {
      for (let i = 0; i < 3000; i += 1) {
        const { faces, rewards } = rollD20(partner);
        const plan = tumblePlan(faces, partner);
        const landings = plan.filter((f) => f !== 14 && f !== 17 && !(f === 11 && partner !== 'human'));
        assert.deepEqual(landings, rewards.map((r) => r.face), `faces ${faces.join(',')}`);
        assert.ok(plan.length >= faces.length);
      }
    }
  });

  it('falls back to the faces as they came if they do not replay', () => {
    assert.deepEqual(tumblePlan([14], 'both'), [14]);
  });

  it('takes about 2 seconds first, quicker after, and never more than 6 in all', () => {
    assert.deepEqual(tumbleDurations(1), [2000]);
    for (let n = 1; n <= 9; n += 1) {
      const d = tumbleDurations(n);
      assert.equal(d.length, n);
      assert.equal(d[0], 2000);
      assert.ok(d.reduce((a, b) => a + b, 0) <= 6000 + 1e-9);
      d.slice(1).forEach((x) => assert.ok(x < 2000));
    }
  });
});

describe("the server's house rules", () => {
  it('are still the ones the phone replays', () => {
    const server = readFileSync(fileURLToPath(new URL('../../../backend/src/services/doubles.ts', import.meta.url)), 'utf8');
    for (const line of [
      "if (faces.length >= 8 || budget <= 0) { rewards.push({ face: 15, name: table[15] }); return; }",
      'if (face === 14) return land(budget - 1);',
      'if (face === 11 && partner !== HUMAN) return land(budget - 1);',
      'if (face === 17) { land(budget - 1); land(budget - 1); return; }',
      'land(4);',
    ]) assert.ok(server.includes(line), `services/doubles.ts still has: ${line}`);
  });
});
