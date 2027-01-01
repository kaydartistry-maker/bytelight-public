// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What the Toys page says about each thing that can be missing or go wrong, and
// how it reports a command. Kept apart from the page so every line is tested.
import type { ToyView } from '@bytelight/shared';
import { toysHere, type ToyAnswer, type ToyLink, type ToyState } from '../../bytelight/toys';
import { listNames } from '../../bytelight/toy-bridge';

export interface Blocker { title: string; body: string; action?: 'set-up' | 'app-settings' }

/** The one thing in the way, or null when the page can be used. */
export function blocker(missing: 'browser' | 'old-app' | null, state: ToyState | null): Blocker | null {
  if (missing === 'browser') {
    return { title: 'Your phone runs the toy', body: 'A toy connects to the Android app over Bluetooth, so connecting, control and limits are on this page there.' };
  }
  if (missing === 'old-app') {
    return { title: 'Your app needs an update', body: 'This version of the Android app is from before Toys. Update the app in Settings, then come back.' };
  }
  if (!state) return null;
  if (!state.sdk) {
    return { title: 'This build has no toy SDK', body: "Lovense's SDK file wasn't there when this app was built. Each house adds its own: docs/TOYS.md has the steps." };
  }
  if (state.started) return null;
  switch (state.setupProblem) {
    case 'nearby':
      return { title: 'Nearby devices is off', body: 'Android has to let the app use Bluetooth. Allow Nearby devices in the app settings, then come back.', action: 'app-settings' };
    case 'no-token':
      return { title: 'No developer token yet', body: 'Save your Lovense developer token in Settings, Secrets. Then tap Set up.', action: 'set-up' };
    case 'signed-out':
      return { title: 'The house asked you to sign in', body: 'Sign in again, then tap Set up.', action: 'set-up' };
    case 'house':
      return { title: "The house didn't answer", body: 'The token is kept at your house, so setting up needs it once. Try again when it answers.', action: 'set-up' };
    default:
      break;
  }
  // It was set up before, so it starts by itself.
  if (state.starting && state.known) return null;
  if (state.problem === 'sdk-start') {
    return { title: "The toy SDK wouldn't start", body: 'Check that the token in Settings, Secrets is the one from your Lovense dashboard.', action: 'set-up' };
  }
  return { title: 'Set up Toys', body: 'Android will ask to find nearby devices and to show notices. The notice is your STOP button on the lock screen.', action: 'set-up' };
}

const PROBLEMS: Record<string, string> = {
  'not-supported': "Lovense's SDK found nothing in this one that the app can move, so it was let go.",
  connect: "It didn't connect. Check that it's on and that no other app is holding it.",
  search: "The search didn't work. Check that Bluetooth is on.",
  service: "Android wouldn't show the STOP notice, so control stayed off.",
};
export function problemLine(problem: string | null): string | null {
  if (!problem) return null;
  const [what, code] = problem.split(':');
  const line = PROBLEMS[what] ?? 'Something went wrong with the toy.';
  return code ? `${line} Lovense's error number is ${code}.` : line;
}

const REASONS: Record<string, string> = {
  time: 'Control ran out.',
  closed: 'The app was closed.',
  page: 'The page reloaded.',
  disconnect: 'You disconnected it.',
  house: 'STOP was pressed on another screen.',
  back: 'It came back in reach, and was stopped first.',
  service: 'Android closed the STOP notice.',
  'no-notice': "The phone locked, and notices are off, so there was no STOP button to reach.",
  'lock-untested': "The phone locked, and STOP hasn't been tested on your lock screen yet.",
  'no-floating-stop': "You left the app, and it isn't allowed to show the floating STOP button.",
  'no-answer': 'The toy stopped answering.',
};

/** Never says "stopped" unless the toy's side answered. */
export function stopLine(stop: ToyState['stop']): string | null {
  const why = stop.reason ? REASONS[stop.reason] : undefined;
  switch (stop.state) {
    case 'sending': return stop.reason === 'connected' ? null : 'Stopping…';
    case 'confirmed': return stop.reason === 'connected' ? null : `Stopped.${why ? ` ${why}` : ''}`;
    case 'unconfirmed': return "A toy hasn't answered. Switch it off by hand. The app keeps trying.";
    case 'unreachable':
      return stop.mayBeRunning
        ? `The connection to ${stop.outOfReach?.length ? `your ${listNames(stop.outOfReach)}` : 'it'} dropped while it was running, so it may still be on. Switch it off by hand. The app keeps trying to reach it and stop it.`
        : 'No toy is connected.';
    default: return null;
  }
}

const REFUSALS: Record<string, string> = {
  no_toy: 'Not sent: no toy is connected.',
  control_off: 'Not sent: control is off.',
  stopping: "Not sent: it's still stopping.",
  bad_level: "Not sent: that strength doesn't exist.",
  no_part: "Not sent: that toy can't do this.",
  ceiling: 'Not sent: even the gentlest step is above your ceiling.',
};

