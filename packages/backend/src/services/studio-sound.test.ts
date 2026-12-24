// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  endingFor,
  makeOpenArtTextSound,
  openartTextCall,
  parseSoundSetup,
  priceOpenArtSound,
  resourceKind,
  runOpenArtAudioTool,
  setSoundDeps,
  soundLabel,
} from './studio-sound.js';
import type { GalleryMeta, SoundSetup } from './image-gen.js';

// Every OpenArt call and every download here is fake: nothing is charged and
// nothing leaves the machine.

afterEach(() => setSoundDeps(null));

function fakeFetch(bodies: Record<string, { bytes: string; type: string }>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    const hit = bodies[url];
    if (!hit) return new Response('missing', { status: 404 });
    return new Response(hit.bytes, { status: 200, headers: { 'content-type': hit.type } });
  }) as typeof fetch;
}

describe('parseSoundSetup', () => {
  it('keeps what each room needs and drops what it does not', () => {
    const song = parseSoundSetup({ room: 'song', prompt: '  synth pop  ', lyrics: '[Verse]\nhey', duration: '90', variants: 7, voice: 'teacup' });
    assert.deepEqual(song, { room: 'song', engine: 'openart', prompt: 'synth pop', lyrics: '[Verse]\nhey', duration: 90, variants: 3 });
    const music = parseSoundSetup({ room: 'music', prompt: 'lofi', lyrics: 'not for music' });
    assert.equal((music as SoundSetup).lyrics, undefined);
  });

  it('refuses a room that does not exist', () => {
    assert.deepEqual(parseSoundSetup({ room: 'karaoke' }), { error: 'That Sound room does not exist.' });
    assert.ok('error' in parseSoundSetup(null));
  });

  it('reads the Effects engine switch', () => {
    assert.equal((parseSoundSetup({ room: 'effects', engine: 'elevenlabs', prompt: 'x' }) as SoundSetup).engine, 'elevenlabs');
    assert.equal((parseSoundSetup({ room: 'effects', prompt: 'x' }) as SoundSetup).engine, 'openart');
  });
});

describe('openartTextCall', () => {
  it('Song: sends lyrics only when given, length to the form, one take by default', () => {
    assert.deepEqual(openartTextCall({ room: 'song', engine: 'openart', prompt: 'ballad' }),
      { tool: 'text-to-song', params: { prompt: 'ballad', duration: 60, variants: 1 } });
    assert.deepEqual(openartTextCall({ room: 'song', engine: 'openart', prompt: 'ballad', lyrics: 'la la', duration: 5, variants: 2 }),
      { tool: 'text-to-song', params: { prompt: 'ballad', duration: 10, variants: 2, lyrics: 'la la' } });
  });

  it('Music and Effects keep to their own limits', () => {
    assert.equal(openartTextCall({ room: 'music', engine: 'openart', prompt: 'x', duration: 999 }).params.duration, 360);
    assert.equal(openartTextCall({ room: 'effects', engine: 'openart', prompt: 'x' }).params.duration, 8);
    assert.equal(openartTextCall({ room: 'effects', engine: 'openart', prompt: 'x', duration: 0.1 }).params.duration, 0.5);
  });

  it('needs words to work from, and Effects on ElevenLabs never goes to OpenArt', () => {
    assert.throws(() => openartTextCall({ room: 'song', engine: 'openart' }), /Describe the song first/);
    assert.throws(() => openartTextCall({ room: 'effects', engine: 'elevenlabs', prompt: 'x' }), /does not run on OpenArt/);
  });
});

describe('priceOpenArtSound', () => {
  it('reads the free check for these exact settings', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    setSoundDeps({
      call: async (name, args) => {
        calls.push([name, args]);
        return JSON.stringify({ balance: 7718, upgradeUrl: 'https://openart.ai/pricing', check: { ok: true, totalCredits: 80, affordable: true, config: { duration: 60 } } });
      },
    });
    const price = await priceOpenArtSound('text-to-song', { prompt: 'x', duration: 60, variants: 1 });
    assert.deepEqual(calls, [['openart_tool_form_get', { tool: 'text-to-song', params: { prompt: 'x', duration: 60, variants: 1 } }]]);
    assert.equal(price.credits, 80);
    assert.equal(price.balance, 7718);
    assert.equal(price.affordable, true);
    assert.deepEqual(price.config, { duration: 60 });
  });

  it('passes on what OpenArt would refuse', async () => {
    setSoundDeps({ call: async () => JSON.stringify({ balance: 3, check: { ok: false, issues: ['duration too long'], affordable: false } }) });
    const price = await priceOpenArtSound('text-to-sfx', { prompt: 'x' });
    assert.equal(price.credits, null);
    assert.equal(price.affordable, false);
    assert.deepEqual(price.issues, ['duration too long']);
  });
});

