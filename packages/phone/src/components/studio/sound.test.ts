// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { activeTool, buildSoundSetup, EXTRA_DEFAULTS, roomForWorkspace, SOUND_WORKSPACES, WORKSPACE_TOOLS, workspaceFor, gallerySides, loadStudioSide, priceKind, priceLine, saveStudioSide, settingsChips, soundTabFor, takeCaption, tracksFor, stylesToText, textToStyles, linesToText, textToLines, sectionLength, type SoundForm, type SoundSetup } from './sound';

const form = (patch: Partial<SoundForm> = {}): SoundForm => ({
  prompt: '', lyrics: '', sfxPrompt: '', duration: null, variants: 1, engine: 'openart',
  videoKind: 'sound', sourceVideo: '', voiceMode: 'say', voice: '',
  recording: '', recordingName: '', recordingSeconds: null, ...EXTRA_DEFAULTS, plan: null, ...patch,
});

describe('buildSoundSetup', () => {
  it('waits for words before Song, Music and Effects can price or run', () => {
    assert.equal(buildSoundSetup('song', form()), null);
    assert.equal(buildSoundSetup('music', form({ prompt: '   ' })), null);
    assert.equal(buildSoundSetup('effects', form()), null);
  });

  it('Song sends lyrics only when she wrote some, and the length only when she moved it', () => {
    assert.deepEqual(buildSoundSetup('song', form({ prompt: ' ballad ' })), { room: 'song', engine: 'openart', prompt: 'ballad', variants: 1 });
    assert.deepEqual(buildSoundSetup('song', form({ prompt: 'ballad', lyrics: '[Verse]\nhi', duration: 90, variants: 2 })),
      { room: 'song', engine: 'openart', prompt: 'ballad', variants: 2, duration: 90, lyrics: '[Verse]\nhi' });
    assert.equal(buildSoundSetup('music', form({ prompt: 'x', lyrics: 'no' }))?.lyrics, undefined);
  });

  it('Effects follows its engine switch; ElevenLabs has no takes', () => {
    assert.deepEqual(buildSoundSetup('effects', form({ prompt: 'rain', engine: 'elevenlabs', variants: 3 })), { room: 'effects', engine: 'elevenlabs', prompt: 'rain' });
    assert.equal(buildSoundSetup('effects', form({ prompt: 'rain', variants: 3 }))?.variants, 3);
  });

  it('Video needs a picked video; words are optional, effects words only for Sound', () => {
    assert.equal(buildSoundSetup('video', form()), null);
    assert.deepEqual(buildSoundSetup('video', form({ sourceVideo: 'vid.mp4', videoKind: 'music', sfxPrompt: 'waves' })),
      { room: 'video', engine: 'openart', videoKind: 'music', sourceVideo: 'vid.mp4', variants: 1 });
    assert.equal(buildSoundSetup('video', form({ sourceVideo: 'v.mp4', sfxPrompt: 'waves' }))?.sfxPrompt, 'waves');
  });

  it('Voices needs a voice, then a line (Say it) or a recording (Change it)', () => {
    assert.equal(buildSoundSetup('voices', form({ prompt: 'hi' })), null);
    assert.deepEqual(buildSoundSetup('voices', form({ prompt: 'hi', voice: 'saint' })), { room: 'say', engine: 'elevenlabs', prompt: 'hi', voice: 'saint' });
    assert.equal(buildSoundSetup('voices', form({ voice: 'tyson', voiceMode: 'change' })), null);
    assert.deepEqual(buildSoundSetup('voices', form({ voice: 'tyson', voiceMode: 'change', recording: 'r1.m4a' })), { room: 'change', engine: 'elevenlabs', recording: 'r1.m4a', voice: 'tyson' });
  });
});

describe('priceLine', () => {
  it('reads OpenArt\'s price like Create does', () => {
    assert.equal(priceLine({ engine: 'openart', credits: 80, balance: 7718, affordable: true }), "Costs 80 ✦, OpenArt's exact quote · you'll have 7,638 left");
    assert.equal(priceLine({ engine: 'openart', credits: 80, balance: 50, affordable: false }), 'Costs 80 ✦ · not enough credits (you have 50)');
    assert.equal(priceLine({ engine: 'openart', credits: null, balance: 1, affordable: null, issues: ['video too long'] }), 'OpenArt says: video too long');
  });

  it('labels the ElevenLabs number as an estimate and says what it is from', () => {
    assert.equal(priceLine({ engine: 'elevenlabs', estimate: true, credits: 120, basis: '120 characters', balance: 9000 }),
      'About 120 credits (estimate, from 120 characters) · 9,000 left on ElevenLabs');
  });
});

