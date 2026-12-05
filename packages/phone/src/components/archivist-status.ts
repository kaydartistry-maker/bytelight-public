// What the Archivist banner on the Memory Blocks screen says, kept apart from
// the screen so it can be tested without rendering anything.

export interface ArchivistStatus {
  lastAttemptAt: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastOutcome: 'ok' | 'error' | null;
  lastError: string | null;
  /** Set when the last sweep ran on the house's engine because Codex refused
   *  the saved model. Absent on a backend older than Dec 3 2026. */
  lastFallback?: string | null;
  backlogMessages: number;
  backlogThreads: number;
}

export interface ArchivistBanner {
  headline: string;
  tone: 'ok' | 'warn' | 'error';
  detail: string | null;
}

/**
 * A sweep that finished on a stand-in engine is not plain "healthy": the work
 * got done, but not by the engine the owner picked, and she has to be able to
 * see that. An error still outranks it, and shows both lines.
 */
export function archivistBanner(status: ArchivistStatus): ArchivistBanner {
  const fallback = status.lastFallback || null;
  if (status.lastOutcome === 'error') {
    const detail = [status.lastError, fallback].filter(Boolean).join(' | ') || null;
    return { headline: 'needs attention', tone: 'error', detail };
  }
  if (fallback) return { headline: 'ran on a stand-in engine', tone: 'warn', detail: fallback };
  if (status.lastOutcome === 'ok') return { headline: 'healthy', tone: 'ok', detail: status.lastError || null };
  return { headline: 'waiting for first run', tone: 'ok', detail: status.lastError || null };
}

/** The grey text in an empty model box: an example to type, not what is running. */
export function modelHint(example: string): string {
  return example ? `e.g. ${example}` : 'model id';
}
