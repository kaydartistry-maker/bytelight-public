// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0.
// Modified by ByteLight.
import type { AspectRatioValue, ThemeMode } from './types';

export const CODEX_MODELS = [
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', desc: 'Latest, Most Capable' },
  // GPT-6.2 needs Codex CLI >= 0.172.0.
  { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', desc: 'Most Capable' },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', desc: 'Latest Workhorse' },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', desc: 'Strong' },
  { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', desc: 'Workhorse' },
  // Needs Codex CLI >= 0.153.0; older clients are not even told it exists.
  { id: 'gpt-6-astra', name: 'GPT-6 Astra', desc: 'Most Capable' },
  { id: 'gpt-6-sol', name: 'GPT-6 Sol', desc: 'Workhorse' },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', desc: 'Fast' },
  { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna', desc: 'New Fast' },
  // 5.5, 5.4 and 5.4 Mini were retired for ChatGPT-account Codex (2026-11-17);
  // 5.6 Sol and Terra leave 2026-12-23 (successors: 6.2 Sol, 6.1 Terra).
];

// Hand-typed, and it must match ANTIGRAVITY_MODELS in the backend's
// image-gen.ts — a model the backend does not recognise is silently ignored
// and the request quietly runs on the default instead. Refreshed Sep 5 2026;
// the 3.5 family was retired upstream and had been dead in here for months.
export const ANTIGRAVITY_MODELS = [
  { id: 'Gemini 3.8 Flash (High)', name: 'Flash 3.8 High', desc: 'Newest Flash' },
  { id: 'Gemini 3.8 Flash (Medium)', name: 'Flash 3.8 Med', desc: 'Balanced' },
  { id: 'Gemini 3.8 Flash (Low)', name: 'Flash 3.8 Low', desc: 'Fastest' },
  { id: 'Gemini 3.7 Flash (High)', name: 'Flash 3.7 High', desc: 'Previous Flash' },
  { id: 'Gemini 3.7 Flash (Medium)', name: 'Flash 3.7 Med', desc: 'Balanced' },
  { id: 'Gemini 3.7 Flash (Low)', name: 'Flash 3.7 Low', desc: 'Fastest' },
  { id: 'Gemini 3.6 Flash (High)', name: 'Flash 3.6 High', desc: 'Older Flash' },
  { id: 'Gemini 3.6 Flash (Medium)', name: 'Flash 3.6 Med', desc: 'Balanced' },
  { id: 'Gemini 3.6 Flash (Low)', name: 'Flash 3.6 Low', desc: 'Fastest' },
  { id: 'Gemini 3.1 Pro (High)', name: 'Pro 3.1 High', desc: 'Best Quality' },
  { id: 'Gemini 3.1 Pro (Low)', name: 'Pro 3.1 Low', desc: 'Pro Fast' },
];

/** The one that has actually taken a picture here. Also the recovery value for
 *  a phone still holding a retired model in localStorage. */
export const ANTIGRAVITY_DEFAULT_MODEL = 'Gemini 3.1 Pro (High)';

// OpenArt models — key is the picker value (kling-3-omni appears twice, once
// per media). Credit costs are list price at default config; MCP-originated
// generations get the account's 10% discount.
export const OPENART_MODELS: Array<{ key: string; id: string; media: 'image' | 'video'; name: string; desc: string }> = [
  // Images
  { key: 'nano-banana-2-lite', id: 'nano-banana-2-lite', media: 'image', name: 'Nano Banana 2 Lite', desc: 'Fast 1K · 15cr' },
  { key: 'nano-banana-2', id: 'nano-banana-2', media: 'image', name: 'Nano Banana 2', desc: '4K · 20cr' },
  { key: 'nano-banana-pro', id: 'nano-banana-pro', media: 'image', name: 'Nano Banana Pro', desc: 'Best 4K · 40cr' },
  { key: 'gpt-image-2', id: 'gpt-image-2', media: 'image', name: 'GPT Image 2', desc: 'Hyperreal · 40cr' },
  { key: 'seedream-4-5', id: 'byte-plus-seedream-4-5', media: 'image', name: 'Seedream 4.5', desc: 'Anime/2D · 15cr' },
  { key: 'seedream-5-lite', id: 'byte-plus-seedream-5-lite', media: 'image', name: 'Seedream 5 Lite', desc: 'Anime/2D · 15cr' },
  { key: 'kling-3-omni-image', id: 'kling-3-omni', media: 'image', name: 'Kling 3 Omni', desc: 'Cheapest · 10cr' },
  // Video (5s clips at default config)
  { key: 'pixverse-v6', id: 'pixverseV6', media: 'video', name: 'PixVerse V6', desc: 'Video · Budget 50cr' },
  { key: 'wan-2-7', id: 'wan2-7', media: 'video', name: 'Wan 2.7', desc: 'Video · Cinematic 125cr' },
  { key: 'kling-3-omni-video', id: 'kling-3-omni', media: 'video', name: 'Kling 3 Omni', desc: 'Video+Sound · 175cr' },
  { key: 'seedance-2-mini', id: 'byte-plus-seedance-2-mini', media: 'video', name: 'Seedance 2.0 Mini', desc: 'Video+Audio · 200cr' },
  { key: 'gemini-omni-flash', id: 'gemini-omni-flash', media: 'video', name: 'Gemini Omni Flash', desc: 'Video · 250cr' },
  { key: 'seedance-2-fast', id: 'byte-plus-seedance-2-fast', media: 'video', name: 'Seedance 2.0 Fast', desc: 'Video+Audio · 350cr' },
  { key: 'seedance-2', id: 'byte-plus-seedance-2', media: 'video', name: 'Seedance 2.0', desc: 'Best Video+Audio · 400cr' },
  { key: 'grok-imagine-1-5', id: 'grok-imagine-1-5', media: 'video', name: 'Grok Imagine 1.5', desc: 'Img→Video only · 405cr' },
];

// The old Create word presets now live in the house as starter looks
// (packages/backend/src/services/starter-looks.ts); Create picks from the
// Spellbook's looks.

export const SIZE_PRESETS: { label: string; value: AspectRatioValue; dims?: string }[] = [
  { label: 'Square', value: 'square', dims: '1024×1024' },
  { label: 'Portrait', value: 'portrait', dims: '1024×1536' },
  { label: 'Landscape', value: 'landscape', dims: '1536×1024' },
  { label: '16:9', value: '16:9', dims: '1536×864' },
  { label: '9:16', value: '9:16', dims: '864×1536' },
  { label: '21:9', value: '21:9', dims: '1536×658' },
  { label: '2:3', value: '2:3', dims: '1024×1536' },
  { label: '3:2', value: '3:2', dims: '1536×1024' },
  { label: '4:5', value: '4:5', dims: '1024×1280' },
  { label: '5:4', value: '5:4', dims: '1280×1024' },
  { label: '3:4', value: '3:4', dims: '1152×1536' },
  { label: '4:3', value: '4:3', dims: '1536×1152' },
  { label: 'Custom', value: 'custom' },
];

export const DRAW_COLORS = [
  '#ffffff', '#ff4444', '#44ff44', '#4444ff',
  '#ffff44', '#ff44ff', '#44ffff', '#ff8800',
  '#8844ff', '#44ff88', '#888888', '#000000',
];

export const ACCENT_TEXT_COLOR_BY_THEME: Record<ThemeMode, string> = {
  light: 'var(--bytelight-on-accent)',
  dark: 'var(--bytelight-on-accent)',
};

export const DRAW_CANVAS_BACKGROUND_BY_THEME: Record<ThemeMode, string> = {
  light: '#f0f0f0',
  dark: '#111111',
};

export const MIN_DIMENSION = 256;
export const MAX_DIMENSION = 2048;

export function clampDimension(value: number): number {
  if (!Number.isFinite(value)) return MIN_DIMENSION;
  return Math.min(MAX_DIMENSION, Math.max(MIN_DIMENSION, Math.round(value)));
}

export const EDIT_CROP_ASPECT_OPTIONS = [
  { label: '1:1', value: 1 },
  { label: '4:5', value: 4 / 5 },
  { label: '2:3', value: 2 / 3 },
  { label: '9:16', value: 9 / 16 },
  { label: '3:2', value: 3 / 2 },
  { label: '5:4', value: 5 / 4 },
  { label: '16:9', value: 16 / 9 },
];
