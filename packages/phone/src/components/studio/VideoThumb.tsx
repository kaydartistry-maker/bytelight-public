// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A video thumbnail that never shows the WebView's stand-in grey box and
// white play glyph. Until the first frame paints, the tile is tinted with the
// theme's accent and shows a clapperboard that gently pulses; if the frame
// never comes, the clapperboard stays.

import { useState } from 'react';
import { Clapperboard } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import { videoPosterSrc } from './openart';

/** A see-through 1x1 GIF: an empty poster stops Android WebView from drawing its default play glyph. */
export const BLANK_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function VideoThumb({ src, colors, className, iconClassName = 'h-5 w-5' }: {
  src: string;
  colors: ThemeColors;
  /** Size and shape of the video itself (e.g. "h-full w-full object-cover"). */
  className?: string;
  iconClassName?: string;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative block h-full w-full overflow-hidden" style={{ borderRadius: 'inherit' }}>
      <video src={videoPosterSrc(src)} poster={BLANK_POSTER} className={cn(className, 'transition-opacity duration-300', ready ? 'opacity-100' : 'opacity-0')}
        muted playsInline preload="metadata"
        onLoadedData={() => setReady(true)} onError={() => setFailed(true)} />
      {!ready && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center"
          style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${colors.accent} 26%, transparent), color-mix(in srgb, ${colors.accent} 8%, transparent))` }}>
          <Clapperboard className={cn(iconClassName, !failed && 'motion-safe:animate-pulse')} style={{ color: colors.accent }} />
        </span>
      )}
    </span>
  );
}
