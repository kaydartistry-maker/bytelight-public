// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Shared date helpers pinned to the companion's configured timezone.
import { getBytelightConfig } from '../config.js';

/** Today's date as YYYY-MM-DD in the configured identity timezone. */
export function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: getBytelightConfig().identity.timezone });
}

/** The moment a calendar day (YYYY-MM-DD) begins in a timezone, or null when it isn't a real day. */
export function startOfDay(day: string, timeZone: string = getBytelightConfig().identity.timezone): Date | null {
  const utc = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== day) return null;
  // How far that zone's clock is from UTC at a given moment.
  const ahead = (at: number) => new Date(`${new Date(at).toLocaleString('sv-SE', { timeZone }).replace(' ', 'T')}Z`).getTime() - at;
  // Asked twice, so a clock change that same night doesn't move the answer.
  const guess = utc.getTime() - ahead(utc.getTime());
  return new Date(utc.getTime() - ahead(guess));
}
