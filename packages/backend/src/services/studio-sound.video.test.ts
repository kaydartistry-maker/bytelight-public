// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeVideoSound,
  openartVideoCall,
  parseSoundSetup,
  pickVideoKeepers,
  resetVideoUploads,
  setSoundDeps,
  uploadGalleryVideo,
} from './studio-sound.js';
import type { GalleryMeta, SoundSetup } from './image-gen.js';

// Every OpenArt call, upload and download here is fake: nothing is charged.

beforeEach(() => resetVideoUploads());
afterEach(() => setSoundDeps(null));

function fakeOpenArt(log: Array<[string, Record<string, unknown>]>, finished: unknown[]) {
  return async (name: string, args: Record<string, unknown>) => {
    log.push([name, args]);
    if (name === 'openart_upload_sign') return JSON.stringify({ uploadId: 'up1', signURL: 'https://put/here', accessURL: 'https://cdn/up1.mp4' });
    if (name === 'openart_upload_metadata_get') return JSON.stringify({ visualReference: { type: 'video', id: 'up1', url: 'https://cdn/up1.mp4', label: 'walk.mp4', durationSeconds: 9, thumbnailUrl: 'https://cdn/t.jpg' } });
    if (name === 'openart_run_audio_tool') return JSON.stringify({ historyId: 'h1', status: 'PENDING' });
    if (name === 'openart_creation_wait') return JSON.stringify({ status: 'COMPLETED', resources: finished });
    if (name === 'openart_tool_form_get') return JSON.stringify({ balance: 100, check: { totalCredits: 40, affordable: true } });
    throw new Error(`unexpected ${name}`);
  };
}

const fakeSource = async () => ({ size: 11, folderId: 'folder_beach', stamp: '11:1', read: async () => Buffer.from('video-bytes') });

describe('parseSoundSetup for a video', () => {
  it('keeps the video, the kind, and the effects words only for Sound', () => {
    assert.deepEqual(parseSoundSetup({ room: 'video', videoKind: 'sound', sourceVideo: 'vid_1.mp4', prompt: 'warm', sfxPrompt: 'waves' }),
      { room: 'video', engine: 'openart', videoKind: 'sound', sourceVideo: 'vid_1.mp4', prompt: 'warm', sfxPrompt: 'waves' });
    assert.equal((parseSoundSetup({ room: 'video', videoKind: 'music', sourceVideo: 'v.mp4', sfxPrompt: 'waves' }) as SoundSetup).sfxPrompt, undefined);
  });
});

describe('openartVideoCall', () => {
  const video = { type: 'video', id: 'up1', url: 'https://cdn/up1.mp4', label: 'v' };
  it('Sound sends music words and effects words to their own fields', () => {
    assert.deepEqual(openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'sound', prompt: 'jazz', sfxPrompt: 'rain' }, video),
      { tool: 'video-to-sound', params: { video, variants: 1, musicPrompt: 'jazz', sfxPrompt: 'rain' } });
  });
  it('Music and SFX take one description, and none when left empty', () => {
    assert.deepEqual(openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'music', prompt: 'calm', variants: 2 }, video),
      { tool: 'video-to-music', params: { video, variants: 2, prompt: 'calm' } });
    assert.deepEqual(openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'sfx' }, video),
      { tool: 'video-to-sfx', params: { video, variants: 1 } });
  });
  it('needs a kind', () => {
    assert.throws(() => openartVideoCall({ room: 'video', engine: 'openart' }, video), /Choose what to add to the video/);
  });
});

describe('uploadGalleryVideo', () => {
  it('signs, sends the bytes, reads it back, and sends only the fields OpenArt allows', async () => {
    const log: Array<[string, Record<string, unknown>]> = [];
    const puts: Array<[string, string, string]> = [];
    setSoundDeps({
      sleep: async () => {},
      source: fakeSource,
      put: async (url, type, bytes) => { puts.push([url, type, bytes.toString()]); return { ok: true, status: 200 }; },
      call: fakeOpenArt(log, []),
    });
    const { ref, folderId } = await uploadGalleryVideo('walk.mp4');
    assert.deepEqual(log[0], ['openart_upload_sign', { mediaType: 'video', size: 11, contentType: 'video/mp4', filename: 'walk.mp4', purpose: 'create-video' }]);
    assert.deepEqual(puts, [['https://put/here', 'video/mp4', 'video-bytes']]);
    assert.deepEqual(ref, { type: 'video', id: 'up1', url: 'https://cdn/up1.mp4', label: 'walk.mp4', thumbnailUrl: 'https://cdn/t.jpg' });
    assert.equal(folderId, 'folder_beach');
    // The same file again is not sent twice.
    await uploadGalleryVideo('walk.mp4');
    assert.equal(log.filter(([n]) => n === 'openart_upload_sign').length, 1);
  });

  it('two calls at once for the same video share one upload', async () => {
    const log: Array<[string, Record<string, unknown>]> = [];
    let puts = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    setSoundDeps({
      sleep: async () => {},
      source: fakeSource,
      put: async () => { puts++; await gate; return { ok: true, status: 200 }; },
      call: fakeOpenArt(log, []),
    });
    const first = uploadGalleryVideo('walk.mp4');
    const second = uploadGalleryVideo('walk.mp4');
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    const [a, b] = await Promise.all([first, second]);
    assert.deepEqual(a.ref, b.ref);
    assert.equal(puts, 1);
    assert.equal(log.filter(([n]) => n === 'openart_upload_sign').length, 1);
  });

  it('a failed upload is not held: the next call tries again', async () => {
    let puts = 0;
    setSoundDeps({
      sleep: async () => {},
      source: fakeSource,
      put: async () => { puts++; return puts === 1 ? { ok: false, status: 500 } : { ok: true, status: 200 }; },
      call: fakeOpenArt([], []),
    });
    await assert.rejects(uploadGalleryVideo('walk.mp4'), /failed \(500\)/);
    await uploadGalleryVideo('walk.mp4');
    assert.equal(puts, 2);
  });

  it('a cache hit does not read the video bytes', async () => {
    let reads = 0;
    setSoundDeps({
      sleep: async () => {},
      source: async () => ({ size: 11, folderId: 'folder_beach', stamp: '11:1', read: async () => { reads++; return Buffer.from('video-bytes'); } }),
      put: async () => ({ ok: true, status: 200 }),
      call: fakeOpenArt([], []),
    });
    await uploadGalleryVideo('walk.mp4');
    await uploadGalleryVideo('walk.mp4');
    assert.equal(reads, 1);
  });

  it('says so when OpenArt refuses the bytes', async () => {
    setSoundDeps({
      sleep: async () => {},
      source: fakeSource,
      put: async () => ({ ok: false, status: 413 }),
      call: fakeOpenArt([], []),
    });
    await assert.rejects(uploadGalleryVideo('walk.mp4'), /Sending the video to OpenArt failed \(413\)/);
  });
});

