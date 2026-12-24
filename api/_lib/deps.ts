import type { Config } from './config.js';
import type { Deps } from './leads.js';
import { createSheetsStore } from './sheets-store.js';
import { createTelegramApi } from './telegram.js';

/** The real services behind a request. */
export function buildDeps(cfg: Config): Deps {
  return {
    store: createSheetsStore({ saEmail: cfg.saEmail, saKey: cfg.saKey, sheetId: cfg.sheetId }),
    tg: createTelegramApi(cfg.botToken),
    chatId: cfg.chatId,
    now: () => new Date(),
    log: console.log,
  };
}
