// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import type { ToyAnswer, ToyHello, ToyOrder, ToyReport, ToyView } from '@bytelight/shared';
import { createToys, onlyCompanion, readReport, runWords, stopWords, toys as houseToys, type ToyDeps, type ToyLine } from './toys.js';
import { createThread, getDb, initDb, listCompanions } from './db.js';
import { getLocalBrainId } from './local-brain.js';
import { seedResidentsFromConfig } from './resident-seed.js';
import { executeBeltTool, runWithBeltContext, type BeltContext } from './chat-tool-belt.js';

const TEACUP = { id: 'teacup', name: 'Teacup' };
const LUSH = { name: 'Lush', parts: ['vibrate' as const], battery: 80, answers: true, doing: [] };
const NORA = { name: 'Nora', parts: ['vibrate' as const, 'rotate' as const], battery: 40, answers: true, doing: [] };
const LANDED: ToyAnswer = { result: 'landed', level: 5, ms: 10_000, lowered: false, shortened: false };
const WAVE = [{ move: 'wave' as const, seconds: 12, from: 2, to: 9, beat: 6 }];
const settle = () => new Promise<void>((r) => setImmediate(r));

/** A pretend house and a pretend clock. */
function house(over: Partial<ToyDeps> = {}) {
  let now = 0;
  let timers: Array<{ at: number; work: () => void }> = [];
  let last: ToyView | null = null;
  const toys = createToys({
    boot: 'boot-1',
    hasToken: () => true,
    appOn: () => true,
    now: () => now,
    after: (ms, work) => {
      const timer = { at: now + ms, work };
      timers.push(timer);
      return { cancel: () => { timers = timers.filter((t) => t !== timer); } };
    },
    onlyCompanion: (thread) => (thread === 'group' ? null : thread === 'other' ? { id: 'lantern', name: 'Lantern' } : TEACUP),
    people: () => [TEACUP],
    changed: (view) => { last = view; },
    patterns: () => [{ id: '1', name: 'Slow Tide', phases: WAVE, repeat: 0, part: null, madeBy: null, updatedAt: '' }],
    ownGapMs: () => 600_000,
    ...over,
  });
  return {
    toys,
    last: () => last,
    now: () => now,
    async pass(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.work();
        await settle();
      }
      now = end;
    },
    live: (strength: unknown, seconds: unknown, thread = 'chat') => toys.ownTurn(thread, () => toys.run(thread, strength, seconds)),
  };
}
type House = ReturnType<typeof house>;

/** A pretend Android app: everything it was told, and what it answers (null is silence). */
function phone(h: House, name = 'phone-1') {
  const told: Array<ToyOrder | ToyHello> = [];
  let answer: ((order: ToyOrder) => Partial<ToyAnswer> | null) = () => LANDED;
  let open = true;
  let report: ToyReport = {
    phone: name, now: 0, toy: 'Lush', limits: { strength: 8, seconds: 30 }, control: null, running: null, battery: 80, plays: true, mayBeRunning: false,
  };
  const line: ToyLine = {
    send(message) {
      if (!open) return false;
      told.push(message);
      if (message.type === 'toy_house') return true;
      const said = answer(message);
      if (said) setImmediate(() => h.toys.phoneAnswered(line, message.id, { ...LANDED, ...said }));
      return true;
    },
  };
  const say = (next: Partial<ToyReport> = {}, on = line) => {
    // Its clock started long before the house's.
    report = { ...report, now: 9_000_000 + h.now(), ...next };
    h.toys.phoneSaid(on, report);
  };
  return {
    line, told, say,
    orders: () => told.filter((m): m is ToyOrder => m.type !== 'toy_house'),
    answers: (next: typeof answer) => { answer = next; },
    give: (grant = 'grant-1', companionId = 'teacup', at = 'boot-1') => say({ control: { grant, companionId, house: at, msLeft: 600_000 } }),
    drop: () => { open = false; h.toys.phoneGone(line); },
  };
}

