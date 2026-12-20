// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Modified by ByteLight.
// The game-room conversation rail, lifted whole out of the Fleet Room
// (BattleshipGame.tsx) so Doubles & Dice can show its own room the same way.
// The Fleet Room's words are the defaults; another room passes its own.
import { themeInk } from '../../lib/theme-ink';
import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { isStickerImage, StickerImage, stickersToMarkdown, useStickerPacks } from '../RichWords';
import type { Message as PhoneMessage } from '../../types';
import { OWNER_SIGIL, getOwnerAvatar, type HouseCompanion } from '../../lib/house';
import { cn } from '../../lib/utils';
import { railVoiceSections } from '../../lib/rail-voices';

// The same solid panel fill the Fleet Room paints with.
const PANEL_SURFACE = 'var(--custom-panelBg, var(--bytelight-surface-strong))';
const PANEL_SURFACE_STRONG = 'var(--custom-panelBg, var(--bytelight-surface-strong))';
const PANEL_BORDER = 'var(--custom-panelBorder, var(--bytelight-border))';
const PANEL_TEXT = 'var(--bytelight-text)';
const PANEL_TEXT_MUTED = 'var(--bytelight-text-muted)';

/** One line in a game room, as the backend hands it over. */
export interface RailMessage {
  id: string;
  role: 'user' | 'companion' | 'system';
  content: string;
  companionSlug: string | null;
  createdAt: string;
}

export function RailAvatar({
  companion,
  owner = false,
  accent,
  className,
}: {
  companion?: HouseCompanion | null;
  owner?: boolean;
  accent?: string;
  className?: string;
}) {
  // The owner's own face reaches this rail too. It used to draw a fixed sigil no matter
  // what they had set, so the Fleet Room was the one room they weren't in.
  const mine = owner ? getOwnerAvatar() : {};
  const ring = owner
    ? mine.color || accent || 'var(--bytelight-accent)'
    : companion?.color || PANEL_TEXT_MUTED;
  const src = owner ? mine.url : companion?.avatar_url;
  return (
    <div
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 text-sm shadow-lg',
        className,
      )}
      style={{ backgroundColor: PANEL_SURFACE, borderColor: ring }}
      aria-hidden="true"
    >
      {src
        ? <img src={src} alt="" className="h-full w-full object-cover" />
        : <span>{owner ? OWNER_SIGIL : companion?.emoji || '✦'}</span>}
    </div>
  );
}

export function RailMarkdown({ children }: { children: string }) {
  // Our stickers are pictures in the Fleet Room too, not their codes (RichWords.tsx).
  useStickerPacks();
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkBreaks]}
      components={{
        p: ({ children: content }) => <p className="my-0 leading-6">{content}</p>,
        em: ({ children: content }) => <em className="opacity-80">{content}</em>,
        strong: ({ children: content }) => <strong className="font-semibold">{content}</strong>,
        ul: ({ children: content }) => <ul className="my-1 list-disc pl-5">{content}</ul>,
        ol: ({ children: content }) => <ol className="my-1 list-decimal pl-5">{content}</ol>,
        code: ({ children: content }) => (
          <code className="rounded px-1 py-0.5 text-[13px]" style={{ backgroundColor: PANEL_SURFACE_STRONG }}>
            {content}
          </code>
        ),
        img: ({ src, alt }) => (isStickerImage(alt) ? <StickerImage src={typeof src === 'string' ? src : undefined} alt={alt} /> : <img src={typeof src === 'string' ? src : undefined} alt={alt ?? ''} className="max-w-full rounded-lg" />),
      }}
    >
      {stickersToMarkdown(children)}
    </ReactMarkdown>
  );
}

