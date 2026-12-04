// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The four doors a Discord picture comes through (photo-sight.ts), run end
// to end with fake Discord messages and a fake network: the history text,
// discord_read_messages, the stored message, and the turn's pictures.
//
// Run with: npx tsx --test src/services/discord/pictures-doors.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { formatChannelHistory } from './utils.js';
import { formatReadMessages } from './index.js';
import { attachDiscordPhotos, collectTurnPictures, readPictures } from './photo-sight.js';
import { MAX_IMAGES_PER_TURN } from '../visual-blocks.js';

const CDN = 'https://cdn.discordapp.com/attachments/1/2';
const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#ff0000' } }).png().toBuffer();
const okFetch = (async () => new Response(new Uint8Array(png))) as typeof fetch;

function fakeMessage(opts: {
  id?: string;
  content?: string;
  attachments?: Array<{ id: string; url: string; name: string; contentType: string; size?: number }>;
  embeds?: unknown[];
  at?: number;
  author?: string;
  authorId?: string;
}): any {
  const attachments = new Map((opts.attachments ?? []).map((a) => [a.id, a]));
  return {
    id: opts.id ?? 'm1',
    content: opts.content ?? '',
    cleanContent: opts.content ?? '',
    stickers: new Map(),
    attachments,
    embeds: opts.embeds ?? [],
    createdAt: new Date(opts.at ?? Date.parse('2026-12-03T12:00:00Z')),
    createdTimestamp: opts.at ?? Date.parse('2026-12-03T12:00:00Z'),
    author: { bot: false, username: opts.author ?? 'pixel', id: opts.authorId ?? '42' },
    reference: null,
  };
}

