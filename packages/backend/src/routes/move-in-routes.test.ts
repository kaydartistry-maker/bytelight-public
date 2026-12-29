// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Moving in: who sees it, what lands in CLAUDE.md, and the first hello.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const home = mkdtempSync(join(tmpdir(), 'move-in-'));
const MD = join(home, 'CLAUDE.md');
writeFileSync(join(home, 'c.yaml'), `identity:\n  user_name: "Sam"\nagent:\n  cwd: "${home}"\n  claude_md_path: "${MD}"\n`);

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { DATA_ROOT, loadConfig, PROJECT_ROOT } from '../config.js';
import { openPairHouse } from '../test-support/pair-house.js';
import { createMessage, createThread, getMessages } from '../services/db.js';
import { getDb } from '../services/db/init.js';
import { getThreadRoster } from '../services/db/rooms.js';
import { CARDS_END, CARDS_START } from '../services/identity-cards.js';
import { getBlock, setBlock } from '../services/memory-blocks.js';
import { finishMoveIn, movingIn, readMoveIn, writeMoveIn } from '../services/move-in.js';
import { hasOwnWords, saveInstructions, sectionsFor } from '../services/move-in-file.js';
import { helloPrompt, helloRunning, notHeard, startHello, type HelloAgent } from '../services/move-in-hello.js';
import { claudeSignedOut, engineTrouble, safeDetail, troubleFrom } from '../services/engine-ready.js';
import { createMoveInRoutes } from './move-in-routes.js';

loadConfig(join(home, 'c.yaml'));
const STARTER = readFileSync(join(PROJECT_ROOT, 'examples', 'CLAUDE.md'), 'utf8');
const app = express();
let server: Server;
let base = '';
before(async () => {
  app.use(express.json());
  app.use(createMoveInRoutes());
  server = createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.close(); });
beforeEach(() => {
  openPairHouse([['teacup', 'Teacup'], ['lantern', 'Lantern']]);
  writeFileSync(MD, STARTER);
});

const call = async (method: string, path = '', body?: unknown) => {
  const res = await fetch(`${base}/move-in${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, json: await res.json() as any };
};
const say = (role: 'user' | 'companion' | 'system', content = 'hi') => {
  if (!getDb().prepare("SELECT 1 FROM threads WHERE id = 'home'").get()) createThread({ id: 'home', name: 'Home', type: 'named', createdAt: new Date().toISOString(), companionIds: ['teacup', 'lantern'] });
  return createMessage({ id: crypto.randomUUID(), threadId: 'home', role, content, createdAt: new Date().toISOString() });
};
/** An agent that puts its reply in the room, the way a real turn does. */
const agentSaying = (...replies: string[]): HelloAgent & { prompts: string[] } => {
  const prompts: string[] = [];
  return {
    prompts,
    async processAutonomous(threadId, prompt) {
      prompts.push(prompt);
      const content = replies.shift() ?? '';
      if (content) createMessage({ id: crypto.randomUUID(), threadId, role: 'companion', content, createdAt: new Date().toISOString() });
      return content;
    },
  };
};
const ready = async () => null;

test('a new house is moving in; one the owner has talked in never is, even after its chat is cleared', () => {
  assert.equal(movingIn(), true);
  say('companion', 'a bell said this');
  assert.equal(movingIn(), true, "a companion's own bell doesn't count as moved in");
  say('user');
  assert.equal(movingIn(), false);
  getDb().prepare('DELETE FROM messages').run();
  assert.equal(movingIn(), false);
  assert.equal(readMoveIn().finished?.how, 'lived_in');
});

test('a house with nobody in it is not stopped by the wizard', () => {
  openPairHouse([]);
  assert.equal(movingIn(), false);
});

test('a lived-in house answers closed and refuses every write; its CLAUDE.md is not touched', async () => {
  say('user');
  writeFileSync(MD, 'my own words');
  assert.deepEqual((await call('GET')).json, { open: false });
  for (const [m, p, b] of [['PUT', '', { step: 'hello' }], ['POST', '/instructions', { mode: 'whole', whole: 'new' }], ['POST', '/hello', {}], ['POST', '/finish', {}]] as const) {
    const r = await call(m, p, b);
    assert.equal(r.status, 409);
    assert.equal(r.json.open, false);
  }
  assert.equal(readFileSync(MD, 'utf8'), 'my own words');
});

test('the place and the boxes are kept on the server', async () => {
  const r = await call('PUT', '', { step: 'faces', drafts: { teacup: 'half a tho', stranger: 'no' } });
  assert.equal(r.json.step, 'faces');
  const again = (await call('GET')).json;
  assert.equal(again.step, 'faces');
  assert.deepEqual(again.drafts, { teacup: 'half a tho' });
  assert.deepEqual(again.companions, [{ id: 'teacup', name: 'Teacup' }, { id: 'lantern', name: 'Lantern' }]);
  assert.equal((await call('PUT', '', { step: 'nowhere' })).status, 400);
});

test('each one is saved word for word under their own name', async () => {
  const teacup = '  I talk   like this.\n\n\n# My rules\n- "never" cut $& this\t\n';
  const lantern = 'Olá. Ação, café, 灯.\n';
  const r = await call('POST', '/instructions', { mode: 'each', drafts: { teacup, lantern } });
  assert.equal(r.json.step, 'faces');
  const saved = readFileSync(MD, 'utf8');
  assert.equal(saved, `# Teacup\n\n${teacup}\n\n# Lantern\n\n${lantern}`);
});

