// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { discordPhotoImages, isPhotoAttachment, MAX_DISCORD_PHOTO_BYTES } from './photo-sight.js';

const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#ff0000' } }).png().toBuffer();

function fakeFetch(bodies: Record<string, Buffer | number>): typeof fetch {
  return (async (url: string | URL) => {
    const body = bodies[String(url)];
    if (typeof body === 'number') return new Response('nope', { status: body });
    if (!body) throw new Error('network down');
    return new Response(new Uint8Array(body), { status: 200 });
  }) as typeof fetch;
}

describe('Discord photos reach the companions', () => {
  it('recognises pictures by content type or file name', () => {
    assert.equal(isPhotoAttachment({ url: 'u', contentType: 'image/jpeg' }), true);
    assert.equal(isPhotoAttachment({ url: 'u', name: 'snow.PNG' }), true);
    assert.equal(isPhotoAttachment({ url: 'u', contentType: 'video/mp4', name: 'x.mp4' }), false);
    assert.equal(isPhotoAttachment({ url: 'u', name: 'notes.txt' }), false);
  });

  it('fetches a photo and hands it back as a picture', async () => {
    const { images, notes } = await discordPhotoImages(
      [{ url: 'https://cdn/snow.png', name: 'snow.png', contentType: 'image/png', size: png.length }],
      fakeFetch({ 'https://cdn/snow.png': png }),
    );
    assert.equal(images.length, 1);
    assert.equal(images[0].mimeType, 'image/png');
    assert.ok(images[0].base64.length > 0);
    assert.deepEqual(notes, []);
  });

  it('skips non-pictures without touching the network', async () => {
    const { images, notes } = await discordPhotoImages(
      [{ url: 'https://cdn/clip.mp4', name: 'clip.mp4', contentType: 'video/mp4' }],
      fakeFetch({}),
    );
    assert.equal(images.length, 0);
    assert.deepEqual(notes, []);
  });

  it('says so instead of failing when a photo cannot be fetched', async () => {
    const { images, notes } = await discordPhotoImages(
      [
        { url: 'https://cdn/gone.png', name: 'gone.png', contentType: 'image/png' },
        { url: 'https://cdn/ok.png', name: 'ok.png', contentType: 'image/png' },
      ],
      fakeFetch({ 'https://cdn/gone.png': 404, 'https://cdn/ok.png': png }),
    );
    assert.equal(images.length, 1);
    assert.equal(notes.length, 1);
    assert.match(notes[0], /gone\.png could not be fetched/);
  });

  it('refuses an oversized photo before downloading it', async () => {
    const { images, notes } = await discordPhotoImages(
      [{ url: 'https://cdn/huge.png', name: 'huge.png', contentType: 'image/png', size: MAX_DISCORD_PHOTO_BYTES + 1 }],
      fakeFetch({}),
    );
    assert.equal(images.length, 0);
    assert.match(notes[0], /too large/);
  });
});

// ── The shared picture module behind every door ─────────────────────

import {
  resolveImageAttachments,
  resolveEmbedImages,
  picturesOfMessage,
  pictureLabel,
  discordPictureImages,
  roomPictureRefs,
  attachmentLabels,
  saveDiscordPhotos,
  readPictures,
  isFetchableUrl,
  savedFileFor,
  MAX_READ_PICTURES,
  type DiscordPictureRef,
} from './photo-sight.js';

/** A discord.js-like message: attachments as a Map (the Collection surface). */
function msg(opts: {
  id: string;
  author?: string;
  authorId?: string;
  at?: number;
  attachments?: Array<{ id?: string; url: string; name: string; contentType?: string; size?: number }>;
  embeds?: unknown[];
}) {
  return {
    id: opts.id,
    author: { username: opts.author ?? 'friend', id: opts.authorId ?? 'u1', bot: false },
    createdTimestamp: opts.at ?? Date.parse('2026-12-03T12:00:00Z'),
    attachments: new Map((opts.attachments ?? []).map((a, i) => [a.id ?? `a${i}`, a])),
    embeds: opts.embeds ?? [],
  };
}

