// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { getSecret } from './secrets.js';

// Mind Bridge endpoint + key, resolved per call through the BYOK secrets
// store (DB -> env), so a value saved via /api/secrets applies without restart.
export const mindUrl = (): string => getSecret('mind_api_url') || '';
export const mindKey = (): string => getSecret('mind_api_key') || '';
