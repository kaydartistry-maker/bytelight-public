// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpRoot = mkdtempSync(join(tmpdir(), 'companion-card-test-'));
const dbPath = join(tmpRoot, 'test.db');
process.env.RESONANT_HOME = tmpRoot;
writeFileSync(join(tmpRoot, 'config.yaml'), 'agent:\n  cwd: .\n  model: claude-sonnet-4-6\n');

const { initDb } = await import('../db.js');
// Phase 1.1: a fresh install seeds nobody; register the rows this test is about.
const { registerFixtureCompanions } = await import('../../test-support/pair-house.js');
const { listCompanions, updateCompanionCard } = await import('./rooms.js');

before(() => { registerFixtureCompanions(initDb(dbPath)); });
after(() => rmSync(tmpRoot, { recursive: true, force: true }));

describe('companion card', () => {
  it('a fresh house has the card columns (migration 026)', () => {
    const compA = listCompanions().find((c) => c.id === 'companion-a');
    assert.ok(compA);
    assert.equal(compA.bio, null);
    assert.equal(compA.status, null);
    assert.equal(compA.phone, null);
  });

  it('re-running init on the same DB is harmless (duplicate columns are fine)', () => {
    assert.doesNotThrow(() => initDb(dbPath));
  });

  it('writes only the fields sent and reads them back', () => {
    const updated = updateCompanionCard('companion-a', { bio: 'Plainspoken, modern, heartfelt.' });
    assert.equal(updated?.bio, 'Plainspoken, modern, heartfelt.');
    assert.equal(updated?.display_name, 'Companion A');
    assert.equal(listCompanions().find((c) => c.id === 'companion-a')?.bio, 'Plainspoken, modern, heartfelt.');
    // Companion B untouched.
    assert.equal(listCompanions().find((c) => c.id === 'companion-b')?.bio, null);
  });

  it('null clears a field', () => {
    updateCompanionCard('companion-a', { status: 'Online' });
    assert.equal(updateCompanionCard('companion-a', { status: null })?.status, null);
  });

  it('the card look saves too: photo, emoji, color (migration 048)', () => {
    const updated = updateCompanionCard('companion-b', { avatar: 'data:image/webp;base64,AAAA', emoji: '🔶', color: '#334455' });
    assert.equal(updated?.avatar, 'data:image/webp;base64,AAAA');
    assert.equal(updated?.emoji, '🔶');
    assert.equal(updated?.color, '#334455');
    const listed = listCompanions().find((c) => c.id === 'companion-b');
    assert.equal(listed?.emoji, '🔶');
    assert.equal(listed?.color, '#334455');
    assert.equal(updateCompanionCard('companion-b', { color: null })?.color, null);
  });

  it('the window clip address saves and clears without touching the avatar (migration 078)', () => {
    const before = listCompanions().find((c) => c.id === 'companion-a');
    assert.ok(before);
    assert.equal(before.window_url, null);
    const url = '/api/files/11111111-2222-4333-8444-555555555555';
    const set = updateCompanionCard('companion-a', { window_url: url });
    assert.equal(set?.window_url, url);
    assert.equal(set?.avatar, before.avatar, 'the avatar is never written by the window clip');
    assert.equal(listCompanions().find((c) => c.id === 'companion-a')?.window_url, url);
    assert.equal(updateCompanionCard('companion-a', { window_url: null })?.window_url, null);
    assert.equal(listCompanions().find((c) => c.id === 'companion-a')?.avatar, before.avatar);
  });

  it('the time-of-day clips save and clear on their own, leaving window_url and the avatar alone (migration 079)', () => {
    const before = listCompanions().find((c) => c.id === 'companion-b');
    assert.ok(before);
    const backup = '/api/files/11111111-2222-4333-8444-555555555555';
    updateCompanionCard('companion-b', { window_url: backup });
    for (const key of ['window_morning_url', 'window_afternoon_url', 'window_evening_url', 'window_latenight_url'] as const) {
      assert.equal(before[key], null);
      const url = '/api/files/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      const set = updateCompanionCard('companion-b', { [key]: url });
      assert.equal(set?.[key], url);
      assert.equal(set?.window_url, backup, 'the backup clip stays put');
      assert.equal(set?.avatar, before.avatar, 'the avatar is never written');
      assert.equal(listCompanions().find((c) => c.id === 'companion-b')?.[key], url);
      assert.equal(updateCompanionCard('companion-b', { [key]: null })?.[key], null);
    }
    updateCompanionCard('companion-b', { window_url: null });
    assert.equal(listCompanions().find((c) => c.id === 'companion-b')?.avatar, before.avatar);
  });

  it('each window clip takes its own sound and clears it, leaving the clips alone (migration 083)', () => {
    const clip = '/api/files/11111111-2222-4333-8444-555555555555';
    updateCompanionCard('companion-a', { window_url: clip });
    for (const key of ['window_sound_url', 'window_morning_sound_url', 'window_afternoon_sound_url', 'window_evening_sound_url', 'window_latenight_sound_url'] as const) {
      const sound = '/api/files/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      const set = updateCompanionCard('companion-a', { [key]: sound });
      assert.equal(set?.[key], sound);
      assert.equal(set?.window_url, clip, 'the clip stays put');
      assert.equal(updateCompanionCard('companion-a', { [key]: null })?.[key], null);
    }
    updateCompanionCard('companion-a', { window_url: null });
  });

  it('an unknown companion is null, not a crash', () => {
    assert.equal(updateCompanionCard('nobody', { bio: 'x' }), null);
  });
});
