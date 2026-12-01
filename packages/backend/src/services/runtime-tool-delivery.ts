// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * API-backed foreign runtimes need byte-light to carry ToolDefinition[] into
 * the turn. The warm Codex CLI daemon owns MCP itself and must not perform the
 * same managed-server discovery before connecting to /mcp/belt again.
 */
export function runtimeNeedsRouterToolPayload(runtimeId: string): boolean {
  return runtimeId !== 'codex-cli';
}
