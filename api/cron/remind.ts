import type { VercelRequest, VercelResponse } from '@vercel/node';
import { bearerMatches } from '../_lib/auth.js';
import { loadConfig, type Config } from '../_lib/config.js';
import { buildDeps } from '../_lib/deps.js';
import { runReminders, type Deps } from '../_lib/leads.js';

function fail(res: VercelResponse): void {
  // The error may quote a parent's data, so only the fact is logged.
  console.log('cron endpoint failed');
  res.status(500).json({ ok: false });
}

/** The scheduled job: re-sends lost cards and reminds about uncalled leads. */
export function makeHandler(getDeps: () => Deps, cfg: Pick<Config, 'cronSecret'>) {
  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false });
      return;
    }
    if (!bearerMatches(req.headers.authorization, cfg.cronSecret)) {
      res.status(401).json({ ok: false });
      return;
    }

    try {
      res.status(200).json(await runReminders(getDeps()));
    } catch {
      fail(res);
    }
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  let cfg: Config;
  try {
    cfg = loadConfig(process.env);
  } catch {
    fail(res);
    return;
  }
  await makeHandler(() => buildDeps(cfg), cfg)(req, res);
}
