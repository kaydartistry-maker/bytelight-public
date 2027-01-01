// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toyActive, type ToyView } from '@bytelight/shared';
import { answerLine, blocker, clock, doesLine, elsewhereLine, problemLine, sceneLine, spell, safetyLine, stopLine } from './toy-words';
import type { OneToy, ToyState } from '../../bytelight/toys';

const state = (over: Partial<ToyState> = {}): ToyState => ({
  phone: 'p', now: 0, known: null, letGo: false,
  sdk: true, started: false, starting: false, searching: false, nearby: true, setupProblem: null, problem: null, found: [], toy: null,
  limits: { level: 8, commandSeconds: 30, windowMinutes: 10 },
  control: { open: false, canOpen: false, msLeft: 0, grant: null, companionId: null, name: null, house: null },
  running: { active: false, level: 0, msLeft: 0, confirmed: false },
  stop: { state: 'none', reason: null, mayBeRunning: false },
  away: { floating: false, notices: true, lockTested: false, testing: false },
  ...over,
});
const answer = { sent: true, refused: null, level: 5, ms: 10_000, lowered: false, shortened: false };

test('each missing piece gets its own words, and the way out when there is one', () => {
  assert.match(blocker('browser', null)!.body, /Android app/);
  assert.match(blocker('old-app', null)!.title, /update/);
  assert.match(blocker(null, state({ sdk: false }))!.body, /docs\/TOYS\.md/);
  assert.equal(blocker(null, state({ setupProblem: 'nearby' }))!.action, 'app-settings');
  assert.match(blocker(null, state({ setupProblem: 'no-token' }))!.body, /Secrets/);
  assert.match(blocker(null, state({ setupProblem: 'signed-out' }))!.body, /Sign in/);
  assert.match(blocker(null, state({ setupProblem: 'house' }))!.title, /didn't answer/);
  assert.match(blocker(null, state({ problem: 'sdk-start' }))!.body, /token/);
  assert.equal(blocker(null, state())!.action, 'set-up');
});

test('a started SDK is never blocked, even when the house is down', () => {
  assert.equal(blocker(null, state({ started: true, setupProblem: 'house' })), null);
  assert.equal(blocker(null, null), null);
  // A phone that was set up before gets on with it, without a button in the way.
  assert.equal(blocker(null, state({ starting: true, known: 'Lush' })), null);
});

test('"Stopped" is only said once the toy answered', () => {
  const stop = (s: ToyState['stop']['state'], reason: string | null = null, mayBeRunning = false) => stopLine({ state: s, reason, mayBeRunning });
  assert.equal(stop('none'), null);
  assert.equal(stop('confirmed', 'owner'), 'Stopped.');
  assert.equal(stop('confirmed', 'time'), 'Stopped. Control ran out.');
  for (const s of ['sending', 'unconfirmed', 'unreachable'] as const) assert.doesNotMatch(stop(s, 'owner', true)!, /Stopped/);
  assert.match(stop('unconfirmed', 'owner')!, /by hand/);
  assert.match(stop('unreachable', 'lost', true)!, /may still be on/);
  // The quiet zero sent on every connect is not news.
  assert.equal(stop('confirmed', 'connected'), null);
});

test('a command says sent, what was cut, or why it was not sent', () => {
  assert.equal(answerLine(answer), 'Sent: 5 of 20 for 10 seconds.');
  assert.match(answerLine({ ...answer, lowered: true }), /Strength was cut/);
  assert.match(answerLine({ ...answer, shortened: true }), /Time was cut/);
  assert.match(answerLine({ ...answer, lowered: true, shortened: true }), /Strength and time/);
  assert.equal(answerLine({ ...answer, level: 0, ms: 0 }), 'Sent: off.');
  for (const refused of ['no_toy', 'control_off', 'stopping', 'bad_level', 'something-new']) {
    assert.match(answerLine({ ...answer, sent: false, refused }), /^Not sent/);
  }
});

test('the toy is only said to stop by itself when it reported that', () => {
  const toy = { name: 'Lush', link: 'ready' as const, battery: 80, batteryRough: false, stopsWhenLinkDrops: null, resumesLastLevel: null };
  assert.match(safetyLine(toy), /hasn't said/);
  assert.match(safetyLine({ ...toy, stopsWhenLinkDrops: true, resumesLastLevel: false }), /auto-stop is on/);
  assert.match(safetyLine({ ...toy, stopsWhenLinkDrops: true, resumesLastLevel: true }), /isn't on/);
  assert.match(safetyLine({ ...toy, stopsWhenLinkDrops: false, resumesLastLevel: false }), /isn't on/);
});

test('the scene says who plays, and never that nobody does while something runs', () => {
  const toy = { name: 'Lush', link: 'ready' as const, battery: 80, batteryRough: false, stopsWhenLinkDrops: true, resumesLastLevel: false };
  const play = { phases: [], repeat: 0, title: 'Slow Tide', by: 'Teacup', msIn: 0, msLeft: 160_000, came: 0, scale: 1 };
  const mine = { open: true, canOpen: true, msLeft: 60_000, grant: 'g', companionId: null, name: null, house: null };
  assert.equal(sceneLine(state({ known: 'Lush' })).title, 'Waiting for you');
  assert.equal(sceneLine(state({ known: 'Lush', letGo: true })).title, 'Resting');
  assert.equal(sceneLine(state({ toy })).under, 'Nobody has control.');
  assert.deepEqual(sceneLine(state({ toy, play, control: mine })), { title: 'Teacup is playing', under: 'Slow Tide, up to 2:40' });
  assert.equal(sceneLine(state({ toy, play: { ...play, by: null, title: null }, control: mine })).title, 'In your hands');
  assert.equal(sceneLine(state({ toy, control: { ...mine, companionId: 't', name: 'Teacup' } })).title, 'Teacup has control');
  assert.deepEqual([spell(1), spell(45), spell(180), spell(150)], ['1 second', '45 seconds', '3 minutes', '2 min 30']);
});

test('clock and unknown problems', () => {
  assert.equal(clock(61_000), '1:01');
  assert.equal(clock(200), '0:01');
  assert.equal(clock(-5), '0:00');
  assert.equal(problemLine(null), null);
  assert.ok(problemLine('brand-new'));
  assert.match(problemLine('search:4')!, /search.*number is 4/);
  assert.match(problemLine('not-supported')!, /nothing in this one that the app can move/);
});

test('another screen only says stopped once the phone confirmed it', () => {
  const quiet: ToyView = { rev: 1, hasToken: true, toys: [], toy: 'Lush', limits: null, control: null, running: null, battery: null, mayBeRunning: false, stop: 'none' };
  assert.equal(elsewhereLine(quiet), null);
  assert.match(elsewhereLine({ ...quiet, stop: 'stopped' })!, /^Stopped/);
  for (const stop of ['sending', 'failed'] as const) assert.doesNotMatch(elsewhereLine({ ...quiet, stop })!, /Stopped/);
  assert.match(elsewhereLine({ ...quiet, mayBeRunning: true })!, /by hand/);
  assert.match(elsewhereLine({ ...quiet, toy: null, control: { companionId: 'a', name: 'Teacup', msLeft: 1 } })!, /isn't connected/);
});

test('STOP stays on the other screens for control, a command, a lost toy and a stop nobody confirmed', () => {
  const quiet: ToyView = { rev: 1, hasToken: true, toys: [], toy: 'Lush', limits: null, control: null, running: null, battery: null, mayBeRunning: false, stop: 'none' };
  assert.equal(toyActive(quiet), false);
  assert.equal(toyActive({ ...quiet, stop: 'stopped' }), false);
  for (const over of [{ stop: 'failed' as const }, { stop: 'sending' as const }, { mayBeRunning: true }, { running: { strength: 3, msLeft: 1, by: null, title: null } }, { control: { companionId: 'a', name: 'A', msLeft: 1 } }]) {
    assert.equal(toyActive({ ...quiet, ...over }), true);
  }
});

const one = (name: string, over: Partial<OneToy> = {}): OneToy => ({
  id: name, name, link: 'ready', battery: 70, batteryRough: false, stopsWhenLinkDrops: true, resumesLastLevel: false,
  parts: [{ part: 'vibrate', steps: 20, top: 8 }], doing: [], answers: true, ...over,
});

test('with several toys it names them, and control without a timer counts nothing down', () => {
  const two = { started: true, known: 'Lush and Nora', knownToys: [{ id: '1', name: 'Lush' }, { id: '2', name: 'Nora' }] };
  const here = { ...two, toy: one('Lush'), toys: [one('Lush'), one('Nora')] };
  assert.match(sceneLine(state(two)).under, /Lush and Nora\. They find/);
  assert.match(sceneLine(state(here)).under, /^Lush and Nora are here\. Nobody has control/);
  const control = { open: true, canOpen: true, untilTaken: true, msLeft: 86_400_000, grant: 'g', companionId: 'a', name: 'Teacup', house: 'h' };
  const said = sceneLine(state({ ...here, control }));
  assert.equal(said.title, 'Teacup has control');
  assert.match(said.under, /^Until you take it back/);
  assert.doesNotMatch(sceneLine(state({ ...here, control: { ...control, companionId: null, name: null } })).under, /left/);
  assert.match(stopLine({ state: 'unreachable', reason: 'lost', mayBeRunning: true, outOfReach: ['Nora'] })!, /your Nora dropped/);
});

test('what a toy can do is one short line, and says when the ceiling is too low for a part', () => {
  assert.equal(doesLine(one('Lush')), 'Vibrates.');
  const max = one('Max', { parts: [{ part: 'vibrate', steps: 20, top: 5 }, { part: 'pump', steps: 3, top: 0 }] });
  assert.equal(doesLine(max), 'Vibrates and pumps. Your ceiling is too low for what pumps.');
});
