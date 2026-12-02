import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { codexWorldLine, openartRefLimit, settingLabel, settingPicks, trimRefsForModel, type LabeledRef } from './image-gen.js';

const ref = (label: string, role: LabeledRef['role'], seq?: number): LabeledRef => ({ path: `/x/${label}.png`, label, role, ...(seq !== undefined ? { seq } : {}) });

describe('trimRefsForModel', () => {
  const refs = [ref('Companion A', 'subject', 0), ref('Companion A (2)', 'subject', 1), ref('Companion B', 'subject', 0), ref('reference', 'extra'), ref('background setting', 'world')];

  it('leaves refs alone when under the limit or with no limit', () => {
    assert.equal(trimRefsForModel(refs, 16).dropped, 0);
    assert.equal(trimRefsForModel(refs, undefined).refs.length, 5);
  });

  it('keeps each person first, then the setting, then second pictures and extras', () => {
    const { refs: kept, dropped } = trimRefsForModel(refs, 3);
    assert.equal(dropped, 2);
    assert.deepEqual(kept.map((r) => r.label), ['Companion A', 'Companion B', 'background setting']);
    assert.deepEqual(trimRefsForModel(refs, 4).refs.map((r) => r.label), ['Companion A', 'Companion A (2)', 'Companion B', 'background setting']);
  });

  it('people beat settings, and several settings keep their order', () => {
    const many = [ref('Companion A', 'subject', 0), ref('setting 1', 'world'), ref('setting 2', 'world'), ref('setting 3', 'world')];
    assert.deepEqual(trimRefsForModel(many, 2).refs.map((r) => r.label), ['Companion A', 'setting 1']);
    assert.deepEqual(trimRefsForModel(many, 3).refs.map((r) => r.label), ['Companion A', 'setting 1', 'setting 2']);
  });

  it('a one-picture model keeps the start picture, else the person, over a setting', () => {
    const withStart = [ref('start frame', 'start'), ref('background setting', 'world')];
    const { refs: kept } = trimRefsForModel(withStart, 1);
    assert.deepEqual(kept.map((r) => r.label), ['start frame']);
    const noStart = [ref('Companion A', 'subject', 0), ref('background setting', 'world')];
    assert.deepEqual(trimRefsForModel(noStart, 1).refs.map((r) => r.label), ['Companion A']);
    const onlySetting = [ref('background setting', 'world')];
    assert.deepEqual(trimRefsForModel(onlySetting, 1).refs.map((r) => r.label), ['background setting']);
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
  it('names one setting picture by its position and keeps it out of likeness/style', () => {
    const line = codexWorldLine(4);
    assert.match(line, /Attached image 4 is the SETTING \/ BACKGROUND/);
    assert.match(line, /not a person/);
  });
  it('names several setting pictures as a range', () => {
    const line = codexWorldLine(4, 3);
    assert.match(line, /Attached images 4 to 6 are SETTING \/ PROP references/);
    assert.match(line, /not people/);
  });
});

describe('settings', () => {
  it('labels say setting, never a person', () => {
    assert.equal(settingLabel(0, 1), 'background setting or prop');
    assert.equal(settingLabel(1, 2), 'background setting or prop 2');
  });
  it('folds an old single world into the list, de-duplicates and caps at 3', () => {
    assert.deepEqual(settingPicks({ world: { drawer: 'car' } }), [{ drawer: 'car' }]);
    assert.deepEqual(settingPicks({ settings: [{ drawer: 'car' }], world: { drawer: 'car' } }), [{ drawer: 'car' }]);
    assert.equal(settingPicks({ settings: [{ drawer: 'a' }, { drawer: 'b' }, { drawer: 'c' }, { oneOffRef: 'x.png' }] }).length, 3);
    assert.deepEqual(settingPicks({ settings: [{}, { oneOffRef: 'x.png' }] }), [{ oneOffRef: 'x.png' }]);
  });
});
