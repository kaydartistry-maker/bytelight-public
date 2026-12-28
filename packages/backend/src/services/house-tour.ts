// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Where she is on the house tour. Kept on the house, so she can stop on the
 * phone and pick it up on the laptop. No row means nobody has offered it.
 */
import { stopAfter, stopAt, TOUR_STOPS } from '@bytelight/shared';
import { getConfig, setConfig } from './db/config.js';

export const TOUR_KEY = 'house.tour';

export interface TourSpot { status: 'open' | 'done'; at: string }

export function tourSpot(): TourSpot | null {
  try {
    const raw = JSON.parse(getConfig(TOUR_KEY) || 'null') as Partial<TourSpot> | null;
    if (!raw || (raw.status !== 'open' && raw.status !== 'done')) return null;
    return { status: raw.status, at: stopAt(raw.at).id };
  } catch {
    return null;
  }
}

const save = (spot: TourSpot): TourSpot => { setConfig(TOUR_KEY, JSON.stringify(spot)); return spot; };

/** From the top: the first time, or "Take the tour again". */
export const startTour = (): TourSpot => save({ status: 'open', at: TOUR_STOPS[0].id });

export const goToStop = (id: string): TourSpot => save({ status: 'open', at: stopAt(id).id });

/** Done with this stop: on to the next, or the end. */
export function finishStop(id: string): TourSpot {
  const next = stopAfter(stopAt(id).id);
  return save(next ? { status: 'open', at: next.id } : { status: 'done', at: stopAt(id).id });
}
