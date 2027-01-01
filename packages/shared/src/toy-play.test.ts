// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isRed, playAt, playCurve, playFromDrawing, playTop, readPlay, type ToyPhase } from './toy-play.js';

const p = (move: ToyPhase['move'], seconds: number, from: number, to: number, beat: number): ToyPhase => ({ move, seconds, from, to, beat });
const TIDE = { title: null, repeat: 0, phases: [p('wave', 12, 2, 8, 6), p('glide', 4, 0, 5, 0), p('pulse', 6, 1, 7, 2), p('flutter', 5, 2, 6, 0)] };

test('the curve is the one the phone plays', () => {
  // The same numbers are in the phone's ToyGuardTest.java.
  const at = [0, 0.5, 3, 7.3, 13, 15.9, 16.4, 17.5, 21.9, 22.5, 24.1, 26.8, 27, 30];
  const level = [3, 2.775, 8, 4.3763, 2.4688, 4.9945, 5.5185, 1, 1, 2.3901, 4.6815, 5.261, 5.5406, 8];
  at.forEach((t, i) => assert.ok(Math.abs(playAt(TIDE, t, 3) - level[i]) < 0.001, `at ${t}`));
});

test('it never jumps, not between phases and not from one round to the next', () => {
  let before = playAt(TIDE, 0, 14);
  assert.equal(before, 14);
  for (let t = 0.02; t < 90; t += 0.02) {
    const now = playAt(TIDE, t, 14);
    assert.ok(Math.abs(now - before) < 1, `at ${t.toFixed(2)}: ${before} to ${now}`);
    assert.ok(now >= 0 && now <= 14);
    before = now;
  }
});

test('what comes in is checked, in words somebody can act on', () => {
  const read = readPlay({ phases: '[{"move":"pulse","seconds":"9","to":7}]' });
  assert.ok(read.ok);
  assert.deepEqual(read.play, { phases: [p('pulse', 9, 0, 7, 2)], repeat: 0, title: null });
  assert.equal(playTop(read.play), 7);
  const bad: Array<[unknown, RegExp]> = [
    [null, /at least one/], [{ phases: [{ move: 'run', seconds: 1, to: 1 }] }, /Phase 1: move/],
    [{ phases: [{ move: 'hold', seconds: 0, to: 1 }] }, /seconds/], [{ phases: [{ move: 'hold', seconds: 5, to: 21 }] }, /levels/],
    [{ phases: [{ move: 'hold', seconds: 5 }] }, /levels/], [{ phases: [{ move: 'wave', seconds: 5, to: 5, beat: 0.1 }] }, /beat/],
    [{ phases: [{ move: 'hold', seconds: 5, to: 0 }] }, /nothing would be felt/], [{ phases: [{ move: 'hold', seconds: 5, to: 5 }], repeat: 1.5 }, /repeat/],
    [{ phases: Array(25).fill({ move: 'hold', seconds: 5, to: 5 }) }, /24/],
  ];
  for (const [value, why] of bad) { const r = readPlay(value); assert.ok(!r.ok && why.test(r.why), JSON.stringify(r)); }
});

test('a drawing becomes few phases that stay close to the hand', () => {
  const drawn = Array.from({ length: 200 }, (_, i) => [i * 0.1, 6 + 5 * Math.sin(i / 25)] as const);
  const phases = playFromDrawing(drawn);
  assert.ok(phases.length >= 3 && phases.length <= 24);
  const play = { phases, repeat: 1, title: null };
  assert.ok(readPlay(play).ok);
  for (const [t, level] of drawn) assert.ok(Math.abs(playAt(play, t, drawn[0][1]) - level) < 2, `at ${t}`);
  assert.deepEqual(playFromDrawing([[0, 5]]), []);
});

test('a card draws once through, inside its frame', () => {
  const curve = playCurve(TIDE, 40);
  assert.equal(curve.length, 40);
  assert.ok(curve.every((y) => y >= 0 && y <= 1));
});

test('red is a word on its own', () => {
  for (const yes of ['red', 'Red.', '**RED**', 'red red red!']) assert.equal(isRed(yes), true, yes);
  for (const no of ['', 'redo', 'red dress', 'I said red', 'not red']) assert.equal(isRed(no), false, no);
});
