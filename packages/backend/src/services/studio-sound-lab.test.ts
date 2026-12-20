// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import {
  ALIGN_MODEL,
  ISOLATE_MODEL,
  TRANSCRIBE_MODEL,
  labInput,
  makeLab,
  setLabDeps,
  stemName,
  stemsFromZip,
  wordsFromAlignment,
  wordsFromScribe,
  type LabInput,
} from './studio-sound-lab.js';
import { estimateEleven, setElevenDeps } from './studio-sound-elevenlabs.js';
import { parseSoundSetup, setSoundDeps, soundLabel, startSoundJob } from './studio-sound.js';
import type { GalleryMeta, SoundWords } from './image-gen.js';

// Every ElevenLabs call here is fake: no key leaves the machine, nothing is charged.

afterEach(() => { setElevenDeps(null); setSoundDeps(null); setLabDeps(null); });

const SONG: LabInput = { bytes: Buffer.from('song-bytes'), filename: 'snd_song.mp3', galleryName: 'snd_song.mp3', folderId: 'f1', label: 'Bossa nova', video: false };
const CLIP: LabInput = { bytes: Buffer.from('clip-bytes'), filename: 'vid_clip.mp4', galleryName: 'vid_clip.mp4', label: 'Beach clip', video: true };

function fakeEleven(body: BodyInit, headers: Record<string, string> = {}) {
  const calls: Array<{ url: string; form: FormData; key: string | null }> = [];
  setElevenDeps({
    key: () => 'test-key',
    now: () => 0,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, form: init.body as FormData, key: new Headers(init.headers).get('xi-api-key') });
      return new Response(body, { status: 200, headers });
    }) as typeof fetch,
  });
  return calls;
}

function capture() {
  const stored: Array<{ ending: string; bytes: string; meta: GalleryMeta }> = [];
  let n = 0;
  setSoundDeps({ store: async (ending, _prefix, bytes, meta) => { stored.push({ ending, bytes: bytes.toString(), meta }); n += 1; return `snd_${n}${ending}`; } });
  return stored;
}

function keepWords() {
  const kept: Array<{ filename: string; kind: string; words: SoundWords }> = [];
  setLabDeps({
    readGallery: async (name) => (name === CLIP.filename ? CLIP : { ...SONG, filename: name, galleryName: name }),
    addWords: async (filename, kind, words) => { kept.push({ filename, kind, words }); },
  });
  return kept;
}

describe('Audio Lab setups', () => {
  it('runs on ElevenLabs, from Library or an upload, with 2 parts unless she picks 6', () => {
    assert.deepEqual(parseSoundSetup({ room: 'split', engine: 'openart', source: 'snd_song.mp3' }),
      { room: 'split', engine: 'elevenlabs', source: 'snd_song.mp3', stems: 2 });
    assert.deepEqual(parseSoundSetup({ room: 'split', recording: 'up.mp3', stems: 6 }),
      { room: 'split', engine: 'elevenlabs', recording: 'up.mp3', stems: 6 });
    assert.deepEqual(parseSoundSetup({ room: 'clean', source: '../secret/x.mp3' }),
      { room: 'clean', engine: 'elevenlabs', source: 'x.mp3' });
  });

  it('keeps Time lyrics words whole, line breaks and all', () => {
    const setup = parseSoundSetup({ room: 'align', source: 'snd_song.mp3', lyrics: ' first line\nsecond line ' });
    assert.deepEqual(setup, { room: 'align', engine: 'elevenlabs', source: 'snd_song.mp3', lyrics: 'first line\nsecond line' });
  });

  it('needs a file, and Time lyrics needs its words, before it queues', () => {
    assert.throws(() => startSoundJob({ room: 'clean', engine: 'elevenlabs' }), /Pick a sound from Library or upload one first/);
    assert.throws(() => startSoundJob({ room: 'align', engine: 'elevenlabs', source: 'snd_song.mp3' }), /Paste the exact words first/);
  });

  it('goes by the tool name in the queue, not the pasted words', () => {
    assert.equal(soundLabel({ room: 'align', engine: 'elevenlabs', lyrics: 'la la la' }), 'Time lyrics');
    assert.equal(soundLabel({ room: 'transcribe', engine: 'elevenlabs' }), 'Speech to text');
  });

  it('estimates by the length of the file', () => {
    assert.deepEqual(estimateEleven({ room: 'clean', engine: 'elevenlabs', source: 'a.mp3' }, 90),
      { engine: 'elevenlabs', estimate: true, credits: 1500, basis: '1:30 to clean' });
    assert.equal(estimateEleven({ room: 'transcribe', engine: 'elevenlabs', source: 'a.mp3' }, 60).credits, 17);
    assert.equal(estimateEleven({ room: 'split', engine: 'elevenlabs', source: 'a.mp3' }).basis, 'length unknown yet');
  });
});