describe('resourceKind and endingFor', () => {
  it('trusts what OpenArt says, else the file ending', () => {
    assert.equal(resourceKind({ url: 'https://x/a.bin', type: 'audio' }), 'audio');
    assert.equal(resourceKind({ url: 'https://x/a.mp4' }), 'video');
    assert.equal(resourceKind({ url: 'https://x/a.wav?sig=1' }), 'audio');
    assert.equal(resourceKind({ url: 'https://x/a' }), null);
  });

  it('saves with the right ending even when the address has none', () => {
    assert.equal(endingFor('https://x/a.wav', null, 'audio'), '.wav');
    assert.equal(endingFor('https://x/a', 'audio/mpeg', 'audio'), '.mp3');
    assert.equal(endingFor('https://x/a', 'audio/mp4; codecs=x', 'audio'), '.m4a');
    assert.equal(endingFor('https://x/a', null, 'video'), '.mp4');
  });
});

describe('makeOpenArtTextSound', () => {
  it('runs the tool once, waits, and files every take in the gallery with its setup', async () => {
    const calls: string[] = [];
    const stored: Array<{ ending: string; prefix: string; bytes: string; meta: GalleryMeta }> = [];
    let waits = 0;
    setSoundDeps({
      sleep: async () => {},
      call: async (name, args) => {
        calls.push(name);
        if (name === 'openart_run_audio_tool') {
          assert.deepEqual(args, { tool: 'text-to-song', params: { prompt: 'a love song', duration: 30, variants: 2 } });
          return 'Started.\n' + JSON.stringify({ historyId: 'h1', status: 'PENDING' });
        }
        if (name === 'openart_creation_wait') {
          waits++;
          if (waits === 1) return JSON.stringify({ status: 'RUNNING' });
          return JSON.stringify({ status: 'COMPLETED', resources: [{ url: 'https://cdn/take1.wav' }, { url: 'https://cdn/take2' , type: 'audio' }] });
        }
        throw new Error(`unexpected ${name}`);
      },
      fetch: fakeFetch({
        'https://cdn/take1.wav': { bytes: 'one', type: 'audio/wav' },
        'https://cdn/take2': { bytes: 'two', type: 'audio/mpeg' },
      }),
      store: async (ending, prefix, bytes, meta) => {
        stored.push({ ending, prefix, bytes: bytes.toString(), meta });
        return `snd_${stored.length}${ending}`;
      },
    });
    const result = await makeOpenArtTextSound({ room: 'song', engine: 'openart', prompt: 'a love song', duration: 30, variants: 2 });
    assert.deepEqual(calls, ['openart_run_audio_tool', 'openart_creation_wait', 'openart_creation_wait']);
    assert.equal(result.filename, 'snd_1.wav');
    assert.deepEqual(result.extraFiles, ['snd_2.mp3']);
    assert.equal(result.mediaType, 'audio');
    assert.equal(result.backend, 'openart');
    assert.deepEqual(stored.map((s) => [s.ending, s.prefix, s.bytes]), [['.wav', 'snd', 'one'], ['.mp3', 'snd', 'two']]);
    assert.deepEqual(stored[0].meta.sound, { room: 'song', engine: 'openart', prompt: 'a love song', duration: 30, variants: 2, tool: 'text-to-song', part: 'audio' });
    assert.equal(stored[0].meta.prompt, 'a love song');
  });

  it('says plainly when OpenArt refuses or fails the run', async () => {
    setSoundDeps({ call: async () => JSON.stringify({ status: 'FAILED', error: 'not enough credits' }) });
    await assert.rejects(makeOpenArtTextSound({ room: 'music', engine: 'openart', prompt: 'x' }), /did not start the text-to-music run: not enough credits/);
    setSoundDeps({
      sleep: async () => {},
      call: async (name) => name === 'openart_run_audio_tool'
        ? JSON.stringify({ historyId: 'h2' })
        : JSON.stringify({ status: 'FAILED', error: 'model busy' }),
    });
    await assert.rejects(makeOpenArtTextSound({ room: 'music', engine: 'openart', prompt: 'x' }), /text-to-music failed: model busy/);
  });
});

describe('soundLabel', () => {
  it('uses her words, else the first lyric line, else the room', () => {
    assert.equal(soundLabel({ room: 'song', engine: 'openart', prompt: 'jazz' }), 'jazz');
    assert.equal(soundLabel({ room: 'song', engine: 'openart', lyrics: 'first line\nsecond' }), 'first line');
    assert.equal(soundLabel({ room: 'effects', engine: 'openart' }), 'Sound effect');
  });
});

