// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { infoKeyFor, infoLines, TOOL_INFO } from './sound-info';
import { WORKSPACE_TOOLS } from './sound';

test('every tool pill has an info sheet', () => {
  for (const tools of Object.values(WORKSPACE_TOOLS)) {
    for (const t of tools) {
      for (const engine of ['openart', 'elevenlabs'] as const) assert.ok(TOOL_INFO[infoKeyFor(t.key, engine)], t.key);
    }
  }
});

test('each sheet has the same seven lines, none empty, and says how it is priced', () => {
  for (const info of Object.values(TOOL_INFO)) {
    const lines = infoLines(info);
    assert.equal(lines.length, 7);
    for (const [, text] of lines) assert.ok(text.trim().length > 0);
    // Design is the one ElevenLabs tool with no estimate: it says so instead.
    assert.match(info.price, info.provider === 'OpenArt' ? /Quote tag/ : info.name === 'Design' ? /gives no price before/ : /Estimate tag/);
  }
});

test('Effects shows the picked provider', () => {
  assert.equal(infoKeyFor('effects', 'elevenlabs'), 'effects-elevenlabs');
  assert.equal(infoKeyFor('say', 'openart'), 'say');
});

test('song and music on ElevenLabs get their own info', () => {
  assert.equal(infoKeyFor('song', 'elevenlabs'), 'song-elevenlabs');
  assert.equal(infoKeyFor('music', 'elevenlabs'), 'music-elevenlabs');
  assert.equal(infoKeyFor('song', 'openart'), 'song');
  assert.equal(infoLines(TOOL_INFO['music-elevenlabs']).length, 7);
});

test('each Audio Lab tool has its own seven-line sheet', () => {
  for (const key of ['clean', 'split', 'transcribe', 'align'] as const) {
    assert.equal(infoKeyFor(key, 'openart'), key);
    assert.equal(TOOL_INFO[key].provider, 'ElevenLabs');
    assert.equal(infoLines(TOOL_INFO[key]).length, 7);
  }
});

test('Design and Dialogue have their own sheets', () => {
  for (const key of ['design', 'dialogue'] as const) {
    assert.equal(infoKeyFor(key, 'openart'), key);
    assert.equal(infoLines(TOOL_INFO[key]).length, 7);
  }
  assert.match(TOOL_INFO.design.settings.join(' '), /stays in your ElevenLabs account/);
});

test('Dub has its own sheet, priced by OpenArt', () => {
  assert.equal(infoKeyFor('video-dub', 'openart'), 'video-dub');
  assert.equal(TOOL_INFO['video-dub'].provider, 'OpenArt');
  assert.match(TOOL_INFO['video-dub'].give, /None is picked for you/);
});
