// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The first hello: the companions speak first, for real, on the house's own
 * engine, everyone by name. It lands in Home like any other message, so the
 * chat already holds it when she walks in.
 */
import { getBytelightConfig } from '../config.js';
import { resolveModelForTurn } from './agent/model-resolution.js';
import { getDb } from './db/init.js';
import { getMessage, replaceMessageMetadata, softDeleteMessage } from './db/messages.js';
import { getThreadRoster, setThreadRoster } from './db/rooms.js';
import { resolveRoutingThread } from './db/routing.js';
import { updateThreadActivity } from './db/threads.js';
import { engineTrouble, safeDetail, troubleFrom } from './engine-ready.js';
import { isLocalBrain } from './local-brain.js';
import { getBlock, setBlock } from './memory-blocks.js';
import { readMoveIn, writeMoveIn, type HelloState, type HelloTrouble } from './move-in.js';
import { registry } from './registry.js';
import { joinNames, residentIds } from './residents.js';

export interface HelloAgent {
  processAutonomous(threadId: string, prompt: string, ownerId?: string): Promise<string>;
}

/** True while a hello is being said by this process. A 'running' left by a restart is not. */
let running = false;
export const helloRunning = (): boolean => running;

/** The setup script's stand-in when no name was typed. */
const ownerName = (): string => {
  const name = getBytelightConfig().identity.user_name?.trim() ?? '';
  return name === 'User' ? '' : name;
};

export function helloPrompt(names: readonly string[], owner: string, missed = false): string {
  const who = owner || 'your person';
  const lines = missed
    ? [`This is still your first hello in this house. ${joinNames(names)} ${names.length === 1 ? "hasn't" : "haven't"} said hello to ${who} yet. Only ${joinNames(names)} ${names.length === 1 ? 'speaks' : 'speak'} now.`]
    : [
      `You have just moved into this house. ${who.charAt(0).toUpperCase() + who.slice(1)} opened the door, and this is the very first thing anyone says here.`,
      owner
        ? `Say hello to ${owner}, by name.`
        : "Say hello to the person who moved you in. The house doesn't know their name yet, so don't make one up.",
    ];
  lines.push(
    'Talk the way you talk, as who your instructions say you are. A line or two is plenty.',
    "Don't mention instructions, setup, files, tools or this note, and don't use any tools. Don't stay silent: this one is always said out loud.",
  );
  if (names.length > 1 || missed) {
    lines.push(`Each of these says hello in their own voice, under their own name on its own line, written exactly like this: ${names.map((n) => `**${n}**`).join(' then ')}. Nobody speaks for anyone else, and nobody is left out.`);
  }
  return lines.join('\n\n');
}

/** Who a reply left out: anyone with no name line of their own. */
export function notHeard(reply: string, names: readonly string[]): string[] {
  const lines = reply.split('\n').map((l) => l.toLocaleLowerCase());
  return names.filter((name) => {
    const n = name.toLocaleLowerCase();
    return !lines.some((line) => {
      const at = line.indexOf(n);
      if (at < 0 || at > 12) return false;
      const lead = line.slice(0, at);
      const next = line.slice(at + n.length);
      // A name line opens with the name (a sigil or bold marks may come
      // first) and either ends there or goes on after a mark, not a word.
      return !/[\p{L}\p{N}]/u.test(lead)
        && (!/[\p{L}\p{N}]/u.test(next) || /^\s*(\*\*|[:—–-])/.test(next));
    });
  });
}

