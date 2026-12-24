import type { VercelRequest, VercelResponse } from '@vercel/node';
import { bearerMatches } from './_lib/auth.js';
import { loadConfig, type Config } from './_lib/config.js';
import { buildDeps } from './_lib/deps.js';
import { tashkentDay } from './_lib/hours.js';
import { stats, type Deps } from './_lib/leads.js';

const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;

/** Midnight in Tashkent of a real `YYYY-MM-DD` day, else `null`. */
function parseDay(value: unknown): Date | null {
  if (typeof value !== 'string' || !DAY_FORMAT.test(value)) return null;
  const date = new Date(`${value}T00:00:00+05:00`);
  // A day such as 30 February is rolled into March, so it does not read back the same.
  return !Number.isNaN(date.getTime()) && tashkentDay(date) === value ? date : null;
}

function fail(res: VercelResponse): void {
  // The error may quote a parent's data, so only the fact is logged.
  console.log('stats endpoint failed');
  res.status(500).json({ ok: false });
}

/** Lead counts for the Tashkent days [from, to). Carries no names or phones. */
export function makeHandler(getDeps: () => Deps, cfg: Pick<Config, 'statsToken'>) {
  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    if (req.method !== 'GET') {
      res.status(405).json({ ok: false });
      return;
    }
    if (!bearerMatches(req.headers.authorization, cfg.statsToken)) {
      res.status(401).json({ ok: false });
      return;
    }

    const from = parseDay(req.query.from);
    const to = parseDay(req.query.to);
    if (!from || !to || from >= to) {
      res.status(400).json({ ok: false, error: 'date' });
      return;
    }

    try {
      res.status(200).json(await stats(getDeps(), from, to));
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