describe('gallerySides', () => {
  it('sound on Sound, a scored video on both, everything else on Visual', () => {
    assert.deepEqual(gallerySides({ mediaType: 'audio', sound: { room: 'song', engine: 'openart' } }), ['sound']);
    assert.deepEqual(gallerySides({ mediaType: 'video', sound: { room: 'video', engine: 'openart', part: 'video' } }), ['visual', 'sound']);
    assert.deepEqual(gallerySides({ mediaType: 'video' }), ['visual']);
    assert.deepEqual(gallerySides({ mediaType: 'image', sound: null }), ['visual']);
  });
});

describe('side memory and reopening rooms', () => {
  it('reopens on the side she used last, Visual when unsure', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    assert.equal(loadStudioSide(storage), 'visual');
    saveStudioSide('sound', storage);
    assert.equal(loadStudioSide(storage), 'sound');
    assert.equal(loadStudioSide(null), 'visual');
  });

  it('Say it and Change it reopen in Voices', () => {
    assert.equal(soundTabFor({ room: 'say', engine: 'elevenlabs' }), 'voices');
    assert.equal(soundTabFor({ room: 'change', engine: 'elevenlabs' }), 'voices');
    assert.equal(soundTabFor({ room: 'video', engine: 'openart' }), 'video');
  });
});

describe('composer card helpers', () => {
  it('the cost pill is short: OpenArt credits, or a marked estimate', async () => {
    const { pricePill } = await import('./sound');
    assert.equal(pricePill({ engine: 'openart', credits: 1800, balance: 9000, affordable: true }), '1,800 ✦');
    assert.equal(pricePill({ engine: 'elevenlabs', estimate: true, credits: 120, basis: 'x', balance: null }), '~120 credits');
    assert.equal(pricePill({ engine: 'openart', credits: null, balance: 1, affordable: null, issues: ['too long'] }), 'Check settings');
  });

  it('every text room has starter ideas, and each one fills a room that can price', async () => {
    const { STARTERS } = await import('./sound');
    for (const room of ['song', 'music', 'effects'] as const) {
      assert.ok(STARTERS[room].length >= 3);
      for (const idea of STARTERS[room]) assert.ok(buildSoundSetup(room, form({ prompt: idea })));
    }
    assert.ok(STARTERS.video.length >= 3);
  });
});

describe('soundJobsInQueue', () => {
  it('lists only Sound runs still waiting or running, the running one first, then in the order they run', async () => {
    const { soundJobsInQueue } = await import('./sound');
    const jobs = [
      { id: 'c', status: 'pending', prompt: 'third', sound: { room: 'song' } },
      { id: 'pic', status: 'pending', prompt: 'a picture' },
      { id: 'b', status: 'pending', prompt: 'second', sound: { room: 'music' } },
      { id: 'a', status: 'running', prompt: 'first', sound: { room: 'effects' } },
      { id: 'done', status: 'completed', prompt: 'old', sound: { room: 'song' } },
    ];
    assert.deepEqual(soundJobsInQueue(jobs).map((j) => j.id), ['a', 'b', 'c']);
    assert.deepEqual(soundJobsInQueue([]), []);
  });
});

describe('idea tiles', () => {
  it('every idea fits on its tile in two lines, so none gets cut off', async () => {
    const { STARTERS } = await import('./sound');
    for (const ideas of Object.values(STARTERS)) {
      for (const idea of ideas) assert.ok(idea.length <= 40, `"${idea}" is ${idea.length} characters`);
    }
  });
});

describe('settings chips under the prompt', () => {
  it('names every setting in full, one chip each', () => {
    assert.deepEqual(settingsChips('effects', form({ engine: 'elevenlabs' }), 'Auto length', false), ['Auto length']);
    assert.deepEqual(settingsChips('video', form({ videoKind: 'sound', variants: 2 }), null, true), ['2 takes']);
    assert.deepEqual(settingsChips('song', form({ variants: 1 }), '1:00', true), ['1:00', '1 take']);
    assert.deepEqual(settingsChips('voices', form(), null, false), []);
  });
});

