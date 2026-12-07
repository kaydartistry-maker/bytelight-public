// The phone's GIF picker sends a message as "<words> [GIF]:<link>". A bubble
// is a GIF only when a real link follows the label: words that merely
// mention the label (a companion explaining how GIFs travel, say) stay words.

const GIF_TAG = /\[GIF\]:\s*(https?:\/\/\S+)/;

/**
 * The words around the GIF and its link, or null when there is no GIF here.
 * Words typed after the link are kept too, joined after the ones before it.
 */
export function splitGifTag(text: string): { text: string; url: string } | null {
  const m = GIF_TAG.exec(text);
  if (!m) return null;
  const before = text.slice(0, m.index).trim();
  const after = text.slice(m.index + m[0].length).trim();
  return { text: [before, after].filter(Boolean).join('\n'), url: m[1].trim() };
}
