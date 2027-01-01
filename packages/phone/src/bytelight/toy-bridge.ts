// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Between the house and the toy this phone holds. It tells the house what
// Android says about the toy, and hands Android the house's orders. It decides
// nothing: Android checks every order again (toys/ToyGuard.java), and STOP
// doesn't come through here at all.
import type { ToyAnswer, ToyFromPhone, ToyHello, ToyOrder, ToyPerson, ToyReport, ToyTarget } from '@bytelight/shared';
import { toysHere, type ToysPlugin, type ToyState } from './toys';

type Android = Pick<ToysPlugin, 'wake' | 'turnOn' | 'run' | 'renew' | 'quiet' | 'stopFromHouse' | 'stop' | 'addListener'>;

export interface ToyBridgeDeps {
  toys: Android;
  send: (message: ToyFromPhone) => void;
  /** False while nobody is looking, so no prompt waits behind a dark screen. */
  onScreen: () => boolean;
}

/** "Lush, Nora and Max" */
export const listNames = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export function toyReport(state: ToyState): ToyReport {
  const { control, running, limits, stop, play } = state;
  const here = toysHere(state);
  return {
    phone: state.phone,
    ...(state.device ? { device: state.device } : {}),
    now: state.now,
    toy: here.length ? listNames(here.map((t) => t.name)) : null,
    // By name: which Bluetooth address a toy has stays on this phone.
    ...(state.toys ? {
      toys: here.map((t) => ({
        name: t.name, battery: t.battery, answers: t.answers, parts: t.parts.map((p) => p.part),
        doing: t.doing.map((d) => ({ part: d.part, strength: d.level, title: d.title, msLeft: d.msLeft })),
      })),
    } : {}),
    limits: { strength: limits.level, seconds: limits.commandSeconds },
    control: control.open && control.grant && control.companionId && control.house
      ? { grant: control.grant, companionId: control.companionId, house: control.house, msLeft: control.untilTaken ? null : control.msLeft } : null,
    running: play ? { strength: running.level, msLeft: play.msLeft, by: play.by, title: play.title }
      : running.level > 0 ? { strength: running.level, msLeft: running.msLeft, by: control.name, title: null } : null,
    battery: state.toy?.battery ?? null,
    plays: state.plays === true,
    mayBeRunning: stop.mayBeRunning || stop.state === 'unconfirmed',
  };
}

/** The same for as long as there is nothing new to tell. Countdowns are not news,
 *  and neither is every level a play goes through: those go out now and then. */
const news = (r: ToyReport): string => JSON.stringify([
  r.phone, r.toy, r.toys?.map((t) => [t.name, t.battery, t.answers, t.doing.map((d) => [d.part, d.title, Math.round((r.now + d.msLeft) / 1000)])]), r.limits, r.battery, r.plays, r.control?.grant, r.mayBeRunning,
  r.running && [r.running.by, r.running.title, Math.round((r.now + r.running.msLeft) / 1000)],
]);
/** How often other screens hear the level of a play. */
const LEVEL_MS = 4_000;

const target = ({ toy, part }: ToyTarget): ToyTarget => ({ ...(toy ? { toy } : {}), ...(part ? { part } : {}) });

const FAILED: ToyAnswer = { result: 'error', level: 0, ms: 0, lowered: false, shortened: false };

export function createToyBridge({ toys, send, onScreen }: ToyBridgeDeps) {
  let house: ToyHello | null = null;
  let told: string | null = null;
  let toldLevel = 0;
  let toldAt = 0;
  let listening = false;
  /** Asked about this connection already. */
  let asked = false;
  /** She said not now, so only the Toys page asks again. */
  let notNow = false;

  function hear(state: ToyState): void {
    if (!house) return;
    // Given under an earlier start of the house: it ended with it.
    if (state.control.open && state.control.companionId && state.control.house !== house.house) void toys.stop().catch(() => {});
    const report = toyReport(state);
    const next = news(report);
    const level = report.running?.strength ?? 0;
    if (next !== told || (level !== toldLevel && report.now - toldAt >= LEVEL_MS)) {
      told = next;
      toldLevel = level;
      toldAt = report.now;
      send({ type: 'toy_report', report });
    }
    offer(state);
  }

  /** The toy just connected and one companion lives here: put the one question up. Only her tap on it gives control. */
  function offer(state: ToyState): void {
    if (state.toy?.link !== 'ready') { asked = false; return; }
    if (asked || notNow || !house?.on || !house.only || state.control.open || !state.control.canOpen || !onScreen()) return;
    asked = true;
    void give(house.only).then((yes) => { if (!yes) notNow = true; }).catch(() => {});
  }

  async function give(who: ToyPerson): Promise<boolean> {
    if (!house) throw new Error("The house isn't connected. Try again in a moment.");
    const { said } = await toys.turnOn({ companionId: who.id, name: who.name, house: house.house });
    return said;
  }

  async function answer(id: string, work: () => Promise<ToyAnswer>): Promise<void> {
    let answered = FAILED;
    // The error is not passed on: it is Android's, and the house only needs to know there is no yes.
    try { answered = await work(); } catch { /* FAILED says so */ }
    send({ type: 'toy_answer', id, answer: answered });
  }

  return {
    give,

    /** The owner typed the word. The toy is right here, so it doesn't wait for the house. */
    red(): void { void toys.stop().catch(() => {}); },

    async fromHouse(message: ToyHello | ToyOrder): Promise<void> {
      switch (message.type) {
        case 'toy_house': {
          house = message;
          told = null;
          if (!listening) {
            listening = true;
            void toys.addListener('state', hear);
          }
          if (!message.on) return;
          // The house answers and she is signed in: all that calling her toy back needs.
          try { hear(await toys.wake()); } catch { /* the next connection asks again */ }
          return;
        }
        case 'toy_run': {
          const { id, grant, level, seconds, before } = message;
          return answer(id, () => toys.run({ grant, level, seconds, before, ...target(message) }));
        }
        case 'toy_play': {
          const { id, grant, before, play } = message;
          return answer(id, () => toys.run({ grant, before, phases: play.phases, repeat: play.repeat, title: play.title, ...target(message) }));
        }
        // An app from before plays doesn't know this one, and has nothing that could go on.
        case 'toy_renew': return void toys.renew({ grant: message.grant, before: message.before }).catch(() => {});
        case 'toy_quiet': return answer(message.id, () => toys.quiet(message.toy ? { toy: message.toy } : {}));
        case 'toy_stop': return answer(message.id, () => toys.stopFromHouse());
      }
    },
  };
}

export type ToyBridge = ReturnType<typeof createToyBridge>;
