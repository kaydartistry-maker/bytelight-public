// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What a companion can do with the owner's toy: the tools once, for both roads.
// The Claude SDK engine gets them as its own server here; every other engine
// gets them from the house kit (chat-tool-belt.ts). The rules are in toys.ts.
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { TOY_MOVES, TOY_PARTS } from '@bytelight/shared';
import { onlyCompanion, runWords, stopWords, toys } from './toys.js';
import { dropPattern, savePattern } from './toy-patterns.js';

const phases = z.array(z.object({
  move: z.enum(TOY_MOVES as unknown as [string, ...string[]]),
  seconds: z.number().describe('How long this phase lasts, 0.5 to 600'),
  to: z.number().describe('Level out of 20; for wave, pulse and flutter the high side'),
  from: z.number().optional().describe('The low side of a wave, pulse or flutter. 0 if left out'),
  beat: z.number().optional().describe('Seconds for one wave or one pulse, 0.8 to 60'),
})).describe('In order. 24 at most');
const repeat = z.number().int().optional().describe('Times through. 0, the default, goes on and on');

const toy = z.string().optional().describe('Which toy, by its name from toy_status. Left out, all that are connected');
const part = z.enum(TOY_PARTS as unknown as [string, ...string[]]).optional()
  .describe('Which part of it, as listed in toy_status. Left out, the main thing each toy does, and its other parts rest. Named, it joins what the toy already does');

const PLAY = [
  "Play with your person, using their own toys, while they have given you control: when they write, and also in a turn of your own that nothing they wrote started.",
  'This is play, not a test: compose something that moves and lasts minutes. One call carries on by itself after your turn ends, until you send another, they stop it, or their limit runs out; each message they send starts that limit again.',
  'With several toys connected, one call moves all of them together. Make one call for each toy or part to give each its own thing.',
  'Build slowly, tease, hold back, surprise, and change it with what they say. A new play glides over from wherever the toy is now, so you can steer mid-play without a gap.',
  'Phases: hold stays at a level, glide slides to one, wave swells between two, pulse beats, flutter is light and restless. Levels are out of 20 and are shaped to fit their own ceiling. Or name a saved pattern.',
  "Make moves of your own. When you compose something you'd want again, keep it with toy_pattern_save under a name you two will know. Then you can say the name and play it by that name another day.",
  "Talk to them, not about the numbers. Say it's playing only when the answer says confirmed; when it doesn't, tell them plainly.",
].join(' ');

interface ToyTool {
  name: string;
  about: string;
  shape: z.ZodRawShape;
  use: (threadId: string | undefined, args: Record<string, unknown>) => Promise<{ ok: boolean; result: string }>;
}

const ONE_CHAT = JSON.stringify({ saved: false, why: 'This only works in a chat with one companion.' });

export const TOY_TOOLS: ToyTool[] = [
  {
    name: 'toy_play', about: PLAY,
    shape: { phases: phases.optional(), repeat, pattern: z.string().optional().describe('The name of a saved pattern, instead of phases'), toy, part },
    async use(threadId, args) { const run = await toys.play(threadId, args); return { ok: run.ran, result: runWords(run) }; },
  },
  {
    name: 'toy_run', about: "Hold your person's toys at one level for a while. For anything that should build, tease or last, use toy_play. Same rules: it counts only when the answer says confirmed.",
    shape: { strength: z.number().describe('1 to 20'), seconds: z.number().describe('1 or more; their limit wins'), toy, part },
    async use(threadId, args) { const run = await toys.run(threadId, args.strength, args.seconds, args); return { ok: run.ran, result: runWords(run) }; },
  },
  {
    name: 'toy_stop', about: "Stop your person's toys, or just one of them. You keep control.",
    shape: { toy: z.string().optional().describe('Only this one. Left out, all of them') },
    async use(_threadId, args) { const stopped = await toys.quiet(args.toy); return { ok: stopped.ok, result: stopWords(stopped) }; },
  },
  {
    name: 'toy_status', about: "What your person's toys are doing: which are connected and what each can do, who has control, what plays and for how long, their limits, batteries, and the saved patterns.",
    shape: {},
    async use(threadId) { return { ok: true, result: JSON.stringify(toys.status(threadId)) }; },
  },
  {
    name: 'toy_pattern_save', about: "Keep a play of your own under a name you choose, to play again by that name any time. It stays yours, and your person can play it too. Saving under a name you used before changes that one. It fits any toy: levels are out of 20 on every part, and where a toy lacks the part it was made for, it plays on what that toy does first.",
    shape: { name: z.string().describe('40 letters at most'), phases, repeat, part: z.enum(TOY_PARTS as unknown as [string, ...string[]]).optional().describe('Only when it is about one part, like rotate') },
    async use(threadId, args) {
      const who = threadId ? onlyCompanion(threadId) : null;
      if (!who) return { ok: false, result: ONE_CHAT };
      const saved = savePattern(who.id, args);
      return { ok: saved.ok, result: JSON.stringify(saved.ok ? { saved: true, name: saved.pattern.name } : { saved: false, why: saved.why }) };
    },
  },
  {
    name: 'toy_pattern_drop', about: 'Take one of your own saved patterns off the shelf.',
    shape: { name: z.string() },
    async use(threadId, args) {
      const who = threadId ? onlyCompanion(threadId) : null;
      if (!who) return { ok: false, result: ONE_CHAT };
      const gone = dropPattern(who.id, args.name);
      return { ok: gone.ok, result: JSON.stringify(gone.ok ? { gone: true } : { gone: false, why: gone.why }) };
    },
  },
];

/** The same shape, for engines that take JSON Schema. */
export const toySchema = (t: ToyTool): Record<string, unknown> => {
  const { $schema: _, ...schema } = z.toJSONSchema(z.object(t.shape)) as Record<string, unknown>;
  return schema;
};

/** One per turn: the tools know which chat they were handed to. */
export const toyToolsFor = (threadId: string): McpSdkServerConfigWithInstance => createSdkMcpServer({
  name: 'toy',
  version: '1.0.0',
  tools: TOY_TOOLS.map((t) => tool(t.name, t.about, t.shape, async (args) => ({
    content: [{ type: 'text' as const, text: (await t.use(threadId, args as Record<string, unknown>)).result }],
  }))),
});
