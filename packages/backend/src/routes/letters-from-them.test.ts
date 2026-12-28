// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Companions writing letters and field notes: the tools, the command line and the doors behind them.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo, Server } from 'node:net';
import { openPairHouse } from '../test-support/pair-house.js';
import { getBytelightConfig, loadConfig, PROJECT_ROOT } from '../config.js';
import { startOfDay } from '../util/time.js';

loadConfig(join(mkdtempSync(join(tmpdir(), 'letters-from-them-')), 'c.yaml'));
const { createInternalApp } = await import('../internal-server.js');
const { executeBeltTool, getBeltToolSchemas } = await import('../services/chat-tool-belt.js');
const { getLetterView, listLetters, sealLetter } = await import('../services/db/letters.js');
const { setAppOn } = await import('../services/house-apps.js');

let server: Server;
before(async () => {
  openPairHouse([['teacup', 'Teacup'], ['lantern', 'Lantern']]);
  server = createInternalApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  process.env.INTERNAL_PORT = String((server.address() as AddressInfo).port);
});
after(() => { server.close(); });
beforeEach(() => openPairHouse([['teacup', 'Teacup'], ['lantern', 'Lantern']]));

const use = async (name: string, args: Record<string, unknown>) => {
  const r = await executeBeltTool(name, args);
  return { ok: r!.ok, json: JSON.parse(r!.result) as any };
};
const sc = async (...args: string[]) =>
  (await promisify(execFile)(process.execPath, [join(PROJECT_ROOT, 'tools', 'sc.mjs'), ...args], { env: process.env })).stdout;

test('a letter with nobody named goes to their person, who can read it', async () => {
  const { ok, json } = await use('letter_write', { companion: 'teacup', content: 'I kept the porch light on.' });
  assert.equal(ok, true);
  assert.deepEqual(json.recipients, ['user']);
  assert.equal(getLetterView(json.id, 'user')?.content, 'I kept the porch light on.');
});

test('a sealed one hides its words until the reader opens it', async () => {
  const { json } = await use('letter_write', { companion: 'teacup', content: 'Later.', to: ['Lantern'], seal: 'on_open' });
  assert.deepEqual(json.recipients, ['lantern'], 'a name finds its id');
  const seen = (await use('letter_read', { companion: 'lantern' })).json.letters[0];
  assert.equal(seen.state, 'openable');
  assert.equal(seen.content, undefined);
  assert.equal((await use('letter_open', { companion: 'teacup', id: json.id })).ok, false, 'not theirs to open');
  assert.equal((await use('letter_open', { companion: 'lantern', id: json.id })).json.content, 'Later.');
  assert.equal((await use('letter_open', { companion: 'lantern', id: json.id })).ok, false, 'once');
});

test('the owner goes by their own name too, and a name nobody has is refused, not sealed forever', async () => {
  assert.deepEqual((await use('letter_write', { companion: 'teacup', content: 'Hi.', to: [getBytelightConfig().identity.user_name] })).json.recipients, ['user']);
  const lost = await use('letter_write', { companion: 'teacup', content: 'Hello?', to: ['lantren'] });
  assert.equal(lost.ok, false);
  assert.match(lost.json.error, /Nobody here is called 'lantren'.*teacup, lantern/);
  assert.equal(listLetters('teacup').length, 1);
});

test('they read letters they wrote or were written, not everyone else’s', async () => {
  sealLetter({ author: 'user', recipients: ['lantern'], kind: 'letter', content: 'Just for you.' });
  assert.equal((await use('letter_read', { companion: 'teacup' })).json.total, 0);
  assert.equal((await use('letter_read', { companion: 'lantern' })).json.letters[0].content, 'Just for you.');
});

test('a day begins where the owner lives, clock changes included', async () => {
  assert.equal(startOfDay('2027-02-14', 'America/New_York')?.toISOString(), '2027-02-14T05:00:00.000Z');
  assert.equal(startOfDay('2027-07-04', 'America/New_York')?.toISOString(), '2027-07-04T04:00:00.000Z');
  assert.equal(startOfDay('2027-03-14', 'America/New_York')?.toISOString(), '2027-03-14T05:00:00.000Z');
  assert.equal(startOfDay('2027-03-15', 'America/New_York')?.toISOString(), '2027-03-15T04:00:00.000Z');
  assert.equal(startOfDay('2027-02-14', 'Asia/Tokyo')?.toISOString(), '2027-02-13T15:00:00.000Z');
  assert.equal(startOfDay('2027-02-30', 'UTC'), null);
  assert.equal(startOfDay('soon', 'UTC'), null);
  const { json } = await use('letter_write', { companion: 'teacup', content: 'Happy day.', seal: 'date', open_at: '2999-02-14' });
  assert.equal(json.open_at, startOfDay('2999-02-14')!.toISOString());
  assert.equal((await use('letter_write', { companion: 'teacup', content: 'x', seal: 'date' })).ok, false, 'a date seal needs its day');
});

test('a field note is written and read back, and a refusal says why', async () => {
  const { ok, json } = await use('field_note_write', { companion: 'lantern', text: 'Quiet day. Finished chapter four.' });
  assert.equal(ok, true);
  assert.deepEqual((await use('field_note_read', {})).json.notes, [json.note]);
  assert.match((await use('field_note_write', { companion: 'lantern', text: 'a'.repeat(601) })).json.error, /at most 600/);
});

test('sc letter and sc fieldnote do the same', async () => {
  const l = JSON.parse(await sc('letter', 'write', 'From the shell.', '--as', 'teacup', '--to', 'user,lantern', '--title', 'Hi', '--sealed'));
  assert.deepEqual([l.recipients, l.seal, l.title, l.kind], [['user', 'lantern'], 'on_open', 'Hi', 'letter']);
  assert.equal(JSON.parse(await sc('letter', 'list', '--as', 'lantern')).letters[0].content, undefined);
  assert.equal(JSON.parse(await sc('letter', 'open', l.id, '--as', 'lantern')).content, 'From the shell.');
  for (const half of [['--on'], ['--on', '--hidden'], ['--place'], ['--sealed', '--on', '2999-01-01']]) {
    assert.match(await sc('letter', 'write', 'Oops.', '--as', 'teacup', ...half), /^Usage/, half.join(' '));
  }
  assert.equal(listLetters('teacup').length, 1, 'a half-written seal never goes out readable');
  await sc('fieldnote', 'write', 'Rain.', '--as', 'lantern');
  assert.equal(JSON.parse(await sc('fieldnote', 'list')).notes[0].text, 'Rain.');
});

test('off takes the tools away', async () => {
  setAppOn('letters', false);
  setAppOn('fieldnotes', false);
  const names = getBeltToolSchemas().map((t) => t.name);
  assert.deepEqual(names.filter((n) => n.startsWith('letter_') || n.startsWith('field_note_')), []);
  assert.equal((await use('letter_write', { companion: 'teacup', content: 'x' }).catch(() => ({ ok: false }))).ok, false);
});
