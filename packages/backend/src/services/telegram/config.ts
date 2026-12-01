// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Telegram configuration — DB-backed with config.yaml fallback defaults

import { getConfig, getConfigNumber } from '../db.js';
import { getBytelightConfig } from '../../config.js';
import type { TelegramConfigValues } from './types.js';

const DEFAULTS = {
  maxMessageLength: 4096,
};

export function getTelegramConfig(): TelegramConfigValues {
  const appConfig = getBytelightConfig();
  return {
    ownerChatId: getConfig('telegram.ownerChatId') || appConfig.telegram.owner_chat_id || '',
    groupChatId: getConfig('telegram.groupChatId') || appConfig.telegram.group_chat_id || '',
    maxMessageLength: getConfigNumber('telegram.maxMessageLength', DEFAULTS.maxMessageLength),
  };
}
