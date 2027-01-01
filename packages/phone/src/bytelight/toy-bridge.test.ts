// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ToyAnswer, ToyFromPhone, ToyHello } from '@bytelight/shared';
import { createToyBridge, toyReport } from './toy-bridge';
import type { ToyState } from './toys';

const LANDED: ToyAnswer = { result: 'landed', level: 3, ms: 5_000, lowered: false, shortened: false };
const HELLO: ToyHello = { type: 'toy_house', house: 'boot-1', on: true, only: { id: 'teacup', name: 'Teacup' } };
const NO_CONTROL = { open: false, canOpen: true, msLeft: 0, grant: null, companionId: null, name: null, house: null };
const GIVEN = { open: true, canOpen: true, msLeft: 60_000, grant: 'g', companionId: 'teacup', name: 'Teacup', house: 'boot-1' };
const LUSH = { name: 'Lush', link: 'ready' as const, battery: null, batteryRough: false, stopsWhenLinkDrops: null, resumesLastLevel: null };

const state = (over: Partial<ToyState> = {}): ToyState => ({
  phone: 'p', now: 100, known: 'Lush', letGo: false, sdk: true, started: true, starting: false, searching: false, nearby: true,
  setupProblem: null, problem: null, found: [], toy: null,
  limits: { level: 8, commandSeconds: 30, windowMinutes: 10 },
  control: NO_CONTROL,
  running: { active: false, level: 0, msLeft: 0, confirmed: true },
  stop: { state: 'none', reason: null, mayBeRunning: false },
  away: { floating: false, notices: true, lockTested: false, testing: false },
  ...over,
});
const WAVE = { move: 'wave' as const, seconds: 12, from: 2, to: 9, beat: 6 };
const settle = () => new Promise<void>((r) => setImmediate(r));

function phone(said = true) {
  const sent: ToyFromPhone[] = [];
  const did: string[] = [];
  let now = state();
  let tell: (s: ToyState) => void = () => {};
  const bridge = createToyBridge({
    send: (m) => { sent.push(m); },
    onScreen: () => true,
    toys: {
      wake: async () => { did.push('wake'); return now; },
      turnOn: async (who) => { did.push(`ask ${who?.name} ${who?.house}`); return { ...now, said }; },
      run: async (o) => { did.push('phases' in o ? `play ${o.title} ${o.phases.length} ${o.repeat}${o.toy ? ` on ${o.toy}` : ''}${o.part ? ` ${o.part}` : ''}` : `run ${o.grant} ${o.level} ${o.seconds} ${o.before}`); return LANDED; },
      renew: async (o) => { did.push(`renew ${o.grant}`); },
      quiet: async (o) => { did.push(o?.toy ? `quiet ${o.toy}` : 'quiet'); return LANDED; },
      stopFromHouse: async () => { throw new Error('Android said something'); },
      stop: async () => { did.push('stop'); return now; },
      addListener: async (_event, listener) => { tell = listener; return { remove: async () => {} }; },
    },
  });
  return { bridge, sent, did, hear: (over: Partial<ToyState>) => { now = state(over); tell(now); } };
}

test('when the house answers, the phone calls its toy back and says how it is', async () => {
  const p = phone();
  await p.bridge.fromHouse(HELLO);
  assert.deepEqual(p.did, ['wake']);
  assert.deepEqual(p.sent, [{ type: 'toy_report', report: toyReport(state()) }]);
  // Reconnecting says it again, even with nothing new.
  await p.bridge.fromHouse(HELLO);
  assert.equal(p.sent.length, 2);
});

test('a connection opens no control: it only puts the question up, once', async () => {
  const p = phone(false);
  await p.bridge.fromHouse(HELLO);
  p.hear({ toy: LUSH });
  await settle();
  p.hear({ toy: LUSH, now: 200 });
  assert.deepEqual(p.did, ['wake', 'ask Teacup boot-1']);
  assert.ok(p.sent.every((m) => m.type === 'toy_report' && m.report.control === null));
  // She said not now, so a toy that drops and comes back doesn't ask again.
  p.hear({ toy: null });
  p.hear({ toy: LUSH });
  assert.equal(p.did.length, 2);
});

test('with Toys switched off, the toy is left alone', async () => {
  const p = phone();
  await p.bridge.fromHouse({ ...HELLO, on: false });
  p.hear({ toy: LUSH });
  assert.deepEqual(p.did, []);
});

test('after a yes, a toy that dropped and came back asks again', async () => {
  const p = phone(true);
  await p.bridge.fromHouse(HELLO);
  p.hear({ toy: LUSH });
  await settle();
  p.hear({ toy: null });
  p.hear({ toy: LUSH });
  assert.equal(p.did.filter((d) => d.startsWith('ask')).length, 2);
});

test('with several companions, or before the first zero landed, nothing pops up', async () => {
  const p = phone();
  await p.bridge.fromHouse({ ...HELLO, only: null });
  p.hear({ toy: LUSH });
  assert.deepEqual(p.did, ['wake']);
  const q = phone();
  await q.bridge.fromHouse(HELLO);
  q.hear({ toy: LUSH, control: { ...NO_CONTROL, canOpen: false } });
  assert.deepEqual(q.did, ['wake']);
});

test('control from before a restart of the house is closed on the phone', async () => {
  const p = phone();
  await p.bridge.fromHouse(HELLO);
  p.hear({ toy: LUSH, control: GIVEN });
  assert.ok(!p.did.includes('stop'));
  await p.bridge.fromHouse({ ...HELLO, house: 'boot-2' });
  assert.ok(p.did.includes('stop'));
});

