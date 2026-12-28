// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What the model is told names this house's companions, never the placeholder pair.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const home = mkdtempSync(join(tmpdir(), 'names-test-'));
mkdirSync(join(home, 'tools'));
writeFileSync(join(home, 'tools', 'sc.mjs'), '');
writeFileSync(join(home, 'c.yaml'), `agent:\n  cwd: "${home}"\n`);

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { openPairHouse } from '../test-support/pair-house.js';
import { buildOrientationContext, type HookContext } from './hooks.js';
import { getBeltToolSchemas, executeBeltTool } from './chat-tool-belt.js';
import { createThread } from './db.js';
import { remoteDisplayName } from './living-room-relay.js';
import { getDb } from './db/init.js';
import { setSecret } from './secrets.js';
import { VoiceService } from './voice.js';
import { chatVoiceId, listStudioVoices } from './studio-sound-elevenlabs.js';

loadConfig(join(home, 'c.yaml'));
const PLACEHOLDER = /companion[-_ ][abc]\b/i;
const HOUSES: Array<Array<[string, string]>> = [
  [['teacup', 'Teacup']],
  [['teacup', 'Teacup'], ['paper-boat', 'Paper Boat']],
  [['teacup', 'Teacup'], ['paper-boat', 'Paper Boat'], ['lantern', 'Lantern']],
];

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

for (const house of HOUSES) {
  test(`a house of ${house.length}: orientation and tools speak in its own names`, async () => {
    openPairHouse(house);
    const [first, ...rest] = house.map(([id]) => id);
    createThread({ id: 'home', name: 'Home', type: 'named', createdAt: new Date().toISOString(), companionIds: [first, ...rest] });
    const ctx = {
      threadId: 'home', threadName: 'Home', threadType: 'named', streamMsgId: 'm', isAutonomous: false, registry: {},
      sessionId: null, platform: 'web', toolInsertions: [], getTextLength: () => 0, preview: true,
    } as unknown as HookContext;
    const text = await buildOrientationContext(ctx, true, 'hello');
    assert.match(text, /OUTREACH TOOLS/);
    assert.doesNotMatch(text, PLACEHOLDER);
    for (const [id, name] of house) assert.ok(text.includes(`--voice ${id}        (${name}'s voice)`), id);

    const tools = getBeltToolSchemas();
    assert.doesNotMatch(JSON.stringify(tools), PLACEHOLDER);
    assert.doesNotMatch(JSON.stringify(tools), /<residents?>/);
    const voice = (tools.find((t) => t.name === 'telegram_send')!.input_schema as { properties: Record<string, { enum?: string[] }> }).properties.voice;
    assert.deepEqual(voice.enum, house.map(([id]) => id));
  });
}

test('any companion can use the voice tool, and an unknown one is not passed on', async () => {
  openPairHouse(HOUSES[1]);
  const sent: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }) as typeof fetch;
  await executeBeltTool('telegram_send', { type: 'voice', text: 'hi', voice: 'paper-boat' });
  await executeBeltTool('telegram_send', { type: 'voice', text: 'hi', voice: 'nobody' });
  assert.deepEqual(sent.map((b) => b.voice), ['paper-boat', undefined]);
});

test("the voice ID on a companion's card is the voice they speak in", () => {
  openPairHouse(HOUSES[1]);
  setSecret('elevenlabs_voice_id', 'housevoice000');
  setSecret('elevenlabs_voice_id:paper-boat', 'boatvoice0000');
  const voices = new VoiceService();
  assert.equal(voices.resolveVoiceId('paper-boat'), 'boatvoice0000');
  assert.equal(voices.resolveVoiceId('teacup'), 'housevoice000', 'no ID of their own: the house default');
  assert.equal(chatVoiceId('paper-boat'), 'boatvoice0000');
  assert.equal(listStudioVoices().find((v) => v.id === 'paper-boat')?.ready, true);
});

test('a visitor from another node goes by the name on the roster', () => {
  openPairHouse(HOUSES[0]);
  getDb().prepare("INSERT INTO companions (id, display_name, brain, sort_order) VALUES ('far-kettle', 'Kettle', 'far-kettle', 9)").run();
  assert.equal(remoteDisplayName('far-kettle'), 'Kettle');
});