describe('Audio Lab input', () => {
  it('Split a song and Time lyrics take sounds, not videos', async () => {
    keepWords();
    await assert.rejects(labInput({ room: 'split', engine: 'elevenlabs', source: CLIP.filename }), /Split a song needs a sound, not a video/);
    await assert.rejects(labInput({ room: 'align', engine: 'elevenlabs', source: CLIP.filename, lyrics: 'x' }), /Time lyrics needs a sound/);
    assert.equal((await labInput({ room: 'clean', engine: 'elevenlabs', source: CLIP.filename })).video, true);
  });

  it('an upload keeps its own name, without the staging stamp', async () => {
    setElevenDeps({ readRecording: async (name) => ({ bytes: Buffer.from('b'), filename: name }) });
    const input = await labInput({ room: 'clean', engine: 'elevenlabs', recording: '1766271234567-a1b2c3-memo.m4a' });
    assert.equal(input.label, 'memo.m4a');
    assert.equal(input.video, false);
  });

  it('refuses an upload Library could not keep, before anything is charged', async () => {
    setElevenDeps({ readRecording: async (name) => ({ bytes: Buffer.from('b'), filename: name }) });
    await assert.rejects(labInput({ room: 'transcribe', engine: 'elevenlabs', recording: '1-a1b2c3-memo.ogg' }), /MP3, WAV, M4A or MP4/);
  });
});

describe('Clean a voice', () => {
  it('sends the file to the isolator and files a new take beside the source', async () => {
    keepWords();
    const stored = capture();
    const calls = fakeEleven('clean-audio', { 'character-cost': '1500' });
    const out = await makeLab({ room: 'clean', engine: 'elevenlabs', source: 'snd_song.mp3' });
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/audio-isolation');
    assert.equal(calls[0].key, 'test-key');
    assert.equal((calls[0].form.get('audio') as File).name, 'snd_song.mp3');
    assert.equal(stored[0].bytes, 'clean-audio');
    assert.equal(stored[0].meta.prompt, 'Clean voice · Bossa nova');
    assert.equal(stored[0].meta.folderId, 'f1');
    assert.equal(stored[0].meta.sound?.charged, 1500);
    assert.equal(out.model, ISOLATE_MODEL);
    assert.equal(out.filename, 'snd_1.mp3');
  });
});

describe('Split a song', () => {
  it('names the parts from the zip, vocals first, and skips what is not sound', () => {
    const zip = zipSync({ 'stems/drums.mp3': strToU8('d'), 'stems/vocals.mp3': strToU8('v'), '__MACOSX/._vocals.mp3': strToU8('x'), 'readme.txt': strToU8('t') });
    assert.deepEqual(stemsFromZip(zip).map((p) => [p.name, p.bytes.toString()]), [['Vocals', 'v'], ['Drums', 'd']]);
    assert.equal(stemName('no_vocals.mp3'), 'Backing');
    assert.equal(stemName('instrumental.wav'), 'Backing');
    assert.equal(stemName('Song_bass.mp3'), 'Bass');
  });

  it('asks for the parts she picked, and puts every part in one run for the Tracks drawer', async () => {
    keepWords();
    const stored = capture();
    const zip = zipSync({ 'vocals.mp3': strToU8('v'), 'no_vocals.mp3': strToU8('b') });
    const calls = fakeEleven(new Uint8Array(zip), { 'character-cost': '900' });
    const out = await makeLab({ room: 'split', engine: 'elevenlabs', source: 'snd_song.mp3', stems: 2 });
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/music/stem-separation');
    assert.equal(calls[0].form.get('stem_variation_id'), 'two_stems_v1');
    assert.deepEqual(stored.map((s) => [s.meta.sound?.track, s.meta.sound?.part]), [['Vocals', 'audio'], ['Backing', 'track']]);
    assert.equal(stored[0].meta.sound?.run, stored[1].meta.sound?.run);
    assert.equal(stored[0].meta.sound?.charged, 900);
    assert.equal(stored[1].meta.sound?.charged, undefined);
    assert.equal(stored[1].meta.folderId, 'f1');
    assert.equal(out.filename, 'snd_1.mp3');
  });

  it('six parts asks for six', async () => {
    keepWords();
    capture();
    const calls = fakeEleven(new Uint8Array(zipSync({ 'vocals.mp3': strToU8('v') })));
    await makeLab({ room: 'split', engine: 'elevenlabs', source: 'snd_song.mp3', stems: 6 });
    assert.equal(calls[0].form.get('stem_variation_id'), 'six_stems_v1');
  });
});

