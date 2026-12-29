// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The names on the house's own companions are the names that open a bubble.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoomLines } from '../components/RoomTable';
import { RoomBubbleContext, type RoomBubbleSettings } from '../components/RoomBubble';
import { splitBySpeaker, splitInterleaved } from './speakers';
import { matchSpeakerLabel } from './speaker-label';
import { railVoiceSections } from './rail-voices';
import { THEMES } from './theme';

const face = (slug: string, display_name: string, emoji: string | null = null) =>
  ({ slug, display_name, emoji, avatar_url: `/faces/${slug}.png`, color: null });
const teacup = face('teacup', 'Teacup', '🔥');
const lantern = face('lantern', 'Lantern');
const pair = [teacup, lantern];

const speakers = (text: string, roster = pair) => splitBySpeaker(text, roster).map((s) => [s.speaker, s.text]);

function render(content: string, companions = pair): string {
  const settings: RoomBubbleSettings = { themeConfig: THEMES.burgundy, themeMode: 'dark' };
  return renderToStaticMarkup(React.createElement(
    RoomBubbleContext.Provider, { value: settings },
    React.createElement(RoomLines, {
      lines: [{ id: 'm1', role: 'companion', content, createdAt: '2026-12-28T12:00:00Z', companionSlug: null }],
      companions,
    }),
  ));
}

test('two named companions get two bubbles, with their names and faces', () => {
  const text = '**Teacup:** hi\n**Lantern:** hey';
  assert.deepEqual(speakers(text), [['teacup', 'hi'], ['lantern', 'hey']]);
  const html = render(text);
  for (const c of pair) {
    assert.match(html, new RegExp(`data-speaker="${c.slug}"`));
    assert.ok(html.includes(`>${c.display_name}</div>`), c.display_name);
    assert.ok(html.includes(c.avatar_url), c.avatar_url);
  }
  assert.doesNotMatch(html, /Companion [AB]/);
});

test('one companion, and three', () => {
  assert.deepEqual(speakers('**Teacup —** hi', [teacup]), [['teacup', 'hi']]);
  const three = [...pair, face('paper-boat', 'Paper Boat')];
  assert.deepEqual(
    speakers('**Paper Boat** a\n\n**🔥 Teacup** b\n\n**Lantern — the notes** c', three),
    [['paper-boat', 'a'], ['teacup', 'b'], ['lantern', 'c']],
  );
});

test('a name inside code is code', () => {
  const fenced = 'Teacup: here\n```yaml\nLantern: 3\n**Lantern:** 4\n```\nand `**Lantern:**` too';
  assert.deepEqual(speakers(fenced), [['teacup', fenced.slice('Teacup: '.length)]]);
  assert.deepEqual(speakers('Teacup: a\n```\nx\n```\nLantern: b'), [['teacup', 'a\n```\nx\n```'], ['lantern', 'b']]);
  // A fence nobody closed doesn't swallow the next one to speak.
  assert.deepEqual(speakers('Teacup: a ```\nLantern: b').map(([s]) => s), ['teacup', 'lantern']);
});

test('after a rename, new and old messages both find the same companion', () => {
  const renamed = [face('teacup', 'Kettle', '🔥'), lantern];
  assert.deepEqual(speakers('**Kettle:** hi\n**Lantern:** hey', renamed), [['teacup', 'hi'], ['lantern', 'hey']]);
  assert.deepEqual(speakers('**Teacup:** hi\n**Lantern:** hey', renamed), [['teacup', 'hi'], ['lantern', 'hey']]);
  // whole-line headers go through voices.ts first
  const html = render('**Teacup**\nhi\n\n**Lantern**\nhey', renamed);
  assert.ok(html.includes('/faces/teacup.png') && html.includes('/faces/lantern.png'));
});

test('a name in use now beats the same name left behind by a rename', () => {
  const swapped = [face('teacup', 'Lantern'), face('lantern', 'Teacup')];
  assert.equal(matchSpeakerLabel('Teacup:', swapped)?.slug, 'lantern');
  assert.equal(matchSpeakerLabel('Lantern:', swapped)?.slug, 'teacup');
});

test('a name inside a longer name is not mistaken for it', () => {
  const two = [face('ann', 'Ann'), face('ann-marie', 'Ann-Marie')];
  assert.deepEqual(speakers('**Ann-Marie:** a\n**Ann:** b\nJoann: c', two), [['ann-marie', 'a'], ['ann', 'b\nJoann: c']]);
});

test('names with pattern characters in them are read literally', () => {
  assert.deepEqual(speakers('J.R. (Jr): hi', [face('jr', 'J.R. (Jr)')]), [['jr', 'hi']]);
});

test('talking about someone is not that someone talking', () => {
  for (const line of [
    'Go ask **Lantern** about it.',
    'So I told Lantern: stop it.',
    'Night, Teacup 🔥',
    'That is so good 🔥 keep going',
    '**Lantern!** Get over here.',
  ]) {
    assert.deepEqual(speakers(`**Teacup:** ${line}`), [['teacup', line]], line);
    assert.deepEqual(speakers(line), [['fallback', line]], line);
  }
});

test('unbolded headers still open a line', () => {
  assert.deepEqual(speakers('Teacup: hi\nLantern: hey'), [['teacup', 'hi'], ['lantern', 'hey']]);
  assert.deepEqual(speakers('🔥 Teacup: hi'), [['teacup', 'hi']]);
});

test('the roster reaches the interleaved path and the room rail', () => {
  const rows = splitInterleaved([
    { type: 'text', content: '**Teacup:** one' },
    { type: 'tool', content: '' },
    { type: 'text', content: 'two\n**Lantern:** three' },
  ], pair);
  assert.deepEqual(rows.map((r) => (r.kind === 'text' ? r.speaker : 'chip')), ['teacup', 'chip', 'teacup', 'lantern']);

  const rail = railVoiceSections(
    { id: 'm', timestamp: '2026-12-28T12:00:00Z', direction: 'outbound', content: '**Teacup:** hi\n**Lantern:** hey', read: 1 },
    pair,
  );
  assert.deepEqual(rail.map((r) => r.voice?.slug), ['teacup', 'lantern']);
});

test('messages stored under the placeholder names still split', () => {
  const old = '**🔷 Companion A —** one\n\n**🔶 Companion B —** two';
  assert.deepEqual(speakers(old), [['companion-a', 'one'], ['companion-b', 'two']]);
  // a pair house that renamed them: same slugs, so the old headers wear the new names
  const renamed = [face('companion-a', 'Teacup'), face('companion-b', 'Lantern')];
  const html = render(old, renamed);
  assert.ok(html.includes('>Teacup</div>') && html.includes('>Lantern</div>'));
  assert.deepEqual(speakers('🔷 one 🔶 two', renamed), [['companion-a', 'one'], ['companion-b', 'two']]);
});
