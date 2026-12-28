// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Which apps are on in this house.
 *
 * Only what she turned off is kept (one row in the config table), so a house
 * that never touched this, and every app added later, is on. Turning one off
 * takes it off the screens, stops what it does on its own, and closes the
 * companions' way in. Nothing it holds is ever deleted.
 */
import { HOUSE_APPS, canTurnOff } from '@bytelight/shared';
import { getConfig, setConfig } from './db/config.js';

export const APPS_OFF_KEY = 'house.apps_off';

export function appsOff(): string[] {
  try {
    const raw = JSON.parse(getConfig(APPS_OFF_KEY) || '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string' && canTurnOff(id)) : [];
  } catch {
    return []; // no database yet, or an unreadable row: everything is on
  }
}

export const isAppOn = (id: string): boolean => !appsOff().includes(id);

/** Returns what is off now, or null for an app that can't be turned off. */
export function setAppOn(id: string, on: boolean): string[] | null {
  if (!canTurnOff(id)) return null;
  const off = new Set(appsOff());
  if (on) off.delete(id); else off.add(id);
  const next = HOUSE_APPS.map((a) => a.id).filter((a) => off.has(a));
  setConfig(APPS_OFF_KEY, JSON.stringify(next));
  return next;
}

/** What a companion is told when they reach for one that is off. */
export function offNotice(id: string): string {
  const name = HOUSE_APPS.find((a) => a.id === id)?.name ?? id;
  return `${name} is turned off in this house. Their person can turn it back on in Settings.`;
}