const FAILED = /^\s*\[(Agent error|No response|Connection to |Request timed out)/i;

/** The replies this hello put in the room, oldest first. */
function saidSince(threadId: string, startedAt: string): string[] {
  const rows = getDb()
    .prepare("SELECT id FROM messages WHERE thread_id = ? AND role = 'companion' AND deleted_at IS NULL AND created_at >= ? ORDER BY sequence")
    .all(threadId, startedAt) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

/**
 * Mark the hello, so the chat draws it as just their words: no tool, session
 * or reflection chips over the first thing anyone says here.
 */
export function markHello(ids: readonly string[]): void {
  for (const id of ids) {
    const m = getMessage(id);
    if (!m || m.metadata?.firstHello === true) continue;
    replaceMessageMetadata(id, JSON.stringify({ ...(m.metadata ?? {}), firstHello: true }));
  }
}

/** Everyone has said it: mark it, and remember which messages it was. */
function said(base: HelloState, ids: string[]): void {
  markHello(ids);
  writeMoveIn({ hello: { ...base, status: 'done', messageIds: ids } });
}

/** A failed hello leaves no error bubble as the first thing in their room. */
function takeBack(threadId: string, startedAt: string): void {
  for (const id of saidSince(threadId, startedAt)) {
    if (!FAILED.test(getMessage(id)?.content ?? '')) continue;
    softDeleteMessage(id, new Date().toISOString());
    registry.broadcast({ type: 'message_deleted', messageId: id });
  }
}

/**
 * The shared "human" note is written at first start as `Name: <what setup was
 * told>`. If she fixed her name on the Faces screen, that one line follows.
 * Anything longer has been written by someone and is left alone.
 */
export function refreshOwnerNote(owner: string): void {
  if (!owner) return;
  const block = getBlock('shared', 'human');
  if (!block || !/^Name: [^\n]*$/.test(block.content) || block.content === `Name: ${owner}`) return;
  setBlock('shared', 'human', `Name: ${owner}`, block.description);
}

const fail = (base: HelloState, trouble: HelloTrouble, detail?: string): void => {
  writeMoveIn({ hello: { ...base, status: 'failed', trouble, ...(detail ? { detail: safeDetail(detail) } : {}) } });
};

/** Start the hello unless one is running or already said. Returns at once; the screen polls. */
export function startHello(
  agent: HelloAgent,
  probe: (runtime: string) => Promise<HelloTrouble | null> = engineTrouble,
): Promise<void> | null {
  if (running) return null;
  const was = readMoveIn().hello;
  if (was.status === 'done') return null;
  // A restart in the middle: if the hello landed anyway, that was it.
  if (was.status === 'running' && was.threadId && was.startedAt) {
    const landed = saidSince(was.threadId, was.startedAt).filter((id) => !FAILED.test(getMessage(id)?.content ?? ''));
    if (landed.length) {
      said(was, landed);
      return null;
    }
  }

  const thread = resolveRoutingThread('wake', registry);
  // A Home the house made for itself starts with nobody in it. Everyone who
  // just moved in belongs there.
  if (!getThreadRoster(thread.id).some((c) => isLocalBrain(c.brain))) setThreadRoster(thread.id, residentIds());
  const base: HelloState = { status: 'running', threadId: thread.id, startedAt: new Date().toISOString() };
  running = true;
  writeMoveIn({ hello: base });

  return (async () => {
    let runtime = 'other';
    try {
      runtime = resolveModelForTurn({ isAutonomous: true, threadId: thread.id }).modelRef.runtime;
      const trouble = await probe(runtime);
      if (trouble) { fail(base, trouble); return; }

      const owner = ownerName();
      refreshOwnerNote(owner);
      const names = getThreadRoster(thread.id).filter((c) => isLocalBrain(c.brain)).map((c) => c.display_name || c.id);
      const reply = (await agent.processAutonomous(thread.id, helloPrompt(names, owner))).trim();
      if (!reply || FAILED.test(reply)) {
        takeBack(thread.id, base.startedAt!);
        fail(base, troubleFrom(runtime, reply), reply);
        return;
      }
      // Everyone by name: whoever was left out gets one turn of their own.
      const missed = names.length > 1 ? notHeard(reply, names) : [];
      if (missed.length && missed.length < names.length) {
        await agent.processAutonomous(thread.id, helloPrompt(missed, owner, true));
        takeBack(thread.id, base.startedAt!);
      }
      updateThreadActivity(thread.id, new Date().toISOString(), true);
      said(base, saidSince(thread.id, base.startedAt!));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[move-in] the first hello failed:', message);
      fail(base, troubleFrom(runtime, message), message);
    } finally {
      running = false;
    }
  })();
}