describe('room talk: history says what a picture is', () => {
  it('a photo-only message reads [photo: name], not [attachment]', () => {
    const history = formatChannelHistory([fakeMessage({
      attachments: [{ id: 'a1', url: 'https://cdn.discordapp.com/attachments/1/2/found.png', name: 'found.png', contentType: 'image/png' }],
    })]);
    assert.match(history, /pixel: \[photo: found\.png\]$/);
    assert.doesNotMatch(history, /\[attachment\]/);
  });

  it('text keeps its words and gains the label', () => {
    const history = formatChannelHistory([fakeMessage({
      content: 'Found it!',
      attachments: [{ id: 'a1', url: 'https://cdn.discordapp.com/attachments/1/2/x.pdf', name: 'x.pdf', contentType: 'application/pdf' }],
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
      attachments: [{ id: 'a1', url: 'https://cdn.discordapp.com/attachments/1/2/found.png', name: 'found.png', contentType: 'image/png', size: 9 }],
      embeds: [{ type: 'gifv', title: 'dance', thumbnail: { url: 'https://media.tenor.com/g.gif' } }],
    }),
    fakeMessage({ id: 'm1', content: 'Heh' }),
  ];

  it('without a reader: text only, pictures listed per message', async () => {
    const out = await formatReadMessages(messages, null) as { messages: any[]; images?: unknown };
    assert.equal(out.images, undefined);
    assert.deepEqual(out.messages[0].imageAttachments, [{ filename: 'found.png', contentType: 'image/png', size: 9, url: 'https://cdn.discordapp.com/attachments/1/2/found.png' }]);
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

describe('discord_read_messages never waits past its deadline', () => {
  it('a picture that never arrives still lets the text come back, with a note', async () => {
    const hanging = (async () => new Promise<Response>(() => {})) as typeof fetch;
    const started = Date.now();
    const out = await formatReadMessages(
      [fakeMessage({ id: 'm1', content: 'look', attachments: [{ id: 'a1', url: `${CDN}/stuck.png`, name: 'stuck.png', contentType: 'image/png' }] })],
      (msgs) => readPictures(msgs, { fetchImpl: hanging, deadlineMs: 50 }),
    ) as { messages: any[]; images?: unknown; pictureNotes?: string[] };
    assert.ok(Date.now() - started < 2000);
    assert.equal(out.messages[0].content, 'look');
    assert.equal(out.images, undefined);
    assert.deepEqual(out.pictureNotes, ['[Vision warning: 1 picture couldn\'t be opened in time, so it cannot be seen.]']);
  });
});

describe('app storage: the stored message gets its photos after it is shown', () => {
  it('saves, adds them to the row\'s attachments, and sends the row again', async () => {
    const row: any = { id: 'row-1', thread_id: 't', role: 'system', content: '', metadata: { discordMessageId: 'm1', discordStickers: [] } };
    const writes: Array<{ id: string; metadata: any }> = [];
    const sent: any[] = [];
    const saved = await attachDiscordPhotos('row-1', [fakeMessage({
      id: 'm1',
      attachments: [{ id: 'a1', url: `${CDN}/found.png`, name: 'found.png', contentType: 'image/png' }],
    })], {
      fetchImpl: okFetch,
      save: (buffer, filename, mimeType) => ({ fileId: 'f-1', filename, mimeType, size: buffer.length, contentType: 'image', url: '/api/files/f-1' }),
      getMessage: (id) => (id === 'row-1' ? row : null),
      replaceMetadata: (id, metadata) => writes.push({ id, metadata }),
      broadcast: (message) => sent.push(message),
    });
    assert.equal(saved.length, 1);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].id, 'row-1');
    assert.equal(writes[0].metadata.discordMessageId, 'm1', 'what was there stays');
    assert.deepEqual(writes[0].metadata.attachments.map((a: any) => [a.url, a.contentType, a.discordAttachmentId]), [['/api/files/f-1', 'image', 'a1']]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, 'row-1');
    assert.deepEqual(sent[0].metadata.attachments, writes[0].metadata.attachments);
  });

  it('no photo saved: the row is left alone and nothing is sent', async () => {
    let touched = false;
    await attachDiscordPhotos('row-1', [fakeMessage({
      attachments: [{ id: 'a1', url: 'https://files.example/a.png', name: 'a.png', contentType: 'image/png' }],
    })], {
      fetchImpl: okFetch,
      log: () => {},
      getMessage: () => { touched = true; return null; },
      replaceMetadata: () => { touched = true; },
      broadcast: () => { touched = true; },
    });
    assert.equal(touched, false);
  });
});

describe('the turn: its own pictures, then the room\'s', () => {
  const t0 = Date.parse('2026-12-03T12:00:00Z');
  const photo = (id: string, name: string, at: number, extra: { author?: string; authorId?: string } = {}) =>
    fakeMessage({ id, at, ...extra, attachments: [{ id: `att-${id}`, url: `${CDN}/${name}`, name, contentType: 'image/png' }] });

  it('sends the batch\'s photo and a room photo posted a moment later, and says so', async () => {
    const turn = fakeMessage({ id: 'turn', content: 'look at this', at: t0 });
    const history = [turn, photo('later', 'later.png', t0 + 2000, { author: 'friend', authorId: '7' })];
    const set = await collectTurnPictures({ messages: [turn, photo('own', 'own.png', t0)], history, anchorMs: t0, fetchImpl: okFetch });
    assert.equal(set.images.length, 2);
    assert.match(set.lines[0], /^\[1 picture from Discord sent to you/);
    assert.match(set.lines[1], /^\[1 picture from the room's recent messages .*: 2\. friend: later\.png\.\]$/);
  });

  it('a room picture from before our last reply is not sent again', async () => {
    const turn = fakeMessage({ id: 'turn', content: 'hi', at: t0 });
    const history = [photo('seen', 'seen.png', t0 - 60_000, { authorId: '7' }), turn];
    const again = await collectTurnPictures({ messages: [turn], history, anchorMs: t0, lastSpokeAtMs: t0 - 30_000, fetchImpl: okFetch });
    assert.equal(again.images.length, 0);
    assert.deepEqual(again.lines, []);
    const first = await collectTurnPictures({ messages: [turn], history, anchorMs: t0, fetchImpl: okFetch });
    assert.equal(first.images.length, 1);
  });

  it('room pictures leave room for the batch\'s stickers, and the count matches what is sent', async () => {
    const own = Array.from({ length: 5 }, (_, i) => photo(`own${i}`, `own${i}.png`, t0));
    const history = Array.from({ length: 4 }, (_, i) => photo(`room${i}`, `room${i}.png`, t0 + 1000 + i, { authorId: '7' }));
    const set = await collectTurnPictures({ messages: own, history, anchorMs: t0, reserved: 2, fetchImpl: okFetch });
    // 8 per turn: 5 own + 2 for stickers leaves 1 for the room.
    assert.equal(MAX_IMAGES_PER_TURN, 8);
    assert.equal(set.images.length, 6);
    const roomLine = set.lines.find((l) => l.includes('from the room'))!;
    assert.match(roomLine, /^\[1 picture from the room/);
    assert.match(roomLine, /6\. pixel: room3\.png\.\]$/);
  });

  it('a failed room picture is not counted as sent', async () => {
    const turn = fakeMessage({ id: 'turn', content: 'hi', at: t0 });
    const history = [turn, photo('a', 'a.png', t0 + 1, { authorId: '7' }), photo('b', 'b.png', t0 + 2, { authorId: '7' })];
    const picky = (async (url: string | URL) => String(url).endsWith('a.png') ? new Response('x', { status: 500 }) : new Response(new Uint8Array(png))) as typeof fetch;
    const set = await collectTurnPictures({ messages: [turn], history, anchorMs: t0, fetchImpl: picky, log: () => {} });
    assert.equal(set.images.length, 1);
    assert.match(set.lines[0], /^\[1 picture from the room.*1\. pixel: b\.png\.\]$/);
    assert.match(set.lines[1], /a picture \(pixel: a\.png\) couldn't be opened|a picture \(a\.png\) couldn't be opened/);
  });
});
