// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The four doors a Discord picture comes through (photo-sight.ts), checked
// where they meet the gateway: the history text, discord_read_messages, and
// the stored message and the turn in index.ts.
//
// Run with: npx tsx --test src/services/discord/pictures-doors.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { formatChannelHistory } from './utils.js';
import { formatReadMessages } from './index.js';

function fakeMessage(opts: {
  id?: string;
  content?: string;
  attachments?: Array<{ id: string; url: string; name: string; contentType: string; size?: number }>;
  embeds?: unknown[];
}): any {
  const attachments = new Map((opts.attachments ?? []).map((a) => [a.id, a]));
  return {
    id: opts.id ?? 'm1',
    content: opts.content ?? '',
    cleanContent: opts.content ?? '',
    stickers: new Map(),
    attachments,
    embeds: opts.embeds ?? [],
    createdAt: new Date('2026-12-03T12:00:00Z'),
    createdTimestamp: Date.parse('2026-12-03T12:00:00Z'),
    author: { bot: false, username: 'pixel', id: '42' },
    reference: null,
  };
}

describe('room talk: history says what a picture is', () => {
  it('a photo-only message reads [photo: name], not [attachment]', () => {
    const history = formatChannelHistory([fakeMessage({
      attachments: [{ id: 'a1', url: 'https://cdn/found.png', name: 'found.png', contentType: 'image/png' }],
    })]);
    assert.match(history, /pixel: \[photo: found\.png\]$/);
    assert.doesNotMatch(history, /\[attachment\]/);
  });

  it('text keeps its words and gains the label', () => {
    const history = formatChannelHistory([fakeMessage({
      content: 'Found it!',
      attachments: [{ id: 'a1', url: 'https://cdn/x.pdf', name: 'x.pdf', contentType: 'application/pdf' }],
    })]);
    assert.match(history, /pixel: Found it! \[file: x\.pdf\]$/);
  });

  it('a gif link reads as a gif', () => {
    const history = formatChannelHistory([fakeMessage({
      content: 'https://tenor.com/view/x',
      embeds: [{ type: 'gifv', thumbnail: { url: 'https://media.tenor.com/g.gif' } }],
    })]);
    assert.match(history, /\[gif\]$/);
  });
});

describe('discord_read_messages lists pictures and hands them back', () => {
  const messages = [
    fakeMessage({
      id: 'm2',
      attachments: [{ id: 'a1', url: 'https://cdn/found.png', name: 'found.png', contentType: 'image/png', size: 9 }],
      embeds: [{ type: 'gifv', title: 'dance', thumbnail: { url: 'https://media.tenor.com/g.gif' } }],
    }),
    fakeMessage({ id: 'm1', content: 'Heh' }),
  ];

  it('without a reader: text only, pictures listed per message', async () => {
    const out = await formatReadMessages(messages, null) as { messages: any[]; images?: unknown };
    assert.equal(out.images, undefined);
    assert.deepEqual(out.messages[0].imageAttachments, [{ filename: 'found.png', contentType: 'image/png', size: 9, url: 'https://cdn/found.png' }]);
    assert.deepEqual(out.messages[0].embedImages, [{ url: 'https://media.tenor.com/g.gif', source: 'gifv', title: 'dance' }]);
    assert.equal(out.messages[1].imageAttachments, undefined);
    assert.equal(out.messages[1].content, 'Heh');
  });

  it('with a reader: the pictures come back as images', async () => {
    const out = await formatReadMessages(messages, async (msgs) => {
      assert.equal(msgs.length, 2);
      return { pictures: [{ label: 'pixel: found.png', data: 'AAAA', mimeType: 'image/png' }], notes: [] };
    }) as { images: unknown[] };
    assert.deepEqual(out.images, [{ label: 'pixel: found.png', data: 'AAAA', mimeType: 'image/png' }]);
  });
});

describe('the gateway wires every door through photo-sight', () => {
  const source = readFileSync(fileURLToPath(new URL('./index.ts', import.meta.url)), 'utf8');

  it('stores saved photos on the message the phone draws', () => {
    assert.match(source, /savedPhotos = await saveDiscordPhotos\(batch\.messages\)/);
    assert.match(source, /\.\.\.\(savedPhotos\.length > 0 \? \{ attachments: savedPhotos \} : \{\}\)/);
  });

  it('keeps the history messages so the turn can open the room\'s pictures', () => {
    assert.equal((source.match(/channelHistoryMessages = history;/g) ?? []).length, 2);
    assert.match(source, /roomPictureRefs\(batch\.channelHistoryMessages/);
    assert.match(source, /images: turnPictures\.images/);
  });

  it('a batch that arrives mid-turn waits instead of being dropped', () => {
    assert.doesNotMatch(source, /Already processing \$\{key\}, skipping/);
    assert.match(source, /this batch waits its turn/);
  });
});
