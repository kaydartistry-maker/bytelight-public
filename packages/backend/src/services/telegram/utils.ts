// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Telegram utility functions
import { splitMessage } from '../split-message.js';

/**
 * Split a response into Telegram-safe chunks (max 4096 chars).
 * Breaks at paragraph boundaries first, then line breaks, then spaces.
 */
export function splitResponse(text: string, maxLength = 4096): string[] {
  return splitMessage(text, maxLength, 0.3);
}