describe('resolvers (ported from the worker)', () => {
  it('keeps image attachments and skips everything else, from a Collection or a raw array', () => {
    const fromCollection = resolveImageAttachments(new Map([
      ['1', { id: '1', url: 'https://cdn/a.png', name: 'a.png', contentType: 'image/png', size: 10 }],
      ['2', { id: '2', url: 'https://cdn/b.pdf', name: 'b.pdf', contentType: 'application/pdf', size: 10 }],
    ]));
    assert.deepEqual(fromCollection, [{ url: 'https://cdn/a.png', filename: 'a.png', contentType: 'image/png', size: 10, id: '1' }]);
    const fromRaw = resolveImageAttachments([
      { url: 'https://cdn/c.jpg', filename: 'c.jpg', content_type: 'image/jpeg', size: 3 },
      { url: 'https://cdn/d.mp4', filename: 'd.mp4', content_type: 'video/mp4' },
    ]);
    assert.deepEqual(fromRaw.map((a) => a.filename), ['c.jpg']);
    assert.deepEqual(resolveImageAttachments(undefined), []);
  });

  it('takes one picture per embed: image, then thumbnail, then video, preferring the proxy', () => {
    const found = resolveEmbedImages([
      { type: 'image', image: { url: 'https://site/x.png', proxy_url: 'https://media.discordapp.net/x.png' } },
      { type: 'gifv', title: 'dance', thumbnail: { url: 'https://media.tenor.com/t.png' }, video: { url: 'https://media.tenor.com/v.mp4' } },
      { type: 'video', video: { url: 'https://cdn/v.mp4' } },
      { type: 'rich', description: 'no picture here' },
    ]);
    assert.deepEqual(found, [
      { url: 'https://media.discordapp.net/x.png', source: 'image', title: null },
      { url: 'https://media.tenor.com/t.png', source: 'gifv', title: 'dance' },
      { url: 'https://cdn/v.mp4', source: 'video', title: null },
    ]);
  });

  it('reads a discord.js Embed, whose type lives on .data', () => {
    const embed = { data: { type: 'article' }, title: 'News', image: null, thumbnail: { url: 'https://site/t.jpg', proxyURL: 'https://media.discordapp.net/t.jpg' }, video: null };
    assert.deepEqual(resolveEmbedImages([embed]), [{ url: 'https://media.discordapp.net/t.jpg', source: 'article', title: 'News' }]);
  });

  it('lists a message\'s pictures, attachments first, labelled author: name', () => {
    const refs = picturesOfMessage(msg({
      id: 'm1',
      author: 'pixel',
      attachments: [{ id: 'att1', url: 'https://cdn/snow.png', name: 'snow.png', contentType: 'image/png' }],
      embeds: [{ type: 'gifv', thumbnail: { url: 'https://media.tenor.com/g.gif' } }],
    }));
    assert.deepEqual(refs.map((r) => [r.kind, r.name, r.attachmentId ?? null, r.messageId]), [
      ['attachment', 'snow.png', 'att1', 'm1'],
      ['embed', 'embed (gifv)', null, 'm1'],
    ]);
    assert.equal(pictureLabel(refs[0]), 'pixel: snow.png');
  });
});

