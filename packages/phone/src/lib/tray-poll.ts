// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The Studio job tray's next check: every 2 s while the app is on screen,
 * none while it's hidden (nobody can see the tray then). The tray checks at
 * once when the app comes back on screen.
 */
export function trayPollDelay(hidden: boolean): number | null {
  return hidden ? null : 2000;
}
