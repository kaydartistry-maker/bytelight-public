// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Shared error helpers.

/** Human-readable message for anything a `catch` can hand us. */
export function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
