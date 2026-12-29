// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Speaker splitting for chat bubbles — the visual twin of the backend voice
// engine's stitcher (packages/backend/src/services/voice.ts splitByCompanion).
// It reads the same markers (🔷 Companion A / 🔶 Companion B, with or without bold/colon)
// and slices a mixed companion message into per-speaker chunks so each renders
// in its own bubble.
//
// Adapted to byte-light's companions and marker set.
//
// DELIBERATE VISUAL/AUDIO DIVERGENCE: the TTS router (voice.ts) defaults any
// leading unmarked text to Companion A's VOICE — audio has to pick a throat. Here,
// by design, leading unmarked text renders as a neutral
// 'fallback' narration bubble (✨) instead, because a visual bubble CAN stay
// unattributed. The two systems read the exact same markers, so wherever a
// bold header exists the visual split and the audio split agree. The names come
// from the house's companions on both sides; the bubbles are stricter about a
// name in the middle of a sentence (see marksMidLine and loosePatterns).

import { COMPANIONS, matchSpeakerLabel, namedSpeakers, type LabelCompanion } from './speaker-label.js';

/** The house's companions as the splitters read them; the emoji is optional. */
export type SpeakerRoster = ReadonlyArray<LabelCompanion & { emoji?: string | null }>;

// 'companion-c' (Slice 4A): remote-node companion attributed by message.companion_id,
// never by text markers — his messages arrive whole from his own sovereign
// backend and render as one bubble under his identity.
// Any other string is a companion from the house's own roster (a slug), so a
// house whose companions are named something else still gets faces.
export type SpeakerId = 'companion-a' | 'companion-b' | 'companion-c' | 'fallback' | (string & {});

export interface SpeakerSegment {
  speaker: SpeakerId;
  text: string;
}

// WHOLESALE PORT, 2026-09-22. This used to be one long alternation copied from
// the audio stitcher and kept in sync by hand. Hand-sync failed: the house began
// writing `**🔷 Companion A —**`, no alternative covered a trailing dash, the header
// failed to match as a whole, and the only thing left that matched was the bare
// 🔷 inside it — one character in. That stranded the opening `**` as its own
// narration bubble and pushed `Companion A —**` into the top of the speaker's text.
//
// The rule that decides whether a label names a companion now lives in
// speaker-label.ts, lifted from the reader (voice-speaker-split.ts) and imported
// by both. Two copies of a rule drift; one does not.
//
// What stays different here is the SCAN, and deliberately: the reader demands a
// bold header own its whole line, which it can afford because it only ever sees
// freshly written replies. The phone renders history — thousands of stored
// messages put the header inline ahead of the text — so it finds markers inline
// and hands each candidate to the shared rule.
//
// Accepted, unchanged: **Companion A**, **Companion A:**, **🔷 Companion A**, **Companion A 🔷**,
// 🔷 **Companion A**, 🔷 Companion A:, Companion A 🔷, bare 🔷 — same for Companion B/🔶. Newly accepted:
// **🔷 Companion A —** and **🔶 Companion B — the ledger**.

/** A bold span on one line: the only place a name-without-emoji is a header. */
const BOLD_SPAN_RE = /\*\*([^*\n]+?)\*\*/g;
/** The sigils the placeholder pair wrote, alone or beside their names. */
const LEGACY_SIGILS: Readonly<Record<string, string>> = { 'companion-a': '🔷', 'companion-b': '🔶' };

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface LoosePattern {
  re: RegExp;
  speaker: SpeakerId;
}

/**
 * The older unbolded forms, `Name:` and `Name 🔷`, for each companion.
 *
 * With only two placeholder names these could be matched anywhere. Real names
 * turn up in ordinary talk ("so I told Ivy: stop", "night, Ivy 🌿"), so a real
 * name must open its line. A companion's own emoji alone is never a header for
 * the same reason. The placeholder pair keeps its old reach, bare sigils
 * included, in the houses that have it.
 */
function loosePatterns(roster?: SpeakerRoster | null): LoosePattern[] {
  const house: SpeakerRoster = roster && roster.length > 0 ? roster : COMPANIONS;
  const legacyHouse = house.some((c) => c.slug in LEGACY_SIGILS);
  const out: LoosePattern[] = [];

  if (legacyHouse) {
    for (const old of COMPANIONS) {
      const sigil = LEGACY_SIGILS[old.slug];
      const name = escapeRe(old.display_name);
      out.push({ re: new RegExp(`(?:${sigil}?\\s*${name}:|${name}\\s*:?\\s*${sigil}|${sigil})`, 'gu'), speaker: old.slug });
    }
  }
  for (const { name, companion } of namedSpeakers(house)) {
    const sigils = [(companion as SpeakerRoster[number]).emoji, LEGACY_SIGILS[companion.slug]]
      .filter((e): e is string => !!e)
      .map(escapeRe);
    const n = escapeRe(name);
    const before = sigils.length ? `(?:(?:${sigils.join('|')})[^\\S\\n]*)?` : '';
    const after = sigils.length ? `|${n}[^\\S\\n]*:?[^\\S\\n]*(?:${sigils.join('|')})` : '';
    out.push({ re: new RegExp(`^(?:${before}${n}:${after})`, 'gmu'), speaker: companion.slug });
  }
  return out;
}