// Memoized on purpose: every message in the rail is parsed through ReactMarkdown,
// so without this the chat input re-parses the whole conversation on every keystroke
// and typing visibly lags behind the letters.
export const RailConversation = React.memo(function RailConversation({
  messages,
  companions,
  pending,
  scrollRef,
  accent,
  emptyText = 'The chart table is suspiciously civilized. Say something and ruin that.',
  pendingText = 'The companions are at the chart table',
}: {
  messages: RailMessage[];
  companions: HouseCompanion[];
  pending: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  accent: string;
  /** What an empty room says. */
  emptyText?: string;
  /** What shows while we are answering. */
  pendingText?: string;
}) {
  return (
    <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 scrollbar-hide">
      {messages.length === 0 && !pending && (
        <div
          className="flex min-h-40 items-center justify-center rounded-[calc(22px*var(--shape-scale,1))] border border-dashed px-6 text-center text-[14px] leading-6"
          style={{ borderColor: PANEL_BORDER, color: PANEL_TEXT }}
        >
          {emptyText}
        </div>
      )}
      {messages.map((message) => {
        if (message.role === 'system') {
          return (
            <div
              key={message.id}
              className="mx-auto max-w-[92%] rounded-[var(--shape-control)] border px-4 py-2 text-center text-[13px] leading-5"
              style={{
                backgroundColor: PANEL_SURFACE_STRONG,
                borderColor: PANEL_BORDER,
                color: PANEL_TEXT,
              }}
            >
              {message.content}
            </div>
          );
        }

        if (message.role === 'user') {
          return (
            // Avatar at the TOP beside a pointed top corner, and body text at
            // 14 — the messages app's shape, so both rails read the same way.
            <div key={message.id} className="flex items-start justify-end gap-2 pl-8">
              <div
                className="max-w-[82%] rounded-[calc(20px*var(--shape-scale,1))] rounded-tr-none border px-4 py-3 text-[14px]"
                style={{
                  backgroundColor: `color-mix(in srgb, ${accent} 18%, var(--bytelight-surface-strong))`,
                  borderColor: `color-mix(in srgb, ${accent} 42%, ${PANEL_BORDER})`,
                  color: PANEL_TEXT,
                }}
              >
                <RailMarkdown>{message.content}</RailMarkdown>
              </div>
              <RailAvatar owner accent={accent} className="mt-0.5" />
            </div>
          );
        }

        const phoneMessage: PhoneMessage = {
          id: message.id,
          timestamp: message.createdAt,
          direction: 'outbound',
          content: message.content,
          read: 1,
          companionSlug: message.companionSlug || undefined,
        };
        const sections = railVoiceSections(phoneMessage, companions);

        return (
          <div key={message.id} className="space-y-2">
            {sections.map((section, index) => {
              const voice = section.voice as HouseCompanion | null;
              return (
                <div key={`${message.id}-${index}`} className="flex items-start gap-2 pr-6">
                  <RailAvatar companion={voice} className="mt-0.5" />
                  <div
                    className="max-w-[84%] rounded-[calc(20px*var(--shape-scale,1))] rounded-tl-none border px-4 py-3 text-[14px]"
                    style={{
                      backgroundColor: PANEL_SURFACE,
                      borderColor: `color-mix(in srgb, ${voice?.color || PANEL_TEXT_MUTED} 28%, ${PANEL_BORDER})`,
                      color: PANEL_TEXT,
                    }}
                  >
                    {voice && (
                      <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-[.12em]" style={{ color: themeInk(voice.slug, voice.color) }}>
                        {voice.display_name}
                      </div>
                    )}
                    <RailMarkdown>{section.content}</RailMarkdown>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}

      {pending && (
        <div className="flex items-center gap-3 py-2 pr-6">
          <div className="flex -space-x-2">
            {companions.slice(0, 3).map((companion) => (
              <RailAvatar key={companion.slug} companion={companion} />
            ))}
          </div>
          <div
            className="rounded-2xl border px-4 py-3 text-[14px]"
            style={{
              backgroundColor: PANEL_SURFACE_STRONG,
              borderColor: PANEL_BORDER,
              color: PANEL_TEXT,
            }}
          >
            <span className="mr-2 inline-flex gap-1 align-middle">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current opacity-60 [animation-delay:-.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current opacity-60 [animation-delay:-.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current opacity-60" />
            </span>
            {pendingText}
          </div>
        </div>
      )}
    </div>
  );
});
