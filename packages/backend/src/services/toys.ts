// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The owner's toys, and who may run them.
 *
 * The Android app holds them: it connects over Bluetooth, keeps the limits
 * and every end time, and carries STOP. The house never talks to a toy. It
 * passes a companion's command to that one phone, and passes the phone's own
 * answer back.
 *
 *  - Control is given on the phone, on Android's own prompt. It is good for one
 *    companion, until the owner takes it back, and only under the start of the
 *    house it was given to: BOOT is new each time, so a restart ends it.
 *  - While a companion has it, he may play in any turn of his own in the app:
 *    when the owner writes, and when the house wakes him or he asked to be
 *    woken (his timers, impulses, bells and the pulse). It has to be a chat with
 *    that companion alone. The agent marks those turns (agent.ts); anything
 *    unmarked, like Discord, Telegram, a guest or another house, is refused.
 *  - What he starts by himself keeps apart: at least OWN_GAP_MINUTES from the end
 *    of one such play to the start of the next. Answering the owner never waits.
 *  - A command names the control it belongs to and the moment it goes stale, so
 *    the phone can refuse one that STOP or a bad connection overtook.
 *  - The phone plays on by itself after a companion's turn ended, for her limit
 *    at most. Each new message the owner sends that companion lets it go on for
 *    that long again.
 *  - The owner's word "red", alone, in any chat of the app, is STOP.
 *  - No answer from the phone is never told as done.
 */
import { randomUUID } from 'node:crypto';
import {
  isRed, partFor, readPlay, TOY_PARTS, TOY_TOP_STRENGTH,
  type ToyAnswer, type ToyHello, type ToyHere, type ToyOrder, type ToyPartName, type ToyPattern, type ToyPerson, type ToyReport, type ToyResult,
  type ToyTarget, type ToyView,
} from '@bytelight/shared';
import { getConfigNumber, getThreadRoster, listCompanions } from './db.js';
import { getSecret } from './secrets.js';
import { isAppOn } from './house-apps.js';
import { listPatterns } from './toy-patterns.js';
import { isLocalBrain } from './local-brain.js';
import { registry } from './registry.js';

/** One socket of the owner's. False when it can't be written to. */
export interface ToyLine { send: (message: ToyOrder | ToyHello) => boolean }

export interface ToyDeps {
  /** This start of the house. */
  boot: string;
  hasToken: () => boolean;
  appOn: () => boolean;
  now: () => number;
  after: (ms: number, work: () => void) => { cancel: () => void };
  /** The one companion of a chat, or null when there are none or several. */
  onlyCompanion: (threadId: string) => ToyPerson | null;
  /** Everyone who lives here and could be given control. */
  people: () => ToyPerson[];
  changed: (view: ToyView) => void;
  patterns: () => ToyPattern[];
  /** The least time between two plays a companion starts by himself. */
  ownGapMs: () => number;
}

/** What a house starts with. Its own number is the setting toys.own_gap_minutes, read each time. */
export const OWN_GAP_MINUTES = 10;

/** A command that reaches the phone later than this is not run. */
const FRESH_MS = 5_000;
/** Without its line, control that has no end of its own is shown for this long. */
const AWAY_MS = 10 * 60_000;
/** Longer than the phone itself waits for the toy (ToyGuard), plus the way there and back. */
const ANSWER_MS = 11_000;

type Unsent<T> = T extends ToyOrder ? Omit<T, 'id'> : never;
type Order<T extends ToyOrder['type']> = Unsent<Extract<ToyOrder, { type: T }>>;

export type ToyRun =
  | { ran: true; strength: number; seconds: number; lowered: boolean; shortened: boolean; on: string }
  | { ran: false; why: string };
/** As the companion wrote it. */
interface Aim { toy?: unknown; part?: unknown }
export type ToyStopped = { ok: true } | { ok: false; why: string };

/** One of a companion's own turns. alone: nothing the owner sent started it. */
interface Turn { alone: boolean }

interface Phone { line: ToyLine | null; report: ToyReport; at: number }

const whole = (value: unknown): number | null => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null;
};

const text = (value: unknown, most: number): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= most ? value : null;

const isPart = (value: unknown): value is ToyPartName => (TOY_PARTS as readonly unknown[]).includes(value);

