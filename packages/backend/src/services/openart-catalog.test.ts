import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATALOG_TTL_MS,
  catalogModes,
  getOpenArtCatalog,
  normalizeOpenArtCatalog,
  pickOpenArtMode,
  resetOpenArtCatalogCache,
  isSignedOutError,
  shortDescription,
  staticOpenArtCatalog,
} from './openart-catalog.js';

// Shapes copied from a live openart_model_list / openart_account_get read
// (Nov 30 2026), cut down to a few models.
const LIST = {
  balance: 10931,
  upgradeUrl: 'https://openart.ai/pricing?utm_source=mcp',
  models: [
    {
      id: 'gpt-image-2-5-flare', displayName: 'GPT Image 2.5 Flare',
      description: 'OpenAI GPT Image 2.5 Flare — the newest GPT Image, speed-focused: GPT Image 2 quality or better at lower latency.',
      modes: { image: [
        { mode: 'text2image', description: 'x', totalCredits: 10, affordable: true },
        { mode: 'image2image', description: 'x', totalCredits: 12, affordable: true },
      ] },
    },
    {
      id: 'kling-3-omni', displayName: 'Kling 3 Omni',
      description: 'Kling 3 Omni — 4K generation with extreme detail; stable output.',
      modes: {
        image: [{ mode: 'text2image', totalCredits: 10, affordable: true }, { mode: 'image2image', totalCredits: 10, affordable: true }],
        video: [
          { mode: 'text2video', totalCredits: 175, affordable: true },
          { mode: 'image2video', totalCredits: 175, affordable: true },
          { mode: 'element2video', totalCredits: 175, affordable: false },
        ],
      },
    },
    {
      id: 'minimax-h3-swift', displayName: 'MiniMax H3 Swift',
      description: 'MiniMax H3 Swift — the fast, low-cost H3 tier: 480p or 768p.',
      modes: { video: [{ mode: 'text2video', totalCredits: 40, affordable: true }, { mode: 'image2video', totalCredits: 40, affordable: true }] },
    },
    {
      id: 'smart-shot', displayName: 'Smart Shot', description: 'Smart Shot — automated shot planning.',
      modes: { image: [{ mode: 'preview-shot-plan', totalCredits: 60 }], video: [{ mode: 'generate-shot-video', totalCredits: 235 }] },
    },
    { displayName: 'no id' },
  ],
};
const ACCOUNT = { user: { uid: 'u' }, plan: 'Plus', credits: 10931 };

describe('normalizeOpenArtCatalog', () => {
  it('keeps id, name, media and every supported mode with price and affordability', () => {
    const c = normalizeOpenArtCatalog(LIST, ACCOUNT, 1000);
    assert.equal(c.stale, false);
    assert.equal(c.balance, 10931);
    assert.equal(c.plan, 'Plus');
    assert.equal(c.upgradeUrl, LIST.upgradeUrl);
    assert.deepEqual(c.models.map((m) => m.id), ['gpt-image-2-5-flare', 'kling-3-omni', 'minimax-h3-swift']);
    const kling = c.models.find((m) => m.id === 'kling-3-omni')!;
    assert.deepEqual(kling.media, ['image', 'video']);
    assert.equal(kling.modes.length, 5);
    assert.deepEqual(kling.modes.find((m) => m.mode === 'element2video'), { media: 'video', mode: 'element2video', credits: 175, affordable: false });
  });

  it('drops models with only modes the Studio cannot fill (Smart Shot) and rows with no id', () => {
    const c = normalizeOpenArtCatalog(LIST, ACCOUNT);
    assert.ok(!c.models.some((m) => m.id === 'smart-shot'));
    assert.equal(c.models.length, 3);
  });

  it('keeps OpenArt\'s own order', () => {
    const c = normalizeOpenArtCatalog(LIST, ACCOUNT);
    assert.equal(c.models[0].id, 'gpt-image-2-5-flare');
  });

  it('falls back to the list balance when the account read is missing', () => {
    const c = normalizeOpenArtCatalog(LIST, null);
    assert.equal(c.balance, 10931);
    assert.equal(c.plan, null);
  });

  it('writes a short description from the long one', () => {
    assert.equal(
      shortDescription('GPT Image 2.5 Flare', String(LIST.models[0].description)),
      'The newest GPT Image, speed-focused',
    );
    assert.ok(shortDescription('x', 'x — ' + 'word '.repeat(60)).length <= 91);
  });
});

