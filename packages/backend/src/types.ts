// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import type { WebSocket } from 'ws';

export interface ConnectionRegistry {
  add(userId: string, ws: WebSocket): void;
  remove(userId: string, ws: WebSocket): void;
  broadcast(message: unknown): void;
  getCount(): number;
}
