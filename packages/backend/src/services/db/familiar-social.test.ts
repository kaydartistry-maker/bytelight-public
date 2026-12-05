// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Familiars with each other: bonds, visits, the contested treasure, and the
// house round that keeps them company while she is away. In-memory database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { initDb } from './init.js';
import { getDb } from './state.js';
import { createFamiliar, getFamiliar, listFamiliarEvents } from './familiars.js';
import { getBond, listBonds, placeTreasure, setBond, socialRound, visit } from './familiar-social.js';
import { bondLabel, chooseVisit, type Side } from '../familiar-social.js';
import { freshChemistry } from '../familiar-chemistry.js';

initDb(':memory:');
const t0 = new Date('2026-12-05T12:00:00Z');
const at = (h: number) => new Date(t0.getTime() + h * 3_600_000);
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };
const setMood = (id: string, over: Record<string, number>) =>
  getDb().prepare('UPDATE familiars SET chemistry = ? WHERE id = ?').run(JSON.stringify({ ...freshChemistry(), ...over }), id);
const holder = (content: string) => (getDb().prepare('SELECT familiar_id FROM familiar_trinkets WHERE content = ?').get(content) as { familiar_id: string }).familiar_id;
const side = (over: Partial<Side> = {}): Side => ({ subject: { name: 'X' }, mood: 'content', chemistry: freshChemistry(), spare: null, contested: null, ...over });

test('bonds: one row per pair whichever way round, clamped, labelled', () => {
  const a = createFamiliar('owner', { name: 'A' }, {}, t0);
  const b = createFamiliar('owner', { name: 'B' }, {}, t0);
  setBond(b.id, a.id, 5, 'old friends');
  assert.deepEqual(getBond(a.id, b.id), { affinity: 1, note: 'old friends' });
  setBond(a.id, b.id, -0.7);
  assert.equal(getBond(b.id, a.id).note, 'old friends', 'leaving the note out keeps it');
  assert.equal(bondLabel(-0.7), 'sworn rivals');
  assert.equal(bondLabel(0.3), 'friends');
  assert.throws(() => setBond(a.id, a.id, 1));
});

test('what they get up to follows their moods and their history', () => {
  assert.equal(chooseVisit(side({ mood: 'sleepy' }), side(), 0.9, 0), 'nap');
  assert.equal(chooseVisit(side(), side({ contested: 'the brass key' }), -0.5, 0.1), 'steal');
  assert.equal(chooseVisit(side(), side(), -0.5, 0.1), 'squabble');
  assert.equal(chooseVisit(side({ mood: 'playful' }), side(), 0, 0.1), 'play');
  assert.equal(chooseVisit(side({ spare: 'a sequin' }), side(), 0.8, 0.1), 'gift');
  assert.equal(chooseVisit(side(), side(), 0, 0.5), 'company');
});

test('rivals steal the contested treasure back and forth, and it is never lost', () => {
  const r = createFamiliar('owner', { name: 'Moth' }, {}, t0, { flair: { pronoun: 'she' } });
  const g = createFamiliar('owner', { name: 'Bram' }, {}, t0, { flair: { pronoun: 'he' } });
  setBond(r.id, g.id, -0.5, 'both claim the brass key');
  placeTreasure(r.id, 'a brass key on a green ribbon', { contested: true });
  const first = visit(g.id, r.id, { now: t0, rand: seq(0.1, 0) })!;
  assert.equal(first.kind, 'steal');
  assert.equal(holder('a brass key on a green ribbon'), g.id);
  assert.match(first.line, /Bram stole a brass key/);
  visit(r.id, g.id, { now: at(1), rand: seq(0.1, 0) });
  assert.equal(holder('a brass key on a green ribbon'), r.id, 'and back again');
  assert.ok(getBond(r.id, g.id).affinity < -0.5, 'the rivalry deepens a little');
});

test('a visit shows in both diaries, eases loneliness for both, and draws friends closer', () => {
  const a = createFamiliar('owner', { name: 'Lonely' }, {}, t0);
  const b = createFamiliar('owner', { name: 'Also Lonely' }, {}, t0);
  setMood(a.id, { loneliness: 0.6 }); setMood(b.id, { loneliness: 0.6 });
  const v = visit(a.id, b.id, { now: t0, rand: seq(0.9, 0) })!;
  assert.equal(v.kind, 'company');
  assert.ok(getFamiliar(a.id)!.chemistry.loneliness < 0.6);
  assert.ok(getFamiliar(b.id)!.chemistry.loneliness < 0.6);
  assert.ok(listFamiliarEvents(a.id).some((e) => e.kind === 'visit'));
  assert.ok(listFamiliarEvents(b.id).some((e) => e.kind === 'visit'), 'the host sees it too');
  assert.ok(getBond(a.id, b.id).affinity > 0);
});

test('friends trade and give; a playdate she sets up says so', () => {
  const a = createFamiliar('owner', { name: 'Giver' }, {}, t0);
  const b = createFamiliar('owner', { name: 'Getter' }, {}, t0);
  setBond(a.id, b.id, 0.8);
  getDb().prepare("INSERT INTO familiar_trinkets (familiar_id, content, kind, sparkle, treasured, found_at) VALUES (?, 'a loose rhinestone', 'found', 1, 0, ?)").run(a.id, t0.toISOString());
  const g = visit(a.id, b.id, { now: t0, rand: seq(0.1, 0) })!;
  assert.equal(g.kind, 'gift');
  assert.equal(holder('a loose rhinestone'), b.id);
  const invited = visit(b.id, a.id, { now: t0, rand: seq(0.9, 0), invitedBy: 'You' })!;
  assert.match(invited.line, /^You invited Getter over to see Giver\./);
});

test('the house round: with nobody coming by, they still find each other', () => {
  getDb().exec('DELETE FROM familiar_social_clock');
  const before = (getDb().prepare("SELECT COUNT(*) AS n FROM familiar_events WHERE kind = 'visit'").get() as { n: number }).n;
  socialRound(t0, () => 0); // first look starts the clocks
  for (let h = 1; h <= 24; h++) socialRound(at(h), seq(0, 0.5, 0.9));
  const after = (getDb().prepare("SELECT COUNT(*) AS n FROM familiar_events WHERE kind = 'visit'").get() as { n: number }).n;
  assert.ok(after > before);
  const someone = (getDb().prepare('SELECT id FROM familiars LIMIT 1').get() as { id: string }).id;
  assert.equal(listBonds(someone).length, (getDb().prepare('SELECT COUNT(*) AS n FROM familiars').get() as { n: number }).n - 1, 'everyone else is listed');
});