describe('the line under a take', () => {
  it('adds the real charge only when the provider gave one', () => {
    assert.equal(takeCaption({ room: 'effects', engine: 'elevenlabs', charged: 240 }, 'elevenlabs', 'Sound effect'), 'Sound effect · ElevenLabs · 240 credits charged');
    assert.equal(takeCaption({ room: 'song', engine: 'openart' }, 'openart', 'Song'), 'Song · OpenArt');
    assert.equal(takeCaption(undefined, undefined, 'Sound'), 'Sound · OpenArt');
  });
});

describe('quotes and estimates look different', () => {
  it('OpenArt prices are quotes, ElevenLabs prices are estimates, and no figure is neither', () => {
    assert.equal(priceKind({ engine: 'openart', credits: 80, balance: 7718, affordable: true }), 'quote');
    assert.equal(priceKind({ engine: 'elevenlabs', estimate: true, credits: 240, balance: null, basis: '6 second effect' }), 'estimate');
    assert.equal(priceKind({ engine: 'openart', credits: null, balance: null, affordable: null }), null);
    assert.equal(priceKind({ engine: 'openart', credits: 80, balance: null, affordable: null, issues: ['too long'] }), null);
    assert.equal(priceKind(null), null);
  });
});

describe('the landing page and its workspaces', () => {
  it('lists five cards, Library last, and no Audio Lab yet', () => {
    assert.deepEqual(SOUND_WORKSPACES.map((w) => w.name), ['Music', 'Voices', 'Effects', 'Video Audio', 'Library']);
  });
  it('every old room has a home', () => {
    assert.equal(workspaceFor('song'), 'music');
    assert.equal(workspaceFor('music'), 'music');
    assert.equal(workspaceFor('effects'), 'effects');
    assert.equal(workspaceFor('video'), 'video');
    assert.equal(workspaceFor('voices'), 'voices');
    assert.equal(workspaceFor('gallery'), 'library');
  });
  it('a workspace opens on its first tool, or the one she was in', () => {
    assert.equal(roomForWorkspace('music', 'effects'), 'song');
    assert.equal(roomForWorkspace('music', 'music'), 'music');
    assert.equal(roomForWorkspace('library', 'song'), 'gallery');
    assert.equal(roomForWorkspace('voices', 'song'), 'voices');
  });
  it('names the tool that is on', () => {
    assert.equal(activeTool('voices', { voiceMode: 'change', videoKind: 'sound' }), 'change');
    assert.equal(activeTool('video', { voiceMode: 'say', videoKind: 'sfx' }), 'video-sfx');
    assert.equal(activeTool('song', { voiceMode: 'say', videoKind: 'sound' }), 'song');
    assert.deepEqual(WORKSPACE_TOOLS.music.map((t) => t.label), ['Song', 'Instrumental']);
  });
});

describe('the settings that came out of hiding', () => {
  it('send only what changed from the default', () => {
    assert.equal(buildSoundSetup('music', form({ prompt: 'lofi' }))?.format, undefined);
    assert.equal(buildSoundSetup('music', form({ prompt: 'lofi', format: 'wav' }))?.format, 'wav');
    assert.equal(buildSoundSetup('song', form({ prompt: 'pop', format: 'wav' }))?.format, undefined);
    const fx = buildSoundSetup('effects', form({ prompt: 'rain', engine: 'elevenlabs', loop: true, influence: 0.7, format: 'wav' }));
    assert.equal(fx?.loop, true);
    assert.equal(fx?.influence, 0.7);
    assert.equal(fx?.format, undefined);
    const ch = buildSoundSetup('voices', form({ voiceMode: 'change', voice: 'saint', recording: 'r1', changeMode: 'singing', pitch: 40, denoise: true }));
    assert.deepEqual([ch?.changeMode, ch?.pitch, ch?.denoise], ['singing', 24, true]);
    const vid = buildSoundSetup('video', form({ sourceVideo: 'v.mp4', videoKind: 'music', keepSpeech: false, format: 'm4a' }));
    assert.deepEqual([vid?.keepSpeech, vid?.format], [false, 'm4a']);
    assert.equal(buildSoundSetup('video', form({ sourceVideo: 'v.mp4', videoKind: 'sfx', keepSpeech: false }))?.keepSpeech, undefined);
  });
  it('show on chips only when changed', () => {
    assert.deepEqual(settingsChips('effects', form({ engine: 'elevenlabs', loop: true, influence: 0.6 }), '5 s', false), ['5 s', 'Loop', 'Follows words 0.6']);
    assert.deepEqual(settingsChips('voices', form({ voiceMode: 'change', changeMode: 'singing', pitch: -3, denoise: true }), null, false), ['Singing', 'Pitch -3', 'Noise removed']);
    assert.deepEqual(settingsChips('video', form({ videoKind: 'music', keepSpeech: false, format: 'wav' }), null, true), ['1 take', 'WAV', 'No speech']);
  });
});