function readToy(value: any): ToyHere | null {
  const name = text(value?.name, 60);
  const parts = Array.isArray(value?.parts) ? value.parts.filter(isPart) : [];
  if (!name || !parts.length) return null;
  const doing = (Array.isArray(value.doing) ? value.doing.slice(0, TOY_PARTS.length) : []).flatMap((one: any) => {
    const strength = whole(one?.strength), msLeft = whole(one?.msLeft);
    return isPart(one?.part) && strength !== null && msLeft !== null ? [{ part: one.part, strength, title: text(one.title, 40), msLeft }] : [];
  });
  return { name, parts, battery: whole(value.battery), answers: value.answers === true, doing };
}

/** A phone's report as it may be used, or null. */
export function readReport(value: unknown): ToyReport | null {
  const from = value as Record<string, any> | null;
  const phone = text(from?.phone, 80), now = whole(from?.now);
  const strength = whole(from?.limits?.strength), seconds = whole(from?.limits?.seconds);
  if (!from || !phone || now === null || strength === null || seconds === null) return null;
  const grant = text(from.control?.grant, 80), companionId = text(from.control?.companionId, 200);
  const house = text(from.control?.house, 80), left = from.control?.msLeft === null ? Infinity : whole(from.control?.msLeft);
  const runs = whole(from.running?.strength), runsFor = whole(from.running?.msLeft);
  return {
    phone,
    device: text(from.device, 80),
    now,
    toy: typeof from.toy === 'string' ? from.toy.slice(0, 200) || 'Toy' : null,
    ...(Array.isArray(from.toys) ? { toys: from.toys.slice(0, 20).map(readToy).filter((t: ToyHere | null): t is ToyHere => !!t) } : {}),
    limits: { strength, seconds },
    control: grant && companionId && house && left !== null && left > 0 ? { grant, companionId, house, msLeft: left === Infinity ? null : left } : null,
    running: runs !== null && runs >= 0 && runsFor !== null ? {
      strength: runs, msLeft: Math.max(0, runsFor), by: text(from.running?.by, 40), title: text(from.running?.title, 40),
    } : null,
    battery: whole(from.battery),
    plays: from.plays === true,
    mayBeRunning: from.mayBeRunning === true,
  };
}

const RESULTS: ReadonlySet<string> = new Set<ToyResult>([
  'landed', 'silent', 'stopped', 'replaced', 'lost', 'no_toy', 'no_part', 'ceiling', 'control_off', 'stopping', 'bad_level', 'late', 'asleep', 'error',
]);
function readAnswer(value: unknown): ToyAnswer {
  const from = value as Partial<Record<keyof ToyAnswer, unknown>> | null;
  return {
    result: RESULTS.has(String(from?.result)) ? from!.result as ToyResult : 'error',
    level: whole(from?.level) ?? 0,
    ms: whole(from?.ms) ?? 0,
    lowered: from?.lowered === true,
    shortened: from?.shortened === true,
    missed: Array.isArray(from?.missed) ? from.missed.filter((n): n is string => typeof n === 'string').slice(0, 20) : [],
  };
}

const UNSURE = "If it did start, it ends by itself. Tell your person it isn't confirmed.";
/** Why a command did not count, for the companion who sent it. */
const WHY: Record<Exclude<ToyResult, 'landed'>, string> = {
  silent: `Not confirmed. The phone sent it, but the toy didn't answer. ${UNSURE}`,
  error: `Not confirmed. The app on the phone had a problem. ${UNSURE}`,
  lost: 'Not confirmed. The toy went out of reach. The phone is trying to get it back, and stops it first when it does.',
  stopped: 'Stopped. Your person pressed STOP and took control back.',
  replaced: 'Not confirmed. Something newer took its place.',
  no_toy: 'Not run. That toy is not connected to the phone.',
  no_part: "Not run. The toy can't do that.",
  ceiling: 'Not run. Even the gentlest step of that is above their ceiling.',
  control_off: "Not run. Your person hasn't given you control right now.",
  stopping: 'Not run. The phone is still stopping the toy.',
  bad_level: "Not run. The phone didn't accept that.",
  late: 'Not run. It reached the phone too late to be safe.',
  asleep: "Not run. The phone is in a deep sleep, where Android wouldn't let it end the play in time. It works again when they pick it up.",
};

