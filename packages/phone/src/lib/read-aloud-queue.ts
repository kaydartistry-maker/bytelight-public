// Read-aloud on the phone, as a queue of sounds played in speaking order.
//
// The house can hand back one sound per speaker, each one started the moment
// the tap arrives and made side by side. Playing the first as soon as it is
// ready is quicker than waiting for everybody's lines to be made, glued into
// one file and sent over. The old single-file route stays as the fallback, so
// a house that refuses the queue still speaks.

export type QueuePlayer = {
  src: string;
  // Loose on purpose: a real HTMLAudioElement's handlers take an event.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onended: ((...args: any[]) => any) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onerror: ((...args: any[]) => any) | null;
  pause(): void;
  load(): void;
  play(): Promise<void>;
};

export type QueueSource = {
  /** The ordered per-speaker sounds for a message. */
  stream: (messageId: string) => Promise<{ segments: Array<{ url: string }> }>;
  /** The old way: one finished file for the whole message. */
  whole: (messageId: string) => Promise<string>;
};

/** The sounds to play for a message, in order. Never empty: it throws instead. */
export async function readAloudQueue(messageId: string, source: QueueSource): Promise<string[]> {
  try {
    const manifest = await source.stream(messageId);
    const urls = manifest.segments.map((segment) => segment.url).filter(Boolean);
    if (urls.length) return urls;
  } catch {
    // The queue route said no. The single-file route gets the last word, and
    // its error (no voice set up, nothing speakable) is the one worth showing.
  }
  return [await source.whole(messageId)];
}

export type QueueEvents = {
  /** Every sound has finished. `wasQueue` is true when there was more than one. */
  onDone: (wasQueue: boolean) => void;
  /** The phone refused to start a sound. */
  onHeld: () => void;
  /** A sound could not be loaded at all. */
  onBroken: () => void;
};

/**
 * Play the sounds one after another through ONE player. It has to be the same
 * player the tap unlocked: an iPhone lets that one carry on by itself, and
 * would hold back a fresh one made after the tap is over.
 */
export function playQueue(player: QueuePlayer, urls: string[], events: QueueEvents): void {
  const wasQueue = urls.length > 1;
  let at = 0;
  const start = () => {
    player.pause();
    player.src = urls[at];
    player.load();
    player.play().catch(() => events.onHeld());
  };
  player.onended = () => {
    at += 1;
    if (at < urls.length) start();
    else events.onDone(wasQueue);
  };
  player.onerror = () => events.onBroken();
  start();
}
