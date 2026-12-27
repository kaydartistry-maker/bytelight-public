// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EFFECTS_MODEL,
  MUSIC_MODEL,
  cleanMusicPlan,
  makeElevenMusic,
  musicSeconds,
  planElevenMusic,
  chunkPlan,
  SAY_MODEL,
  chargedCredits,
  chatVoiceId,
  estimateEleven,
  listStudioVoices,
  makeChange,
  makeElevenEffect,
  makeSay,
  pickVoiceChangerModel,
  setElevenDeps,
  voiceChangerModel,
} from './studio-sound-elevenlabs.js';
import { setSoundDeps } from './studio-sound.js';
import type { GalleryMeta } from './image-gen.js';

// Every ElevenLabs call here is fake: no key leaves the machine, nothing is charged.

afterEach(() => { setElevenDeps(null); setSoundDeps(null); });

const ENV = { ELEVENLABS_VOICE_ID_TEACUP: 'teacup-id', ELEVENLABS_VOICE_ID_LANTERN: 'lantern-id', ELEVENLABS_VOICE_ID: 'default-id' };

function capture() {
  const stored: Array<{ ending: string; prefix: string; bytes: string; meta: GalleryMeta }> = [];
  setSoundDeps({ store: async (ending, prefix, bytes, meta) => { stored.push({ ending, prefix, bytes: bytes.toString(), meta }); return `snd_1${ending}`; } });
  return stored;
}

