// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { activeTool, buildSoundSetup, EXTRA_DEFAULTS, roomForWorkspace, SOUND_WORKSPACES, WORKSPACE_TOOLS, workspaceFor, gallerySides, loadStudioSide, priceKind, priceLine, saveStudioSide, settingsChips, soundTabFor, takeCaption, tracksFor, DUB_LANGUAGES, DUB_TOP, formatTime, parseTime, timingSegments, dialogueChars, toggleHidden, voiceGroups, latestSoundResult, lyricsToSrt, speakerLines, wordsCopyText, stylesToText, textToStyles, linesToText, textToLines, sectionLength, type SoundForm, type SoundSetup } from './sound';

const form = (patch: Partial<SoundForm> = {}): SoundForm => ({
  prompt: '', lyrics: '', sfxPrompt: '', duration: null, variants: 1, engine: 'openart',
  videoKind: 'sound', sourceVideo: '', voiceMode: 'say', voice: '',
  recording: '', recordingName: '', recordingSeconds: null, ...EXTRA_DEFAULTS, plan: null, labTool: 'clean', source: '', stems: 2, designMode: 'new', lines: [], languages: [], lipsync: true, timing: [], ...patch,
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
    assert.deepEqual(buildSoundSetup('voices', form({ prompt: 'hi', voice: 'teacup' })), { room: 'say', engine: 'elevenlabs', prompt: 'hi', voice: 'teacup' });
    assert.equal(buildSoundSetup('voices', form({ voice: 'lantern', voiceMode: 'change' })), null);
    assert.deepEqual(buildSoundSetup('voices', form({ voice: 'lantern', voiceMode: 'change', recording: 'r1.m4a' })), { room: 'change', engine: 'elevenlabs', recording: 'r1.m4a', voice: 'lantern' });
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
  it('lists six cards, Audio Lab above Library', () => {
    assert.deepEqual(SOUND_WORKSPACES.map((w) => w.name), ['Music', 'Voices', 'Effects', 'Video Audio', 'Audio Lab', 'Library']);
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
    const ch = buildSoundSetup('voices', form({ voiceMode: 'change', voice: 'teacup', recording: 'r1', changeMode: 'singing', pitch: 40, denoise: true }));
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

describe('Audio Lab on the phone', () => {
  it('opens on Clean a voice and has four tools', () => {
    assert.equal(workspaceFor('lab'), 'lab');
    assert.equal(roomForWorkspace('lab', 'song'), 'lab');
    assert.deepEqual(WORKSPACE_TOOLS.lab.map((t) => t.label), ['Clean a voice', 'Split a song', 'Speech to text', 'Time lyrics']);
    assert.equal(activeTool('lab', form()), 'clean');
    assert.equal(activeTool('lab', form({ labTool: 'align' })), 'align');
  });

  it('sends a Library file, or the upload when none is picked', () => {
    assert.deepEqual(buildSoundSetup('lab', form({ labTool: 'clean', source: 'vid_1.mp4' })), { room: 'clean', engine: 'elevenlabs', source: 'vid_1.mp4' });
    assert.deepEqual(buildSoundSetup('lab', form({ labTool: 'transcribe', recording: 'up.m4a' })), { room: 'transcribe', engine: 'elevenlabs', recording: 'up.m4a' });
    assert.equal(buildSoundSetup('lab', form({ labTool: 'clean' })), null);
  });

  it('Split a song sends its parts; Time lyrics needs the words', () => {
    assert.deepEqual(buildSoundSetup('lab', form({ labTool: 'split', source: 's.mp3', stems: 6 })), { room: 'split', engine: 'elevenlabs', source: 's.mp3', stems: 6 });
    assert.equal(buildSoundSetup('lab', form({ labTool: 'align', source: 's.mp3' })), null);
    assert.deepEqual(buildSoundSetup('lab', form({ labTool: 'align', source: 's.mp3', lyrics: ' la la \n' })), { room: 'align', engine: 'elevenlabs', source: 's.mp3', lyrics: 'la la' });
  });

  it('shows the parts as a chip, and reopens Lab from a Lab take', () => {
    assert.deepEqual(settingsChips('lab', form({ labTool: 'split', stems: 2 }), null, false), ['2 parts']);
    assert.deepEqual(settingsChips('lab', form({ labTool: 'clean' }), null, false), []);
    assert.equal(soundTabFor({ room: 'transcribe', engine: 'elevenlabs' }), 'lab');
  });

  it('a split song lists every part in its drawer, the one playing too', () => {
    const vocals = { id: 'v.mp3', sound: { room: 'split', engine: 'elevenlabs', run: 'r1', part: 'audio', track: 'Vocals' } as SoundSetup };
    const backing = { id: 'b.mp3', sound: { room: 'split', engine: 'elevenlabs', run: 'r1', part: 'track', track: 'Backing' } as SoundSetup };
    const mix = { id: 'm.mp3', sound: { room: 'video', engine: 'openart', run: 'r2', part: 'audio' } as SoundSetup };
    assert.deepEqual(tracksFor(vocals, [vocals, backing, mix]).map((i) => i.id), ['v.mp3', 'b.mp3']);
    assert.deepEqual(tracksFor(mix, [vocals, backing, mix]), []);
  });

  it('a Visual video with words shows on Sound too', () => {
    const words = { speech: { text: 'hi', words: [], model: 'scribe_v3', at: '' } };
    assert.deepEqual(gallerySides({ mediaType: 'video', words }), ['visual', 'sound']);
    assert.deepEqual(gallerySides({ mediaType: 'video' }), ['visual']);
  });

  it('brings up the newest finished Sound run', () => {
    assert.equal(latestSoundResult([
      { status: 'running', sound: {}, filename: undefined },
      { status: 'completed', sound: {}, filename: 'vid_old.mp4' },
      { status: 'completed', sound: {}, filename: 'snd_older.mp3' },
    ]), 'vid_old.mp4');
    assert.equal(latestSoundResult([{ status: 'completed', filename: 'img.png' }]), null);
  });

  it('reads a transcript by speaker, and copies it that way', () => {
    const w = { text: 'Hi there. Hey.', model: 'scribe_v3', at: '', words: [
      { text: 'Hi', start: 0, end: 0.2, speaker: 'Speaker 1' },
      { text: 'there.', start: 0.2, end: 0.5, speaker: 'Speaker 1' },
      { text: 'Hey.', start: 1, end: 1.2, speaker: 'Speaker 2' },
    ] };
    assert.deepEqual(speakerLines(w), [{ speaker: 'Speaker 1', text: 'Hi there.' }, { speaker: 'Speaker 2', text: 'Hey.' }]);
    assert.equal(wordsCopyText(w, 'speech'), 'Speaker 1: Hi there.\nSpeaker 2: Hey.');
    assert.deepEqual(speakerLines({ ...w, words: w.words.map(({ speaker: _s, ...x }) => x) }), [{ speaker: null, text: 'Hi there. Hey.' }]);
  });

  it('turns timed lyrics into one caption per line, skipping [Chorus] tags', () => {
    const w = { text: '[Verse]\nfirst line here\nsecond line', model: 'forced-alignment', at: '', words: [
      { text: 'first', start: 1, end: 1.3 }, { text: 'line', start: 1.3, end: 1.6 }, { text: 'here', start: 1.6, end: 2.05 },
      { text: 'second', start: 62.5, end: 63 }, { text: 'line', start: 63, end: 63.4 },
    ] };
    assert.equal(lyricsToSrt(w),
      '1\n00:00:01,000 --> 00:00:02,050\nfirst line here\n\n2\n00:01:02,500 --> 00:01:03,400\nsecond line\n');
  });

  it('falls back to seven words a caption when the words don\'t match her lines', () => {
    const words = Array.from({ length: 9 }, (_, i) => ({ text: `w${i}`, start: i, end: i + 0.5 }));
    const srt = lyricsToSrt({ text: 'only one line', model: 'forced-alignment', at: '', words });
    assert.match(srt, /^1\n00:00:00,000 --> 00:00:06,500\nw0 w1 w2 w3 w4 w5 w6\n\n2\n00:00:07,000 --> 00:00:08,500\nw7 w8\n$/);
  });
});

describe('Voices: Design, Dialogue and Studio voices', () => {
  it('Voices has four tools, and the one picked is on', () => {
    assert.deepEqual(WORKSPACE_TOOLS.voices.map((t) => t.label), ['Say it', 'Change it', 'Design', 'Dialogue']);
    assert.equal(activeTool('voices', form({ voiceMode: 'design' })), 'design');
    assert.equal(activeTool('voices', form({ voiceMode: 'dialogue' })), 'dialogue');
  });

  it('Design makes previews, not a take, so it has no Make setup', () => {
    assert.equal(buildSoundSetup('voices', form({ voiceMode: 'design', prompt: 'A warm low voice with a slight rasp', voice: 'teacup' })), null);
  });

  it('Dialogue sends the lines that have a voice and words, trimmed', () => {
    const setup = buildSoundSetup('voices', form({ voiceMode: 'dialogue', lines: [
      { voice: 'teacup', text: ' Hey. ' }, { voice: 'studio:AbC123xyz9', text: 'Hi!' }, { voice: 'lantern', text: '  ' },
    ] }));
    assert.deepEqual(setup, { room: 'dialogue', engine: 'elevenlabs', lines: [{ voice: 'teacup', text: 'Hey.' }, { voice: 'studio:AbC123xyz9', text: 'Hi!' }] });
    assert.equal(buildSoundSetup('voices', form({ voiceMode: 'dialogue', lines: [{ voice: 'teacup', text: '' }] })), null);
    assert.equal(soundTabFor({ room: 'dialogue', engine: 'elevenlabs' }), 'voices');
  });

  it('counts a dialogue\'s characters the way the house does', () => {
    assert.equal(dialogueChars([{ voice: 'a', text: ' Hey. ' }, { voice: 'b', text: 'Hi!' }]), 7);
  });

  it('groups the chat voices, the Studio voices she shows, and the ones she hid', () => {
    const chat = [{ id: 'teacup', name: 'Teacup', ready: true }];
    const studio = [{ id: 'studio:a1b2c3d4', name: 'Velvet', ready: true, studio: true }, { id: 'studio:e5f6g7h8', name: 'Abel', ready: true, studio: true }];
    const g = voiceGroups(chat, studio, ['studio:e5f6g7h8']);
    assert.deepEqual(g.chat.map((v) => v.id), ['teacup']);
    assert.deepEqual(g.studio.map((v) => v.name), ['Velvet']);
    assert.deepEqual(g.hidden.map((v) => v.name), ['Abel']);
  });

  it('Hide and Show only change the hidden list', () => {
    assert.deepEqual(toggleHidden(['studio:a'], 'studio:b', true), ['studio:a', 'studio:b']);
    assert.deepEqual(toggleHidden(['studio:a', 'studio:b'], 'studio:a', false), ['studio:b']);
    assert.deepEqual(toggleHidden(['studio:a'], 'studio:a', true), ['studio:a']);
  });
});

describe('Video Audio: Dub and Timing', () => {
  it('Video Audio has a Dub pill', () => {
    assert.deepEqual(WORKSPACE_TOOLS.video.map((t) => t.label), ['Music + effects', 'Music', 'Effects', 'Dub']);
    assert.equal(activeTool('video', form({ videoKind: 'dub' })), 'video-dub');
  });

  it('her five languages show first, of all 24', () => {
    assert.equal(DUB_LANGUAGES.length, 24);
    assert.deepEqual(DUB_LANGUAGES.slice(0, DUB_TOP).map((l) => l.name), ['Português (Brasil)', 'English', 'Español', 'Français', 'Italiano']);
  });

  it('Dub needs a video and at least one language; none is picked for her', () => {
    assert.equal(buildSoundSetup('video', form({ videoKind: 'dub', sourceVideo: 'v.mp4' })), null);
    assert.deepEqual(buildSoundSetup('video', form({ videoKind: 'dub', sourceVideo: 'v.mp4', languages: ['pt_br', 'fr'], variants: 3, format: 'wav', prompt: 'x' })),
      { room: 'video', engine: 'openart', videoKind: 'dub', sourceVideo: 'v.mp4', languages: ['pt_br', 'fr'] });
    assert.deepEqual(buildSoundSetup('video', form({ videoKind: 'dub', sourceVideo: 'v.mp4', languages: ['en'], lipsync: false }))?.lipsync, false);
  });

  it('Dub shows its languages and lip sync as chips, and no file type', () => {
    assert.deepEqual(settingsChips('video', form({ videoKind: 'dub', languages: ['en', 'es'], lipsync: false, format: 'wav' }), null, false), ['2 languages', 'No lip sync']);
  });

  it('reads typed times', () => {
    assert.equal(parseTime('5'), 5);
    assert.equal(parseTime('0:05'), 5);
    assert.equal(parseTime('1:02.5'), 62.5);
    assert.equal(parseTime('1:75'), null);
    assert.equal(parseTime('soon'), null);
    assert.equal(formatTime(62.5), '1:02.5');
    assert.equal(formatTime(10), '0:10');
  });

  it('effects rows run back to back: each starts where the last ended', () => {
    assert.deepEqual(timingSegments([{ time: '0:04', prompt: 'footsteps', label: '' }, { time: '9', prompt: 'door slam', label: '' }], 'sfx'), {
      segments: [{ start: 0, end: 4, prompt: 'footsteps' }, { start: 4, end: 9, prompt: 'door slam' }],
    });
    assert.equal(timingSegments([{ time: '4', prompt: 'a', label: '' }, { time: '3', prompt: 'b', label: '' }], 'sound').error, 'Row 2 has to end after 0:04.');
  });

  it('music rows change from their time, the first at 0:00, 5 seconds apart or more', () => {
    assert.deepEqual(timingSegments([{ time: '', prompt: 'calm', label: 'intro' }, { time: '0:10', prompt: 'big', label: 'chorus' }], 'music'), {
      segments: [{ start: 0, prompt: 'calm', label: 'intro' }, { start: 10, prompt: 'big', label: 'chorus' }],
    });
    assert.equal(timingSegments([{ time: '', prompt: 'a', label: '' }, { time: '3', prompt: 'b', label: '' }], 'music').error, 'Row 2 has to start 5 seconds or more after row 1.');
  });

  it('empty rows are left out; a row with a time needs words', () => {
    assert.deepEqual(timingSegments([{ time: '', prompt: '', label: '' }], 'sfx'), {});
    assert.equal(timingSegments([{ time: '0:03', prompt: '', label: '' }], 'sfx').error, 'Row 1 needs its words.');
  });

  it('Timing goes out with the scoring pills, and holds Make back while a row is wrong', () => {
    const good = buildSoundSetup('video', form({ videoKind: 'sfx', sourceVideo: 'v.mp4', timing: [{ time: '0:03', prompt: 'whoosh', label: '' }] }));
    assert.deepEqual(good?.segments, [{ start: 0, end: 3, prompt: 'whoosh' }]);
    assert.equal(buildSoundSetup('video', form({ videoKind: 'sfx', sourceVideo: 'v.mp4', timing: [{ time: 'x', prompt: 'whoosh', label: '' }] })), null);
    assert.deepEqual(settingsChips('video', form({ videoKind: 'sfx', timing: [{ time: '0:03', prompt: 'whoosh', label: '' }] }), null, true).slice(-1), ['1 timed moment']);
  });
});

describe('Audition', () => {
  it('has six Effects and six Instrumental tiles, the twelve the house samples', async () => {
    const { STARTERS } = await import('./sound');
    assert.equal(STARTERS.effects.length, 6);
    assert.equal(STARTERS.music.length, 6);
    assert.ok(STARTERS.effects.includes('Footsteps on a wooden floor'));
    assert.ok(STARTERS.music.includes('Bossa nova guitar, warm and slow'));
  });

  it('keys a tile the same way the house does', async () => {
    const { auditionKey } = await import('./sound');
    assert.equal(auditionKey('Rain on a tin roof, distant thunder'), 'rain-on-a-tin-roof-distant-thunder');
    assert.equal(auditionKey('Electro-funk, horns, heavy groove'), 'electro-funk-horns-heavy-groove');
    assert.ok(auditionKey('x'.repeat(90)).length <= 60);
  });

  it('gives play buttons to Effects and Instrumental tiles only, where a sample is made', async () => {
    const { tileSamples, auditionKey } = await import('./sound');
    const made = { [auditionKey('A door slamming in an empty hall')]: '/api/studio/sound/audition/a-door-slamming-in-an-empty-hall.mp3' };
    assert.deepEqual(tileSamples('effects', ['A door slamming in an empty hall', 'Glass breaking on a tile floor'], made),
      { 'A door slamming in an empty hall': '/api/studio/sound/audition/a-door-slamming-in-an-empty-hall.mp3' });
    assert.deepEqual(tileSamples('song', ['A door slamming in an empty hall'], made), {});
    assert.deepEqual(tileSamples('video', ['A door slamming in an empty hall'], made), {});
  });

  it('shows the quote with what she will have left, or what OpenArt said', async () => {
    const { auditionLine } = await import('./sound');
    assert.equal(auditionLine({ credits: 510, count: 12, balance: 7549, issues: [] }), "12 samples · 510 ✦, OpenArt's exact quote · you'll have 7,039 left");
    assert.equal(auditionLine({ credits: 5, count: 1, balance: null, issues: [] }), "1 sample · 5 ✦, OpenArt's exact quote");
    assert.match(auditionLine({ credits: 0, count: 12, balance: 7549, issues: ['bad length'] }), /OpenArt says: bad length/);
  });
});
