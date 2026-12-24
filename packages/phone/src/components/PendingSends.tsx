// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { useBytelight } from '../bytelight';
import { pendingLabel, visiblePendingSends } from '../lib/pending-sends';

// Her messages that the house hasn't receipted yet (no signal, or a socket
// that died mid-send), at the foot of the room. They go out by themselves on
// reconnect, even after the app was closed, and vanish once the house has them.
export function PendingSends({ themeConfig, themeMode }: { themeConfig: ThemeConfig; themeMode: 'light' | 'dark' }) {
  const colors = themeConfig[themeMode];
  const pending = useBytelight((s) => s.pendingSends);
  const threadId = useBytelight((s) => s.activeThreadId);
  const connected = useBytelight((s) => s.connectionState === 'connected');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!pending.length) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [pending.length]);

  const shown = visiblePendingSends(pending, threadId, connected, now);
  if (!shown.length) return null;
  return (
    <div className="flex flex-col items-end gap-1 px-3 pb-1">
      {shown.map((p) => (
        <div
          key={`pending-${p.clientId}`}
          className={cn('bytelight-glass-chip max-w-[80%] rounded-2xl border px-3 py-1.5 text-sm opacity-70', colors.panelBorder)}
        >
          <div className="whitespace-pre-wrap break-words">{pendingLabel(p)}</div>
          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] opacity-80">
            <Clock size={10} /> Sending…
          </div>
        </div>
      ))}
    </div>
  );
}