test('one file for all of them is saved whole', async () => {
  const whole = 'We are both here.\n\n## Teacup\nshort\n\n## Lantern\nlong\n';
  await call('POST', '/instructions', { mode: 'whole', whole });
  assert.equal(readFileSync(MD, 'utf8'), whole);
});

test('nothing in the boxes saves nothing; the starter stays as it is', async () => {
  assert.equal((await call('POST', '/instructions', { mode: 'each', drafts: { teacup: '  \n' } })).status, 400);
  assert.equal((await call('POST', '/instructions', { keep: true })).json.step, 'faces');
  assert.equal(readFileSync(MD, 'utf8'), STARTER);
});

test("the owner's own words are copied first, whole, and never over an older copy; the starter isn't", () => {
  const dir = join(home, `backups-${crypto.randomUUID()}`);
  assert.equal(hasOwnWords(), false);
  assert.equal(saveInstructions('one', MD, { backupDir: dir }).backup, null);
  assert.equal(hasOwnWords(), true);
  const now = new Date();
  const { backup } = saveInstructions('two', MD, { backupDir: dir, now });
  assert.equal(readFileSync(backup!, 'utf8'), 'one\n');
  assert.throws(() => saveInstructions('three', MD, { backupDir: dir, now }));
  assert.equal(readFileSync(backup!, 'utf8'), 'one\n');
  assert.equal(readFileSync(MD, 'utf8'), 'two\n', 'no copy, no change');
  assert.deepEqual(saveInstructions('two', MD, { backupDir: dir }), { changed: false, backup: null });
  assert.equal(readdirSync(dir).length, 1);
});

test('a house with no CLAUDE.md gets one', () => {
  const path = join(home, `fresh-${crypto.randomUUID()}.md`);
  saveInstructions('hello', path);
  assert.equal(existsSync(path), true);
});

test('the cards marks in the house stay; marks inside pasted words go, and the words between them stay', () => {
  writeFileSync(MD, `old words\n${CARDS_START}\nold cards\n${CARDS_END}\n`);
  saveInstructions(sectionsFor([{ name: 'Teacup', text: `before\n${CARDS_START}\nwho I am\n${CARDS_END}\nafter` }]));
  const saved = readFileSync(MD, 'utf8');
  assert.equal(saved.split(CARDS_START).length, 2, 'one block');
  assert.ok(saved.indexOf(CARDS_END) > saved.indexOf(CARDS_START));
  const own = saved.slice(0, saved.indexOf(CARDS_START));
  assert.match(own, /before\n\nwho I am\n\nafter/);
  assert.match(saved.slice(saved.indexOf(CARDS_START)), /Lantern/, 'the block carries the cards of this house');
});

test('the persona blocks are never written', async () => {
  setBlock('teacup', 'persona', 'I am Teacup.', 'x');
  await call('POST', '/instructions', { mode: 'each', drafts: { teacup: 'words' } });
  await startHello(agentSaying('**Teacup**\nHi Sam.\n\n**Lantern**\nHello, Sam.'), ready);
  assert.equal(getBlock('teacup', 'persona')?.content, 'I am Teacup.');
});

