// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { useEffect, useRef } from 'react';
import { useBytelight } from '../bytelight/store';

// Keeps the chat pinned to the newest text while a reply streams in. It is the
// only part of the chat screen that listens to every streamed token, so App
// itself no longer re-renders on each one (F12). Draws nothing.
export function StreamPin({ onToken }: { onToken: () => void }) {
  const tokens = useBytelight((s) => s.streamingTokens);
  const latest = useRef(onToken);
  latest.current = onToken;
  useEffect(() => {
    latest.current();
  }, [tokens]);
  return null;
}