/** "Sent", never "done": Android says separately when the toy's side answers. */
export function answerLine(answer: ToyAnswer): string {
  if (!answer.sent) return REFUSALS[answer.refused ?? ''] ?? 'Not sent.';
  if (answer.level === 0) return 'Sent: off.';
  const cut = answer.lowered && answer.shortened ? ' Strength and time were cut to your limits.'
    : answer.lowered ? ' Strength was cut to your limit.'
    : answer.shortened ? ' Time was cut to your limit.' : '';
  return `Sent: ${answer.level} of 20 for ${Math.round(answer.ms / 1000)} seconds.${cut}`;
}

export function safetyLine(toy: ToyLink): string {
  if (toy.stopsWhenLinkDrops === null || toy.resumesLastLevel === null) {
    return "The toy hasn't said what it does when the connection drops.";
  }
  if (toy.stopsWhenLinkDrops && !toy.resumesLastLevel) {
    return "The toy's auto-stop is on. Lovense doesn't say when it acts, so test it before you trust it.";
  }
  return "The toy's auto-stop isn't on. If the connection drops, switch it off by hand.";
}

const PARTS: Record<string, string> = { vibrate: 'Vibrates', thrust: 'Thrusts', rotate: 'Turns', oscillate: 'Oscillates', finger: 'Fingers', pump: 'Pumps' };
export const partName = (part: string): string => PARTS[part] ?? part;

/** What a toy can do, in one short sentence. */
export const doesLine = (toy: { parts: Array<{ part: string; top: number }> }): string => {
  const words = toy.parts.map((p, i) => { const w = partName(p.part); return i ? w.toLowerCase() : w; });
  const over = toy.parts.filter((p) => p.top < 1).map((p) => partName(p.part).toLowerCase());
  return `${listNames(words)}.${over.length ? ` Your ceiling is too low for what ${listNames(over)}.` : ''}`;
};

/** What another screen of the owner's says. It only knows what the phone told the house. */
export function elsewhereLine(view: ToyView): string | null {
  switch (view.stop) {
    case 'sending': return 'Stopping…';
    case 'stopped': return 'Stopped. Your phone confirmed it.';
    case 'failed': return "Your phone hasn't confirmed the stop. Press STOP on the phone, or use the toy's power button.";
    default: break;
  }
  if (view.mayBeRunning) return 'The phone lost the toy, so it may still be on. Switch it off by hand.';
  if ((view.control || view.running) && !view.toy) return "Your phone isn't connected to the house right now. STOP on the phone still works.";
  return null;
}

/** The house can't be reached, so a STOP from here can't get anywhere. */
export const NO_HOUSE = "STOP didn't reach your house. Press STOP on the phone, or use the toy's power button.";

/** Lengths in words: 45 seconds, 3 minutes, 2 min 30. */
export function spell(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const m = Math.floor(seconds / 60), rest = seconds % 60;
  return rest ? `${m} min ${rest}` : `${m} minute${m === 1 ? '' : 's'}`;
}

/** What the page says over the drawing: who, and how it goes. */
export function sceneLine(state: ToyState): { title: string; under: string } {
  const { control, play, toy, known } = state;
  const here = toysHere(state);
  if (toy?.link === 'connecting') return { title: 'Almost there', under: `Connecting to your ${toy.name}.` };
  if (toy?.link !== 'ready') {
    if (!known) return { title: 'Nobody here yet', under: 'Switch your toy on and keep it close.' };
    return state.letGo
      ? { title: 'Resting', under: `You let your ${known} go. ${(state.knownToys?.length ?? 1) > 1 ? 'They stay' : 'It stays'} that way until you call ${(state.knownToys?.length ?? 1) > 1 ? 'them' : 'it'} back.` }
      : { title: 'Waiting for you', under: (state.knownToys?.length ?? 1) > 1 ? `Switch on what you like: ${known}. They find their own way here.` : `Switch your ${known} on. It finds its own way here.` };
  }
  if (play) {
    const time = `up to ${clock(play.msLeft)}`;
    if (play.by) return { title: `${play.by} is playing`, under: play.title ? `${play.title}, ${time}` : `Goes on for ${time}` };
    return play.title ? { title: play.title, under: `Yours, ${time}` } : { title: 'In your hands', under: 'Up is more. Let go and it rests.' };
  }
  if (control.open) {
    const left = control.untilTaken ? '' : `${clock(control.msLeft)} left. `;
    return control.name
      ? { title: `${control.name} has control`, under: control.untilTaken ? 'Until you take it back. Go and talk, or draw with your finger.' : `${left}Go and talk, or draw with your finger.` }
      : { title: 'In your hands', under: `${left}Draw with your finger.` };
  }
  return { title: 'Quiet', under: here.length > 1 ? `${listNames(here.map((t) => t.name))} are here. Nobody has control.` : 'Nobody has control.' };
}

export const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