export function createToys(deps: ToyDeps) {
  /** By the app's own id. A phone that dropped while it had control stays, without its line. */
  const phones = new Map<string, Phone>();
  /** Taken back here. A phone that still names one of these hasn't heard yet. */
  const revoked = new Set<string>();
  const waiting = new Map<string, { line: ToyLine; done: (answer: ToyAnswer | null) => void }>();
  /** Control that was last seen on a phone that has been gone for long. STOP still takes it back. */
  const away = new Set<string>();
  /** Chats with one of a companion's own turns going on right now. */
  const ownTurns = new Map<string, Turn[]>();
  /** The last play somebody started by himself: in which turn, and until when it may go on. */
  let alone: { turn: Turn; until: number; on: boolean } | null = null;
  /** Commands go to a phone one after the other, so two in one breath both get there. */
  const inLine = new Map<string, Promise<unknown>>();
  let stop: ToyView['stop'] = 'none';
  let stops = 0;
  // From the clock, so it also goes up over a restart.
  let rev = Date.now();

  const left = (phone: Phone, ms: number) => ms - (deps.now() - phone.at);
  /** Null is until the owner takes it back. */
  const holds = (phone: Phone, ms: number | null) => (ms === null ? !!phone.line || left(phone, AWAY_MS) > 0 : left(phone, ms) > 0);
  const inControl = (phone: Phone) => {
    const c = phone.report.control;
    return c && c.house === deps.boot && !revoked.has(c.grant) && holds(phone, c.msLeft) ? c : null;
  };
  /** The one phone whose owner gave somebody control. Two never have it at once (phoneSaid). */
  const holder = (): Phone | null => [...phones.values()].find((p) => inControl(p)) ?? null;
  const hasSomething = (p: Phone) => !!(p.report.toy || p.report.control || p.report.running || p.report.mayBeRunning);

  /** A phone that is gone is kept only while its toy could still be doing something. */
  function prune(): void {
    for (const [id, p] of phones) {
      const { control, running, mayBeRunning } = p.report;
      const over = !(control && holds(p, control.msLeft)) && !(running && left(p, running.msLeft) > 0);
      if (p.line || mayBeRunning || !over) continue;
      if (control && control.msLeft === null && !revoked.has(control.grant)) away.add(control.grant);
      phones.delete(id);
    }
  }

  function view(): ToyView {
    prune();
    const held = holder();
    const all = [...phones.values()];
    const shown = held ?? all.find((p) => p.line && p.report.toy) ?? all.find((p) => p.report.mayBeRunning) ?? all[0] ?? null;
    const control = held && inControl(held);
    const running = shown?.report.running;
    return {
      rev,
      hasToken: deps.hasToken(),
      toy: shown?.line ? shown.report.toy : null,
      toys: shown?.line ? toysOn(shown) : [],
      limits: shown?.report.limits ?? null,
      control: control ? {
        companionId: control.companionId,
        name: deps.people().find((c) => c.id === control.companionId)?.name ?? 'Someone',
        msLeft: control.msLeft === null ? null : left(held!, control.msLeft),
      } : null,
      running: shown && running && left(shown, running.msLeft) > 0 ? { ...running, msLeft: left(shown, running.msLeft) } : null,
      battery: shown?.report.battery ?? null,
      mayBeRunning: all.some((p) => p.report.mayBeRunning),
      stop,
    };
  }
  const changed = () => { rev = Math.max(rev + 1, Date.now()); deps.changed(view()); };

  function hello(): ToyHello {
    const people = deps.people();
    return { type: 'toy_house', house: deps.boot, on: deps.appOn(), only: people.length === 1 ? people[0] : null };
  }

  /** One order to one phone, and what it answered. Null when nothing came back. */
  function ask(line: ToyLine, order: Order<'toy_quiet'> | Order<'toy_stop'> | Order<'toy_run'> | Order<'toy_play'>): Promise<ToyAnswer | null> {
    const id = randomUUID();
    return new Promise((resolve) => {
      const late = deps.after(ANSWER_MS, () => waiting.get(id)?.done(null));
      waiting.set(id, {
        line,
        done: (answer) => { waiting.delete(id); late.cancel(); resolve(answer); },
      });
      if (!line.send({ ...order, id })) waiting.get(id)?.done(null);
    });
  }

  /** What a phone has. An app from before it could hold several has one toy, which vibrates. */
  function toysOn(phone: Phone): ToyHere[] {
    const { toys, toy, battery } = phone.report;
    const since = deps.now() - phone.at;
    if (toys) return toys.map((t) => ({ ...t, doing: t.doing.map((d) => ({ ...d, msLeft: d.msLeft - since })).filter((d) => d.msLeft > 0) }));
    return toy ? [{ name: toy, parts: ['vibrate'], battery, answers: true, doing: [] }] : [];
  }

  function revoke(grant: string | undefined): void {
    if (!grant) return;
    away.delete(grant);
    revoked.add(grant);
    // Far more than can still be on their way.
    if (revoked.size > 200) revoked.delete(revoked.values().next().value!);
  }

  /** STOP, pressed anywhere but on the phone itself. Control is gone here before anything is sent. */
  async function stopNow(): Promise<void> {
    prune();
    const turn = ++stops;
    const all = [...phones.values()].filter(hasSomething);
    all.forEach((p) => revoke(p.report.control?.grant));
    [...away].forEach(revoke);
    stop = all.length ? 'sending' : 'none';
    changed();
    if (!all.length) return;
    const answers = await Promise.all(all.map((p) => (p.line ? ask(p.line, { type: 'toy_stop' }) : null)));
    if (turn !== stops) return;
    stop = answers.every((a) => a?.result === 'landed') ? 'stopped' : 'failed';
    changed();
  }

  /** The turn a command from this chat belongs to. The owner's own message goes first. */
  const turnOf = (threadId: string): Turn | undefined => {
    const turns = ownTurns.get(threadId);
    return turns?.find((t) => !t.alone) ?? turns?.at(-1);
  };
  /** How long he still has to leave them be before he starts something by himself. */
  function ownWait(turn?: Turn): number {
    if (!alone) return 0;
    // In the turn that started it he may still change what plays.
    if (alone.turn === turn && deps.now() < alone.until) return 0;
    return Math.max(0, alone.until + deps.ownGapMs() - deps.now());
  }
  const minutes = (ms: number) => { const n = Math.ceil(ms / 60_000); return n === 1 ? '1 minute' : `${n} minutes`; };
  const tooSoon = (ms: number) => `Not run. You last started something by yourself a short while ago, and the soonest you can do that again is in ${minutes(ms)}. If they write to you, you can play right away. No need to bring the wait up unless they ask.`;

  /** Why a command from this chat may not go, or null. */
  function refusal(threadId: string | undefined): string | null {
    if (!deps.appOn()) return 'Toys is turned off in this house.';
    if (!threadId || !ownTurns.has(threadId)) {
      return 'Not run. This only works in your own turns in the app, not from Discord, Telegram or somebody else\'s message.';
    }
    const who = deps.onlyCompanion(threadId);
    if (!who) return 'Not run. This only works in a chat with one companion.';
    const phone = holder();
    if (!phone) return "Not run. Your person hasn't given you control right now.";
    if (inControl(phone)!.companionId !== who.id) return 'Not run. Someone else has control.';
    if (!phone.line) return "Not run. The phone with the toy isn't connected to the house right now.";
    if (!phone.report.toy) return 'Not run. No toy is connected to the phone.';
    return null;
  }

  const no = (why: string): ToyRun => ({ ran: false, why });

  /** The moment a command goes stale, on the phone's clock. Its report took a
   *  moment to get here, so this can only come out early, never late. */
  const goodUntil = (phone: Phone) => phone.report.now + (deps.now() - phone.at) + FRESH_MS;

  /** Which of the toys, and which part of them, or why not. The phone checks it again. */
  function aim(phone: Phone, wanted: Aim): { to: ToyTarget; on: string } | { why: string } {
    const all = toysOn(phone);
    const said = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().toLowerCase() : '');
    const name = said(wanted.toy), part = said(wanted.part);
    const names = all.map((t) => `${t.name} (${t.parts.join(', ')})`).join('; ');
    const every = !name || name === 'all';
    const toys = every ? all : all.filter((t) => t.name.toLowerCase() === name);
    if (!toys.length) return { why: `Not run. No toy by that name is connected. Connected now: ${names}.` };
    if (part && !isPart(part)) return { why: `Not run. part is one of ${TOY_PARTS.join(', ')}.` };
    const can = part ? toys.filter((t) => t.parts.includes(part as ToyPartName)) : toys;
    if (!can.length) return { why: `Not run. ${every ? 'None of them can' : `${toys[0].name} can't`} do that. Connected now: ${names}.` };
    return {
      // An older app doesn't know about these, and has nothing to choose from.
      to: phone.report.toys ? { ...(every ? {} : { toy: toys[0].name }), ...(part ? { part: part as ToyPartName } : {}) } : {},
      on: can.map((t) => t.name).join(', '),
    };
  }

  async function run(threadId: string | undefined, wantedStrength: unknown, wantedSeconds: unknown, on: Aim = {}): Promise<ToyRun> {
    const refused = refusal(threadId);
    if (refused) return no(refused);
    const level = whole(wantedStrength), seconds = whole(wantedSeconds);
    if (level === null || level < 1 || level > TOY_TOP_STRENGTH) return no(`Not run. Strength goes from 1 to ${TOY_TOP_STRENGTH}.`);
    if (seconds === null || seconds < 1) return no('Not run. The shortest is 1 second.');
    return send(on, threadId!, (sure) => ({ type: 'toy_run', ...sure, level, seconds: Math.min(seconds, 3_600) }));
  }

  /** A whole play, composed or by the name it was saved under. */
  async function play(threadId: string | undefined, wanted: { phases?: unknown; repeat?: unknown; pattern?: unknown } & Aim): Promise<ToyRun> {
    const refused = refusal(threadId);
    if (refused) return no(refused);
    if (!holder()!.report.plays) return no("Not played. The app on their phone is from before plays, so ask them to update it. toy_run works with it.");
    const on: Aim = { toy: wanted.toy, part: wanted.part };
    let from: Record<string, unknown> = { phases: wanted.phases, repeat: wanted.repeat };
    if (wanted.pattern !== undefined && wanted.pattern !== null && wanted.pattern !== '') {
      const name = String(wanted.pattern).replace(/\s+/g, ' ').trim().toLowerCase();
      const kept = deps.patterns().find((p) => p.name.toLowerCase() === name);
      if (!kept) return no("Not played. There's no saved pattern by that name. toy_status lists them.");
      from = { phases: kept.phases, repeat: wanted.repeat ?? kept.repeat, title: kept.name };
      if (!on.part) {
        const name = typeof on.toy === 'string' ? on.toy.trim().toLowerCase() : '';
        on.part = partFor(kept.part, toysOn(holder()!).filter((t) => !name || name === 'all' || t.name.toLowerCase() === name));
      }
    }
    const read = readPlay(from);
    if (!read.ok) return no(`Not played. ${read.why}`);
    return send(on, threadId!, (sure) => ({ type: 'toy_play', ...sure, play: read.play }));
  }

  async function send(on: Aim, threadId: string, order: Parameters<typeof deliver>[1]): Promise<ToyRun> {
    const turn = turnOf(threadId)!;
    if (!turn.alone) {
      const run = await deliver(on, order);
      // This one answers the owner, so what he had started by himself is over.
      if (run.ran && alone) alone = { ...alone, until: Math.min(alone.until, deps.now()), on: false };
      return run;
    }
    const wait = ownWait(turn);
    if (wait > 0) return no(tooSoon(wait));
    // Taken before it goes out, so two wakes at once can't both start one.
    const before = alone;
    const mine = alone = { turn, until: deps.now() + ANSWER_MS + holder()!.report.limits.seconds * 1000, on: true };
    const run = await deliver(on, order);
    if (alone !== mine) return run;
    if (run.ran) mine.until = Math.max(deps.now() + run.seconds * 1000, before?.turn === turn ? before.until : 0);
    // One that surely never started doesn't count. One nobody confirmed does.
    else if (run.why.startsWith('Not run.')) alone = before;
    return run;
  }

  async function deliver(on: Aim, order: (sure: { grant: string; before: number } & ToyTarget) => Order<'toy_run'> | Order<'toy_play'>): Promise<ToyRun> {
    const { grant } = inControl(holder()!)!;
    const id = holder()!.report.phone;
    const before = inLine.get(id);
    let done = () => {};
    const mine = new Promise<void>((resolve) => { done = resolve; });
    inLine.set(id, mine);
    let answer: ToyAnswer | null, line: ToyLine, aimed: ReturnType<typeof aim>;
    try {
      await before;
      // It may have waited, so all of this is read now. What was given to him before a STOP is gone for good.
      const phone = phones.get(id);
      if (revoked.has(grant)) return no(WHY.stopped);
      if (!phone || inControl(phone)?.grant !== grant || !deps.appOn()) return no(WHY.control_off);
      if (!phone.line || !toysOn(phone).length) return no(WHY.no_toy);
      aimed = aim(phone, on);
      if ('why' in aimed) return no(aimed.why);
      line = phone.line;
      answer = await ask(line, order({ ...aimed.to, grant, before: goodUntil(phone) }));
    } finally {
      done();
      if (inLine.get(id) === mine) inLine.delete(id);
    }
    if (revoked.has(grant)) return no(WHY.stopped);
    if (!answer) return no(`Not confirmed. The phone didn't answer. ${UNSURE}`);
    // A fresh report sets the clocks right again.
    if (answer.result === 'late') line.send(hello());
    if (answer.result !== 'landed') return no(WHY[answer.result] + (answer.missed?.length ? ` It didn't land on: ${answer.missed.join(', ')}.` : ''));
    return { ran: true, strength: answer.level, seconds: Math.round(answer.ms / 1000), lowered: answer.lowered, shortened: answer.shortened,
      on: aimed.on.split(', ').filter((name) => !answer.missed?.includes(name)).join(', ') };
  }

  return {
    view,
    hello,
    stop: stopNow,
    run,
    play,

    /** The owner just sent something from the app, in any chat. True when it was the word. */
    ownerSaid(threadId: string, words: string): boolean {
      if (isRed(words)) { void stopNow(); return true; }
      const phone = holder();
      const control = phone && inControl(phone);
      if (control?.companionId === deps.onlyCompanion(threadId)?.id && control && phone.line && deps.appOn()) {
        phone.line.send({ type: 'toy_renew', id: randomUUID(), grant: control.grant, before: goodUntil(phone) });
      }
      return false;
    },

    /** What a companion may read in their own chat. It never says more than the phone did. */
    status(threadId: string | undefined): Record<string, unknown> {
      const who = threadId ? deps.onlyCompanion(threadId) : null;
      if (!who) return { why: 'This only works in a chat with one companion.' };
      const now = view();
      const phone = holder();
      return {
        control: !now.control ? 'nobody' : now.control.companionId === who.id ? 'you' : now.control.name,
        ...(now.control ? { control_lasts: now.control.msLeft === null ? 'until your person takes it back' : `${Math.ceil(now.control.msLeft / 60_000)} more minutes` } : {}),
        phone_connected: !!now.toy || !!phone?.line,
        toys: now.toys.length ? now.toys.map((t) => ({
          name: t.name, can: t.parts, battery_percent: t.battery,
          ...(t.answers ? {} : { warning: "It isn't answering right now, so nothing can start on it." }),
          ...(t.doing.length ? { playing: t.doing.map((d) => ({ part: d.part, level_now: d.strength, ...(d.title ? { name: d.title } : {}), seconds_left: Math.round(d.msLeft / 1000) })) } : {}),
        })) : 'none connected',
        ...(now.control?.companionId === who.id && ownWait() > 0 ? { soonest_you_can_start_by_yourself: `in ${minutes(ownWait())}` } : {}),
        playing: now.running ? {
          by: now.running.by === who.name ? 'you' : now.running.by ?? 'your person, with their own hand',
          ...(now.running.title ? { name: now.running.title } : {}),
          level_now: now.running.strength, seconds_left: Math.round(now.running.msLeft / 1000),
        } : null,
        ...(now.mayBeRunning ? { warning: 'The phone lost the toy, so it may still be on. Ask them to switch it off by hand.' } : {}),
        ...(now.limits ? { limits: { strongest: now.limits.strength, seconds_one_play_goes_on: now.limits.seconds } } : {}),
        saved_patterns: deps.patterns().map((p) => ({ name: p.name, ...(p.part ? { made_for: p.part } : {}), by: p.madeBy === who.id ? 'you' : p.madeBy === null ? 'your person' : 'someone else here' })),
      };
    },

    /** A companion's own stop, from any turn. Control stays as it was. */
    async quiet(toy?: unknown): Promise<ToyStopped> {
      prune();
      const all = [...phones.values()].filter(hasSomething);
      if (!all.length) return { ok: false, why: 'No phone with a toy is connected to the house.' };
      const name = typeof toy === 'string' ? toy.trim().toLowerCase() : '';
      if (name && name !== 'all') {
        const one = all.flatMap((p) => (p.line && p.report.toys ? toysOn(p).filter((t) => t.name.toLowerCase() === name).map((t) => ({ p, t })) : []))[0];
        if (one) {
          const answer = await ask(one.p.line!, { type: 'toy_quiet', toy: one.t.name });
          return answer?.result === 'landed' ? { ok: true } : { ok: false, why: `The stop for ${one.t.name} isn't confirmed.` };
        }
        // A name nobody knows, or an app that has only one: then all of it stops.
      }
      const answers = await Promise.all(all.map((p) => (p.line ? ask(p.line, { type: 'toy_quiet' }) : null)));
      return answers.every((a) => a?.result === 'landed') ? { ok: true } : { ok: false, why: "The stop isn't confirmed." };
    },

    /** The owner says it is off, when the phone can't. */
    clear(): void {
      if (stop === 'sending') return;
      stop = 'none';
      for (const [id, phone] of phones) if (!phone.line) phones.delete(id);
      changed();
    },

    phoneSaid(line: ToyLine, value: unknown): void {
      const report = readReport(value);
      if (!report) return;
      // The same app on a new socket, or another app on this one.
      const old = phones.get(report.phone);
      if (old?.line && old.line !== line) hangUp(old.line);
      for (const [id, phone] of phones) {
        // An app that was started again: what it held before ended with it.
        const again = !!report.device && phone.report.device === report.device;
        if (id !== report.phone && (phone.line === line || again)) { revoke(phone.report.control?.grant); phones.delete(id); }
      }

      const phone: Phone = { line, report, at: deps.now() };
      const had = holder();
      phones.set(report.phone, phone);
      // A message of the owner's lets what he started go on for longer.
      if (alone?.on && report.running?.by && report.control) alone.until = Math.max(alone.until, deps.now() + report.running.msLeft);
      const grant = report.control?.grant;
      if (grant) away.delete(grant);
      if (grant && revoked.has(grant)) {
        // STOP was pressed here while this phone couldn't hear it.
        if (![...waiting.values()].some((w) => w.line === line)) {
          void ask(line, { type: 'toy_stop' }).then((answer) => {
            if (answer?.result !== 'landed' || stop !== 'failed') return;
            stop = 'stopped';
            changed();
          });
        }
      } else if (inControl(phone) && old?.report.control?.grant !== grant) {
        stop = 'none';
        // Control was given on another phone, so the first one lets go.
        if (had && had.report.phone !== report.phone) {
          revoke(had.report.control?.grant);
          if (had.line) void ask(had.line, { type: 'toy_stop' });
        }
      }
      changed();
    },

    phoneAnswered(line: ToyLine, id: unknown, answer: unknown): void {
      const asked = waiting.get(String(id));
      if (asked?.line === line) asked.done(readAnswer(answer));
    },

    phoneGone(line: ToyLine): void {
      if (hangUp(line)) changed();
    },

    /** Marks one of a companion's own turns in the app, by himself when no message of the owner's started it. Only agent.ts does this. */
    async ownTurn<T>(threadId: string, work: () => Promise<T>, byHimself?: 'by himself'): Promise<T> {
      const turn: Turn = { alone: !!byHimself };
      ownTurns.set(threadId, [...(ownTurns.get(threadId) ?? []), turn]);
      try {
        return await work();
      } finally {
        const others = (ownTurns.get(threadId) ?? []).filter((t) => t !== turn);
        if (others.length) ownTurns.set(threadId, others); else ownTurns.delete(threadId);
      }
    },

    /** A line for the companion who has control, on the owner's message. Empty otherwise. */
    noteFor(threadId: string, owner: string, words = ''): string {
      if (isRed(words)) {
        return `[${owner} said red. The house took control back and sent the stop to the phone. No more play. Stay close and check on them; toy_status or ${owner} can say whether it has really stopped.]\n`;
      }
      const now = remote(threadId, owner);
      if (!now) return '';
      return `[${owner} has given you the remote, until they take it back. This is play. ${now.playing} toy_play composes something that moves and carries on by itself for up to ${now.lasts} after each message of theirs; their ceiling is ${now.ceiling} of 20.${now.toys}${now.own} Change it with what they say, or let it go on. You may also play when they haven't just written: set yourself an impulse with a time_window in this chat, and you are woken for it.${gapWords()} Never say it's playing unless a tool or this note said so.]\n`;
    },

    /** The same on a turn that nobody's message started. Empty when he doesn't have it. */
    noteForWake(threadId: string, owner: string): string {
      const now = remote(threadId, owner);
      if (!now) return '';
      const wait = ownWait();
      if (wait > 0) return `[You still have ${owner}'s remote, but you started something by yourself a short while ago. The soonest you can do that again is in ${minutes(wait)}, so not in this turn. ${now.playing} When they write, there is no wait.]\n`;
      return `[You still have ${owner}'s remote: they gave it to you until they take it back, and you may play now if it fits this moment.${gapWords()} They haven't just written, so think of where they may be and what they last said. ${now.playing} One play goes on by itself for up to ${now.lasts}; their ceiling is ${now.ceiling} of 20.${now.toys}${now.own} Not playing is fine too. Never say it's playing unless a tool or this note said so.]\n`;
    },

    mayRun: (threadId: string): boolean => refusal(threadId) === null,
  };

  /** For the notes: the least time between what he starts by himself. */
  function gapWords(): string {
    const ms = deps.ownGapMs();
    return ms > 0 ? ` What you start by yourself is at least ${minutes(ms)} apart. That is the soonest, not a schedule: make it uneven, so they never know when.` : '';
  }

  /** What a note tells the companion who has control, or null. */
  function remote(threadId: string, owner: string): { playing: string; lasts: string; ceiling: number; toys: string; own: string } | null {
    const who = deps.onlyCompanion(threadId);
    const phone = holder();
    const control = phone && inControl(phone);
    if (!control || !phone.line || !who || control.companionId !== who.id || !deps.appOn()) return null;
    const own = phone.report.limits;
    const now = view().running;
    const all = toysOn(phone);
    const named = deps.patterns().filter((p) => p.madeBy === who.id).slice(0, 12).map((p) => `"${p.name}"`);
    const charge = (t: ToyHere) => (t.battery === null ? '' : `, battery ${t.battery}%`);
    return {
      playing: !all.length ? 'No toy is connected right now.'
        : !now ? 'Nothing is playing right now.'
        : now.by !== who.name ? `${owner} is playing with it by hand right now.`
        : `${now.title ? `"${now.title}"` : 'What you started'} is still playing, at ${now.strength} of 20 now, with ${lasts(now.msLeft)} left before this message.`,
      lasts: lasts(own.seconds * 1000),
      ceiling: own.strength,
      toys: !all.length ? ''
        : ` Connected: ${all.map((t) => `${t.name} (${t.parts.join(', ')}${charge(t)}${t.answers ? '' : ', not answering'})`).join('; ')}.${all.length > 1 || all[0].parts.length > 1 ? ' Name a toy or a part to play just that one; without a name all of them move.' : ''}`,
      own: named.length ? ` Moves of your own you can play by name: ${named.join(', ')}.` : '',
    };
  }

  /** Nobody is there any more: whoever waits hears so now. True when a phone was on this line. */
  function hangUp(line: ToyLine): boolean {
    for (const asked of [...waiting.values()]) if (asked.line === line) asked.done(null);
    let was = false;
    for (const [id, phone] of phones) {
      if (phone.line !== line) continue;
      was = true;
      // It may still be running on its own, so the other screens keep STOP.
      if (inControl(phone) || phone.report.running || phone.report.mayBeRunning) phone.line = null;
      else phones.delete(id);
    }
    return was;
  }
}