describe('the settings that came out of hiding', () => {
  it('parses only the settings that belong to the room', () => {
    const fx = parseSoundSetup({ room: 'effects', engine: 'elevenlabs', prompt: 'rain', loop: true, influence: 1.7, format: 'wav' }) as SoundSetup;
    assert.deepEqual([fx.loop, fx.influence, fx.format], [true, 1, undefined]);
    const ch = parseSoundSetup({ room: 'change', engine: 'elevenlabs', recording: 'r1', voice: 'teacup', changeMode: 'singing', pitch: -40, denoise: true, loop: true }) as SoundSetup;
    assert.deepEqual([ch.changeMode, ch.pitch, ch.denoise, ch.loop], ['singing', -24, true, undefined]);
    const vid = parseSoundSetup({ room: 'video', videoKind: 'sfx', sourceVideo: 'v.mp4', keepSpeech: false, format: 'm4a' }) as SoundSetup;
    assert.deepEqual([vid.keepSpeech, vid.format], [undefined, 'm4a']);
    assert.equal((parseSoundSetup({ room: 'music', prompt: 'x', format: 'flac' }) as SoundSetup).format, undefined);
  });

  it('sends the file type to OpenArt, but never for Song', () => {
    assert.equal(openartTextCall({ room: 'music', engine: 'openart', prompt: 'lofi', format: 'wav' }).params.outputFormat, 'wav');
    assert.equal(openartTextCall({ room: 'effects', engine: 'openart', prompt: 'rain', format: 'm4a' }).params.outputFormat, 'm4a');
    assert.equal(openartTextCall({ room: 'song', engine: 'openart', prompt: 'pop', format: 'wav' }).params.outputFormat, undefined);
    assert.equal(openartTextCall({ room: 'music', engine: 'openart', prompt: 'lofi' }).params.outputFormat, undefined);
  });
});

describe('ElevenLabs Music setups', () => {
  it('take a longer prompt and a plan, and no takes or lyrics', () => {
    const long = 'x'.repeat(3000);
    const song = parseSoundSetup({ room: 'song', engine: 'elevenlabs', prompt: long, variants: 3, lyrics: 'la',
      plan: { sections: [{ section_name: 'Verse', duration_ms: 20000, lines: ['hey'] }] } }) as SoundSetup;
    assert.equal(song.prompt?.length, 3000);
    assert.deepEqual([song.variants, song.lyrics, song.plan?.sections[0].lines], [undefined, undefined, ['hey']]);
    assert.equal((parseSoundSetup({ room: 'song', prompt: long }) as SoundSetup).prompt?.length, 1800);
  });
});

describe('runOpenArtAudioTool: the wait after OpenArt has started (and charged for) a run', () => {
  it('rides out a blip on the wait and never starts the run twice', async () => {
    const calls: string[] = [];
    let waits = 0;
    setSoundDeps({
      sleep: async () => {},
      call: async (name) => {
        calls.push(name);
        if (name === 'openart_run_audio_tool') return JSON.stringify({ historyId: 'h-blip', status: 'PENDING' });
        waits++;
        if (waits === 1) throw new Error('OpenArt MCP openart_creation_wait: HTTP 502.');
        return JSON.stringify({ status: 'COMPLETED', resources: [{ url: 'https://cdn/take.wav' }] });
      },
    });
    const resources = await runOpenArtAudioTool('text-to-sfx', { prompt: 'rain' });
    assert.equal(resources.length, 1);
    assert.equal(calls.filter((n) => n === 'openart_run_audio_tool').length, 1);
    assert.equal(calls.filter((n) => n === 'openart_creation_wait').length, 2);
  });

  it('after four failed waits in a row, the error names the run so it can be found instead of paid for again', async () => {
    const calls: string[] = [];
    setSoundDeps({
      sleep: async () => {},
      call: async (name) => {
        calls.push(name);
        if (name === 'openart_run_audio_tool') return JSON.stringify({ historyId: 'h-lost', status: 'PENDING' });
        throw new Error('fetch failed');
      },
    });
    await assert.rejects(runOpenArtAudioTool('text-to-sfx', { prompt: 'rain' }), /h-lost.*OpenArt library/);
    assert.equal(calls.filter((n) => n === 'openart_run_audio_tool').length, 1);
    assert.equal(calls.filter((n) => n === 'openart_creation_wait').length, 4);
  });
});
