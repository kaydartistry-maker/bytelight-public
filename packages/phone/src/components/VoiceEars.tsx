// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What the house listens for besides words. Shown with the voice keys.
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../bytelight';
import type { ThemeColors } from '../lib/theme';
import { cn } from '../lib/utils';
import { Toggle } from './Toggle';

interface EarsStatus {
  sounds: { on: boolean; working: boolean };
  astra?: { on: boolean; through: 'chatgpt' | 'key' | null; trouble: string | null };
}

/** `keysSaved` changes when a voice key is saved or cleared, which can make Astra ready or not. */
export function VoiceEars({ colors, keysSaved }: { colors: ThemeColors; keysSaved: number }) {
  const [status, setStatus] = useState<EarsStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    apiFetch('/api/voice/ears')
      .then((res) => (res.ok ? res.json() : null))
      .then((got: EarsStatus | null) => { if (!gone && typeof got?.sounds?.on === 'boolean') setStatus(got); })
      .catch(() => { /* an older house has no ears: the switch stays hidden */ });
    return () => { gone = true; };
  }, [keysSaved]);

  if (!status) return null;

  const change = async (body: { sounds: boolean } | { astra: boolean }) => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/voice/ears', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) setStatus(await res.json() as EarsStatus);
    } catch {
      /* the switch stays where it was */
    } finally {
      setBusy(false);
    }
  };

  const row = (title: string, about: string, on: boolean, flip: () => void) => (
    <div className={cn('flex items-center gap-3 rounded-2xl border p-4', colors.panelBg, colors.panelBorder)}>
      <div className="min-w-0 flex-1">
        <div className={cn('text-xs font-medium', colors.textMain)}>{title}</div>
        <p className={cn('mt-0.5 text-[10px] leading-relaxed', colors.textMuted)}>{about}</p>
      </div>
      <Toggle on={on} onClick={flip} disabled={busy} colors={colors} ariaLabel={title} />
    </div>
  );

  const { sounds, astra } = status;
  return (
    <>
      {row(
        'Hear laughing',
        sounds.on && !sounds.working
          ? 'Not working right now. Turn it off and on to try again.'
          : 'Your companions are told when you laugh on a call or in a dictated message. It listens on your own house, sends nothing out and keeps no sound.',
        sounds.on,
        () => void change({ sounds: !sounds.on }),
      )}
      {astra && row(
        'Hear how you sound, through OpenAI',
        astra.on && !astra.through ? 'Waiting for a way in. Sign in to ChatGPT in Codex on your house, or save an OpenAI key below.'
          : astra.on && astra.trouble ? `${astra.trouble} Calls go on without it.`
            : `On a call, OpenAI's Astra hears each thing you say and tells your companions in one line how it sounded. The sound of your calls goes to OpenAI, and each turn ${astra.through === 'key' ? 'is billed to your OpenAI key, likely about a cent' : 'uses a little of your ChatGPT plan'}.`,
        astra.on,
        () => void change({ astra: !astra.on }),
      )}
    </>
  );
}
