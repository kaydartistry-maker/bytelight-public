// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * One companion's ElevenLabs voice ID, by slug: the one typed on their card in
 * the app (secret `elevenlabs_voice_id:<slug>`), then ELEVENLABS_VOICE_ID_<SLUG>
 * from the environment. An env name can't hold a dash, so "paper-boat" is
 * ELEVENLABS_VOICE_ID_PAPER_BOAT.
 */
import { getSecret } from './secrets.js';

export const voiceEnvName = (slug: string): string => slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_');

export function companionVoiceId(slug: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const id = slug.trim().toLowerCase();
  if (!id) return undefined;
  return getSecret(`elevenlabs_voice_id:${id}`)?.trim()
    || env[`ELEVENLABS_VOICE_ID_${voiceEnvName(id)}`]?.trim()
    || undefined;
}
