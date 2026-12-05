// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Codex (ChatGPT sign-in) model list, read from pi-ai's Codex provider.
// pi-ai 1.x keeps the old global `getModel('openai-codex', id)` only on its
// `/compat` entrypoint, marked for removal; the provider's own list is the
// same data through the door that stays.

import type { Model } from '@earendil-works/pi-ai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';

let catalog: readonly Model<'openai-codex-responses'>[] | null = null;

/** Every Codex model this pi-ai knows. */
export function codexCatalog(): readonly Model<'openai-codex-responses'>[] {
  catalog ??= openaiCodexProvider().getModels();
  return catalog;
}

/** One Codex model by id, or undefined when this pi-ai does not know it. */
export function codexCatalogModel(id: string): Model<'openai-codex-responses'> | undefined {
  return codexCatalog().find((m) => m.id === id);
}
