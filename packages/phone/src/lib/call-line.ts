// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What stands between a voice call and its next turn. A call used to stop dead
// (and ask for a tap) when the line blinked or when any other room in the house
// was mid-reply. Both pass by themselves, so the call waits them out instead.

export interface CallLineState {
  connectionState: string;
  presence: string;
  streamingMessageId: string | null | undefined;
}

export type CallBlock = 'reconnecting' | 'busy';

/** How long a call waits for the line or another room before it asks for a tap. */
export const LINE_WAIT_MS = 90_000;
/** How long a finished turn may take to come back as words. */
export const TRANSCRIPT_WAIT_MS = 45_000;
/** How long a sent turn may sit with nobody writing before the call says so. */
export const REPLY_WAIT_MS = 60_000;
/** How long the next piece of a reply may take while somebody is still writing. */
export const CONTINUATION_IDLE_MS = 20_000;
/** After a drop, how long the messages it missed get to land before a reply counts as over. */
export const REPLY_SETTLE_MS = 4_000;

/** Why the microphone can't open right now, or null when it can. */
export function callBlock(state: CallLineState): CallBlock | null {
  if (state.connectionState !== 'connected') return 'reconnecting';
  if (state.presence === 'active' || state.presence === 'waking' || state.streamingMessageId) return 'busy';
  return null;
}

export function waitNote(block: CallBlock, turnLost = false): string {
  if (turnLost) return 'The line dropped and that turn was lost. Say it again when the tone sounds.';
  return block === 'reconnecting'
    ? 'The line dropped. The microphone opens again as soon as it is back.'
    : 'A reply is still being written. The microphone opens when it is done.';
}

/**
 * True when a turn can no longer reach the house: its audio and its answer both
 * belong to the connection it started on, so a drop loses the turn for good.
 */
export function turnLostToDrop(phase: string, connectionState: string): boolean {
  return connectionState !== 'connected'
    && (phase === 'listening' || phase === 'hearing' || phase === 'transcribing');
}

/** What a call has of the reply it is waiting on. */
export interface ReplyProgress {
  /** At least one piece of it has been spoken. */
  started: boolean;
  /** The line dropped at some point since the turn was sent. */
  blinked: boolean;
}

export interface ReplyWait {
  afterMs: number;
  /** `listen` opens the microphone again; `ask` stops and asks for a tap. */
  then: 'listen' | 'ask';
  note?: string;
}

/**
 * How long to go on waiting for a reply, or for more of one, and what to do when
 * that runs out. Null means there is no limit: somebody is writing it.
 *
 * A line that has just come back says "nobody is writing" before it hands over
 * what was said while it was down, so after a drop that alone never ends a reply.
 */
export function replyWait(state: CallLineState, reply: ReplyProgress): ReplyWait | null {
  const block = callBlock(state);
  if (block === 'reconnecting') {
    return { afterMs: LINE_WAIT_MS, then: 'ask', note: 'Bytelight is still reconnecting. Tap to try again.' };
  }
  if (block === 'busy') return reply.started ? { afterMs: CONTINUATION_IDLE_MS, then: 'listen' } : null;
  if (reply.started) return { afterMs: reply.blinked ? REPLY_SETTLE_MS : 0, then: 'listen' };
  return { afterMs: REPLY_WAIT_MS, then: 'ask', note: 'No reply came back. Tap to speak again.' };
}

/** True while the microphone button can stop a wait without hanging up. */
export function canPauseWait(phase: string, holding: boolean): boolean {
  return phase === 'thinking' || (phase === 'starting' && holding);
}

interface ReplyMessage {
  thread_id: string;
  sequence: number;
  role: string;
  deleted_at?: string | null;
}

/** The earliest thing they said in this room after `afterSequence`, if anything. */
export function nextReplyPart<M extends ReplyMessage>(
  messages: readonly M[],
  threadId: string,
  afterSequence: number,
): M | undefined {
  let next: M | undefined;
  for (const message of messages) {
    if (message.thread_id !== threadId || message.role !== 'companion' || message.deleted_at) continue;
    if (message.sequence <= afterSequence) continue;
    if (!next || message.sequence < next.sequence) next = message;
  }
  return next;
}

/** How long a call goes on listening while nobody talks. Every turn starts it again. */
export const QUIET_LIMIT_MS = 120_000;
/**
 * A quiet stretch is thrown away and begun afresh this often, so the first words
 * after a long silence don't travel with two minutes of nothing in front of them.
 */
export const QUIET_WINDOW_MS = 10_000;
/** How many turns in a row may go missing before the call stops and asks. */
export const MISSES_ALLOWED = 3;

/** How long the next stretch of listening may be quiet. */
export function quietWindow(quietForMs: number): number {
  return Math.max(1_000, Math.min(QUIET_WINDOW_MS, QUIET_LIMIT_MS - quietForMs));
}

/** A stretch of listening ended with nothing said: listen on, or pause until a tap? */
export function keepsListening(why: 'quiet' | 'noise' | 'tap' | 'limit', quietForMs: number): boolean {
  return (why === 'quiet' || why === 'noise') && quietForMs < QUIET_LIMIT_MS;
}

/**
 * True when asking again may help. Only the house sends the id of the turn it
 * missed: a microphone that was refused, or a house with no transcriber or a bad
 * key for one, fails the same way every time.
 */
export function worthAskingAgain(miss: { recordingId?: string; error?: string }, missesBefore: number): boolean {
  if (missesBefore >= MISSES_ALLOWED || !miss.recordingId) return false;
  return !/not (?:available|configured|set up)|api_key|permission|error 40[13]/i.test(miss.error ?? '');
}
