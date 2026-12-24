// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * A chat bubble's React key: the message id (plus the voice section when one
 * message splits into several voices). Never the list position: loading older
 * messages prepends to the list, and a position in the key remounted (and
 * re-animated) every bubble already on screen. Ids are de-duplicated on every
 * path that adds messages, and the date and room dividers already key by id.
 */
export function bubbleKey(messageId: string, voiceIndex?: number): string {
  return voiceIndex === undefined ? messageId : `${messageId}-v${voiceIndex}`;
}
