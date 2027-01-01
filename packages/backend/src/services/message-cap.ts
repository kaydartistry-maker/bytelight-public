// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// How many messages a minute one line may send the house.
//
// A voice call with tone on sends about ten small pieces of sound a second. They
// used to count here, so 12 to 15 seconds of open microphone used up the whole
// minute. After that the house refused the sound, the "I'm done talking" that
// follows it, and the ping that proves the line is alive, and the phone hung up.

export const MESSAGES_PER_MINUTE = 120;
const WINDOW_MS = 60_000;

/**
 * Never counted, never refused. A recording has limits of its own, in pieces and
 * in bytes (voice-recording.ts), and the rest is how the two ends stay in touch.
 */
const UNCOUNTED: ReadonlySet<string> = new Set([
  'ping', 'pong', 'visibility', 'here',
  'voice_start', 'voice_audio', 'voice_stop', 'voice_cancel',
  // The toy's phone: a lost report would leave a wrong picture.
  'toy_report', 'toy_answer',
]);

export interface MessageWindow {
  messageCount: number;
  messageWindowStart: number;
}

/**
 * Counts one message. 'full' is the first one over the limit in this minute, so
 * the caller can say so once; 'refuse' is every one after it.
 */
export function countMessage(line: MessageWindow, type: string | undefined, now: number): 'ok' | 'full' | 'refuse' {
  if (type !== undefined && UNCOUNTED.has(type)) return 'ok';
  if (now - line.messageWindowStart > WINDOW_MS) {
    line.messageCount = 0;
    line.messageWindowStart = now;
  }
  line.messageCount++;
  if (line.messageCount <= MESSAGES_PER_MINUTE) return 'ok';
  return line.messageCount === MESSAGES_PER_MINUTE + 1 ? 'full' : 'refuse';
}