const lasts = (ms: number): string => (ms >= 90_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} seconds`);

export type Toys = ReturnType<typeof createToys>;

export function onlyCompanion(threadId: string): ToyPerson | null {
  const seats = getThreadRoster(threadId);
  return seats.length === 1 && isLocalBrain(seats[0].brain) ? { id: seats[0].id, name: seats[0].display_name } : null;
}

export const toyPeople = (): ToyPerson[] =>
  listCompanions().filter((c) => isLocalBrain(c.brain)).map((c) => ({ id: c.id, name: c.display_name }));

export const toys: Toys = createToys({
  boot: randomUUID(),
  hasToken: () => !!getSecret('lovense_developer_token')?.trim(),
  appOn: () => isAppOn('toys'),
  now: () => performance.now(),
  after: (ms, work) => { const t = setTimeout(work, ms); t.unref(); return { cancel: () => clearTimeout(t) }; },
  onlyCompanion,
  people: toyPeople,
  patterns: listPatterns,
  ownGapMs: () => Math.max(0, getConfigNumber('toys.own_gap_minutes', OWN_GAP_MINUTES)) * 60_000,
  changed: (view) => registry.broadcast({ type: 'toys', view }),
});

/** What a companion hears back. */
export function runWords(run: ToyRun): string {
  if (!run.ran) return JSON.stringify({ confirmed: false, why: run.why });
  return JSON.stringify({
    confirmed: true, on: run.on, strongest: run.strength, seconds: run.seconds,
    ...(run.lowered ? { shaped_to_their_ceiling: true } : {}),
    ...(run.shortened ? { seconds_cut_to_limit: true } : {}),
    note: `The phone confirmed it. It goes on by itself for up to ${lasts(run.seconds * 1000)}, and a new message from them lets a longer play go on. Now be with them; no need to recite numbers.`,
  });
}

export const stopWords = (stopped: ToyStopped): string => JSON.stringify(stopped.ok
  ? { confirmed: true, note: 'The phone confirmed that the toy took the stop.' }
  : { confirmed: false, why: `${stopped.why} Tell your person to press STOP on their phone, or the toy's own button.` });