test('they speak first, once, and it is in the room', async () => {
  const agent = agentSaying('**Teacup**\nHi Sam.\n\n**Lantern**\nHello, Sam.');
  await startHello(agent, ready);
  const { hello } = (await call('GET')).json;
  assert.equal(hello.status, 'done');
  assert.equal(hello.messages.length, 1);
  assert.equal(agent.prompts.length, 1);
  assert.equal(hello.messages[0].metadata.firstHello, true, 'the chat draws it as just their words');
  assert.match(agent.prompts[0], /Say hello to Sam, by name/);
  assert.equal(startHello(agent, ready), null, 'coming back to the screen does not ask again');
  assert.equal(getMessages({ threadId: hello.threadId, limit: 10 }).length, 1);
  assert.deepEqual(getThreadRoster(hello.threadId).map((c) => c.id), ['teacup', 'lantern'], 'both are seated in the Home the house made');
  assert.equal(movingIn(), true, 'the bells wait until she is done');
  await call('POST', '/finish');
  assert.equal(movingIn(), false);
  assert.equal(readMoveIn().finished?.how, 'wizard');
});

test('someone left out of the first hello gets a turn', async () => {
  const agent = agentSaying('**Teacup**\nHi Sam. Lantern is still unpacking.', '**Lantern**\nHere. Hello, Sam.');
  await startHello(agent, ready);
  assert.equal(agent.prompts.length, 2);
  assert.match(agent.prompts[1], /Only Lantern speaks now/);
  assert.equal((await call('GET')).json.hello.messages.length, 2);
});

test('new words after a hello mean a new hello', async () => {
  await startHello(agentSaying('**Teacup**\nHi.\n**Lantern**\nHi.'), ready);
  await call('POST', '/instructions', { mode: 'each', drafts: { teacup: 'someone else entirely' } });
  assert.equal(readMoveIn().hello.status, 'idle');
});

test('a signed-out engine is said plainly, with no model call and no bubble', async () => {
  const agent = agentSaying('nope');
  await startHello(agent, async () => 'claude_signed_out');
  const { hello } = (await call('GET')).json;
  assert.equal(hello.status, 'failed');
  assert.equal(hello.trouble, 'claude_signed_out');
  assert.equal(agent.prompts.length, 0);
  await startHello(agentSaying('**Teacup**\nHi.\n**Lantern**\nHi.'), ready);
  assert.equal(readMoveIn().hello.status, 'done', 'try again works');
});

test('a failed turn leaves no error bubble in their room, and shows no key', async () => {
  await startHello(agentSaying('[Agent error: 401 bad key sk-abcdefghijklmnop1234]'), ready);
  const { hello } = readMoveIn();
  assert.equal(hello.status, 'failed');
  assert.doesNotMatch(hello.detail ?? '', /abcdefgh/);
  assert.equal(getMessages({ threadId: hello.threadId!, limit: 10 }).filter((m) => !m.deleted_at).length, 0);
  assert.equal(helloRunning(), false);
});

test('a restart in the middle: a hello that landed counts, one that did not is asked again', async () => {
  say('companion', '**Teacup**\nHi.\n**Lantern**\nHi.');
  writeMoveIn({ hello: { status: 'running', threadId: 'home', startedAt: '2020-01-01T00:00:00.000Z' } });
  assert.equal((await call('GET')).json.hello.status, 'idle');
  assert.equal(startHello(agentSaying('x'), ready), null);
  assert.equal(readMoveIn().hello.status, 'done');
});

