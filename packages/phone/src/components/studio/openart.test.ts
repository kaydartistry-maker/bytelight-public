import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAnimate, hasSound, isNewModel, openartKey, orderModels, parseOpenArtKey, pickAnimateModel,
  NO_CLIP_PICK, clipPriceQuery, isUsualClip, pickMode, priceLine, qualityName, refusedClip, settleClip, usesFaces, videoPosterSrc,
  type CatalogModel, type ClipChoices,
} from './openart';
import { countRenderRefs } from './GenerationControls';

const img = (id: string, t2i: number, i2i: number): CatalogModel => ({
  id, name: id, description: '', media: ['image'],
  modes: [
    { media: 'image', mode: 'text2image', credits: t2i, affordable: true },
    { media: 'image', mode: 'image2image', credits: i2i, affordable: true },
  ],
});
const vid = (id: string, modes: Array<[string, number, boolean?]>, longDescription = ''): CatalogModel => ({
  id, name: id, description: '', longDescription, media: ['video'],
  modes: modes.map(([mode, credits, affordable = true]) => ({ media: 'video', mode, credits, affordable })),
});

const flare = img('gpt-image-2-5-flare', 10, 12);
const lite = img('nano-banana-2-lite', 15, 15);
const swift = vid('minimax-h3-swift', [['text2video', 40], ['image2video', 40]], 'optional audio track');
const vivix = vid('vivix-w1', [['text2video', 25], ['image2video', 25], ['element2video', 40]], 'a soundtrack always included');
const textOnly = vid('text-only', [['text2video', 30]]);
const catalog = [flare, lite, textOnly, swift, vivix];

describe('picker keys', () => {
  it('round-trips media:id and reads the July keys', () => {
    assert.deepEqual(parseOpenArtKey(openartKey('video', 'kling-3-omni')), { media: 'video', id: 'kling-3-omni' });
    assert.deepEqual(parseOpenArtKey('seedream-4-5'), { media: 'image', id: 'byte-plus-seedream-4-5' });
    assert.deepEqual(parseOpenArtKey('kling-3-omni-video'), { media: 'video', id: 'kling-3-omni' });
    assert.equal(parseOpenArtKey('nope'), null);
    assert.equal(parseOpenArtKey(null), null);
  });
  it('NEW is anything not in the July list', () => {
    assert.equal(isNewModel('nano-banana-2-lite'), false);
    assert.equal(isNewModel('gpt-image-2-5-flare'), true);
  });
});

describe('mode and price', () => {
  it('matches the house: refs pick image2image / element2video', () => {
    assert.equal(pickMode(flare, 'image', true)?.mode, 'image2image');
    assert.equal(pickMode(flare, 'image', false)?.mode, 'text2image');
    assert.equal(pickMode(vivix, 'video', true)?.mode, 'element2video');
    assert.equal(pickMode(vivix, 'video', true, 'image2video')?.mode, 'image2video');
    assert.equal(pickMode(swift, 'video', true)?.mode, 'image2video');
    assert.equal(pickMode(vid('i2v-only', [['image2video', 9]]), 'video', false), null);
  });
  it('shows the with-refs price only when it differs', () => {
    assert.deepEqual(priceLine(flare, 'image'), { base: 10, withRefs: 12 });
    assert.deepEqual(priceLine(lite, 'image'), { base: 15, withRefs: null });
    assert.deepEqual(priceLine(vivix, 'video'), { base: 25, withRefs: 40 });
    assert.deepEqual(priceLine(textOnly, 'video'), { base: 30, withRefs: null });
  });
  it('faces and sound filters', () => {
    assert.equal(usesFaces(textOnly, 'video'), false);
    assert.equal(usesFaces(swift, 'video'), true);
    assert.equal(hasSound(vivix), true);
    assert.equal(hasSound(textOnly), false);
  });
});

describe('order (favorites first, then OpenArt order; never price)', () => {
  it('pins stars on top and keeps catalog order otherwise', () => {
    const ordered = orderModels(catalog, ['vivix-w1', 'nano-banana-2-lite']);
    assert.deepEqual(ordered.map((m) => m.id), ['nano-banana-2-lite', 'vivix-w1', 'gpt-image-2-5-flare', 'text-only', 'minimax-h3-swift']);
  });
  it('A–Z is optional', () => {
    assert.deepEqual(orderModels([vivix, flare, swift], [], 'az').map((m) => m.id), ['gpt-image-2-5-flare', 'minimax-h3-swift', 'vivix-w1']);
  });
});