/** True when nothing but white space or a sigil sits before `at` on its line. */
function opensLine(input: string, at: number): boolean {
  const lineStart = input.lastIndexOf('\n', at - 1) + 1;
  const before = input.slice(lineStart, at).trim();
  return before.length <= 8 && !/[\p{L}\p{N}*]/u.test(before);
}

/** Mid-line, a bold name alone is emphasis ("ask **Ivy** about it"). It takes
 *  a sigil in front, or a colon or dash after, to be a header there. */
function marksMidLine(label: string): boolean {
  const t = label.trim();
  return /^[^\p{L}\p{N}]/u.test(t) || /\s[—–-]|[—–-]$|:/.test(t) || /[^\p{L}\p{N}\p{P}\s]\s*$/u.test(t);
}

/**
 * A sigil sitting just outside the bold — `🔷 **Companion A**`. Matched by shape, not
 * configuration, exactly as the reader does it. Anchored to the start of the
 * line for the same reason the reader anchors its drift form to a whole line:
 * without that, the full stop ending the previous sentence is itself a
 * non-alphanumeric character sitting before the bold, and gets swallowed into
 * the marker — costing the sentence its period.
 */
const LEADING_SIGIL_RE = /(?:^|\n)([^\p{L}\p{N}\n*]{1,8})\s*$/u;

interface Marker {
  index: number;
  len: number;
  speaker: SpeakerId;
}

