// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The shared picture module behind every Discord door (photo-sight.ts).
//
// Run with: npx tsx --test src/services/discord/photo-sight.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  attachmentLabels,
  discordPhotoImages,
  discordPictureImages,
  fetchDiscordPicture,
  isDiscordMediaUrl,
  isPhotoAttachment,
  picturesOfMessage,
  pictureLabel,
  rasterMimeOf,
  readPictures,
  resolveEmbedImages,
  resolveImageAttachments,
  roomPictureRefs,
  saveDiscordPhotos,
  savedFileFor,
  sharedPictureFetch,
  MAX_DISCORD_PHOTO_BYTES,
  MAX_READ_PICTURES,
  type DiscordPictureRef,
} from './photo-sight.js';
import { COMPACT_PICTURE_MAX_BYTES, COMPACT_PICTURE_MAX_DIMENSION } from '../picture-bounds.js';

const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#ff0000' } }).png().toBuffer();
const CDN = 'https://cdn.discordapp.com/attachments/1/2';
const MEDIA = 'https://media.discordapp.net/attachments/1/2';

/** A fetch that answers from a table: bytes, a status, or (missing) a network error. */
function fakeFetch(bodies: Record<string, Buffer | number>, seen?: Array<{ url: string; init?: RequestInit }>): typeof fetch {
  return (async (url: string | URL, init?: RequestInit) => {
    seen?.push({ url: String(url), init });
    const body = bodies[String(url)];
    if (typeof body === 'number') return new Response('nope', { status: body });
    if (!body) throw new Error('network down');
    return new Response(new Uint8Array(body), { status: 200 });
  }) as typeof fetch;
}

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