describe('opening pictures', () => {
  it('stops at the cap and says how many were left out', async () => {
    const refs: DiscordPictureRef[] = [1, 2, 3].map((n) => ({ url: `https://cdn/${n}.png`, name: `${n}.png`, kind: 'attachment' }));
    const bodies = Object.fromEntries(refs.map((r) => [r.url, png]));
    const { images, opened, notes } = await discordPictureImages(refs, { fetchImpl: fakeFetch(bodies), max: 2 });
    assert.equal(images.length, 2);
    assert.deepEqual(opened.map((o) => o.ref.name), ['1.png', '2.png']);
    assert.match(notes.at(-1)!, /1 more picture exceeded/);
  });

  it('refuses an embed that points at this machine or a private address', async () => {
    assert.equal(isFetchableUrl('https://media.discordapp.net/x.png'), true);
    assert.equal(isFetchableUrl('http://media.discordapp.net/x.png'), false);
    assert.equal(isFetchableUrl('https://localhost/x.png'), false);
    assert.equal(isFetchableUrl('https://127.0.0.1/x.png'), false);
    assert.equal(isFetchableUrl('https://[::1]/x.png'), false);
    let fetched = false;
    const { images, notes } = await discordPictureImages(
      [{ url: 'https://10.0.0.5/x.png', name: 'embed (image)', kind: 'embed' }],
      { fetchImpl: (async () => { fetched = true; return new Response(new Uint8Array(png)); }) as typeof fetch },
    );
    assert.equal(fetched, false);
    assert.equal(images.length, 0);
    assert.match(notes[0], /not a public https picture/);
  });

  it('skips a link that turns out not to be a picture', async () => {
    const fetchVideo = (async () => new Response('x', { status: 200, headers: { 'content-type': 'video/mp4' } })) as typeof fetch;
    const { images, notes } = await discordPictureImages([{ url: 'https://cdn/v.mp4', name: 'embed (video)', kind: 'embed' }], { fetchImpl: fetchVideo });
    assert.equal(images.length, 0);
    assert.match(notes[0], /not a picture \(video\/mp4\)/);
  });
});

describe('room talk: pictures around a turn', () => {
  const t0 = Date.parse('2026-12-03T12:00:00Z');
  const history = [
    msg({ id: 'old', at: t0 - 60 * 60 * 1000, attachments: [{ url: 'https://cdn/old.png', name: 'old.png', contentType: 'image/png' }] }),
    msg({ id: 'mine', authorId: 'bot', at: t0 - 1000, attachments: [{ url: 'https://cdn/ours.png', name: 'ours.png', contentType: 'image/png' }] }),
    msg({ id: 'turn', at: t0, attachments: [{ url: 'https://cdn/turn.png', name: 'turn.png', contentType: 'image/png' }] }),
    msg({ id: 'p1', author: 'pixel', at: t0 + 2000, attachments: [{ url: 'https://cdn/p1.png', name: 'p1.png', contentType: 'image/png' }] }),
    msg({ id: 'p2', author: 'pixel', at: t0 + 3000, embeds: [{ type: 'gifv', thumbnail: { url: 'https://media.tenor.com/g.gif' } }] }),
  ];

  it('keeps others\' pictures from the moment, not the turn\'s own, ours, or old ones', () => {
    const refs = roomPictureRefs(history, { excludeMessageIds: new Set(['turn']), selfId: 'bot', anchorMs: t0 });
    assert.deepEqual(refs.map((r) => r.messageId), ['p1', 'p2']);
  });

  it('keeps the newest when there are more than the cap, in posted order', () => {
    const refs = roomPictureRefs(history, { excludeMessageIds: new Set(), anchorMs: t0, max: 2, windowMs: 24 * 60 * 60 * 1000 });
    assert.deepEqual(refs.map((r) => r.messageId), ['p1', 'p2']);
  });

  it('labels photos, files and gifs for the history text', () => {
    const labels = attachmentLabels(msg({
      id: 'x',
      attachments: [
        { url: 'https://cdn/a.png', name: 'a.png', contentType: 'image/png' },
        { url: 'https://cdn/b.pdf', name: 'b.pdf', contentType: 'application/pdf' },
      ],
      embeds: [{ type: 'gifv', thumbnail: { url: 'https://media.tenor.com/g.gif' } }, { type: 'article', title: 'Story', thumbnail: { url: 'https://media.discordapp.net/s.jpg' } }],
    }));
    assert.deepEqual(labels, ['[photo: a.png]', '[file: b.pdf]', '[gif]', '[link preview: Story]']);
  });
});

