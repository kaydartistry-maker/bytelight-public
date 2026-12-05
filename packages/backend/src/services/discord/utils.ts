// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Discord utility functions

import type { Message as DiscordMessage } from 'discord.js';
import { splitMessage } from '../split-message.js';
import { composeIncomingContent, stickerTokensFor } from './sticker-content.js';
import { STICKER_TOKEN, resolveStickerRef } from '../sticker-ref.js';
import { attachmentLabels } from './photo-sight.js';

/** Split a response into Discord-safe chunks (max 1900 chars). */
export function splitResponse(text: string, maxLength = 1900): string[] {
  return splitMessage(text, maxLength, 0.5);
}

// discord.js cleanContent reduces custom emotes <a:name:id> to :name:,
// dropping the id needed to render the emote image. Put the raw tokens back:
// each token from the raw content replaces the first matching :name: in the
// cleaned string, in order, so duplicates line up.
function restoreEmoteTokens(raw: string, cleaned: string): string {
  const tokens = raw.match(/<a?:\w+:\d{17,20}>/g);
  if (!tokens) return cleaned;
  // Walk left to right: each token goes back at the next :name: after the one
  // before it. Searching from the start every time would find the :name: inside
  // a token just put back, so the same emoji posted twice nested into garble.
  let result = cleaned;
  let from = 0;
  for (const token of tokens) {
    const name = token.slice(token.indexOf(':') + 1, token.lastIndexOf(':'));
    const short = `:${name}:`;
    const at = result.indexOf(short, from);
    if (at < 0) continue;
    result = result.slice(0, at) + token + result.slice(at + short.length);
    from = at + token.length;
  }
  return result;
}

/**
 * Outbound counterpart to restoreEmoteTokens: turn the `:name:` shorthand a
 * companion writes into the real Discord token — `<:name:id>` (static) or
 * `<a:name:id>` (animated) — for any `name` that exactly matches a known guild
 * custom emoji. Match is CASE-SENSITIVE (Discord emoji names are).
 *
 * Left untouched:
 *  - `:name:` whose name isn't a known guild emoji (Unicode shortcodes like
 *    `:smile:`, and byte-light sticker refs like `:companion_a_wink:`, both pass
 *    through — sticker refs require a `_` and are resolved by an independent
 *    exact-lookup pipeline (visual-blocks.ts), so only a genuine same-name
 *    collision could shadow one, same ambiguity Discord itself would have).
 *  - text already inside a complete token — the leading `<` (optionally `<a`)
 *    means a `:name:` sitting inside `<:name:id>` is never double-wrapped,
 *    because a bare-`:name:` match can't start with `<`.
 *
 * @param emojiIndex flat list of guild emojis; zero-length → identity.
 */
export function resolveEmoteShorthand(
  text: string,
  emojiIndex: Array<{ name: string; id: string; animated: boolean }>,
): string {
  if (!text || emojiIndex.length === 0) return text;
  // name → emoji (first wins on duplicate names across guilds).
  const byName = new Map<string, { id: string; animated: boolean }>();
  const byId = new Map<string, { name: string; animated: boolean }>();
  for (const e of emojiIndex) {
    if (!byName.has(e.name)) byName.set(e.name, { id: e.id, animated: e.animated });
    byId.set(e.id, { name: e.name, animated: e.animated });
  }
  // Repair complete tokens a companion typed by hand. A wrong animated flag
  // (<:name:id> on an animated emoji) or a stale id makes Discord show the
  // bare name, so a token we know is rewritten from the live catalog: by id
  // first, then by name. Tokens we don't know pass through as written.
  text = text.replace(/<(a?):([A-Za-z0-9_]+):(\d{17,20})>/g, (whole, _a: string, name: string, id: string) => {
    const known = byId.get(id);
    if (known) return known.animated ? `<a:${known.name}:${id}>` : `<:${known.name}:${id}>`;
    const named = byName.get(name);
    if (named) return named.animated ? `<a:${name}:${named.id}>` : `<:${name}:${named.id}>`;
    return whole;
  });
  // Match a bare :name:. The `(?<!<)` lookbehind skips a token's opening colon
  // (`<:name:...`), and the `(?![0-9]+>)` lookahead skips a token's middle colon
  // (`...:id>`) — together they leave complete <:name:id> / <a:name:id> tokens
  // untouched, so nothing is ever double-wrapped, while still allowing adjacent
  // shorthand like `:a::b:` (the shared middle colon is not `<`-prefixed).
  return text.replace(
    /(?<!<):([A-Za-z0-9_]+):(?![0-9]+>)/g,
    (whole, name: string) => {
      const emoji = byName.get(name); // case-sensitive exact match
      if (!emoji) return whole; // unknown name (unicode shortcode / sticker ref) — leave it
      return emoji.animated ? `<a:${name}:${emoji.id}>` : `<:${name}:${emoji.id}>`;
    },
  );
}

