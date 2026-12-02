import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { codexWorldLine, openartRefLimit, trimRefsForModel, type LabeledRef } from './image-gen.js';

const ref = (label: string, role: LabeledRef['role']): LabeledRef => ({ path: `/x/${label}.png`, label, role });

describe('trimRefsForModel', () => {
  const refs = [ref('Companion A', 'subject'), ref('Companion A (2)', 'subject'), ref('Companion B', 'subject'), ref('reference', 'extra'), ref('background setting', 'world')];

  it('leaves refs alone when under the limit or with no limit', () => {
    assert.equal(trimRefsForModel(refs, 16).dropped, 0);
    assert.equal(trimRefsForModel(refs, undefined).refs.length, 5);
  });

  it('keeps the world picture and drops cast pictures from the end', () => {
    const { refs: kept, dropped } = trimRefsForModel(refs, 3);
    assert.equal(dropped, 2);
    assert.deepEqual(kept.map((r) => r.label), ['Companion A', 'Companion A (2)', 'background setting']);
  });

  it('a one-picture model keeps the start picture over the world', () => {
    const withStart = [ref('start frame', 'start'), ref('background setting', 'world')];
    const { refs: kept } = trimRefsForModel(withStart, 1);
    assert.deepEqual(kept.map((r) => r.label), ['start frame']);
    const noStart = [ref('Companion A', 'subject'), ref('background setting', 'world')];
    assert.deepEqual(trimRefsForModel(noStart, 1).refs.map((r) => r.label), ['background setting']);
  });

  it('max 0 drops everything', () => {
    assert.deepEqual(trimRefsForModel(refs, 0), { refs: [], dropped: 5 });
  });
});

describe('openartRefLimit', () => {
  it('reads visualReferences.maxItems', () => {
    assert.equal(openartRefLimit({ visualReferences: { maxItems: 16 } }), 16);
    assert.equal(openartRefLimit({ visualReferences: {} }), 16);
  });
  it('a startFrame-only form takes one; a text form takes none', () => {
    assert.equal(openartRefLimit({ startFrame: {} }), 1);
    assert.equal(openartRefLimit({ prompt: {} }), 0);
  });
});

describe('codexWorldLine', () => {
  it('names the world picture by its position and keeps it out of likeness/style', () => {
    const line = codexWorldLine(4);
    assert.match(line, /Attached image 4 is the WORLD \/ BACKGROUND/);
    assert.match(line, /not a person/);
  });
});
