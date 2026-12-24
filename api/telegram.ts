import type { VercelRequest, VercelResponse } from '@vercel/node';
import { secretMatches } from './_lib/auth.js';
import { handleUpdate } from './_lib/commands.js';
import { loadConfig } from './_lib/config.js';
import { buildDeps } from './_lib/deps.js';

/** The Telegram webhook. */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const cfg = loadConfig(process.env);
  if (!secretMatches(req.headers['x-telegram-bot-api-secret-token'], cfg.webhookSecret)) {
    res.status(401).end();
    return;
  }

  // Always 200 from here: Telegram sends a failed update again and again.
  try {
    // `req.body` is parsed on first access and throws on invalid JSON.
    await handleUpdate(buildDeps(cfg), cfg, req.body);
  } catch {
    // The error may quote a parent's data, so only the fact is logged.
    console.log('telegram update failed');
  }
  res.status(200).end();
}