describe('Animate this preselect', () => {
  it("the owner's starred video model that can start from a picture wins", () => {
    assert.equal(pickAnimateModel(catalog, ['vivix-w1'])?.id, 'vivix-w1');
  });
  it('otherwise the first picture-to-video model in OpenArt order, not the cheapest', () => {
    assert.equal(pickAnimateModel(catalog, [])?.id, 'minimax-h3-swift');
    assert.equal(canAnimate(textOnly), false);
  });
  it('a star on a model that cannot animate is ignored', () => {
    assert.equal(pickAnimateModel(catalog, ['text-only'])?.id, 'minimax-h3-swift');
  });
  it('prefers affordable models', () => {
    const broke = vid('broke', [['image2video', 9999, false]]);
    assert.equal(pickAnimateModel([broke, swift], ['broke'])?.id, 'minimax-h3-swift');
  });
});

describe('countRenderRefs', () => {
  it('counts like the house: two per subject for pictures, one for video, settings on top of the 8 cap', () => {
    assert.equal(countRenderRefs({ subjectRefCounts: [3, 1], oneOffs: 1, settings: 1, start: false, media: 'image' }), 5);
    assert.equal(countRenderRefs({ subjectRefCounts: [3, 3], oneOffs: 0, settings: 0, start: true, media: 'video' }), 3);
    assert.equal(countRenderRefs({ subjectRefCounts: [2, 2, 2, 2, 2], oneOffs: 4, settings: 1, start: false, media: 'image' }), 9);
    assert.equal(countRenderRefs({ subjectRefCounts: [2], oneOffs: 0, settings: 5, start: false, media: 'image' }), 5, 'settings cap at 3');
  });
});

describe('video tiles', () => {
  it('ask for a real first frame', () => {
    assert.equal(videoPosterSrc('/api/studio/gallery/vid_1.mp4'), '/api/studio/gallery/vid_1.mp4#t=0.1');
    assert.equal(videoPosterSrc('/x.mp4#t=2'), '/x.mp4#t=2');
  });
});

describe('a clip\'s length and quality', () => {
  const wan: ClipChoices = { seconds: Array.from({ length: 14 }, (_, i) => i + 2), usualSeconds: 5, qualities: ['720p', '1080p'], usualQuality: '720p' };
  const veo: ClipChoices = { seconds: [4, 6, 8], usualSeconds: 4, qualities: ['720p', '1080p', '4k'], usualQuality: '1080p' };
  const noQuality: ClipChoices = { seconds: [3, 4, 5], usualSeconds: 5, qualities: [], usualQuality: null };

  it('starts on the model\'s usual, and her pick stands where the model has it', () => {
    assert.deepEqual(settleClip(wan, NO_CLIP_PICK), { seconds: 5, quality: '720p' });
    assert.deepEqual(settleClip(wan, { seconds: 11, quality: '1080p' }), { seconds: 11, quality: '1080p' });
  });
  it('on a model without that pick: the nearest length, and its usual quality', () => {
    assert.deepEqual(settleClip(veo, { seconds: 11, quality: '480p' }), { seconds: 8, quality: '1080p' });
    assert.deepEqual(settleClip(noQuality, { seconds: 11, quality: '1080p' }), { seconds: 5, quality: null });
    assert.equal(settleClip({ ...wan, qualities: ['480P', '768P'], usualQuality: '480P' }, { seconds: null, quality: '768p' }).quality, '768P');
  });
  it('the list price only stands for the usual clip', () => {
    assert.equal(isUsualClip(wan, { seconds: 5, quality: '720p' }), true);
    assert.equal(isUsualClip(wan, { seconds: 11, quality: '720p' }), false);
    assert.equal(isUsualClip(wan, { seconds: 5, quality: '1080p' }), false);
  });
  it('asks for the price at exactly these settings', () => {
    assert.equal(clipPriceQuery('wan2-7', 'image2video', { seconds: 11, quality: '1080p' }), 'model=wan2-7&mode=image2video&seconds=11&quality=1080p');
    assert.equal(clipPriceQuery('m', 'image2video', { seconds: 5, quality: null }), 'model=m&mode=image2video&seconds=5');
  });
  it('says which pick the model can\'t make', () => {
    assert.equal(refusedClip('Veo 3.1', { seconds: 8, quality: '4k' }), "Veo 3.1 can't make 8 seconds at 4K here. Pick another quality.");
    assert.equal(refusedClip('Gemini', { seconds: 1, quality: null }), "Gemini can't make 1 second here. Pick another length.");
  });
  it('says a quality in words she can read', () => {
    assert.deepEqual(['std', 'pro', '4k', 'fhd', '768P', '1080p'].map(qualityName), ['Standard', 'Pro', '4K', 'Full HD', '768p', '1080p']);
  });
});