test('control she keeps to herself is never reported as a companion\'s', () => {
  assert.equal(toyReport(state({ control: { ...GIVEN, companionId: null, name: null, house: null } })).control, null);
  assert.deepEqual(toyReport(state({ control: GIVEN })).control, { grant: 'g', companionId: 'teacup', house: 'boot-1', msLeft: 60_000 });
  assert.equal(toyReport(state({ toy: { ...LUSH, link: 'connecting' } })).toy, null);
});

test('a countdown is not news, STOP is', async () => {
  const p = phone();
  await p.bridge.fromHouse(HELLO);
  p.hear({ toy: LUSH, control: GIVEN });
  const before = p.sent.length;
  p.hear({ toy: LUSH, now: 5_100, control: { ...GIVEN, msLeft: 55_000 } });
  assert.equal(p.sent.length, before);
  p.hear({ toy: LUSH, now: 5_200 });
  assert.equal(p.sent.length, before + 1);
});

test('a play is told once, and its level now and then, not five times a second', async () => {
  const p = phone();
  await p.bridge.fromHouse(HELLO);
  const at = (ms: number, level: number) => p.hear({
    toy: LUSH, plays: true, now: 1_000 + ms, control: GIVEN, running: { active: true, level, msLeft: 60_000 - ms, confirmed: true },
    play: { phases: [WAVE], repeat: 0, title: 'Tide', by: 'Teacup', msIn: ms, msLeft: 60_000 - ms, came: 0, scale: 1 },
  });
  p.sent.length = 0;
  for (let ms = 0; ms <= 20_000; ms += 200) at(ms, Math.round(ms / 200) % 9);
  assert.ok(p.sent.length >= 4 && p.sent.length <= 7, `${p.sent.length} reports`);
  const [first] = p.sent;
  assert.ok(first.type === 'toy_report' && first.report.running?.title === 'Tide' && first.report.running.by === 'Teacup');
  p.bridge.red();
  assert.ok(p.did.includes('stop'));
});

test('every order gets Android\'s own answer, and a failure is never a yes', async () => {
  const p = phone();
  await p.bridge.fromHouse(HELLO);
  p.sent.length = 0;
  await p.bridge.fromHouse({ type: 'toy_run', id: 'a', grant: 'g', level: 3, seconds: 5, before: 9 });
  await p.bridge.fromHouse({ type: 'toy_quiet', id: 'b' });
  await p.bridge.fromHouse({ type: 'toy_play', id: 'd', grant: 'g', before: 9, play: { phases: [WAVE], repeat: 0, title: 'Tide' } });
  await p.bridge.fromHouse({ type: 'toy_renew', id: 'e', grant: 'g', before: 9 });
  assert.ok(p.did.includes('play Tide 1 0') && p.did.includes('renew g'));
  await p.bridge.fromHouse({ type: 'toy_stop', id: 'c' });
  assert.ok(p.did.includes('run g 3 5 9'));
  assert.deepEqual(p.sent.map((m) => m.type === 'toy_answer' && [m.id, m.answer.result]), [['a', 'landed'], ['b', 'landed'], ['d', 'landed'], ['c', 'error']]);
});

const ONE = { ...LUSH, id: 'AA:BB:01', battery: 70, parts: [{ part: 'vibrate' as const, steps: 20, top: 8 }], doing: [], answers: true };
const NORA = { ...ONE, id: 'AA:BB:02', name: 'Nora', battery: 40, parts: [...ONE.parts, { part: 'rotate' as const, steps: 20, top: 8 }] };

test('several toys are told by name, with what each can and does, and never by address', () => {
  const many = state({
    device: 'her-phone', toy: ONE, control: { ...GIVEN, untilTaken: true, msLeft: 86_400_000 },
    toys: [ONE, { ...NORA, doing: [{ part: 'rotate', level: 4, title: 'Tide', msLeft: 9_000 }] }, { ...NORA, name: 'Max', link: 'connecting' }],
  });
  const report = toyReport(many);
  assert.equal(report.toy, 'Lush and Nora');
  assert.equal(report.control?.msLeft, null, 'until she takes it back');
  assert.deepEqual(report.toys?.map((t) => [t.name, t.parts, t.battery]), [['Lush', ['vibrate'], 70], ['Nora', ['vibrate', 'rotate'], 40]]);
  assert.deepEqual(report.toys?.[1].doing, [{ part: 'rotate', strength: 4, title: 'Tide', msLeft: 9_000 }]);
  assert.ok(!JSON.stringify(report).includes('AA:BB'));
});

test('a toy that joins, leaves or stops answering is news; a level is not', async () => {
  const p = phone();
  await p.bridge.fromHouse(HELLO);
  const base = { toy: ONE, control: { ...GIVEN, untilTaken: true } };
  p.hear({ ...base, toys: [ONE] });
  const n = p.sent.length;
  p.hear({ ...base, toys: [ONE] });
  assert.equal(p.sent.length, n);
  p.hear({ ...base, toys: [ONE, NORA] });
  assert.equal(p.sent.length, n + 1);
  p.hear({ ...base, toys: [ONE, { ...NORA, answers: false }] });
  assert.equal(p.sent.length, n + 2);
});

test('an order for one toy or one part goes on with its name', async () => {
  const p = phone();
  await p.bridge.fromHouse(HELLO);
  await p.bridge.fromHouse({ type: 'toy_play', id: '1', grant: 'g', before: 5, toy: 'Nora', part: 'rotate', play: { phases: [WAVE], repeat: 0, title: 'Tide' } });
  await p.bridge.fromHouse({ type: 'toy_quiet', id: '2', toy: 'Nora' });
  await p.bridge.fromHouse({ type: 'toy_quiet', id: '3' });
  assert.deepEqual(p.did.slice(1), ['play Tide 1 0 on Nora rotate', 'quiet Nora', 'quiet']);
});