describe('the turn door', () => {
  it('recognises pictures by content type or file name', () => {
    assert.equal(isPhotoAttachment({ url: 'u', contentType: 'image/jpeg' }), true);
    assert.equal(isPhotoAttachment({ url: 'u', name: 'snow.PNG' }), true);
    assert.equal(isPhotoAttachment({ url: 'u', contentType: 'video/mp4', name: 'x.mp4' }), false);
    assert.equal(isPhotoAttachment({ url: 'u', name: 'notes.txt' }), false);
  });

  it('fetches a photo and hands it back as a picture', async () => {
    const { images, notes } = await discordPhotoImages(
      [{ url: `${CDN}/snow.png`, name: 'snow.png', contentType: 'image/png', size: png.length }],
      fakeFetch({ [`${CDN}/snow.png`]: png }),
    );
    assert.equal(images.length, 1);
    assert.equal(images[0].mimeType, 'image/png');
    assert.deepEqual(notes, []);
  });

  it('skips non-pictures without touching the network', async () => {
    const { images, notes } = await discordPhotoImages(
      [{ url: `${CDN}/clip.mp4`, name: 'clip.mp4', contentType: 'video/mp4' }],
      fakeFetch({}),
    );
    assert.equal(images.length, 0);
    assert.deepEqual(notes, []);
  });

  it('a failed photo gets a neutral note: never the HTTP status, never the reason', async () => {
    const logs: string[] = [];
    const { images, notes } = await discordPictureImages(
      picturesOfMessage(msg({ id: 'm', attachments: [
        { url: `${CDN}/gone.png`, name: 'gone.png', contentType: 'image/png' },
        { url: `${CDN}/ok.png`, name: 'ok.png', contentType: 'image/png' },
      ] })),
      { fetchImpl: fakeFetch({ [`${CDN}/gone.png`]: 404, [`${CDN}/ok.png`]: png }), log: (l) => logs.push(l) },
    );
    assert.equal(images.length, 1);
    assert.deepEqual(notes, ['[Vision warning: a picture (gone.png) couldn\'t be opened, so it cannot be seen.]']);
    assert.doesNotMatch(notes[0], /404|HTTP/);
    assert.match(logs[0], /HTTP 404/, 'the real reason goes to the log');
  });

  it('refuses an oversized photo before downloading it', async () => {
    let fetched = false;
    const { images, notes } = await discordPhotoImages(
      [{ url: `${CDN}/huge.png`, name: 'huge.png', contentType: 'image/png', size: MAX_DISCORD_PHOTO_BYTES + 1 }],
      (async () => { fetched = true; return new Response(new Uint8Array(png)); }) as typeof fetch,
    );
    assert.equal(fetched, false);
    assert.equal(images.length, 0);
    assert.match(notes[0], /couldn't be opened/);
  });
});

describe('resolvers (ported from the worker)', () => {
  it('keeps image attachments and skips everything else, from a Collection or a raw array', () => {
    const fromCollection = resolveImageAttachments(new Map([
      ['1', { id: '1', url: `${CDN}/a.png`, name: 'a.png', contentType: 'image/png', size: 10 }],
      ['2', { id: '2', url: `${CDN}/b.pdf`, name: 'b.pdf', contentType: 'application/pdf', size: 10 }],
    ]));
    assert.deepEqual(fromCollection, [{ url: `${CDN}/a.png`, filename: 'a.png', contentType: 'image/png', size: 10, id: '1' }]);
    const fromRaw = resolveImageAttachments([
      { url: `${CDN}/c.jpg`, filename: 'c.jpg', content_type: 'image/jpeg', size: 3 },
      { url: `${CDN}/d.mp4`, filename: 'd.mp4', content_type: 'video/mp4' },
    ]);
    assert.deepEqual(fromRaw.map((a) => a.filename), ['c.jpg']);
    assert.deepEqual(resolveImageAttachments(undefined), []);
  });

  it('takes one picture per embed: image, then thumbnail, then video, preferring the proxy', () => {
    const found = resolveEmbedImages([
      { type: 'image', image: { url: 'https://site.example/x.png', proxy_url: 'https://images-ext-1.discordapp.net/x.png' } },
      { type: 'gifv', title: 'dance', thumbnail: { url: 'https://gifs.example/t.png' }, video: { url: 'https://gifs.example/v.mp4' } },
      { type: 'video', video: { url: `${CDN}/v.mp4` } },
      { type: 'rich', description: 'no picture here' },
    ]);
    assert.deepEqual(found, [
      { url: 'https://images-ext-1.discordapp.net/x.png', source: 'image', title: null },
      { url: 'https://gifs.example/t.png', source: 'gifv', title: 'dance' },
      { url: `${CDN}/v.mp4`, source: 'video', title: null },
    ]);
  });

  it('reads a discord.js Embed, whose type lives on .data', () => {
    const embed = { data: { type: 'article' }, title: 'News', image: null, thumbnail: { url: 'https://site.example/t.jpg', proxyURL: 'https://images-ext-2.discordapp.net/t.jpg' }, video: null };
    assert.deepEqual(resolveEmbedImages([embed]), [{ url: 'https://images-ext-2.discordapp.net/t.jpg', source: 'article', title: 'News' }]);
  });

  it('lists a message\'s pictures, attachments first, labelled author: name', () => {
    const refs = picturesOfMessage(msg({
      id: 'm1',
      author: 'pixel',
      attachments: [{ id: 'att1', url: `${CDN}/snow.png`, name: 'snow.png', contentType: 'image/png' }],
      embeds: [{ type: 'gifv', thumbnail: { url: `${MEDIA}/g.gif` } }],
    }));
    assert.deepEqual(refs.map((r) => [r.kind, r.name, r.attachmentId ?? null, r.messageId]), [
      ['attachment', 'snow.png', 'att1', 'm1'],
      ['embed', 'embed (gifv)', null, 'm1'],
    ]);
    assert.equal(pictureLabel(refs[0]), 'pixel: snow.png');
  });
});

describe('fetch safety: Discord\'s own hosts, no redirects', () => {
  it('only Discord media hosts count', () => {
    assert.equal(isDiscordMediaUrl(`${CDN}/x.png`), true);
    assert.equal(isDiscordMediaUrl(`${MEDIA}/x.png`), true);
    assert.equal(isDiscordMediaUrl('https://images-ext-1.discordapp.net/external/abc/x.png'), true);
    assert.equal(isDiscordMediaUrl('http://cdn.discordapp.com/x.png'), false);
    assert.equal(isDiscordMediaUrl('https://cdn.discordapp.com.evil.example/x.png'), false);
    assert.equal(isDiscordMediaUrl('https://evilcdn.discordapp.com/x.png'), false);
    assert.equal(isDiscordMediaUrl('https://user:pw@cdn.discordapp.com/x.png'), false);
    assert.equal(isDiscordMediaUrl('https://cdn.discordapp.com:8443/x.png'), false);
    assert.equal(isDiscordMediaUrl('https://gifs.example/g.gif'), false);
    assert.equal(isDiscordMediaUrl('https://127.0.0.1/x.png'), false);
    assert.equal(isDiscordMediaUrl('https://localhost/x.png'), false);
  });

  it('a non-Discord host is refused without touching the network, for embeds and attachments alike', async () => {
    let fetched = 0;
    const fetchImpl = (async () => { fetched += 1; return new Response(new Uint8Array(png)); }) as typeof fetch;
    const { images, notes } = await discordPictureImages([
      { url: 'https://10.0.0.5/x.png', name: 'embed (image)', kind: 'embed' },
      { url: 'https://gifs.example/g.gif', name: 'embed (gifv)', kind: 'embed' },
      { url: 'https://files.example/a.png', name: 'a.png', kind: 'attachment' },
    ], { fetchImpl, log: () => {} });
    assert.equal(fetched, 0);
    assert.equal(images.length, 0);
    assert.equal(notes.length, 3);
    for (const note of notes) assert.match(note, /couldn't be opened/);
    await assert.rejects(fetchDiscordPicture({ url: 'https://gifs.example/g.gif', kind: 'embed' }, fetchImpl), /not a Discord media link/);
  });

  it('every fetch refuses redirects, so a Discord link cannot bounce somewhere else', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const redirecting = (async (url: string | URL, init?: RequestInit) => {
      seen.push({ url: String(url), init });
      // What fetch does with redirect:'error' when the server answers 302.
      if (init?.redirect === 'error') throw new TypeError('fetch failed: unexpected redirect');
      return new Response(new Uint8Array(png));
    }) as typeof fetch;
    const { images, notes } = await discordPictureImages(
      [{ url: 'https://images-ext-1.discordapp.net/external/x.png', name: 'embed (image)', kind: 'embed' }],
      { fetchImpl: redirecting, log: () => {} },
    );
    assert.equal(seen[0].init?.redirect, 'error');
    assert.equal(images.length, 0);
    assert.match(notes[0], /couldn't be opened/);
    assert.doesNotMatch(notes[0], /redirect/);
  });

  it('a link that turns out not to be a picture is skipped, and the turn is not told its type', async () => {
    const fetchVideo = (async () => new Response('x', { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch;
    const { images, notes } = await discordPictureImages([{ url: `${MEDIA}/v.png`, name: 'embed (image)', kind: 'embed' }], { fetchImpl: fetchVideo, log: () => {} });
    assert.equal(images.length, 0);
    assert.doesNotMatch(notes[0], /text\/html/);
  });
});

describe('opening pictures: in parallel, under one deadline', () => {
  it('stops at the cap and says how many were left out', async () => {
    const refs: DiscordPictureRef[] = [1, 2, 3].map((n) => ({ url: `${CDN}/${n}.png`, name: `${n}.png`, kind: 'attachment' }));
    const bodies = Object.fromEntries(refs.map((r) => [r.url, png]));
    const { images, opened, notes } = await discordPictureImages(refs, { fetchImpl: fakeFetch(bodies), max: 2 });
    assert.equal(images.length, 2);
    assert.deepEqual(opened.map((o) => o.ref.name), ['1.png', '2.png']);
    assert.match(notes.at(-1)!, /1 more picture exceeded/);
  });

  it('fetches them all at once, and keeps their order', async () => {
    let inFlight = 0;
    let most = 0;
    const slowFetch = (async (url: string | URL) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      // The first one is the slowest: order must still be the refs' order.
      await new Promise((r) => setTimeout(r, String(url).endsWith('1.png') ? 40 : 5));
      inFlight -= 1;
      return new Response(new Uint8Array(png));
    }) as typeof fetch;
    const refs: DiscordPictureRef[] = [1, 2, 3, 4].map((n) => ({ url: `${CDN}/${n}.png`, name: `${n}.png`, kind: 'attachment' }));
    const { opened } = await discordPictureImages(refs, { fetchImpl: slowFetch });
    assert.equal(most, 4);
    assert.deepEqual(opened.map((o) => o.ref.name), ['1.png', '2.png', '3.png', '4.png']);
  });

  it('what is not in by the deadline is counted as late, and the rest still come back', async () => {
    const hanging = (async (url: string | URL) => {
      if (String(url).endsWith('slow.png')) return new Promise<Response>(() => {}); // never answers, ignores abort
      return new Response(new Uint8Array(png));
    }) as typeof fetch;
    const started = Date.now();
    const { images, notes } = await discordPictureImages([
      { url: `${CDN}/slow.png`, name: 'slow.png', kind: 'attachment' },
      { url: `${CDN}/fast.png`, name: 'fast.png', kind: 'attachment' },
      // Long enough for a busy machine to open the fast one; the slow one never answers at all.
    ], { fetchImpl: hanging, deadlineMs: 1500 });
    assert.ok(Date.now() - started < 5000);
    assert.equal(images.length, 1);
    assert.deepEqual(notes, ['[Vision warning: 1 picture couldn\'t be opened in time, so it cannot be seen.]']);
  });

  it('ride-along pictures are prepared small: long side and bytes', async () => {
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).png().toBuffer();
    assert.ok(big.length > COMPACT_PICTURE_MAX_BYTES);
    const { images } = await discordPictureImages(
      [{ url: `${CDN}/big.png`, name: 'big.png', kind: 'attachment' }],
      { fetchImpl: fakeFetch({ [`${CDN}/big.png`]: big }), compact: true },
    );
    const out = Buffer.from(images[0].base64, 'base64');
    const meta = await sharp(out).metadata();
    assert.ok(out.length <= COMPACT_PICTURE_MAX_BYTES, `${out.length} bytes`);
    assert.ok(Math.max(meta.width ?? 0, meta.height ?? 0) <= COMPACT_PICTURE_MAX_DIMENSION);
  });

  it('a shared fetch downloads each address once and hands every asker a full copy', async () => {
    let calls = 0;
    const shared = sharedPictureFetch((async () => { calls += 1; return new Response(new Uint8Array(png)); }) as typeof fetch);
    const [a, b] = await Promise.all([shared(`${CDN}/x.png`), shared(`${CDN}/x.png`)]);
    assert.equal(calls, 1);
    assert.equal(Buffer.from(await a.arrayBuffer()).length, png.length);
    assert.equal(Buffer.from(await b.arrayBuffer()).length, png.length);
  });
});

describe('room talk: pictures around a turn', () => {
  const t0 = Date.parse('2026-12-03T12:00:00Z');
  const history = [
    msg({ id: 'old', at: t0 - 60 * 60 * 1000, attachments: [{ url: `${CDN}/old.png`, name: 'old.png', contentType: 'image/png' }] }),
    msg({ id: 'mine', authorId: 'bot', at: t0 - 1000, attachments: [{ url: `${CDN}/ours.png`, name: 'ours.png', contentType: 'image/png' }] }),
    msg({ id: 'turn', at: t0, attachments: [{ url: `${CDN}/turn.png`, name: 'turn.png', contentType: 'image/png' }] }),
    msg({ id: 'p1', author: 'pixel', at: t0 + 2000, attachments: [{ url: `${CDN}/p1.png`, name: 'p1.png', contentType: 'image/png' }] }),
    msg({ id: 'p2', author: 'pixel', at: t0 + 3000, embeds: [{ type: 'gifv', thumbnail: { url: `${MEDIA}/g.gif` } }] }),
  ];

  it('keeps others\' pictures from the moment, not the turn\'s own, ours, or old ones', () => {
    const refs = roomPictureRefs(history, { excludeMessageIds: new Set(['turn']), selfId: 'bot', anchorMs: t0 });
    assert.deepEqual(refs.map((r) => r.messageId), ['p1', 'p2']);
  });

  it('nothing from before our last reply in the room comes back again', () => {
    const refs = roomPictureRefs(history, { excludeMessageIds: new Set(['turn']), selfId: 'bot', anchorMs: t0, sinceMs: t0 + 2000 });
    assert.deepEqual(refs.map((r) => r.messageId), ['p2']);
  });

  it('keeps the newest when there are more than the cap, in posted order', () => {
    const refs = roomPictureRefs(history, { excludeMessageIds: new Set(), anchorMs: t0, max: 2, windowMs: 24 * 60 * 60 * 1000 });
    assert.deepEqual(refs.map((r) => r.messageId), ['p1', 'p2']);
  });

  it('labels photos, files and gifs for the history text', () => {
    const labels = attachmentLabels(msg({
      id: 'x',
      attachments: [
        { url: `${CDN}/a.png`, name: 'a.png', contentType: 'image/png' },
        { url: `${CDN}/b.pdf`, name: 'b.pdf', contentType: 'application/pdf' },
      ],
      embeds: [{ type: 'gifv', thumbnail: { url: `${MEDIA}/g.gif` } }, { type: 'article', title: 'Story', thumbnail: { url: `${MEDIA}/s.jpg` } }],
    }));
    assert.deepEqual(labels, ['[photo: a.png]', '[file: b.pdf]', '[gif]', '[link preview: Story]']);
  });
});

describe('app storage: save on arrival', () => {
  const fileMeta = (n: number, buffer: Buffer, filename: string, mimeType: string) => ({
    fileId: `00000000-0000-4000-8000-00000000000${n}`,
    filename,
    mimeType,
    size: buffer.length,
    contentType: 'image' as const,
    url: `/api/files/00000000-0000-4000-8000-00000000000${n}`,
  });

  it('saves a photo-only post in the shape the phone draws, and remembers the file', async () => {
    const stored: Array<{ name: string; mime: string; bytes: number }> = [];
    const save = (buffer: Buffer, filename: string, mimeType: string) => {
      stored.push({ name: filename, mime: mimeType, bytes: buffer.length });
      return fileMeta(1, buffer, filename, mimeType);
    };
    const saved = await saveDiscordPhotos([
      msg({
        id: 'm-photo',
        attachments: [
          { id: 'att-9', url: `${CDN}/found.png`, name: 'found.png', contentType: 'image/png', size: png.length },
          { id: 'att-10', url: `${CDN}/notes.pdf`, name: 'notes.pdf', contentType: 'application/pdf' },
        ],
        embeds: [{ type: 'gifv', thumbnail: { url: `${MEDIA}/g.gif` } }],
      }),
    ], { fetchImpl: fakeFetch({ [`${CDN}/found.png`]: png }), save });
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

  it('the bytes decide what is saved, not the name: a JPEG named .png is saved as a JPEG', async () => {
    const jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#00ff00' } }).jpeg().toBuffer();
    assert.equal(await rasterMimeOf(jpeg), 'image/jpeg');
    const mimes: string[] = [];
    await saveDiscordPhotos([
      msg({ id: 'm', attachments: [{ url: `${CDN}/liar.png`, name: 'liar.png', contentType: 'image/png' }] }),
    ], { fetchImpl: fakeFetch({ [`${CDN}/liar.png`]: jpeg }), save: (b, f, m) => { mimes.push(m); return fileMeta(3, b, f, m); } });
    assert.deepEqual(mimes, ['image/jpeg']);
  });

  it('an SVG or anything that is not a raster picture never reaches the disk', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>');
    const page = Buffer.from('<html><body>hi</body></html>');
    await assert.rejects(rasterMimeOf(svg), /not a raster picture/);
    const logs: string[] = [];
    const saved = await saveDiscordPhotos([
      msg({ id: 'm', attachments: [
        { url: `${CDN}/x.png`, name: 'x.png', contentType: 'image/png' },
        { url: `${CDN}/y.png`, name: 'y.png', contentType: 'image/png' },
      ] }),
    ], {
      fetchImpl: fakeFetch({ [`${CDN}/x.png`]: svg, [`${CDN}/y.png`]: page }),
      save: () => { throw new Error('should not save'); },
      log: (l) => logs.push(l),
    });
    assert.deepEqual(saved, []);
    assert.equal(logs.length, 2);
  });

  it('saves several photos at once, in order', async () => {
    let inFlight = 0;
    let most = 0;
    const slow = (async () => {
      inFlight += 1; most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight -= 1;
      return new Response(new Uint8Array(png));
    }) as typeof fetch;
    let n = 3;
    const saved = await saveDiscordPhotos([
      msg({ id: 'm', attachments: [
        { url: `${CDN}/1.png`, name: '1.png', contentType: 'image/png' },
        { url: `${CDN}/2.png`, name: '2.png', contentType: 'image/png' },
        { url: `${CDN}/3.png`, name: '3.png', contentType: 'image/png' },
      ] }),
    ], { fetchImpl: slow, save: (b, f, m) => fileMeta(n++ % 10, b, f, m) });
    assert.equal(most, 3);
    assert.deepEqual(saved.map((s) => s.filename), ['1.png', '2.png', '3.png']);
  });

  it('logs and carries on when a photo cannot be fetched', async () => {
    const logs: string[] = [];
    const saved = await saveDiscordPhotos([
      msg({ id: 'm', attachments: [{ url: `${CDN}/gone.png`, name: 'gone.png', contentType: 'image/png' }] }),
    ], { fetchImpl: fakeFetch({ [`${CDN}/gone.png`]: 404 }), save: () => { throw new Error('should not save'); }, log: (l) => logs.push(l) });
    assert.deepEqual(saved, []);
    assert.match(logs[0], /Could not save gone\.png/);
  });

  it('keeps the prepared copy when the store refuses the original', async () => {
    let calls = 0;
    const save = (buffer: Buffer, filename: string, mimeType: string) => {
      calls += 1;
      if (calls === 1) throw new Error('File type image/x not allowed');
      return fileMeta(2, buffer, filename, mimeType);
    };
    const saved = await saveDiscordPhotos([
      msg({ id: 'm', attachments: [{ url: `${CDN}/odd.png`, name: 'odd.png', contentType: 'image/png' }] }),
    ], { fetchImpl: fakeFetch({ [`${CDN}/odd.png`]: png }), save });
    assert.equal(saved.length, 1);
    assert.equal(calls, 2);
  });
});

describe('discord_read_messages pictures', () => {
  it('returns at most six by default, labelled, small', async () => {
    assert.equal(MAX_READ_PICTURES, 6);
    const messages = Array.from({ length: 8 }, (_, i) => msg({
      id: `m${i}`,
      author: 'pixel',
      attachments: [{ url: `${CDN}/${i}.png`, name: `${i}.png`, contentType: 'image/png' }],
    }));
    const bodies = Object.fromEntries(messages.map((_, i) => [`${CDN}/${i}.png`, png]));
    const { pictures, notes } = await readPictures(messages, { fetchImpl: fakeFetch(bodies) });
    assert.equal(pictures.length, 6);
    assert.equal(pictures[0].label, 'pixel: 0.png');
    assert.equal(pictures[0].mimeType, 'image/png');
    assert.match(notes.at(-1)!, /2 more pictures exceeded/);
  });
});