describe('app storage: save on arrival', () => {
  it('saves a photo-only post in the shape the phone draws, and remembers the file', async () => {
    const stored: Array<{ name: string; mime: string; bytes: number }> = [];
    const save = (buffer: Buffer, filename: string, mimeType: string) => {
      stored.push({ name: filename, mime: mimeType, bytes: buffer.length });
      return { fileId: '00000000-0000-4000-8000-000000000001', filename, mimeType, size: buffer.length, contentType: 'image' as const, url: '/api/files/00000000-0000-4000-8000-000000000001' };
    };
    const saved = await saveDiscordPhotos([
      msg({
        id: 'm-photo',
        attachments: [
          { id: 'att-9', url: 'https://cdn/found.png', name: 'found.png', contentType: 'image/png', size: png.length },
          { id: 'att-10', url: 'https://cdn/notes.pdf', name: 'notes.pdf', contentType: 'application/pdf' },
        ],
        embeds: [{ type: 'gifv', thumbnail: { url: 'https://media.tenor.com/g.gif' } }],
      }),
    ], { fetchImpl: fakeFetch({ 'https://cdn/found.png': png }), save });
    assert.deepEqual(stored, [{ name: 'found.png', mime: 'image/png', bytes: png.length }]);
    assert.deepEqual(saved, [{
      fileId: '00000000-0000-4000-8000-000000000001',
      filename: 'found.png',
      mimeType: 'image/png',
      size: png.length,
      url: '/api/files/00000000-0000-4000-8000-000000000001',
      contentType: 'image',
      discordMessageId: 'm-photo',
      discordAttachmentId: 'att-9',
    }]);
    assert.equal(savedFileFor('att-9'), '00000000-0000-4000-8000-000000000001');
  });

  it('logs and carries on when a photo cannot be fetched', async () => {
    const logs: string[] = [];
    const saved = await saveDiscordPhotos([
      msg({ id: 'm', attachments: [{ url: 'https://cdn/gone.png', name: 'gone.png', contentType: 'image/png' }] }),
    ], { fetchImpl: fakeFetch({ 'https://cdn/gone.png': 404 }), save: () => { throw new Error('should not save'); }, log: (l) => logs.push(l) });
    assert.deepEqual(saved, []);
    assert.match(logs[0], /Could not save gone\.png/);
  });

  it('keeps the prepared copy when the store refuses the original', async () => {
    let calls = 0;
    const save = (buffer: Buffer, filename: string, mimeType: string) => {
      calls += 1;
      if (calls === 1) throw new Error('File type image/x not allowed');
      return { fileId: '00000000-0000-4000-8000-000000000002', filename, mimeType, size: buffer.length, contentType: 'image' as const, url: '/api/files/00000000-0000-4000-8000-000000000002' };
    };
    const saved = await saveDiscordPhotos([
      msg({ id: 'm', attachments: [{ url: 'https://cdn/odd.png', name: 'odd.png', contentType: 'image/png' }] }),
    ], { fetchImpl: fakeFetch({ 'https://cdn/odd.png': png }), save });
    assert.equal(saved.length, 1);
    assert.equal(calls, 2);
  });
});

describe('discord_read_messages pictures', () => {
  it('returns at most ten, labelled, small', async () => {
    const messages = Array.from({ length: 12 }, (_, i) => msg({
      id: `m${i}`,
      author: 'pixel',
      attachments: [{ url: `https://cdn/${i}.png`, name: `${i}.png`, contentType: 'image/png' }],
    }));
    const bodies = Object.fromEntries(messages.map((_, i) => [`https://cdn/${i}.png`, png]));
    const { pictures, notes } = await readPictures(messages, fakeFetch(bodies));
    assert.equal(pictures.length, MAX_READ_PICTURES);
    assert.equal(pictures[0].label, 'pixel: 0.png');
    assert.equal(pictures[0].mimeType, 'image/png');
    assert.match(notes.at(-1)!, /2 more pictures exceeded/);
  });
});