/** Code, fenced or inline. `Name:` in there is code, not someone speaking. */
const CODE_RE = /^[^\S\n]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[^\S\n]*\1[^\S\n]*$|`[^`\n]+`/gm;

/** Every marker in the text, ordered, non-overlapping, longest-first on ties. */
function findMarkers(input: string, roster?: SpeakerRoster | null): Marker[] {
  const found: Marker[] = [];

  // Bold headers first — they are the specific form and may contain a loose
  // marker inside them (`**🔷 Companion A —**` contains a bare 🔷), so a bold match
  // must win the ground it covers.
  const bold = new RegExp(BOLD_SPAN_RE);
  let m: RegExpExecArray | null;
  while ((m = bold.exec(input)) !== null) {
    const companion = matchSpeakerLabel(m[1], roster);
    if (!companion) continue;
    if (!opensLine(input, m.index) && !marksMidLine(m[1])) continue;
    let index = m.index;
    let len = m[0].length;
    // Pull a sigil sitting immediately before the bold into the marker, so it
    // is consumed rather than left behind as narration.
    const before = input.slice(0, m.index);
    const sigil = before.match(LEADING_SIGIL_RE);
    if (sigil && sigil.index !== undefined) {
      const start = sigil.index + (sigil[0].startsWith('\n') ? 1 : 0);
      len += m.index - start;
      index = start;
    }
    found.push({ index, len, speaker: companion.slug as SpeakerId });
  }

  const covered = (at: number, end: number): boolean =>
    found.some(f => at < f.index + f.len && end > f.index);

  for (const { re, speaker } of loosePatterns(roster)) {
    while ((m = re.exec(input)) !== null) {
      if (re.lastIndex === m.index) { re.lastIndex++; continue; }
      if (covered(m.index, m.index + m[0].length)) continue;
      found.push({ index: m.index, len: m[0].length, speaker });
    }
  }

  const code = [...input.matchAll(CODE_RE)].map((c) => [c.index, c.index + c[0].length]);
  return found
    .filter((f) => !code.some(([from, to]) => f.index >= from && f.index < to))
    .sort((a, b) => a.index - b.index);
}

/** Split a companion message into ordered per-speaker segments. Single-speaker or
 *  unmarked messages return a single segment (the unmarked one as 'fallback').
 *  `roster` is the house's companions: their names are the headers. */
export function splitBySpeaker(input: string, roster?: SpeakerRoster | null): SpeakerSegment[] {
  if (!input) return [];

  const markers = findMarkers(input, roster);

  const out: SpeakerSegment[] = [];
  const push = (speaker: SpeakerId, text: string) => {
    const t = text.trim();
    if (t) out.push({ speaker, text: t });
  };

  if (markers.length === 0) {
    push('fallback', input);
    return out;
  }

  // Leading narration before the first marker → fallback (see divergence note).
  if (markers[0].index > 0) push('fallback', input.slice(0, markers[0].index));

  for (let i = 0; i < markers.length; i++) {
    const start = markers[i].index + markers[i].len;
    const end = i + 1 < markers.length ? markers[i + 1].index : input.length;
    // Merge consecutive same-speaker chunks (e.g. a bare 🔷 then text) so we
    // don't spawn an empty extra bubble.
    const prev = out[out.length - 1];
    const slice = input.slice(start, end).trim();
    if (!slice) continue;
    if (prev && prev.speaker === markers[i].speaker) {
      prev.text += '\n\n' + slice;
    } else {
      out.push({ speaker: markers[i].speaker, text: slice });
    }
  }

  return out.length ? out : [{ speaker: 'fallback', text: input.trim() }];
}

// --- Interleaved (text + thinking/tool) splitting --------------------------

/**
 * When only one companion lives in the house, a reply filed under the house
 * itself is theirs, name line or not. Null when two or more live here, and for
 * a reply stamped by anyone else.
 */
export function soloSpeakerFor(
  companionId: string | null | undefined,
  residents: readonly string[],
  brain: string,
): SpeakerId | null {
  if (residents.length !== 1) return null;
  return !companionId || companionId === brain ? residents[0] : null;
}

/** Rows nobody is named on, given to the house's one companion. */
export function givenTo<R extends object>(rows: R[], solo: SpeakerId | null): R[] {
  return solo ? rows.map((r) => ('speaker' in r && r.speaker === 'fallback' ? { ...r, speaker: solo } : r)) : rows;
}

/** A speaker-attributed text bubble inside an interleaved message. */
export interface InterleavedTextRow {
  kind: 'text';
  speaker: SpeakerId;
  text: string;
}

/** A thinking/tool chip, carrying the original segment and its index (the
 *  index keys the renderer's expand/collapse state). */
export interface InterleavedChipRow<T> {
  kind: 'chip';
  index: number;
  segment: T;
}

export type InterleavedRow<T> = InterleavedTextRow | InterleavedChipRow<T>;

/**
 * Split an interleaved segment list (text woven with thinking/tool chips)
 * into ordered speaker rows. Each text segment runs through splitBySpeaker,
 * and speaker continuity carries ACROSS chips: an unmarked text chunk after a
 * chip continues the PREVIOUS speaker instead of resetting to fallback — only
 * text before the first marker in the whole message renders as 'fallback'
 * narration. Consecutive same-speaker text with no chip between merges into
 * one row; non-text segments pass through as chip rows in order.
 */
/**
 * The one speaker a whole message belongs to, from the house's companion
 * stamp — or null when it should be split by its speaker headers (the shared
 * lane's 'companion-a-b', or no stamp at all). Mirrors the web client's
 * remoteCompanionId.
 */
export function wholeSpeakerFor(
  companionId: string | null | undefined,
  roster?: ReadonlyArray<{ slug: string }>,
): SpeakerId | null {
  if (!companionId) return null;
  if (companionId === 'companion-a' || companionId === 'companion-b' || companionId === 'companion-c') return companionId;
  // A stamp naming a companion on this house's roster is that companion, so a
  // house's own companions draw whole with their faces, whatever they're named.
  if (companionId !== 'fallback' && roster?.some((c) => c.slug === companionId)) return companionId;
  return null;
}

/**
 * Interleaved rows for a message that is ALL one speaker: every text segment
 * is his (no header splitting), chips keep their place between them.
 */
export function interleavedAs<T extends { type: string; content?: string }>(
  segments: readonly T[],
  speaker: SpeakerId,
): InterleavedRow<T>[] {
  const out: InterleavedRow<T>[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.type !== 'text') {
      out.push({ kind: 'chip', index: i, segment: seg });
      continue;
    }
    const text = (seg.content ?? '').trim();
    if (!text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.kind === 'text' && prev.speaker === speaker) prev.text += '\n\n' + text;
    else out.push({ kind: 'text', speaker, text });
  }
  return out;
}

export function splitInterleaved<T extends { type: string; content?: string }>(
  segments: readonly T[],
  roster?: SpeakerRoster | null,
): InterleavedRow<T>[] {
  const out: InterleavedRow<T>[] = [];
  let current: SpeakerId = 'fallback';

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.type !== 'text') {
      out.push({ kind: 'chip', index: i, segment: seg });
      continue;
    }
    const pieces = splitBySpeaker(seg.content ?? '', roster);
    for (let p = 0; p < pieces.length; p++) {
      // splitBySpeaker only yields 'fallback' as a leading unmarked piece —
      // once someone has spoken, that piece is a continuation, not narration.
      const speaker: SpeakerId =
        p === 0 && pieces[p].speaker === 'fallback' && current !== 'fallback'
          ? current
          : pieces[p].speaker;
      const prev = out[out.length - 1];
      if (prev && prev.kind === 'text' && prev.speaker === speaker) {
        prev.text += '\n\n' + pieces[p].text;
      } else {
        out.push({ kind: 'text', speaker, text: pieces[p].text });
      }
      current = speaker;
    }
  }

  return out;
}

export const AVATAR: Record<string, string> = {
  'companion-a': '🔷',
  'companion-b': '🔶',
  'companion-c': '🗓️',
  fallback: '✨',
  user: '🖤',
};
