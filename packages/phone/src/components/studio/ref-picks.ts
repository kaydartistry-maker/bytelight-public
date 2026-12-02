// Who / where picks for a render. One list of reference drawers; each tap
// on a drawer cycles it: off -> person -> setting/prop -> off. People are
// cast (likeness); settings are places and things (a car, a bedroom)
// and are sent labelled as settings, never as people.

export type RefRole = 'off' | 'person' | 'setting';

/** Most settings / props one render carries (the house caps it too). */
export const MAX_SETTINGS = 3;

export interface RefPicks { people: string[]; settings: string[] }

export function refRole(slug: string, picks: RefPicks): RefRole {
  if (picks.people.includes(slug)) return 'person';
  if (picks.settings.includes(slug)) return 'setting';
  return 'off';
}

export interface CycleOptions {
  /** The drawer has a picture to send as a setting. */
  canBeSetting: boolean;
  /** Cap on people (Spellbook seats); none in Create. */
  maxPeople?: number;
  /** Settings already taken by something else (an uploaded setting picture). */
  settingsTaken?: number;
  maxSettings?: number;
}

/** The next state after one tap on a drawer. A step that has no room (or no
 *  picture for a setting) is skipped. */
export function cycleRefPick(picks: RefPicks, slug: string, opts: CycleOptions): RefPicks {
  const maxSettings = opts.maxSettings ?? MAX_SETTINGS;
  const settingRoom = opts.canBeSetting && picks.settings.length + (opts.settingsTaken ?? 0) < maxSettings;
  const people = picks.people.filter((s) => s !== slug);
  const settings = picks.settings.filter((s) => s !== slug);
  switch (refRole(slug, picks)) {
    case 'off':
      if (opts.maxPeople === undefined || picks.people.length < opts.maxPeople) return { people: [...people, slug], settings };
      return settingRoom ? { people, settings: [...settings, slug] } : picks;
    case 'person':
      return settingRoom ? { people, settings: [...settings, slug] } : { people, settings };
    case 'setting':
    default:
      return { people, settings };
  }
}

/** Drop a drawer from both lists (the small x on a collapsed chip). */
export function removeRefPick(picks: RefPicks, slug: string): RefPicks {
  return { people: picks.people.filter((s) => s !== slug), settings: picks.settings.filter((s) => s !== slug) };
}
