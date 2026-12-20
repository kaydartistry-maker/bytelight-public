// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import type { GeneratedImage } from './types';
import { gallerySides, type SoundSetup, type SoundWordsSet, type StudioSide } from './sound';

export function galleryItemToImage(item: any): GeneratedImage {
  const referenceDrawers = Array.isArray(item.referenceDrawers)
    ? item.referenceDrawers
    : Array.isArray(item.references)
      ? item.references
      : [];
  return {
    id: String(item.filename ?? item.id ?? ''),
    src: String(item.url ?? item.src ?? ''),
    prompt: typeof item.prompt === 'string' ? item.prompt : '',
    sourcePrompt: typeof item.sourcePrompt === 'string' ? item.sourcePrompt : undefined,
    styleId: typeof item.styleId === 'string' ? item.styleId : undefined,
    model: typeof item.model === 'string' && item.model ? item.model : 'gpt-image-2',
    backend: typeof item.backend === 'string' && item.backend ? item.backend : 'codex',
    width: Number(item.width) || 1024,
    height: Number(item.height) || 1024,
    timestamp: typeof item.createdAt === 'number'
      ? item.createdAt
      : new Date(item.createdAt ?? Date.now()).getTime(),
    folderId: typeof item.folderId === 'string' ? item.folderId : undefined,
    aspectRatio: typeof item.aspectRatio === 'string' ? item.aspectRatio : undefined,
    references: referenceDrawers,
    referenceDrawers,
    mediaType: item.mediaType === 'video' || item.mediaType === 'audio' ? item.mediaType : 'image',
    sound: item.sound && typeof item.sound === 'object' && typeof item.sound.room === 'string' ? item.sound as SoundSetup : undefined,
    words: item.words && typeof item.words === 'object' && (item.words.speech || item.words.lyrics) ? item.words as SoundWordsSet : undefined,
    threadId: typeof item.threadId === 'string' && item.threadId ? item.threadId : undefined,
    messageId: typeof item.messageId === 'string' && item.messageId ? item.messageId : undefined,
    threadName: typeof item.threadName === 'string' && item.threadName ? item.threadName : undefined,
  };
}

/**
 * The gallery route returns the whole gallery and takes no query, so folder and
 * subject views are cut from that one list here, the same two filters the
 * desktop Studio gallery applies.
 */
export function filterGallery(
  items: GeneratedImage[],
  folderId: string,
  subject: string,
  side: StudioSide | 'all' = 'all',
): GeneratedImage[] {
  return items.filter((image) =>
    // A video's separate tracks live in its take's Tracks drawer, not as tiles.
    image.sound?.part !== 'track'
    && (side === 'all' || gallerySides(image).includes(side))
    && (!folderId || image.folderId === folderId)
    && (!subject || (image.references ?? []).includes(subject)));
}

export async function copyStudioText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  textarea.remove();
}

/** The hearted list with one creation hearted or un-hearted, newest heart first. */
export function toggleFavorite(favorites: string[], id: string): string[] {
  return favorites.includes(id) ? favorites.filter((f) => f !== id) : [id, ...favorites];
}
