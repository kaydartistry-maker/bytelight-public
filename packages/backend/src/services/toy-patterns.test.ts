// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import express from 'express';
import { initDb } from './db.js';
import { dropPattern, findPattern, listPatterns, renamePattern, savePattern } from './toy-patterns.js';
import toysRouter from '../routes/toys.js';
import { downloadName } from '../routes/app.js';

const PHASES = [{ move: 'wave', seconds: 10, from: 2, to: 9, beat: 5 }];
beforeEach(() => { initDb(join(mkdtempSync(join(tmpdir(), 'toy-patterns-')), 'test.db')); });

test('a pattern is checked, kept, and found by its name in any case', () => {
  const saved = savePattern('teacup', { name: '  Slow   Tide ', phases: PHASES });
  assert.ok(saved.ok && saved.isNew);
  assert.equal(saved.pattern.name, 'Slow Tide');
  assert.deepEqual(findPattern('SLOW TIDE'), saved.pattern);
  assert.equal(findPattern(saved.pattern.id)?.madeBy, 'teacup');
  for (const bad of [{ name: '', phases: PHASES }, { name: 'x'.repeat(41), phases: PHASES }, { name: 'a', phases: [] }, { name: 'a', phases: PHASES, repeat: -1 }, { name: 'a' }]) {
    assert.equal(savePattern(null, bad).ok, false);
  }
  assert.equal(listPatterns().length, 1);
});

test('it keeps the part it was made for, and is still there after a restart', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'toy-patterns-')), 'kept.db');
  initDb(file);
  savePattern('teacup', { name: 'Carousel', phases: PHASES, part: 'rotate' });
  savePattern('teacup', { name: 'Tide', phases: PHASES, part: 'vibrate' });
  const wrong = savePattern('teacup', { name: 'Nope', phases: PHASES, part: 'wiggle' });
  assert.ok(!wrong.ok && wrong.status === 400);
  initDb(file);
  assert.equal(findPattern('carousel')?.part, 'rotate');
  assert.equal(findPattern('carousel')?.madeBy, 'teacup');
  assert.equal(findPattern('tide')?.part, null);
  savePattern('teacup', { name: 'Carousel', phases: PHASES });
  assert.equal(findPattern('carousel')?.part, null);
});

test('a companion changes only his own, the owner changes them all', () => {
  savePattern('teacup', { name: 'Tide', phases: PHASES });
  savePattern(null, { name: 'Hers', phases: PHASES });
  for (const refused of [savePattern('lantern', { name: 'tide', phases: PHASES }), savePattern('teacup', { name: 'hers', phases: PHASES }), renamePattern('lantern', 'tide', 'mine'), dropPattern('teacup', 'hers')]) {
    assert.ok(!refused.ok && refused.status === 403);
  }
  const again = savePattern('teacup', { name: 'TIDE', phases: PHASES, repeat: 3 });
  assert.ok(again.ok && !again.isNew && again.pattern.repeat === 3);
  const renamed = renamePattern(null, 'tide', 'Low Tide');
  assert.ok(renamed.ok && renamed.pattern.madeBy === 'teacup');
  const taken = renamePattern(null, 'low tide', 'HERS');
  assert.ok(!taken.ok && taken.status === 409);
  assert.equal(dropPattern('teacup', 'low tide').ok, true);
  assert.equal(dropPattern(null, 'hers').ok, true);
  assert.equal(listPatterns().length, 0);
});

test("the owner's door saves as the owner, renames and drops", async () => {
  const app = express();
  app.use(express.json());
  app.use('/toys', toysRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/toys/patterns${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() as any };
  };
  try {
    const saved = await call('POST', '', { name: 'Hers', phases: PHASES });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.pattern.madeBy, null);
    assert.equal((await call('POST', '', { name: 'Hers' })).status, 400);
    assert.equal((await call('PATCH', `/${saved.body.pattern.id}`, { name: 'Mine' })).body.pattern.name, 'Mine');
    assert.equal((await call('GET', '')).body.patterns.length, 1);
    assert.equal((await call('DELETE', `/${saved.body.pattern.id}`)).status, 200);
    assert.equal((await call('DELETE', `/${saved.body.pattern.id}`)).status, 404);
  } finally { server.close(); }
});

test("the app's file carries the name of the one who lives there", () => {
  assert.equal(downloadName([{ name: 'Teacup' }]), 'Teacup.apk');
  assert.equal(downloadName([{ name: 'Old "Lantern"\r\n' }]), 'Old-Lantern.apk');
  assert.equal(downloadName([{ name: '茶' }]), 'bytelight.apk');
  assert.equal(downloadName([{ name: 'A' }, { name: 'B' }]), 'bytelight.apk');
});
