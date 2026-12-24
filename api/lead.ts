import type { VercelRequest, VercelResponse } from '@vercel/node';
import { loadConfig } from './_lib/config.js';
import { buildDeps } from './_lib/deps.js';
import { createLead, type Deps } from './_lib/leads.js';
import { rateLimit, releaseHit } from './_lib/ratelimit.js';
import { parseLeadInput } from './_lib/validate.js';

/** The caller's address. Vercel overwrites `x-forwarded-for`, so a client cannot forge it there. */
function clientAddress(req: VercelRequest): string {
  const header = req.headers['x-forwarded-for'];
  const first = (Array.isArray(header) ? header[0] : header)?.split(',')[0]?.trim();
  return first || req.socket?.remoteAddress || 'unknown';
}

/** `req.body` is parsed on first access and throws on invalid JSON. */
function readBody(req: VercelRequest): unknown {
  try {
    return req.body;
  } catch {
    return undefined;
  }
}

/** The site's sign-up form. */
export function makeHandler(getDeps: () => Deps) {
  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false });
      return;
    }
    // Counted before anything else and given back only once a lead is stored, so spam, bad
    // input and errors use up the limit while real sign-ups do not.
    const address = clientAddress(req);
    const receivedAt = Date.now();
    if (!rateLimit(address, receivedAt)) {
      res.status(429).json({ ok: false, error: 'rate' });
      return;
    }

    const parsed = parseLeadInput(readBody(req), Date.now());
    if (parsed.kind === 'spam') {
      // The same answer as a success, so a bot learns nothing.
      res.status(200).json({ ok: true });
      return;
    }
    if (parsed.kind === 'invalid') {
      res.status(400).json({ ok: false, error: parsed.field });
      return;
    }

    try {
      const { id } = await createLead(getDeps(), parsed.input);
      releaseHit(address, receivedAt);
      res.status(200).json({ ok: true, id });
    } catch {
      // The error may quote a parent's data, so only the fact is logged.
      console.log('lead endpoint failed');
      res.status(500).json({ ok: false });
    }
  };
}

export default makeHandler(() => buildDeps(loadConfig(process.env)));
