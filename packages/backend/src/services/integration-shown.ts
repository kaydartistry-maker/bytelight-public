// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.

/**
 * What the Integrations screen shows for a service that boot starts or leaves
 * alone (Discord, Telegram).
 *
 * A saved choice always wins: the switch writes one, and boot obeys it. With
 * no saved choice, boot decides from the config file plus the environment
 * (DISCORD_ENABLED / TELEGRAM_ENABLED can switch a service on while the file
 * says off). The screen used to read the file alone, so it could show "off"
 * over a service that was running, and the first tap then sent "on".
 *
 * So with no saved choice the screen reports what boot actually did: a service
 * object exists only when boot switched it on.
 *
 * @param saved    the stored choice, or null when the switch was never used
 * @param service  the service boot made: null when boot left it off,
 *                 undefined when the caller cannot see services at all
 * @param fileSays the old answer, kept for callers that cannot see services
 */
export function shownEnabled(saved: string | null, service: object | null | undefined, fileSays: boolean): boolean {
  if (saved !== null) return saved === 'true' || saved === '1';
  if (service === undefined) return fileSays;
  return service !== null;
}