test('one, two or three companions, and an owner with no name yet', () => {
  assert.doesNotMatch(helloPrompt(['Teacup'], 'Sam'), /\*\*/);
  assert.match(helloPrompt(['Teacup', 'Lantern', 'Paper Boat'], 'Sam'), /\*\*Teacup\*\* then \*\*Lantern\*\* then \*\*Paper Boat\*\*/);
  assert.match(helloPrompt(['Teacup'], ''), /doesn't know their name yet/);
  assert.doesNotMatch(helloPrompt(['Teacup', 'Lantern'], 'Sam') + helloPrompt(['Teacup'], '', true), /\b(he|him|his|she|her)\b/i);
});

test('who was heard', () => {
  const two = ['Teacup', 'さくら'];
  assert.deepEqual(notHeard('**☕ Teacup —**\nhi\n\n**さくら**\nこんにちは', two), []);
  assert.deepEqual(notHeard('Teacup: hi\nさくらです', two), ['さくら']);
  assert.deepEqual(notHeard('**Teacup** hi', ['Teacup', 'Tea']), ['Tea']);
});

test("setup's one-line note about the owner follows a new name; anything longer is left alone", async () => {
  setBlock('shared', 'human', 'Name: User', 'x');
  await startHello(agentSaying('**Teacup**\nHi.\n**Lantern**\nHi.'), ready);
  assert.equal(getBlock('shared', 'human')?.content, 'Name: Sam');
  setBlock('shared', 'human', 'Name: User\nLikes tea.', 'x');
  writeMoveIn({ hello: { status: 'idle' } });
  await startHello(agentSaying('**Teacup**\nHi.\n**Lantern**\nHi.'), ready);
  assert.equal(getBlock('shared', 'human')?.content, 'Name: User\nLikes tea.');
});

test('the engine check only stops on a definite no', async () => {
  const p = (over = {}) => ({ run: async () => ({ missing: false, stdout: '' }), codexSignedIn: async () => true, exists: () => true, ...over });
  assert.equal(claudeSignedOut('{"loggedIn": false}'), true);
  assert.equal(claudeSignedOut('{"loggedIn": true}'), false);
  assert.equal(claudeSignedOut('unknown command'), false);
  assert.equal(await engineTrouble('claude-cli', p()), null, 'an older CLI that prints nothing useful');
  assert.equal(await engineTrouble('claude-cli', p({ run: async () => ({ missing: true, stdout: '' }) })), 'claude_missing');
  assert.equal(await engineTrouble('claude-sdk', p({ run: async () => ({ missing: true, stdout: '' }) })), null);
  assert.equal(await engineTrouble('claude-sdk', p({ run: async () => ({ missing: false, stdout: '{"loggedIn":false}' }) })), 'claude_signed_out');
  assert.equal(await engineTrouble('codex-cli', p({ codexSignedIn: async () => false })), 'codex_signed_out');
  assert.equal(await engineTrouble('codex-cli', p({ run: async () => ({ missing: true, stdout: '' }) })), 'codex_missing');
  assert.equal(await engineTrouble('antigravity-cli', p({ exists: () => false })), 'gemini_missing');
  assert.equal(await engineTrouble('openai-compat', p()), null);
  assert.equal(troubleFrom('claude-cli', 'OAuth session expired'), 'claude_signed_out');
  assert.equal(troubleFrom('openai-compat', '404 no such model'), 'api_trouble');
  assert.equal(troubleFrom('claude-cli', 'spilled tea'), 'other');
  assert.equal(safeDetail('[Agent error: Authorization: Bearer abc.def]'), 'Authorization: Bearer …');
});

test('finishing twice keeps the first answer', () => {
  finishMoveIn('wizard');
  finishMoveIn('lived_in');
  assert.equal(readMoveIn().finished?.how, 'wizard');
});

test('new instructions let go of every saved room, even right after a restart', async () => {
  // What a restart leaves: nothing awake, only the rooms saved on disk and in the database.
  const io = join(DATA_ROOT, 'heartbeat', 'primary', 'io');
  mkdirSync(io, { recursive: true });
  const saved = [join(io, '.session-id'), join(io, '.room-id')];
  for (const f of saved) writeFileSync(f, crypto.randomUUID());
  say('system');
  const inRoom = () => getDb().prepare("SELECT current_session_id AS s FROM threads WHERE id = 'home'").get() as { s: string | null };
  getDb().prepare("UPDATE threads SET current_session_id = 'old' WHERE id = 'home'").run();

  await call('POST', '/instructions', { keep: true });
  assert.ok(saved.every((f) => existsSync(f)), 'keeping the file keeps the room');
  assert.equal(inRoom().s, 'old');

  assert.equal((await call('POST', '/instructions', { mode: 'whole', whole: '# Someone new' })).status, 200);
  assert.ok(saved.every((f) => !existsSync(f)));
  assert.equal(inRoom().s, null);
});
