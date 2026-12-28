// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The three Bubbles switches as the chat draws them (F30): faces, names and
// edges, read from the theme through bubble-look.ts. Every value here comes
// from the house's own roster and theme, so a fork with other companions and
// other colors gets the same switches with nothing to change. With all three
// switches as they start, the chat looks exactly as it always has. Pure.

import type { BubbleLook } from './bubble-look';

export type BubbleSwitch = 'faces' | 'names' | 'edges';

/** The theme field each switch is kept in. */
export const SWITCH_FIELD = {
  faces: 'bubbleFaces',
  names: 'bubbleNames',
  edges: 'bubbleEdges',
} as const satisfies Record<BubbleSwitch, string>;

/** The theme patch that flips one switch. */
export function flipSwitch(look: BubbleLook, which: BubbleSwitch): Record<string, boolean> {
  return { [SWITCH_FIELD[which]]: !look[which] };
}

/** A companion's or the owner's face beside their bubble. A guest's face
 *  always shows: it is how the operator tells a visitor from the household. */
export function showsFace(look: BubbleLook, who: 'companion' | 'owner' | 'guest'): boolean {
  return who === 'guest' ? true : look.faces;
}

/** The indent that lines a faceless row up with the bubbles beside faces,
 *  or nothing once the faces are off. */
export function railIndent(look: BubbleLook): string {
  return look.faces ? 'ml-[38px]' : '';
}

/** A companion's name over the first of their bubbles, when Names is on. */
export function showsNameOver(look: BubbleLook, isGroupFirst: boolean): boolean {
  return look.names && isGroupFirst;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** The bubble's border in the companion's own color, when Edges is on and
 *  the house has a color for them; otherwise the theme's border stays. */
export function edgeStyle(look: BubbleLook, color: string | null | undefined): { borderColor: string } | undefined {
  if (!look.edges || !color || !HEX.test(color.trim())) return undefined;
  return { borderColor: color.trim() };
}

/** The name to show: the house's own display name for them, never a fixed list. */
export function displayNameFor(face: { display_name?: string | null } | undefined, speaker: string): string {
  const name = face?.display_name?.trim();
  return name || speaker;
}