describe('pickVideoKeepers', () => {
  it('keeps every finished video and the combined sound, and the separate tracks for the drawer', () => {
    const got = pickVideoKeepers([
      { url: 'https://cdn/out.mp4' },
      { url: 'https://cdn/a.mp3', name: 'Combined audio' },
      { url: 'https://cdn/b.mp3', name: 'Music' },
      { url: 'https://cdn/c.mp3', name: 'SFX' },
      { url: 'https://cdn/d.mp3', name: 'Speech' },
    ]);
    assert.deepEqual(got.videos.map((r) => r.url), ['https://cdn/out.mp4']);
    assert.deepEqual(got.mixes.map((r) => r.url), ['https://cdn/a.mp3']);
    assert.deepEqual(got.tracks.map((t) => t.role), ['Music', 'Effects', 'Speech']);
    assert.equal(got.note, undefined);
  });

  it('one unnamed sound file is the combined one; several unnamed ones all go to the drawer, and that is said', () => {
    const one = pickVideoKeepers([{ url: 'https://cdn/o.mp4' }, { url: 'https://cdn/x.mp3' }]);
    assert.deepEqual([one.mixes.length, one.tracks.length], [1, 0]);
    const many = pickVideoKeepers([{ url: 'https://cdn/o.mp4' }, { url: 'https://cdn/x.mp3' }, { url: 'https://cdn/y.mp3' }]);
    assert.deepEqual([many.mixes.length, many.tracks.map((t) => t.role)], [0, ['Track', 'Track']]);
    assert.match(many.note!, /2 sound tracks without saying which is the combined one, so all of them are in the take's Tracks drawer/);
  });
});

describe('makeVideoSound', () => {
  it('files the scored video, its combined sound and its tracks in the source video\'s folder', async () => {
    const log: Array<[string, Record<string, unknown>]> = [];
    const stored: Array<{ ending: string; prefix: string; meta: GalleryMeta }> = [];
    setSoundDeps({
      sleep: async () => {},
      source: fakeSource,
      put: async () => ({ ok: true, status: 200 }),
      call: fakeOpenArt(log, [
        { url: 'https://cdn/scored.mp4' },
        { url: 'https://cdn/mix.mp3', label: 'full mix' },
        { url: 'https://cdn/music.mp3', label: 'music' },
      ]),
      fetch: (async () => new Response('x', { status: 200 })) as typeof fetch,
      store: async (ending, prefix, _bytes, meta) => { stored.push({ ending, prefix, meta }); return `${prefix}_${stored.length}${ending}`; },
    });
    const result = await makeVideoSound({ room: 'video', engine: 'openart', videoKind: 'music', sourceVideo: 'walk.mp4' });
    const run = log.find(([n]) => n === 'openart_run_audio_tool')!;
    assert.equal(run[1].tool, 'video-to-music');
    assert.equal(result.filename, 'vid_1.mp4');
    assert.deepEqual(result.extraFiles, ['snd_2.mp3']);
    assert.equal(result.mediaType, 'video');
    assert.deepEqual(stored.map((s) => [s.prefix, s.meta.folderId, s.meta.sound?.part, s.meta.sound?.track, s.meta.sound?.sourceVideo]), [
      ['vid', 'folder_beach', 'video', undefined, 'walk.mp4'],
      ['snd', 'folder_beach', 'audio', undefined, 'walk.mp4'],
      ['snd', 'folder_beach', 'track', 'Music', 'walk.mp4'],
    ]);
    // One run id ties the take to its track, and the track is not a job output.
    const runs = new Set(stored.map((s) => s.meta.sound?.run));
    assert.equal(runs.size, 1);
    assert.match([...runs][0]!, /^run_/);
  });
});

describe('video settings that came out of hiding', () => {
  it('drops the speech only when she asks, never on effects alone, and sends the file type', () => {
    const video = { id: 'upload:abc', label: 'v', type: 'video' };
    const music = openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'music', sourceVideo: 'v.mp4', keepSpeech: false, format: 'wav' }, video);
    assert.deepEqual([music.params.keepSpeech, music.params.outputFormat], [false, 'wav']);
    const sfx = openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'sfx', sourceVideo: 'v.mp4', keepSpeech: false }, video);
    assert.equal(sfx.params.keepSpeech, undefined);
    const plain = openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'sound', sourceVideo: 'v.mp4' }, video);
    assert.deepEqual([plain.params.keepSpeech, plain.params.outputFormat], [undefined, undefined]);
  });
});