/**
 * Render a Discord message's text content with any stickers appended as
 * `<dsticker:<name>:<id>.<png|gif>>` tokens (sticker-content.ts). The
 * phone unfolds those into the sticker picture; the companion reads the name
 * inside. Sticker-only messages have empty text content — without the tokens
 * they'd store and display as empty strings, leaving the companion blind to
 * what was sent. This one value is the stored row, the judge's input and the
 * prompt, so the two can never drift apart.
 *
 * Lottie stickers have no image form. byte-light already named them, so a
 * Lottie sticker keeps its readable `[sticker: <Name>]` token rather than going silent.
 *
 * cleanContent resolves mentions to readable names but also reduces custom
 * emotes <a:name:id> to :name:, losing the id the frontend needs to render
 * the emote image off the Discord CDN, so restore the raw tokens afterwards.
 */
/** Discord's StickerFormatType.Lottie. */
const LOTTIE_STICKER_FORMAT = 3;

export function formatDiscordMessageContent(message: DiscordMessage): string {
  const text = restoreEmoteTokens(message.content, message.cleanContent || message.content || '');
  if (message.stickers.size === 0) return text;
  const lottie = [...message.stickers.values()]
    .filter(s => s.format === LOTTIE_STICKER_FORMAT)
    .map(s => `[sticker: ${s.name}]`);
  return composeIncomingContent(text, [...stickerTokensFor([message]), ...lottie]);
}

/**
 * Format Discord message history for agent context
 */
export function formatChannelHistory(messages: DiscordMessage[]): string {
  return messages.map(msg => {
    const time = msg.createdAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const author = msg.author.bot ? `[BOT] ${msg.author.username}` : msg.author.username;
    // Photos and files say what they are ([photo: snow.png], [file: a.pdf],
    // [gif], [link preview: ...]); the pictures themselves ride the turn
    // (photo-sight.ts roomPictureRefs).
    const text = formatDiscordMessageContent(msg);
    const labels = attachmentLabels(msg);
    const content = [text, ...labels].filter(Boolean).join(' ')
      || ((msg.attachments?.size ?? 0) > 0 ? '[attachment]' : '[embed]');
    return `[${time}] ${author}: ${content}`;
  }).join('\n');
}

/**
 * Drop the house's own sticker refs (`:pack_sticker:`) from a Discord reply.
 * They draw as pictures in the app, but Discord has no such picture and
 * would print the words. Run after resolveEmoteShorthand, so a name that is
 * a real Discord emoji has already become a token and is never touched here.
 * Anything the lookup does not recognise as a house sticker is left alone.
 */
export function stripHouseStickerRefs(
  text: string,
  lookup: (pack: string, name: string) => unknown | null,
): string {
  if (!text) return text;
  let changed = false;
  const out = text.replace(STICKER_TOKEN, (whole, body: string, offset: number, all: string) => {
    if (offset > 0 && all[offset - 1] === '<') return whole; // inside <:name:id>
    if (offset > 1 && all.slice(offset - 2, offset) === '<a') return whole;
    if (!resolveStickerRef(body, lookup)) return whole;
    changed = true;
    return '';
  });
  return changed ? out.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim() : text;
}

/**
 * Turn Discord user mentions (<@id>, <@!id>) into readable @names, for the
 * copy of a reply the app keeps. Discord itself gets the real mention; the
 * phone shows a name instead of a string of digits. Unknown ids are left as
 * they are (the phone hides bare mention tokens on its own).
 */
export function mentionsToNames(text: string, nameOf: (id: string) => string | null): string {
  if (!text || !text.includes('<@')) return text;
  return text.replace(/<@!?(\d{17,20})>/g, (whole, id: string) => {
    let name: string | null = null;
    try { name = nameOf(id); } catch { name = null; }
    return name ? `@${name}` : whole;
  });
}
