// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Shared date helpers pinned to the companion's configured timezone.
import { getBytelightConfig } from '../config.js';

/** Today's date as YYYY-MM-DD in the configured identity timezone. */
export function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: getBytelightConfig().identity.timezone });
}
