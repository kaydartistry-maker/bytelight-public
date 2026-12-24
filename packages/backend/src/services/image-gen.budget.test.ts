// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The OpenAI picture budget. Its spend query used to ask usage_events for an
 * `engine` column that table never had; the error was swallowed and the
 * spend read $0.00 forever, so the cap never tripped. Spend is now tagged
 * runtime='image-gen' and counted for this month only.
 * Nothing here calls OpenAI: the budget check runs before any key or fetch.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tmpRoot = mkdtempSync(join(tmpdir(), 'image-budget-test-'));
const { initDb, getDb, setConfig, recordUsageEvent } = await import('./db.js');
initDb(join(tmpRoot, 'test.db'));
const { generateImage, monthlyImageSpendUsd, recordOpenAiImageSpend, IMAGE_GEN_ENGINE } = await import('./image-gen.js');

const lastMonth = new Date();
lastMonth.setUTCDate(1);
lastMonth.setUTCDate(0); // the last day of the month before

before(() => {
  recordOpenAiImageSpend({ model: 'gpt-image-2', costUsd: 0.07, durationMs: 1 });
  // Last month's spend and untagged rows don't count toward this month's cap.
  recordUsageEvent({ id: 'old', createdAt: lastMonth.toISOString(), mode: 'interactive', model: 'gpt-image-2', inputTokens: 0, outputTokens: 0, costUsd: 0.5, runtime: IMAGE_GEN_ENGINE });
  recordUsageEvent({ id: 'chat-turn', createdAt: new Date().toISOString(), mode: 'interactive', model: 'claude', inputTokens: 1, outputTokens: 1, costUsd: 3 });
  // A free render records nothing.
  recordOpenAiImageSpend({ model: 'codex', costUsd: 0, durationMs: 1 });
});

after(() => rmSync(tmpRoot, { recursive: true, force: true }));

describe('OpenAI picture budget', () => {
  it('counts this month\'s picture spend and nothing else', async () => {
    assert.equal(Math.round((await monthlyImageSpendUsd()) * 100) / 100, 0.07);
    const n = (getDb().prepare(`SELECT COUNT(*) AS n FROM usage_events WHERE runtime = ?`).get(IMAGE_GEN_ENGINE) as { n: number }).n;
    assert.equal(n, 2, 'the free render added no row');
  });

  it('refuses an OpenAI picture once the month\'s budget is reached, before any call', async () => {
    setConfig('image_gen.enabled', 'true');
    setConfig('image_gen.monthly_budget_usd', '0.05');
    await assert.rejects(generateImage({ prompt: 'x', backend: 'openai' }), /Monthly image budget reached \(\$0\.07 \/ \$0\.05\)/);
  });

  it('a companion chat picture is recorded once, by the chat route, tagged for the budget', () => {
    const src = readFileSync(fileURLToPath(new URL('../routes/internal-routes.ts', import.meta.url)), 'utf8');
    assert.match(src, /generateImage\(\{[^}]*recordSpend: false/);
    assert.match(src, /runtime: IMAGE_GEN_ENGINE/);
  });
});
