// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What a companion should know when the words came from a voice call. Without
// it a call reads like any typed message, and gets a page read out in answer.

/** True for a turn the phone's call screen sent (VoiceModeOverlay.tsx). A dictated message is an ordinary message. */
export function saidOnCall(msg: { contentType?: string; metadata?: unknown }): boolean {
  if ((msg.contentType ?? 'text') !== 'text' || !msg.metadata || typeof msg.metadata !== 'object') return false;
  return (msg.metadata as { source?: unknown }).source === 'voice_mode';
}

/** One line ahead of the words, for whoever answers. Never shown in the chat. */
export function callAside(userName: string): string {
  return `[${userName} is on a live voice call with you. These words were spoken, and your answer is spoken back out loud. Have a real conversation, the way you would in person: a quick line gets a quick line, a real question gets a real answer, and ${userName} gets room to answer back. No lists, links, tables or headings.]`;
}