describe('a take\'s Tracks drawer', () => {
  it('finds the separate tracks of the same run, and nothing for other takes', () => {
    const take = { id: 'vid_1.mp4', sound: { room: 'video' as const, engine: 'openart' as const, part: 'video' as const, run: 'run_a' } };
    const items = [
      take,
      { id: 'snd_2.mp3', sound: { room: 'video' as const, engine: 'openart' as const, part: 'audio' as const, run: 'run_a' } },
      { id: 'snd_3.mp3', sound: { room: 'video' as const, engine: 'openart' as const, part: 'track' as const, track: 'Music', run: 'run_a' } },
      { id: 'snd_4.mp3', sound: { room: 'video' as const, engine: 'openart' as const, part: 'track' as const, track: 'Music', run: 'run_b' } },
    ];
    assert.deepEqual(tracksFor(take, items).map((i) => i.id), ['snd_3.mp3']);
    assert.deepEqual(tracksFor<{ id: string; sound?: SoundSetup }>({ id: 'x', sound: { room: 'song', engine: 'openart' } }, items), []);
    assert.deepEqual(tracksFor(null, items), []);
  });
});

describe('ElevenLabs Music on the phone', () => {
  const plan = {
    positive_global_styles: ['lo-fi'], negative_global_styles: [],
    sections: [{ section_name: 'Intro', positive_local_styles: ['soft'], negative_local_styles: [], duration_ms: 12000, lines: [] }],
  };

  it('sends the words and the length when there is no plan', () => {
    assert.deepEqual(buildSoundSetup('music', form({ engine: 'elevenlabs', prompt: ' rainy piano ', duration: 90 })),
      { room: 'music', engine: 'elevenlabs', prompt: 'rainy piano', duration: 90 });
  });

  it('sends the plan instead of a length once she previewed sections', () => {
    assert.deepEqual(buildSoundSetup('song', form({ engine: 'elevenlabs', prompt: 'a pop song', duration: 90, plan })),
      { room: 'song', engine: 'elevenlabs', prompt: 'a pop song', plan });
  });

  it('leaves takes, lyrics and format off', () => {
    const setup = buildSoundSetup('song', form({ engine: 'elevenlabs', prompt: 'x', lyrics: 'la la', variants: 3, format: 'wav' }));
    assert.equal(setup?.variants, undefined);
    assert.equal(setup?.lyrics, undefined);
    assert.equal(setup?.format, undefined);
  });

  it('needs words or a plan', () => {
    assert.equal(buildSoundSetup('music', form({ engine: 'elevenlabs' })), null);
  });

  it('shows no format chip for ElevenLabs music', () => {
    assert.deepEqual(settingsChips('music', form({ engine: 'elevenlabs', format: 'wav' }), null, false), []);
  });

  it('turns style words and sung lines into lists and back', () => {
    assert.deepEqual(textToStyles(' dreamy, , warm bass ,'), ['dreamy', 'warm bass']);
    assert.equal(stylesToText(['dreamy', 'warm bass']), 'dreamy, warm bass');
    assert.deepEqual(textToLines('first line\n\n  second  \n'), ['first line', 'second']);
    assert.equal(linesToText(['a', 'b']), 'a\nb');
  });

  it('writes a section length as m:ss', () => {
    assert.equal(sectionLength(12000), '0:12');
    assert.equal(sectionLength(95400), '1:35');
  });
});