function handed(over: Partial<ToyDeps> = {}) {
  const h = house(over);
  const p = phone(h);
  p.give();
  return { h, p };
}
const why = (run: { ran: boolean; why?: string }) => run.why ?? '';

test('a toy that connects gives nobody control', async () => {
  const h = house();
  const p = phone(h);
  p.say();
  assert.equal(h.toys.view().toy, 'Lush');
  assert.equal(h.toys.view().control, null);
  assert.match(why(await h.live(3, 5)), /hasn't given you control/);
  assert.deepEqual(p.orders(), []);
});

test('a command goes to the phone with its control and a deadline on the phone\'s clock, and the phone\'s answer comes back', async () => {
  const { h, p } = handed();
  await h.pass(2_000);
  p.answers(() => ({ level: 8, ms: 30_000, lowered: true, shortened: true }));
  const run = await h.live(20, 500);
  assert.deepEqual(run, { ran: true, strength: 8, seconds: 30, lowered: true, shortened: true, on: 'Lush' });
  assert.match(runWords(run), /"confirmed":true.*shaped_to_their_ceiling/);
  const [order] = p.orders();
  assert.ok(order.type === 'toy_run');
  assert.deepEqual([order.grant, order.level, order.seconds, order.before], ['grant-1', 20, 500, 9_007_000]);
});

test('nonsense is refused and nothing goes out', async () => {
  const { h, p } = handed();
  for (const [strength, seconds] of [[0, 5], [-3, 5], [21, 5], ['lots', 5], [NaN, 5], [5, 0], [5, null], [Infinity, 5]]) {
    assert.equal((await h.live(strength, seconds)).ran, false);
  }
  assert.deepEqual(p.orders(), []);
});

test('only his own turns in the app may reach the toy', async () => {
  const { h, p } = handed();
  // Discord, Telegram, a guest, another house: none of them are marked.
  assert.equal((await h.toys.run('chat', 3, 5)).ran, false);
  assert.equal((await h.toys.run(undefined, 3, 5)).ran, false);
  // A turn in one chat opens nothing in another.
  assert.equal((await h.toys.ownTurn('chat', () => h.toys.run('elsewhere', 3, 5))).ran, false);
  // And when the turn is over, so is the mark, also after a turn that broke.
  await h.live(3, 5);
  await assert.rejects(h.toys.ownTurn('chat', async () => { throw new Error('broke'); }));
  assert.equal((await h.toys.run('chat', 3, 5)).ran, false);
  assert.equal(p.orders().length, 1);
});

test('a group chat, and a companion without control, are refused', async () => {
  const { h, p } = handed();
  assert.equal((await h.live(3, 5, 'group')).ran, false);
  assert.match(why(await h.live(3, 5, 'other')), /Someone else/);
  assert.deepEqual(p.orders(), []);
  assert.equal(h.toys.noteFor('group', 'Her'), '');
  assert.equal(h.toys.noteFor('other', 'Her'), '');
  assert.match(h.toys.noteFor('chat', 'Her'), /ceiling is 8 of 20/);
});

test('control an older app gave for a while runs out here too, and does not live through a restart of the house', async () => {
  const { h } = handed();
  await h.pass(600_001);
  assert.equal((await h.live(3, 5)).ran, false);
  const next = house({ boot: 'boot-2' });
  const p = phone(next);
  p.give('grant-1', 'teacup', 'boot-1');
  assert.equal(next.toys.view().control, null);
  assert.equal((await next.live(3, 5)).ran, false);
  assert.deepEqual(p.orders(), []);
});

test('STOP on the phone reaches the house as control that is gone', async () => {
  const { h, p } = handed();
  p.say({ control: null });
  assert.equal(h.last()?.control, null);
  assert.equal((await h.live(3, 5)).ran, false);
  assert.deepEqual(p.orders(), []);
});

test('STOP on another screen takes control here first, then tells the phone, and only the phone can say stopped', async () => {
  const { h, p } = handed();
  const stopping = h.toys.stop();
  assert.equal(h.toys.view().control, null);
  assert.equal(h.toys.view().stop, 'sending');
  await stopping;
  assert.equal(p.orders()[0].type, 'toy_stop');
  assert.equal(h.toys.view().stop, 'stopped');
  // A report from before the phone heard opens nothing again.
  p.give();
  assert.equal(h.toys.view().control, null);
  assert.equal((await h.live(3, 5)).ran, false);
});

test('STOP pressed while a command is on its way: the companion hears stopped, whatever the phone answers', async () => {
  const { h, p } = handed();
  p.answers(() => null);
  const running = h.live(3, 30);
  await settle();
  const [order] = p.orders();
  p.answers(() => LANDED);
  await h.toys.stop();
  h.toys.phoneAnswered(p.line, order.id, LANDED);
  assert.match(why(await running), /pressed STOP/);
});

test('a phone that never answers is not confirmed, and says so', async () => {
  const { h, p } = handed();
  p.answers(() => null);
  const running = h.live(3, 5);
  await settle();
  await h.pass(12_000);
  const run = await running;
  assert.equal(run.ran, false);
  assert.match(runWords(run), /"confirmed":false.*didn't answer/);
});

test('a socket that drops answers at once, and the other screens keep STOP while the toy could be on', async () => {
  const { h, p } = handed();
  p.answers(() => null);
  const running = h.live(3, 5);
  await settle();
  p.drop();
  assert.match(why(await running), /Not confirmed/);
  assert.equal(h.toys.view().control?.name, 'Teacup');
  assert.equal(h.toys.view().toy, null);
  assert.match(why(await h.live(3, 5)), /isn't connected to the house/);
  await h.toys.stop();
  assert.equal(h.toys.view().stop, 'failed');
  await h.pass(600_001);
  assert.equal(h.toys.view().control, null);
});

test('a phone that comes back with control STOP took is told to stop, and nobody else is', async () => {
  const { h, p } = handed();
  p.drop();
  await h.toys.stop();
  const again = phone(h);
  again.give();
  await settle(); await settle();
  assert.deepEqual(again.orders().map((o) => o.type), ['toy_stop']);
  assert.equal(h.toys.view().stop, 'stopped');
  assert.equal(h.toys.view().control, null);
});

test('the same app on a new socket takes the place of the old one', async () => {
  const { h, p } = handed();
  const next = phone(h);
  next.give();
  assert.equal((await h.live(3, 5)).ran, true);
  assert.equal(p.orders().length, 0);
  assert.equal(next.orders().length, 1);
  // The old socket closing late takes nothing with it.
  p.drop();
  assert.equal((await h.live(3, 5)).ran, true);
});

test('of two phones, only the one she gave control on last acts, and the first is stopped', async () => {
  const { h, p } = handed();
  const second = phone(h, 'phone-2');
  second.say();
  assert.equal((await h.live(3, 5)).ran, true);
  assert.deepEqual([p.orders().length, second.orders().length], [1, 0]);
  second.give('grant-2');
  await settle();
  assert.equal(p.orders().at(-1)?.type, 'toy_stop');
  p.give('grant-1'); // sent before it heard
  assert.equal((await h.live(3, 5)).ran, true);
  assert.deepEqual(second.orders().map((o) => o.type), ['toy_run']);
  assert.equal(p.orders().filter((o) => o.type === 'toy_run').length, 1);
});

test('only the phone that was asked can answer', async () => {
  const { h, p } = handed();
  const other = phone(h, 'phone-2');
  other.say();
  p.answers(() => null);
  const running = h.live(3, 5);
  await settle();
  h.toys.phoneAnswered(other.line, p.orders()[0].id, LANDED);
  await h.pass(12_000);
  assert.equal((await running).ran, false);
});

test('nothing but a landed command is told as confirmed', async () => {
  const { h, p } = handed();
  for (const result of ['silent', 'stopped', 'replaced', 'lost', 'no_toy', 'control_off', 'stopping', 'bad_level', 'late', 'error', 'done'] as const) {
    p.answers(() => ({ result: result as ToyAnswer['result'] }));
    const run = await h.live(3, 5);
    assert.equal(run.ran, false, result);
    assert.match(runWords(run), /"confirmed":false/);
  }
  assert.ok(p.told.some((m) => m.type === 'toy_house'), 'after "late" the phone is asked where it is');
});

test("a companion's own stop leaves control alone, and is only confirmed by the phone", async () => {
  const { h, p } = handed();
  assert.match(stopWords(await h.toys.quiet()), /"confirmed":true/);
  assert.equal(p.orders()[0].type, 'toy_quiet');
  assert.ok(h.toys.view().control);
  p.answers(() => ({ result: 'silent' }));
  assert.match(stopWords(await h.toys.quiet()), /"confirmed":false/);
  assert.equal((await house().toys.quiet()).ok, false);
});

test('turned off in Settings, it refuses even with control', async () => {
  let on = true;
  const { h, p } = handed({ appOn: () => on });
  assert.deepEqual(h.toys.hello(), { type: 'toy_house', house: 'boot-1', on: true, only: TEACUP });
  on = false;
  assert.equal((await h.live(3, 5)).ran, false);
  assert.deepEqual(p.orders(), []);
  assert.equal(h.toys.hello().on, false);
  assert.equal(house({ people: () => [TEACUP, { id: 'lantern', name: 'Lantern' }] }).toys.hello().only, null);
});

test('one play goes to the phone whole, composed or by name, and the phone says how long', async () => {
  const { h, p } = handed();
  p.answers(() => ({ level: 8, ms: 180_000, lowered: true }));
  const play = (args: Record<string, unknown>) => h.toys.ownTurn('chat', () => h.toys.play('chat', args));
  const run = await play({ phases: [{ move: 'wave', seconds: '20', from: 2, to: 14 }, { move: 'glide', seconds: 5, to: 0 }] });
  assert.match(runWords(run), /"confirmed":true.*3 minutes/);
  const [first] = p.orders();
  assert.ok(first.type === 'toy_play');
  assert.deepEqual(first.play.phases[0], { move: 'wave', seconds: 20, from: 2, to: 14, beat: 6 });
  assert.equal(first.play.repeat, 0);
  assert.equal((await play({ pattern: ' slow  tide ' })).ran, true);
  const second = p.orders()[1];
  assert.ok(second.type === 'toy_play' && second.play.title === 'Slow Tide' && second.play.phases[0].to === 9);
  assert.match(why(await play({ pattern: 'nope' })), /no saved pattern/);
  assert.match(why(await play({ phases: [{ move: 'sprint', seconds: 2, to: 4 }] })), /move is one of/);
  assert.match(why(await h.toys.play('chat', { pattern: 'slow tide' })), /own turns/);
  assert.equal(p.orders().length, 2);
});

test('an app from before plays gets no play, and he is told to say so', async () => {
  const { h, p } = handed();
  p.say({ plays: false });
  assert.match(why(await h.toys.ownTurn('chat', () => h.toys.play('chat', { pattern: 'slow tide' }))), /update/);
  assert.equal((await h.live(3, 5)).ran, true);
});

test('her new message lets his play go on, only in his chat and only while he has control', async () => {
  const { h, p } = handed();
  h.toys.ownerSaid('other', 'hello');
  h.toys.ownerSaid('group', 'hello');
  assert.deepEqual(p.orders(), []);
  h.toys.ownerSaid('chat', 'hello');
  assert.deepEqual(p.orders().map((o) => o.type), ['toy_renew']);
  p.say({ control: null });
  h.toys.ownerSaid('chat', 'hello');
  assert.equal(p.orders().length, 1);
});

test('red, alone, in any chat, stops everything and takes control back', async () => {
  for (const [words, stops] of [['red', true], [' *Red!* ', true], ['RED RED', true], ['the red dress', false], ['reddish', false], ['', false]] as const) {
    const { h, p } = handed();
    assert.equal(h.toys.ownerSaid('group', words), stops, words);
    assert.equal(h.toys.view().control === null, stops);
    await settle(); await settle();
    assert.equal(p.orders().some((o) => o.type === 'toy_stop'), stops);
  }
  const note = handed().h.toys.noteFor('group', 'Her', 'red');
  assert.match(note, /said red/);
  assert.doesNotMatch(note, /has stopped|is off/);
});

test('he can read what plays, how long is left, the limits and the battery', () => {
  const { h, p } = handed();
  p.say({ running: { strength: 6, msLeft: 90_000, by: 'Teacup', title: 'Slow Tide' } });
  const status = h.toys.status('chat');
  assert.deepEqual(status.playing, { by: 'you', name: 'Slow Tide', level_now: 6, seconds_left: 90 });
  assert.deepEqual(status.toys, [{ name: 'Lush', can: ['vibrate'], battery_percent: 80 }]);
  assert.deepEqual(status.limits, { strongest: 8, seconds_one_play_goes_on: 30 });
  assert.deepEqual(status.saved_patterns, [{ name: 'Slow Tide', by: 'your person' }]);
  assert.match(h.toys.noteFor('chat', 'Her', 'mmm'), /"Slow Tide" is still playing, at 6 of 20 now, with 2 minutes left.*Lush \(vibrate, battery 80%\)/);
  assert.ok(h.toys.status('group').why);
});

test('a report with holes in it is not used', () => {
  const good = { phone: 'p', device: null, now: 5, toy: 'Lush', limits: { strength: 8, seconds: 30 }, control: null, running: null, battery: 80, plays: true, mayBeRunning: false };
  assert.deepEqual(readReport(good), good);
  for (const bad of [null, 5, {}, { ...good, phone: '' }, { ...good, now: 'x' }, { ...good, limits: null }]) assert.equal(readReport(bad), null);
  assert.equal(readReport({ ...good, control: { grant: 'g', companionId: 'c', msLeft: 5 } })?.control, null);
});

test('only the agent marks a turn as his own, and never one of a guest or from outside the app', () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..');
  const found: string[] = [];
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    for (const line of readFileSync(join(src, file), 'utf8').split('\n')) if (/\.ownTurn\(/.test(line)) found.push(`${relative('', file)}: ${line.trim()}`);
  }
  assert.equal(found.length, 2, found.join('\n'));
  assert.ok(found.every((f) => f.startsWith('services/agent.ts')));
  assert.match(found[0], /platform === 'web' && opts\?\.audience\?\.kind !== 'guest' \?/);
  assert.match(found[1], /_processQuery\(threadId, note \+ prompt, true.*, 'by himself'\);$/);
});

const forever = (p: ReturnType<typeof phone>, grant = 'grant-1') => p.say({ control: { grant, companionId: 'teacup', house: 'boot-1', msLeft: null } });

test('control without an end lasts until she takes it back', async () => {
  const { h, p } = handed();
  forever(p);
  await h.pass(3 * 24 * 3_600_000);
  assert.deepEqual(h.toys.view().control, { companionId: 'teacup', name: 'Teacup', msLeft: null });
  assert.equal((await h.live(3, 5)).ran, true);
  assert.equal(h.toys.status('chat').control_lasts, 'until your person takes it back');
  await h.toys.stop();
  assert.equal((await h.live(3, 5)).ran, false);
});

test('a phone that is gone for long is no longer shown with control, and STOP still takes it back', async () => {
  const { h, p } = handed();
  forever(p);
  p.drop();
  assert.ok(h.toys.view().control);
  assert.equal(h.toys.noteForWake('chat', 'Her'), '');
  await h.pass(10 * 60_000 + 1);
  assert.equal(h.toys.view().control, null);
  // It only lost the house for a while: then he still has it.
  const back = phone(h);
  forever(back);
  assert.ok(h.toys.view().control);
  back.drop();
  await h.pass(10 * 60_000 + 1);
  assert.equal(h.toys.view().control, null);
  await h.toys.stop();
  const late = phone(h);
  forever(late);
  await settle(); await settle();
  assert.equal(h.toys.view().control, null);
  assert.deepEqual(late.orders().map((o) => o.type), ['toy_stop']);
});

test('an app that was started again has nothing of what it held before', async () => {
  const { h, p } = handed();
  p.say({ device: 'her-phone', control: { grant: 'grant-1', companionId: 'teacup', house: 'boot-1', msLeft: null } });
  p.drop();
  assert.ok(h.toys.view().control);
  const again = phone(h, 'phone-2');
  again.say({ device: 'her-phone' });
  assert.equal(h.toys.view().control, null);
});

test('a play for one toy or one part names it, and what cannot be is refused with what there is', async () => {
  const { h, p } = handed();
  p.say({ toy: 'Lush and Nora', toys: [LUSH, NORA] });
  const run = (on: Record<string, unknown>) => h.toys.ownTurn('chat', () => h.toys.run('chat', 3, 5, on));
  const all = await run({});
  assert.ok(all.ran && all.on === 'Lush, Nora');
  assert.ok((await run({ toy: ' nora ', part: 'Rotate' })).ran);
  const spin = await run({ part: 'rotate' });
  assert.ok(spin.ran && spin.on === 'Nora');
  const sent = p.orders().map((o) => (o.type === 'toy_run' ? [o.toy, o.part] : null));
  assert.deepEqual(sent, [[undefined, undefined], ['Nora', 'rotate'], [undefined, 'rotate']]);
  assert.match(why(await run({ toy: 'Edge' })), /Connected now: Lush \(vibrate\); Nora \(vibrate, rotate\)/);
  assert.match(why(await run({ toy: 'Lush', part: 'rotate' })), /Lush can't do that/);
  assert.match(why(await run({ part: 'wiggle' })), /part is one of/);
  assert.equal(p.orders().length, 3);
  p.answers(() => ({ result: 'silent', missed: ['Nora'] }));
  assert.match(why(await run({})), /didn't land on: Nora/);
  p.answers(() => ({ missed: ['Nora'] }));
  const some = await run({});
  assert.ok(some.ran && some.on === 'Lush');
});

test('two commands in one breath both reach the phone, one after the other', async () => {
  const { h, p } = handed();
  p.say({ toys: [LUSH, NORA] });
  const both = await h.toys.ownTurn('chat', () => Promise.all([h.toys.run('chat', 3, 5, { toy: 'Lush' }), h.toys.run('chat', 4, 5, { toy: 'Nora' })]));
  assert.ok(both.every((r) => r.ran));
  assert.equal(p.orders().length, 2);
});

test('what still waits when she presses STOP never goes, and not after she gives control again either', async () => {
  const { h, p } = handed();
  p.answers(() => null);
  const all = [h.live(3, 5), h.live(4, 5), h.live(5, 5)];
  await settle();
  assert.equal(p.orders().length, 1);
  p.answers(() => LANDED);
  const stopping = h.toys.stop();
  p.say({ control: null });
  p.give('grant-2');
  h.toys.phoneAnswered(p.line, p.orders()[0].id, LANDED);
  await stopping;
  for (const run of await Promise.all(all)) assert.match(why(run), /pressed STOP/);
  assert.equal(p.orders().filter((o) => o.type === 'toy_run').length, 1);
  assert.equal((await h.live(3, 5)).ran, true);
});

test('one toy can be stopped alone; a name nobody knows stops them all', async () => {
  const { h, p } = handed();
  p.say({ toys: [LUSH, NORA] });
  assert.ok((await h.toys.quiet('nora')).ok);
  assert.ok((await h.toys.quiet('Edge')).ok);
  assert.ok((await h.toys.quiet()).ok);
  assert.deepEqual(p.orders().map((o) => (o.type === 'toy_quiet' ? o.toy : o.type)), ['Nora', undefined, undefined]);
});

test('an app that holds one toy is sent nothing it does not know', async () => {
  const { h, p } = handed();
  const run = (on: Record<string, unknown>) => h.toys.ownTurn('chat', () => h.toys.run('chat', 3, 5, on));
  assert.ok((await run({ toy: 'Lush', part: 'vibrate' })).ran);
  const [order] = p.orders();
  assert.ok(!('toy' in order) && !('part' in order));
  assert.equal((await run({ part: 'rotate' })).ran, false);
});

test('a saved play goes to the part it was made for where a toy has it, and else to what the toy does first', async () => {
  const kept = { id: '2', name: 'Carousel', phases: WAVE, repeat: 0, part: 'rotate' as const, madeBy: 'teacup', updatedAt: '' };
  const { h, p } = handed({ patterns: () => [kept] });
  p.say({ toys: [LUSH, NORA] });
  const play = (on: Record<string, unknown>) => h.toys.ownTurn('chat', () => h.toys.play('chat', { pattern: 'carousel', ...on }));
  const both = await play({});
  assert.ok(both.ran && both.on === 'Nora');
  const lush = await play({ toy: 'Lush' });
  assert.ok(lush.ran && lush.on === 'Lush');
  await play({ toy: 'Nora', part: 'vibrate' });
  p.say({ toys: [LUSH] });
  await play({});
  assert.deepEqual(p.orders().map((o) => (o.type === 'toy_play' ? [o.toy, o.part, o.play.title] : null)), [
    [undefined, 'rotate', 'Carousel'], ['Lush', undefined, 'Carousel'], ['Nora', 'vibrate', 'Carousel'], [undefined, undefined, 'Carousel'],
  ]);
  // He is told the names of his own, and STOP takes this road with it like any other.
  assert.match(h.toys.noteFor('chat', 'Her'), /by name: "Carousel"/);
  assert.match(h.toys.noteForWake('chat', 'Her'), /by name: "Carousel"/);
  await h.toys.stop();
  assert.equal((await play({})).ran, false);
  assert.equal(p.orders().filter((o) => o.type === 'toy_play').length, 4);
});

test('a wake is told that he has the remote, only while he has it', async () => {
  const { h, p } = handed();
  p.say({ toys: [LUSH, NORA], control: { grant: 'grant-1', companionId: 'teacup', house: 'boot-1', msLeft: null } });
  assert.match(h.toys.noteForWake('chat', 'Her'), /You still have Her's remote.*ceiling is 8 of 20.*Lush \(vibrate, battery 80%\); Nora/);
  assert.equal(h.toys.noteForWake('other', 'Her'), '');
  assert.equal(h.toys.noteForWake('group', 'Her'), '');
  h.toys.ownerSaid('chat', 'red');
  assert.equal(h.toys.noteForWake('chat', 'Her'), '');
  assert.equal((await h.live(3, 5)).ran, false);
});

const byHimself = (h: House, seconds = 10, thread = 'chat') => h.toys.ownTurn(thread, () => h.toys.run(thread, 3, seconds), 'by himself');

test('what he starts by himself is ten minutes from the end of the last one, and answering her never waits', async () => {
  const { h, p } = handed();
  forever(p);
  const soon = /soonest you can do that again is in (\d+) minute/;
  assert.equal((await byHimself(h)).ran, true); // plays for 10 seconds
  await h.pass(60_000);
  assert.equal(why(await byHimself(h)).match(soon)?.[1], '10');
  assert.match(h.toys.noteForWake('chat', 'Her'), /so not in this turn/);
  assert.equal(h.toys.status('chat').soonest_you_can_start_by_yourself, 'in 10 minutes');
  // She writes: right away, and as often as he likes.
  for (let i = 0; i < 3; i++) assert.equal((await h.live(3, 5)).ran, true);
  await h.pass(600_000 + 10_000 - 60_000 - 1);
  assert.equal((await byHimself(h)).ran, false);
  await h.pass(1);
  assert.match(h.toys.noteForWake('chat', 'Her'), /you may play now.*at least 10 minutes apart/);
  assert.equal((await byHimself(h)).ran, true);
  assert.equal(p.orders().length, 5);
});

test('in one turn by himself he may still change what plays, and not start again once it ended', async () => {
  const { h, p } = handed();
  forever(p);
  await h.toys.ownTurn('chat', async () => {
    assert.equal((await h.toys.run('chat', 3, 10)).ran, true);
    await h.pass(9_000);
    assert.equal((await h.toys.run('chat', 4, 10)).ran, true);
    await h.pass(10_000);
    assert.equal((await h.toys.run('chat', 4, 10)).ran, false);
  }, 'by himself');
  // Two wakes at once start one, and STOP with a new hand-over doesn't reset the clock.
  await h.pass(600_000);
  const both = await Promise.all([byHimself(h), byHimself(h)]);
  assert.deepEqual(both.map((r) => r.ran), [true, false]);
  await h.toys.stop();
  forever(p, 'grant-2');
  assert.equal((await byHimself(h)).ran, false);
  assert.equal((await h.live(3, 5)).ran, true);
});

test('one that never started leaves no wait, one nobody confirmed does, and a longer play counts to its end', async () => {
  const { h, p } = handed();
  forever(p);
  p.answers(() => ({ result: 'asleep' }));
  assert.equal((await byHimself(h)).ran, false);
  p.answers(() => ({ result: 'silent' }));
  assert.match(why(await byHimself(h)), /Not confirmed/);
  p.answers(() => ({}));
  await h.pass(600_000);
  assert.equal((await byHimself(h)).ran, false);
  await h.pass(41_000);
  assert.equal((await byHimself(h)).ran, true);
  // Her message let it go on for three more minutes.
  p.say({ running: { strength: 3, msLeft: 180_000, by: 'Teacup', title: null } });
  await h.pass(700_000);
  assert.equal((await byHimself(h)).ran, false);
  await h.pass(80_000);
  assert.equal((await byHimself(h)).ran, true);
});

test('the number is a setting: shorter, or none', async () => {
  let gap = 180_000;
  const { h, p } = handed({ ownGapMs: () => gap });
  forever(p);
  await byHimself(h);
  await h.pass(120_000);
  assert.equal((await byHimself(h)).ran, false);
  gap = 60_000;
  assert.equal((await byHimself(h)).ran, true);
  gap = 0;
  await h.pass(11_000);
  assert.equal((await byHimself(h)).ran, true);
  assert.doesNotMatch(h.toys.noteFor('chat', 'Her'), /apart/);
});

test('through the house kit, on the real rules: his turn reaches the phone, any other does not', async () => {
  initDb(join(mkdtempSync(join(tmpdir(), 'toys-')), 'test.db'));
  seedResidentsFromConfig(getDb(), [{ name: 'Teacup' }], getLocalBrainId());
  const orders: string[] = [];
  const line: ToyLine = {
    send(message) {
      if (message.type === 'toy_house') return true;
      orders.push(message.type);
      setImmediate(() => houseToys.phoneAnswered(line, message.id, LANDED));
      return true;
    },
  };
  const thread = createThread({ id: 'chat', name: 'Chat', type: 'named', createdAt: new Date().toISOString(), companionIds: [listCompanions()[0].id] });
  const who = onlyCompanion(thread.id);
  assert.ok(who, 'the chat has one companion');
  const report = (control: ToyReport['control']): ToyReport =>
    ({ phone: 'p', now: 1, toy: 'Lush', limits: { strength: 8, seconds: 30 }, control, running: null, battery: 80, plays: true, mayBeRunning: false });
  houseToys.phoneSaid(line, report({ grant: 'g', companionId: who.id, house: houseToys.hello().house, msLeft: 60_000 }));
  const use = () => runWithBeltContext({ threadId: thread.id } as BeltContext, () => executeBeltTool('toy_run', { strength: 20, seconds: 5 }));
  assert.match(JSON.stringify(await use()), /own turns/);
  assert.match(JSON.stringify(await executeBeltTool('toy_run', { strength: 3, seconds: 5 })), /own turns/);
  assert.deepEqual(orders, []);
  assert.match(JSON.stringify(await houseToys.ownTurn(thread.id, use)), /phone confirmed/);
  assert.deepEqual(orders, ['toy_run']);
  await houseToys.stop();
  assert.match(JSON.stringify(await houseToys.ownTurn(thread.id, use)), /given you control/);
});
