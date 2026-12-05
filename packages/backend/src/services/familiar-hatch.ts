// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The hatch: a ready egg opens, the companions dream up who is inside, the
// house paints a first portrait, and a new familiar moves in, unnamed, for
// the owner to name. A dream that does not come leaves the egg ready, never
// broken; a portrait that does not come just means the face is added later.

import { createFamiliar, listFamiliars, setFamiliarPortrait, type Familiar } from './db/familiars.js';
import { beginHatch, eggWarmers, finishHatch, hatchDidNotFinish, type FamiliarEgg } from './db/familiar-eggs.js';
import { dreamPrompt, dreamSystem, hatchlingPortraitPrompt, parseDream, type DreamtFamiliar } from './familiar-eggs.js';
import { listCompanions } from './db/rooms.js';
import { getConfig } from './db.js';
import { getBytelightConfig } from '../config.js';

export interface Imagination {
  /** Dreams the creature. Throws if no dream comes. */
  dream(system: string, prompt: string): Promise<DreamtFamiliar>;
  /** Paints its first portrait, as png/jpeg/webp bytes. Throws if it cannot. */
  paint(prompt: string): Promise<Buffer>;
}

const DREAM_MODEL_KEY = 'familiars.dream_model';
const DREAM_TIMEOUT_MS = 120_000;

/** The house's own imagination: the companions' model for the dream, the Studio for the portrait. */
export const houseImagination: Imagination = {
  async dream(system, prompt) {
    const { extractViaClaudeSdk } = await import('./archivist-sdk.js');
    const model = getConfig(DREAM_MODEL_KEY) || 'opus';
    const { text } = await extractViaClaudeSdk(system, prompt, model, DREAM_TIMEOUT_MS);
    return parseDream(text);
  },
  async paint(prompt) {
    const [{ generateImage }, { readFile }, sharp] = await Promise.all([
      import('./image-gen.js'), import('node:fs/promises'), import('sharp').then((m) => m.default),
    ]);
    const made = await generateImage({ prompt, size: 'square' });
    return sharp(await readFile(made.path)).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
  },
};

/** Names for the dream: the owner, each companion, each familiar, by what the house calls them. */
function nameBook(): { owner: string; companions: string[]; nameOf: (actor: string) => string } {
  const owner = getBytelightConfig().identity.user_name || 'the owner';
  const companions = new Map(listCompanions().map((c) => [c.id, c.display_name || c.id]));
  const familiars = new Map(listFamiliars().map((f) => [f.id, f.name || (f.species ? `the ${f.species}` : 'a familiar')]));
  return {
    owner,
    companions: [...companions.values()],
    nameOf: (a) => (a === 'owner' ? owner : companions.get(a) ?? familiars.get(a) ?? a),
  };
}

/**
 * Opens a ready egg. Answers at once with the egg marked hatching (or null if
 * it was not ready); the dream and the portrait carry on in the background,
 * and the egg says how it went when it is next read.
 */
export function startHatch(id: unknown, imagination: Imagination = houseImagination, now = new Date()): { egg: FamiliarEgg; done: Promise<Familiar | null> } | null {
  const egg = beginHatch(id, now);
  if (!egg) return null;
  return { egg, done: runHatch(egg, imagination) };
}

async function runHatch(egg: FamiliarEgg, imagination: Imagination): Promise<Familiar | null> {
  const book = nameBook();
  const household = listFamiliars().map((f) => ({ name: f.name || 'unnamed', species: f.species }));
  const warmers = eggWarmers(egg.id).map((w) => ({ name: book.nameOf(w.actor), times: w.times }));
  let dreamt: DreamtFamiliar;
  try {
    dreamt = await imagination.dream(dreamSystem(book.owner, book.companions), dreamPrompt({ look: egg.look, giver: egg.giver, warmers }, household));
  } catch (error) {
    console.warn('[familiars] the hatch dream did not come:', error instanceof Error ? error.message : error);
    hatchDidNotFinish(egg.id, 'The egg is still dreaming. Give it a moment and try again.');
    return null;
  }
  const familiar = createFamiliar('house', {
    name: null,
    species: dreamt.species, role: dreamt.role, temperamentWords: dreamt.temperamentWords, gifts: dreamt.gifts,
    favoriteOffering: dreamt.favoriteOffering, habitat: dreamt.habitat, threatLevel: dreamt.threatLevel,
    householdNote: dreamt.householdNote, hatchedFrom: egg.look ?? 'an egg in this house',
  }, dreamt.temperament, new Date(), {
    roomColors: dreamt.roomColors,
    flair: { ...(dreamt.pronoun ? { pronoun: dreamt.pronoun } : {}), ...(dreamt.game ? { game: dreamt.game } : {}) },
    arrival: { kind: 'hatched', detail: { eggId: egg.id, ...(dreamt.firstSight ? { line: dreamt.firstSight } : {}) } },
  });
  finishHatch(egg.id, familiar.id, dreamt.firstSight);
  try {
    const bytes = await imagination.paint(hatchlingPortraitPrompt(dreamt));
    return setFamiliarPortrait(familiar.id, bytes) ?? familiar;
  } catch (error) {
    console.warn('[familiars] the first portrait did not come:', error instanceof Error ? error.message : error);
    return familiar;
  }
}

