// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DUB_LANGUAGES,
  cleanSegments,
  dubLanguageFor,
  makeVideoSound,
  openartVideoCall,
  parseSoundSetup,
  priceVideoSound,
  resetVideoUploads,
  setSoundDeps,
  soundLabel,
  startSoundJob,
} from './studio-sound.js';
import type { GalleryMeta } from './image-gen.js';

// Every OpenArt call, upload and download here is fake: nothing is charged.

beforeEach(() => resetVideoUploads());
afterEach(() => setSoundDeps(null));

const VIDEO = { type: 'video', id: 'up1', label: 'talk.mp4' };

function fakeOpenArt(log: Array<[string, Record<string, unknown>]>, finished: unknown[]) {
  return async (name: string, args: Record<string, unknown>) => {
    log.push([name, args]);
    if (name === 'openart_upload_sign') return JSON.stringify({ uploadId: 'up1', signURL: 'https://put/here', accessURL: 'https://cdn/up1.mp4' });
    if (name === 'openart_upload_metadata_get') return JSON.stringify({ visualReference: { type: 'video', id: 'up1', url: 'https://cdn/up1.mp4', label: 'talk.mp4' } });
    if (name === 'openart_run_video_tool' || name === 'openart_run_audio_tool') return JSON.stringify({ historyId: 'h1', status: 'PENDING' });
    if (name === 'openart_creation_wait') return JSON.stringify({ status: 'COMPLETED', resources: finished });
    if (name === 'openart_tool_form_get') return JSON.stringify({ balance: 500, check: { totalCredits: 120, affordable: true } });
    throw new Error(`unexpected ${name}`);
  };
}

const fakeSource = async () => ({ size: 11, folderId: 'folder_talks', stamp: '11:1', read: async () => Buffer.from('video-bytes') });

describe('Dub setups', () => {
  it('keeps only the video, known languages once each, and lip sync off when she turns it off', () => {
    assert.deepEqual(parseSoundSetup({ room: 'video', videoKind: 'dub', sourceVideo: 'talk.mp4', languages: ['pt_br', 'xx', 'en', 'pt_br'], lipsync: false, prompt: 'ignored', variants: 3, format: 'wav' }),
      { room: 'video', engine: 'openart', videoKind: 'dub', sourceVideo: 'talk.mp4', languages: ['pt_br', 'en'], lipsync: false });
    assert.deepEqual(parseSoundSetup({ room: 'video', videoKind: 'dub', sourceVideo: 'talk.mp4', languages: ['fr'] }),
      { room: 'video', engine: 'openart', videoKind: 'dub', sourceVideo: 'talk.mp4', languages: ['fr'] });
  });

  it('her five languages come first, of OpenArt\'s 24', () => {
    assert.equal(DUB_LANGUAGES.length, 24);
    assert.deepEqual(DUB_LANGUAGES.slice(0, 5).map((l) => l.code), ['pt_br', 'en', 'es', 'fr', 'it']);
  });

  it('never picks a language for her: no language, no run and no price', async () => {
    assert.throws(() => startSoundJob({ room: 'video', engine: 'openart', videoKind: 'dub', sourceVideo: 'talk.mp4' }), /Pick at least one language/);
    assert.throws(() => openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'dub' }, VIDEO), /Pick at least one language/);
  });

  it('sends the video, the languages, and lip sync only when it is off', () => {
    assert.deepEqual(openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'dub', languages: ['pt_br', 'es'] }, VIDEO),
      { tool: 'dub-video', params: { video: VIDEO, targetLanguages: ['pt_br', 'es'] } });
    assert.deepEqual(openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'dub', languages: ['en'], lipsync: false }, VIDEO).params,
      { video: VIDEO, targetLanguages: ['en'], lipsync: false });
  });

  it('names the languages in the queue', () => {
    assert.equal(soundLabel({ room: 'video', engine: 'openart', videoKind: 'dub', languages: ['pt_br', 'en'] }), 'Dub: Português (Brasil), English');
  });

  it('prices on OpenArt\'s own free check', async () => {
    const log: Array<[string, Record<string, unknown>]> = [];
    setSoundDeps({ source: fakeSource, put: async () => ({ ok: true, status: 200 }), call: fakeOpenArt(log, []) });
    const price = await priceVideoSound({ room: 'video', engine: 'openart', videoKind: 'dub', sourceVideo: 'talk.mp4', languages: ['pt_br'] });
    assert.equal(price.credits, 120);
    const check = log.find(([n]) => n === 'openart_tool_form_get')!;
    assert.equal(check[1].tool, 'dub-video');
  });
});