describe('getOpenArtCatalog', () => {
  beforeEach(() => resetOpenArtCatalogCache());

  it('reads live and caches for ten minutes', async () => {
    let calls = 0;
    let t = 0;
    const call = async (name: string) => {
      calls++;
      return JSON.stringify(name === 'openart_model_list' ? LIST : ACCOUNT);
    };
    const first = await getOpenArtCatalog(call, { now: () => t });
    assert.equal(first.stale, false);
    assert.equal(calls, 2);
    t = CATALOG_TTL_MS - 1;
    await getOpenArtCatalog(call, { now: () => t });
    assert.equal(calls, 2, 'served from cache');
    t = CATALOG_TTL_MS + 1;
    await getOpenArtCatalog(call, { now: () => t });
    assert.equal(calls, 4, 'refetched after the TTL');
  });

  it('falls back to the static list, marked stale, when OpenArt fails', async () => {
    const c = await getOpenArtCatalog(async () => { throw new Error('OpenArt MCP openart_model_list: HTTP 503.'); });
    assert.equal(c.stale, true);
    assert.match(c.error ?? '', /503/);
    assert.ok(c.models.some((m) => m.id === 'nano-banana-2-lite'));
    const kling = c.models.find((m) => m.id === 'kling-3-omni')!;
    assert.deepEqual(kling.media, ['image', 'video'], 'kling appears once with both media');
  });

  it('says plainly when the house has no OpenArt sign-in', async () => {
    const c = await getOpenArtCatalog(async () => { throw new Error('OpenArt is not logged in — run `codex mcp login openart` first.'); });
    assert.equal(c.stale, true);
    assert.equal(c.signedOut, true);
  });

  it('a passing outage is not a sign-in problem', () => {
    assert.equal(isSignedOutError('OpenArt MCP openart_model_list: HTTP 503.'), false);
    assert.equal(isSignedOutError('OpenArt token refresh failed (400) — re-run `codex mcp login openart`.'), true);
  });

  it('keeps the last good live answer when a later read fails', async () => {
    let t = 0;
    await getOpenArtCatalog(async (name) => JSON.stringify(name === 'openart_model_list' ? LIST : ACCOUNT), { now: () => t });
    t = CATALOG_TTL_MS + 5;
    const c = await getOpenArtCatalog(async () => { throw new Error('down'); }, { now: () => t });
    assert.equal(c.stale, false);
    assert.equal(c.error, 'down');
    assert.equal(c.models.length, 3);
  });

  it('treats an unreadable list as a failure', async () => {
    const c = await getOpenArtCatalog(async () => 'not json at all');
    assert.equal(c.stale, true);
  });

  it('still works when only the account call fails', async () => {
    const c = await getOpenArtCatalog(async (name) => {
      if (name === 'openart_account_get') throw new Error('nope');
      return JSON.stringify(LIST);
    });
    assert.equal(c.stale, false);
    assert.equal(c.balance, 10931);
  });
});

describe('mode choice from the catalog', () => {
  const live = normalizeOpenArtCatalog(LIST, ACCOUNT);

  it('knows a model\'s modes per media; unknown for stale or missing', () => {
    assert.deepEqual([...catalogModes(live, 'minimax-h3-swift', 'video')!], ['text2video', 'image2video']);
    assert.equal(catalogModes(live, 'not-a-model', 'image'), null);
    assert.equal(catalogModes(staticOpenArtCatalog(), 'kling-3-omni', 'video'), null);
  });

  it('pictures: image2image with refs, text2image without', () => {
    const m = new Set(['text2image', 'image2image']);
    assert.equal(pickOpenArtMode(m, 'image', true), 'image2image');
    assert.equal(pickOpenArtMode(m, 'image', false), 'text2image');
    assert.equal(pickOpenArtMode(new Set(['text2image']), 'image', true), 'text2image');
  });

  it('video: element first, then image2video, never a ref mode without refs', () => {
    assert.equal(pickOpenArtMode(new Set(['text2video', 'image2video', 'element2video']), 'video', true), 'element2video');
    assert.equal(pickOpenArtMode(new Set(['text2video', 'image2video']), 'video', true), 'image2video');
    assert.equal(pickOpenArtMode(new Set(['text2video', 'image2video']), 'video', false), 'text2video');
    assert.equal(pickOpenArtMode(new Set(['image2video']), 'video', false), null);
  });

  it('an explicit ask wins when the model has it (Animate this)', () => {
    const m = new Set(['text2video', 'image2video', 'element2video']);
    assert.equal(pickOpenArtMode(m, 'video', true, 'image2video'), 'image2video');
    assert.equal(pickOpenArtMode(m, 'video', false, 'image2video'), 'text2video', 'no picture, no image2video');
    assert.equal(pickOpenArtMode(new Set(['text2video', 'element2video']), 'video', true, 'image2video'), 'element2video');
  });
});
