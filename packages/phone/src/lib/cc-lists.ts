// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Command Center lists: the Shopping list is permanent. Classic hides its
// "Delete list" button by exact name, and the phone follows the same rule.
export function canDeleteList(name: unknown): boolean {
  return name !== 'Shopping';
}