describe('Speech to text', () => {
  it('reads Scribe words, drops spacing, and names speakers in order', () => {
    const out = wordsFromScribe({
      text: 'Hi there. Hey.',
      words: [
        { text: 'Hi', start: 0, end: 0.3, type: 'word', speaker_id: 'speaker_1' },
        { text: ' ', start: 0.3, end: 0.35, type: 'spacing', speaker_id: 'speaker_1' },
        { text: 'there.', start: 0.35, end: 0.8, type: 'word', speaker_id: 'speaker_1' },
        { text: 'Hey.', start: 1, end: 1.2, type: 'word', speaker_id: 'speaker_0' },
      ],
    });
    assert.equal(out.text, 'Hi there. Hey.');
    assert.deepEqual(out.words.map((w) => [w.text, w.speaker]), [['Hi', 'Speaker 1'], ['there.', 'Speaker 1'], ['Hey.', 'Speaker 2']]);
  });

  it('sends Scribe with speakers on and keeps the words on the Library file', async () => {
    const kept = keepWords();
    const calls = fakeEleven(JSON.stringify({ text: 'Hello', words: [{ text: 'Hello', start: 0, end: 0.5, type: 'word' }] }), { 'character-cost': '17' });
    const out = await makeLab({ room: 'transcribe', engine: 'elevenlabs', source: CLIP.filename });
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/speech-to-text');
    assert.equal(calls[0].form.get('model_id'), TRANSCRIBE_MODEL);
    assert.equal(calls[0].form.get('diarize'), 'true');
    assert.equal(kept[0].filename, CLIP.filename);
    assert.equal(kept[0].kind, 'speech');
    assert.equal(kept[0].words.text, 'Hello');
    assert.equal(kept[0].words.charged, 17);
    assert.equal(out.filename, CLIP.filename);
    assert.equal(out.mediaType, 'video');
  });

  it('an upload goes into Library first, so its words have a home', async () => {
    const kept = keepWords();
    const stored = capture();
    setElevenDeps({
      key: () => 'k', now: () => 0,
      readRecording: async (name) => ({ bytes: Buffer.from('memo'), filename: name }),
      fetch: (async () => new Response(JSON.stringify({ text: 'Hi', words: [] }))) as typeof fetch,
    });
    const out = await makeLab({ room: 'transcribe', engine: 'elevenlabs', recording: '1-a1b2c3-memo.m4a' });
    assert.equal(stored[0].ending, '.m4a');
    assert.equal(stored[0].meta.prompt, 'Your upload · memo.m4a');
    assert.equal(stored[0].meta.backend, 'upload');
    assert.equal(kept[0].filename, 'snd_1.m4a');
    assert.equal(out.filename, 'snd_1.m4a');
  });

  it('says so when it heard nothing, and keeps nothing', async () => {
    const kept = keepWords();
    fakeEleven(JSON.stringify({ text: '', words: [] }));
    await assert.rejects(makeLab({ room: 'transcribe', engine: 'elevenlabs', source: 'snd_song.mp3' }), /heard no words/);
    assert.equal(kept.length, 0);
  });
});

describe('Time lyrics', () => {
  it('sends her exact words and keeps the timing with the song', async () => {
    const kept = keepWords();
    const calls = fakeEleven(JSON.stringify({ words: [{ text: 'first', start: 1, end: 1.4, loss: 0.1 }, { text: 'line', start: 1.4, end: 2 }] }));
    await makeLab({ room: 'align', engine: 'elevenlabs', source: 'snd_song.mp3', lyrics: 'first line' });
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/forced-alignment');
    assert.equal(calls[0].form.get('text'), 'first line');
    assert.equal(kept[0].kind, 'lyrics');
    assert.equal(kept[0].words.model, ALIGN_MODEL);
    assert.deepEqual(kept[0].words.words, [{ text: 'first', start: 1, end: 1.4 }, { text: 'line', start: 1.4, end: 2 }]);
  });

  it('drops words without times', () => {
    assert.deepEqual(wordsFromAlignment({ words: [{ text: 'a', start: 'x', end: 1 }, { text: 'b', start: 0, end: 1 }] }), [{ text: 'b', start: 0, end: 1 }]);
  });

  it('shows ElevenLabs refusing in its own words', async () => {
    keepWords();
    setElevenDeps({ key: () => 'k', fetch: (async () => new Response(JSON.stringify({ detail: { message: 'Audio too long' } }), { status: 422 })) as typeof fetch });
    await assert.rejects(makeLab({ room: 'align', engine: 'elevenlabs', source: 'snd_song.mp3', lyrics: 'x' }), /lyric timing failed \(422\): Audio too long/);
  });
});
