// A reply the house stored, tidied the way the room saw it.
//
// A finished reply is kept twice: its text (content) and its interleaved
// segments (metadata.segments), which the app draws from when they are there.
// Tidying only the text left our own Discord emotes as raw :name: in the app
// while everybody else's drew as pictures. Both copies get the same tidy.

export interface TidiedReply {
  /** The new text, when it changed. */
  content?: string;
  /** The new metadata JSON and its segments, when a text segment changed. */
  metadata?: string;
  segments?: unknown[];
}

/** Pure: run one tidy over a stored reply's text and its text segments. */
export function tidyStoredReply(content: string, metadataJson: string | null, tidy: (text: string) => string): TidiedReply {
  const out: TidiedReply = {};
  const newContent = tidy(content);
  if (newContent !== content) out.content = newContent;
  if (!metadataJson) return out;
  let meta: unknown;
  try { meta = JSON.parse(metadataJson); } catch { return out; }
  const segs = (meta as { segments?: unknown } | null)?.segments;
  if (!Array.isArray(segs)) return out;
  let changed = false;
  const next = segs.map((seg) => {
    if (!seg || typeof seg !== 'object') return seg;
    const s = seg as { type?: unknown; content?: unknown };
    if (s.type !== 'text' || typeof s.content !== 'string') return seg;
    const t = tidy(s.content);
    if (t === s.content) return seg;
    changed = true;
    return { ...s, content: t };
  });
  if (!changed) return out;
  out.segments = next;
  out.metadata = JSON.stringify({ ...(meta as Record<string, unknown>), segments: next });
  return out;
}