describe('which language a dubbed file is in', () => {
  it('reads the language from what OpenArt says, longest code first', () => {
    assert.equal(dubLanguageFor({ url: 'https://cdn/dub_pt_br.mp4' }, ['pt', 'pt_br'], 0, 2), 'pt_br');
    assert.equal(dubLanguageFor({ url: 'https://cdn/a.mp4', label: 'Español' }, ['en', 'es'], 0, 2), 'es');
  });

  it('falls back to order when there is one file per language, and to unknown otherwise', () => {
    assert.equal(dubLanguageFor({ url: 'https://cdn/a.mp4' }, ['en', 'fr'], 1, 2), 'fr');
    assert.equal(dubLanguageFor({ url: 'https://cdn/a.mp4' }, ['en', 'fr'], 1, 3), undefined);
    assert.equal(dubLanguageFor({ url: 'https://cdn/a.mp4' }, ['it'], 0, 5), 'it');
  });
});

describe('makeVideoSound, Dub', () => {
  it('runs OpenArt\'s video tool and files one video per language in the original\'s folder', async () => {
    const log: Array<[string, Record<string, unknown>]> = [];
    const stored: Array<{ prefix: string; meta: GalleryMeta }> = [];
    setSoundDeps({
      sleep: async () => {},
      source: fakeSource,
      put: async () => ({ ok: true, status: 200 }),
      call: fakeOpenArt(log, [{ url: 'https://cdn/out_pt_br.mp4' }, { url: 'https://cdn/out_en.mp4' }]),
      fetch: (async () => new Response('x', { status: 200 })) as typeof fetch,
      store: async (ending, prefix, _b, meta) => { stored.push({ prefix, meta }); return `${prefix}_${stored.length}${ending}`; },
    });
    const out = await makeVideoSound({ room: 'video', engine: 'openart', videoKind: 'dub', sourceVideo: 'talk.mp4', languages: ['pt_br', 'en'] });
    assert.ok(log.some(([n, a]) => n === 'openart_run_video_tool' && a.tool === 'dub-video'));
    assert.ok(!log.some(([n]) => n === 'openart_run_audio_tool'));
    assert.deepEqual(stored.map((s) => [s.meta.prompt, s.meta.folderId, s.meta.sound?.language, s.meta.sound?.part]), [
      ['Dub · Português (Brasil)', 'folder_talks', 'pt_br', 'video'],
      ['Dub · English', 'folder_talks', 'en', 'video'],
    ]);
    assert.equal(out.filename, 'vid_1.mp4');
    assert.deepEqual(out.extraFiles, ['vid_2.mp4']);
  });
});

describe('Timing', () => {
  it('effects run back to back from 0: each row\'s start is the last row\'s end', () => {
    assert.deepEqual(cleanSegments([{ end: 4, prompt: 'footsteps on gravel' }, { start: 99, end: 9.25, prompt: ' a door slams ' }], 'sfx'), {
      segments: [{ start: 0, end: 4, prompt: 'footsteps on gravel' }, { start: 4, end: 9.3, prompt: 'a door slams' }],
    });
    assert.match(cleanSegments([{ end: 4, prompt: 'a' }, { end: 3, prompt: 'b' }], 'sound').error!, /row 2 has to end after 4 seconds/);
  });

  it('music changes from a time, the first at 0, rows 5 seconds apart or more, with a section name', () => {
    assert.deepEqual(cleanSegments([{ start: 3, prompt: 'calm piano', label: 'intro' }, { start: 10, prompt: 'tense strings', label: 'chorus' }, { start: 16, prompt: 'release', label: 'nonsense' }], 'music'), {
      segments: [{ start: 0, prompt: 'calm piano', label: 'intro' }, { start: 10, prompt: 'tense strings', label: 'chorus' }, { start: 16, prompt: 'release' }],
    });
    assert.match(cleanSegments([{ prompt: 'a' }, { start: 3, prompt: 'b' }], 'music').error!, /5 seconds apart/);
  });

  it('needs words in every row, and no more than 30 rows', () => {
    assert.match(cleanSegments([{ end: 2, prompt: ' ' }], 'sfx').error!, /row 1 needs its words/);
    assert.match(cleanSegments(Array.from({ length: 31 }, (_, i) => ({ end: i + 1, prompt: 'x' })), 'sfx').error!, /up to 30 rows/);
    assert.deepEqual(cleanSegments([], 'sfx'), {});
  });

  it('a bad row stops the setup before any price check, in plain words', () => {
    assert.deepEqual(parseSoundSetup({ room: 'video', videoKind: 'sfx', sourceVideo: 'v.mp4', segments: [{ end: 2, prompt: '' }] }), { error: 'Timing row 1 needs its words.' });
  });

  it('goes to OpenArt with the scoring tools', () => {
    const setup = parseSoundSetup({ room: 'video', videoKind: 'music', sourceVideo: 'v.mp4', segments: [{ prompt: 'calm' }, { start: 8, prompt: 'big' }] });
    assert.ok(!('error' in setup));
    assert.deepEqual(openartVideoCall(setup as never, VIDEO).params.segments, [{ start: 0, prompt: 'calm' }, { start: 8, prompt: 'big' }]);
    assert.equal(openartVideoCall({ room: 'video', engine: 'openart', videoKind: 'sfx' }, VIDEO).params.segments, undefined);
  });
});