describe('voices', () => {
  it('the house companions come first, then anyone else with a chat voice ID', () => {
    setElevenDeps({ companions: () => ['teacup', 'lantern'], env: () => ({ ...ENV, ELEVENLABS_VOICE_ID_KETTLE: 'kettle-id' }) });
    assert.deepEqual(listStudioVoices(), [
      { id: 'teacup', name: 'Teacup', ready: true },
      { id: 'lantern', name: 'Lantern', ready: true },
      { id: 'kettle', name: 'Kettle', ready: true },
    ]);
  });

  it('a missing voice shows as not set up, and never borrows the default voice', () => {
    setElevenDeps({ companions: () => ['teacup', 'lantern'], env: () => ({ ELEVENLABS_VOICE_ID_TEACUP: 'teacup-id', ELEVENLABS_VOICE_ID: 'default-id' }) });
    assert.deepEqual(listStudioVoices().map((v) => [v.id, v.ready]), [['teacup', true], ['lantern', false]]);
    assert.equal(chatVoiceId('teacup'), 'teacup-id');
    assert.throws(() => chatVoiceId('lantern'), /Lantern's voice is not set up yet/);
  });
});

describe('voice changer model', () => {
  it('picks a model that can change a voice, the named voice changer first, newest first', () => {
    assert.equal(pickVoiceChangerModel([
      { model_id: 'eleven_v4', can_do_voice_conversion: false },
      { model_id: 'eleven_english_sts_v2', can_do_voice_conversion: true },
      { model_id: 'eleven_multilingual_sts_v2', can_do_voice_conversion: true },
      { model_id: 'eleven_voice_changer_v2', can_do_voice_conversion: true },
    ]), 'eleven_voice_changer_v2');
    assert.equal(pickVoiceChangerModel([
      { model_id: 'eleven_english_sts_v2', can_do_voice_conversion: true },
      { model_id: 'eleven_multilingual_sts_v2', can_do_voice_conversion: true },
    ]), 'eleven_multilingual_sts_v2');
    assert.equal(pickVoiceChangerModel([{ model_id: 'eleven_v4' }]), null);
  });

  it('reads the list from ElevenLabs once an hour', async () => {
    let reads = 0;
    let t = 0;
    setElevenDeps({
      key: () => 'k',
      now: () => t,
      fetch: (async (url: string) => {
        reads++;
        assert.equal(String(url), 'https://api.elevenlabs.io/v1/models');
        return Response.json([{ model_id: 'eleven_voice_changer_v2', can_do_voice_conversion: true }]);
      }) as typeof fetch,
    });
    assert.equal(await voiceChangerModel(), 'eleven_voice_changer_v2');
    t = 1000;
    await voiceChangerModel();
    assert.equal(reads, 1);
    t = 3_700_000;
    await voiceChangerModel();
    assert.equal(reads, 2);
  });
});

describe('estimates', () => {
  it('are worked out from the characters, the recording length, or the effect length', () => {
    assert.deepEqual(estimateEleven({ room: 'say', engine: 'elevenlabs', prompt: 'hello' }), { engine: 'elevenlabs', estimate: true, credits: 5, basis: '5 characters' });
    assert.equal(estimateEleven({ room: 'change', engine: 'elevenlabs' }, 30).credits, 500);
    assert.equal(estimateEleven({ room: 'effects', engine: 'elevenlabs', prompt: 'x', duration: 2 }).credits, 80);
    assert.equal(estimateEleven({ room: 'effects', engine: 'elevenlabs', prompt: 'x' }).basis, 'length picked by ElevenLabs');
  });
});

describe('makeSay', () => {
  it('speaks the line in the chat voice on Eleven v4 and files it', async () => {
    const stored = capture();
    let sent: { url: string; body: Record<string, unknown>; key: string } | null = null;
    setElevenDeps({
      key: () => 'secret-key',
      env: () => ENV,
      fetch: (async (url: string, init: RequestInit) => {
        sent = { url: String(url), body: JSON.parse(String(init.body)), key: (init.headers as Record<string, string>)['xi-api-key'] };
        return new Response('mp3-bytes', { status: 200 });
      }) as typeof fetch,
    });
    const result = await makeSay({ room: 'say', engine: 'elevenlabs', prompt: 'hey gorgeous', voice: 'lantern' });
    assert.deepEqual(sent, { url: 'https://api.elevenlabs.io/v1/text-to-speech/lantern-id', body: { text: 'hey gorgeous', model_id: SAY_MODEL }, key: 'secret-key' });
    assert.equal(SAY_MODEL, 'eleven_v4');
    assert.equal(result.filename, 'snd_1.mp3');
    assert.equal(result.backend, 'elevenlabs');
    assert.equal(stored[0].bytes, 'mp3-bytes');
    assert.deepEqual(stored[0].meta.sound, { room: 'say', engine: 'elevenlabs', prompt: 'hey gorgeous', voice: 'lantern', tool: 'eleven_v4', part: 'audio' });
  });

  it('refuses plainly: no key, no voice, too long, or ElevenLabs says no', async () => {
    setElevenDeps({ key: () => undefined, env: () => ENV });
    await assert.rejects(makeSay({ room: 'say', engine: 'elevenlabs', prompt: 'x', voice: 'teacup' }), /ElevenLabs key is not set/);
    setElevenDeps({ key: () => 'k', env: () => ({}) });
    await assert.rejects(makeSay({ room: 'say', engine: 'elevenlabs', prompt: 'x', voice: 'teacup' }), /Teacup's voice is not set up yet/);
    setElevenDeps({ key: () => 'k', env: () => ENV });
    await assert.rejects(makeSay({ room: 'say', engine: 'elevenlabs', prompt: 'x'.repeat(5001), voice: 'teacup' }), /5001 characters/);
    setElevenDeps({ key: () => 'k', env: () => ENV, fetch: (async () => Response.json({ detail: { message: 'quota exceeded' } }, { status: 401 })) as typeof fetch });
    await assert.rejects(makeSay({ room: 'say', engine: 'elevenlabs', prompt: 'x', voice: 'teacup' }), /ElevenLabs speech failed \(401\): quota exceeded/);
  });
});

describe('makeChange', () => {
  it('sends her recording with the listed voice changer model', async () => {
    const stored = capture();
    const urls: string[] = [];
    let model: unknown = null;
    setElevenDeps({
      key: () => 'k',
      env: () => ENV,
      readRecording: async (name) => ({ bytes: Buffer.from('rec'), filename: name }),
      fetch: (async (url: string, init?: RequestInit) => {
        urls.push(String(url));
        if (String(url).endsWith('/models')) return Response.json([{ model_id: 'eleven_voice_changer_v2', can_do_voice_conversion: true }]);
        model = (init!.body as FormData).get('model_id');
        return new Response('changed', { status: 200 });
      }) as typeof fetch,
    });
    const result = await makeChange({ room: 'change', engine: 'elevenlabs', recording: 'r1-memo.m4a', voice: 'teacup' });
    assert.deepEqual(urls, ['https://api.elevenlabs.io/v1/models', 'https://api.elevenlabs.io/v1/speech-to-speech/teacup-id']);
    assert.equal(model, 'eleven_voice_changer_v2');
    assert.equal(result.mediaType, 'audio');
    assert.equal(stored[0].meta.sound?.recording, 'r1-memo.m4a');
  });
});

describe('makeElevenEffect', () => {
  it('sends the words and the length when she set one', async () => {
    capture();
    let body: Record<string, unknown> | null = null;
    setElevenDeps({
      key: () => 'k',
      fetch: (async (url: string, init: RequestInit) => {
        assert.equal(String(url), 'https://api.elevenlabs.io/v1/sound-generation');
        body = JSON.parse(String(init.body));
        return new Response('fx', { status: 200 });
      }) as typeof fetch,
    });
    await makeElevenEffect({ room: 'effects', engine: 'elevenlabs', prompt: 'door slam', duration: 3 });
    assert.deepEqual(body, { text: 'door slam', model_id: 'eleven_text_to_sound_v3', duration_seconds: 3 });
    assert.equal(EFFECTS_MODEL, 'eleven_text_to_sound_v3');
  });
});

describe('what a run really cost', () => {
  it('reads ElevenLabs\' character-cost header, and nothing when it is missing or odd', () => {
    assert.equal(chargedCredits(new Response('x', { headers: { 'character-cost': '312' } })), 312);
    assert.equal(chargedCredits(new Response('x', { headers: { 'character-cost': '0' } })), 0);
    assert.equal(chargedCredits(new Response('x')), undefined);
    assert.equal(chargedCredits(new Response('x', { headers: { 'character-cost': 'lots' } })), undefined);
    assert.equal(chargedCredits(new Response('x', { headers: { 'character-cost': '-4' } })), undefined);
  });

  it('keeps the real charge with the take, and leaves it out when ElevenLabs gives none', async () => {
    const stored = capture();
    let headers: Record<string, string> = { 'character-cost': '240' };
    setElevenDeps({ key: () => 'k', fetch: (async () => new Response('fx', { status: 200, headers })) as typeof fetch });
    await makeElevenEffect({ room: 'effects', engine: 'elevenlabs', prompt: 'door slam', duration: 6 });
    assert.equal(stored[0].meta.sound?.charged, 240);
    headers = {};
    await makeElevenEffect({ room: 'effects', engine: 'elevenlabs', prompt: 'door slam', duration: 6 });
    assert.equal('charged' in (stored[1].meta.sound ?? {}), false);
  });
});

describe('ElevenLabs settings that came out of hiding', () => {
  it('effects send loop and prompt strength only when set', async () => {
    capture();
    const bodies: Array<Record<string, unknown>> = [];
    setElevenDeps({ key: () => 'k', fetch: (async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return new Response('fx'); }) as typeof fetch });
    await makeElevenEffect({ room: 'effects', engine: 'elevenlabs', prompt: 'rain', loop: true, influence: 0.7 });
    await makeElevenEffect({ room: 'effects', engine: 'elevenlabs', prompt: 'rain' });
    assert.deepEqual([bodies[0].loop, bodies[0].prompt_influence], [true, 0.7]);
    assert.equal('loop' in bodies[1] || 'prompt_influence' in bodies[1], false);
  });

  it('Change it sends singing mode, pitch and noise removal only when set', async () => {
    capture();
    const forms: FormData[] = [];
    setElevenDeps({
      key: () => 'k',
      env: () => ENV,
      readRecording: async (name) => ({ bytes: Buffer.from('rec'), filename: name }),
      fetch: (async (url: string, init?: RequestInit) => {
        if (String(url).endsWith('/models')) return Response.json([{ model_id: 'eleven_voice_changer_v2', can_do_voice_conversion: true }]);
        forms.push(init!.body as FormData);
        return new Response('changed');
      }) as typeof fetch,
    });
    await makeChange({ room: 'change', engine: 'elevenlabs', recording: 'r1.m4a', voice: 'teacup', changeMode: 'singing', pitch: -3, denoise: true });
    await makeChange({ room: 'change', engine: 'elevenlabs', recording: 'r1.m4a', voice: 'teacup' });
    assert.deepEqual([forms[0].get('voice_changer_mode'), forms[0].get('pitch_shift_semitones'), forms[0].get('remove_background_noise')], ['singing', '-3', 'true']);
    assert.deepEqual([forms[1].get('voice_changer_mode'), forms[1].get('pitch_shift_semitones'), forms[1].get('remove_background_noise')], [null, null, null]);
  });

  it('holds the length to 30 seconds even when the request asks for more', async () => {
    capture();
    let body: Record<string, unknown> | null = null;
    setElevenDeps({
      key: () => 'k',
      fetch: (async (_url: string, init: RequestInit) => {
        body = JSON.parse(String(init.body));
        return new Response('fx', { status: 200 });
      }) as typeof fetch,
    });
    await makeElevenEffect({ room: 'effects', engine: 'elevenlabs', prompt: 'rain', duration: 90 });
    assert.deepEqual(body, { text: 'rain', model_id: 'eleven_text_to_sound_v3', duration_seconds: 30 });
  });
});

const PLAN = {
  positive_global_styles: ['bossa nova', 'soft guitar'],
  negative_global_styles: ['distortion'],
  sections: [
    { section_name: 'Intro', positive_local_styles: ['gentle'], negative_local_styles: [], duration_ms: 10000, lines: [] },
    { section_name: 'Verse', positive_local_styles: ['breathy vocal'], negative_local_styles: [], duration_ms: 20000, lines: ['sun on the water', 'slow afternoon'] },
  ],
};

describe('ElevenLabs Music', () => {
  it('keeps a plan in bounds and refuses one with no sections or too long', () => {
    const plan = cleanMusicPlan({ ...PLAN, sections: [{ ...PLAN.sections[0], duration_ms: 500, section_name: '' }, { junk: true }] })!;
    assert.deepEqual([plan.sections.length, plan.sections[0].duration_ms, plan.sections[0].section_name], [1, 3000, 'Section']);
    assert.equal(cleanMusicPlan({ sections: [] }), null);
    assert.equal(cleanMusicPlan({ sections: Array.from({ length: 6 }, () => ({ ...PLAN.sections[0], duration_ms: 120000 })) }), null);
    assert.equal(musicSeconds({ plan: PLAN }), 30);
    assert.equal(musicSeconds({ duration: 900 }), 600);
  });

  it('the preview asks for a plan on v2.5 and costs nothing; Instrumental drops sung lines', async () => {
    let call: { url: string; body: Record<string, unknown> } | null = null;
    setElevenDeps({ key: () => 'k', fetch: (async (url: string, init: RequestInit) => { call = { url: String(url), body: JSON.parse(String(init.body)) }; return Response.json(PLAN); }) as typeof fetch });
    const plan = await planElevenMusic({ room: 'music', prompt: 'bossa nova', duration: 30 });
    assert.equal(call!.url, 'https://api.elevenlabs.io/v1/music/plan');
    assert.deepEqual([call!.body.model_id, call!.body.music_length_ms], [MUSIC_MODEL, 30000]);
    assert.match(String(call!.body.prompt), /Instrumental, no vocals/);
    assert.deepEqual(plan.sections.map((sec) => sec.lines), [[], []]);
    assert.equal(MUSIC_MODEL, 'music_v2_5');
  });

  it('makes a song from her plan, or from her words with the length', async () => {
    const stored = capture();
    const bodies: Array<Record<string, unknown>> = [];
    setElevenDeps({ key: () => 'k', fetch: (async (url: string, init: RequestInit) => {
      assert.equal(String(url), 'https://api.elevenlabs.io/v1/music');
      bodies.push(JSON.parse(String(init.body)));
      return new Response('song', { headers: { 'character-cost': '950' } });
    }) as typeof fetch });
    await makeElevenMusic({ room: 'song', engine: 'elevenlabs', prompt: 'bossa nova', plan: PLAN });
    await makeElevenMusic({ room: 'music', engine: 'elevenlabs', prompt: 'lofi', duration: 45 });
    assert.deepEqual(Object.keys(bodies[0]).sort(), ['composition_plan', 'model_id']);
    const sent = bodies[0].composition_plan as { chunks: Array<{ text: string; positive_styles: string[]; duration_ms: number }> };
    assert.deepEqual(sent.chunks.map((c) => c.text), ['[Intro]', '[Verse]\nsun on the water\nslow afternoon']);
    assert.deepEqual(sent.chunks[1].positive_styles, ['bossa nova', 'soft guitar', 'breathy vocal']);
    assert.equal('sections' in sent, false);
    assert.deepEqual(bodies[1], { prompt: 'lofi', music_length_ms: 45000, model_id: 'music_v2_5', force_instrumental: true });
    assert.deepEqual([stored[0].meta.sound?.tool, stored[0].meta.sound?.charged, stored[0].meta.backend], ['music_v2_5', 950, 'elevenlabs']);
  });

  it('reads v2.5 chunks into sections and writes them back the same', () => {
    const chunks = [
      { text: '[Intro]', duration_ms: 12000, positive_styles: ['funk', 'sleigh bells', 'soft pad'], negative_styles: ['harsh'] },
      { text: '[Verse 1]\nLittle light on your wrist\nLittle knock on glass', duration_ms: 22000, positive_styles: ['funk', 'sleigh bells', 'male lead'], negative_styles: ['harsh'] },
      { text: 'no header line', duration_ms: 8000, positive_styles: ['funk', 'sleigh bells'], negative_styles: ['harsh'] },
    ];
    const plan = cleanMusicPlan({ chunks })!;
    assert.deepEqual([plan.positive_global_styles, plan.negative_global_styles], [['funk', 'sleigh bells'], ['harsh']]);
    assert.deepEqual(plan.sections.map((sec) => [sec.section_name, sec.lines, sec.positive_local_styles]), [
      ['Intro', [], ['soft pad']],
      ['Verse 1', ['Little light on your wrist', 'Little knock on glass'], ['male lead']],
      ['Section', ['no header line'], []],
    ]);
    const back = chunkPlan(plan).chunks;
    assert.deepEqual(back.slice(0, 2).map((c) => [c.text, c.duration_ms, c.positive_styles]), chunks.slice(0, 2).map((c) => [c.text, c.duration_ms, c.positive_styles]));
    assert.equal(cleanMusicPlan({ chunks: [] }), null);
    const blank = { ...plan, sections: [{ ...plan.sections[0], section_name: '  ', lines: ['just words'] }] };
    assert.equal(chunkPlan(blank).chunks[0].text, 'just words');
  });

  it('estimates from the plan or the length, labelled as an estimate', () => {
    assert.deepEqual(estimateEleven({ room: 'song', engine: 'elevenlabs', plan: PLAN }), { engine: 'elevenlabs', estimate: true, credits: 950, basis: '30 seconds of music' });
    assert.equal(estimateEleven({ room: 'music', engine: 'elevenlabs', duration: 120 }).credits, 3800);
  });
});
