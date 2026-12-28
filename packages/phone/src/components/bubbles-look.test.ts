// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Bubbles card (F30): faces, names and edges. Out of the box the chat
// draws exactly what it drew before; each switch changes only its own part;
// and nothing in it knows any one house's companions, because people who fork
// the house bring their own. The companions here are made up on purpose.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MessageBubble } from './MessageBubble';
import { SpeakerBubbles } from './SpeakerBubbles';
import { BUBBLE_SWITCHES } from './BubblesCard';
import { THEMES } from '../lib/theme';
import { DEFAULT_LOOK, bubbleLookOf, type BubbleLook } from '../lib/bubble-look';
import { edgeStyle, flipSwitch, displayNameFor } from '../lib/bubble-chrome';
import { pickLook } from '../lib/closet';
import { cleanLook } from '../lib/look-file';

const wren = { slug: 'wren', display_name: 'Wren', avatar_url: '/api/files/wren-face', color: '#1d4ed8', emoji: '🪶' };
const message = { id: 'm1', direction: 'outbound', content: 'Morning. The kettle is on.', timestamp: '2026-12-28T09:00:00Z', read: 1 } as any;
const mine = { id: 'm2', direction: 'inbound', content: 'Two sugars.', timestamp: '2026-12-28T09:01:00Z', read: 1 } as any;

/** The opening tags of the bubbles themselves (not the faces beside them). */
const bubbles = (html: string) => (html.match(/<div[^>]*bytelight-message-bubble[^>]*>/g) ?? []).join('\n');

const look = (patch: Partial<BubbleLook> = {}): BubbleLook => ({ ...DEFAULT_LOOK, ...patch });

function companion(l?: BubbleLook) {
  return renderToStaticMarkup(React.createElement(MessageBubble, {
    message, voice: wren, voiceRoster: [wren], groupPos: 'only', themeConfig: THEMES.burgundy, themeMode: 'dark', isPrivateTab: false,
    ...(l ? { look: l } : {}),
  }));
}
function owner(l?: BubbleLook) {
  return renderToStaticMarkup(React.createElement(MessageBubble, {
    message: mine, themeConfig: THEMES.burgundy, themeMode: 'dark', isPrivateTab: false, userAvatar: '/api/files/owner-face', userAvatarColor: '#aa3377',
    ...(l ? { look: l } : {}),
  }));
}
function split(l?: BubbleLook) {
  const colors = THEMES.burgundy.dark;
  return renderToStaticMarkup(React.createElement(SpeakerBubbles, {
    rows: [{ speaker: 'wren', text: 'Kettle is on.' }] as any, roster: [wren], colors, textColorClass: 'text-white', isLightText: true,
    ...(l ? { look: l } : {}),
  }));
}

test('out of the box the bubbles are drawn exactly as before', () => {
  assert.deepEqual(bubbleLookOf({}), DEFAULT_LOOK);
  assert.equal(companion(DEFAULT_LOOK), companion());
  assert.equal(owner(DEFAULT_LOOK), owner());
  assert.equal(split(DEFAULT_LOOK), split());
  assert.match(companion(), /src="\/api\/files\/wren-face"/, 'faces start on');
  assert.match(owner(), /src="\/api\/files\/owner-face"/);
  assert.doesNotMatch(companion(), /data-bubble-name/, 'names start off');
  assert.doesNotMatch(bubbles(companion()), /border-color/i, 'edges start in the theme’s color');
  assert.doesNotMatch(bubbles(split()), /border-color/i);
});

test('Faces off takes the companion’s and the owner’s faces away, and nothing else', () => {
  const off = look({ faces: false });
  assert.doesNotMatch(companion(off), /wren-face/);
  assert.doesNotMatch(owner(off), /owner-face/);
  assert.doesNotMatch(split(off), /wren-face/);
  assert.match(companion(off), /Morning\. The kettle is on\./);
});

test('Names on puts the house’s own name for them over the bubble', () => {
  const on = look({ names: true });
  assert.match(companion(on), /data-bubble-name="wren"[^>]*>Wren</);
  assert.match(split(on), /data-bubble-name="wren"[^>]*>Wren</);
  assert.equal((split(on).match(/>Wren</g) ?? []).length, 1, 'the name shows once, over the bubble, not again inside it');
});

test('Edges on outlines a companion’s bubble in their own color', () => {
  const on = look({ edges: true });
  assert.match(bubbles(companion(on)), /border-color:#1d4ed8/i);
  assert.match(bubbles(split(on)), /border-color:#1d4ed8/i);
  assert.doesNotMatch(bubbles(owner(on)), /border-color/i, "the owner's own bubble keeps the theme");
  assert.equal(edgeStyle(on, null), undefined, 'no color in the house: the theme’s border stays');
  assert.equal(edgeStyle(on, 'navy'), undefined);
});

test('each switch flips only its own field on the theme', () => {
  assert.deepEqual(flipSwitch(DEFAULT_LOOK, 'faces'), { bubbleFaces: false });
  assert.deepEqual(flipSwitch(DEFAULT_LOOK, 'names'), { bubbleNames: true });
  assert.deepEqual(flipSwitch(DEFAULT_LOOK, 'edges'), { bubbleEdges: true });
  assert.deepEqual(BUBBLE_SWITCHES.map((s) => s.key), ['faces', 'names', 'edges']);
  assert.equal(displayNameFor(undefined, 'wren'), 'wren');
});

test('the switches travel with a saved look, a look file and sync, like the rest of the look', () => {
  const theme = { mode: 'dark', id: 'burgundy', bubbleFaces: false, bubbleNames: true, bubbleEdges: true } as any;
  assert.deepEqual(pickLook(theme), { mode: 'dark', id: 'burgundy', bubbleFaces: false, bubbleNames: true, bubbleEdges: true });
  const cleaned = cleanLook({ bubbleFaces: false, bubbleNames: 'yes', bubbleEdges: true });
  assert.equal(cleaned.bubbleFaces, false);
  assert.equal(cleaned.bubbleNames, undefined, 'a look file only sets a switch to on or off');
  assert.equal(cleaned.bubbleEdges, true);
});

test('nothing on the card or in the switches names a companion or fixes a color', () => {
  const here = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
  for (const file of ['./BubblesCard.tsx', '../lib/bubble-chrome.ts']) {
    const src = here(file).split('\n').slice(1).join('\n'); // past the license line
    assert.doesNotMatch(src, /(slug|speaker)\s*===\s*['"]/, `${file} names no companion`);
    assert.doesNotMatch(src.replace(/HEX = .*\n/, ''), /#[0-9a-f]{6}\b/i, `${file} fixes no color`);
  }
});
