import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bearerMatches, secretMatches } from '../api/_lib/auth.js';
import { buildDeps } from '../api/_lib/deps.js';
import { createLead, type Deps } from '../api/_lib/leads.js';
import { rateLimit, releaseHit, resetRateLimit } from '../api/_lib/ratelimit.js';
import { MemoryStore } from '../api/_lib/store.js';
import type { TelegramApi } from '../api/_lib/telegram.js';
import cronHandler, { makeHandler as makeCron } from '../api/cron/remind.js';
import leadHandler, { makeHandler as makeLead } from '../api/lead.js';
import statsHandler, { makeHandler as makeStats } from '../api/stats.js';

vi.mock('../api/_lib/deps.js', () => ({ buildDeps: vi.fn() }));

const CHAT = -100123;
const CRON = 'test-cron';
const STATS = 'test-stats';
const NAME = 'Jasurbek';
const PHONE = '+998901234567';
/** 2026-12-21 is a Monday. */
const MONDAY_10 = new Date('2026-12-21T10:00:00+05:00');

const sendMessage = vi.fn<TelegramApi['sendMessage']>();
let store: MemoryStore;
let deps: Deps;
let logs: string[];
let consoleLog: ReturnType<typeof vi.spyOn>;
const clock = { now: MONDAY_10 };
const getDeps = () => deps;

beforeEach(() => {
  resetRateLimit();
  clock.now = MONDAY_10;
  store = new MemoryStore();
  logs = [];
  let nextId = 500;
  sendMessage.mockReset().mockImplementation(async () => ({ message_id: ++nextId }));
  deps = {
    store,
    tg: { sendMessage, editMessageText: async () => {}, answerCallbackQuery: async () => {} },
    chatId: CHAT,
    now: () => clock.now,
    log: (msg) => logs.push(msg),
  };
  vi.mocked(buildDeps).mockReset().mockReturnValue(deps);
  consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function stubEnv() {
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', String(CHAT));
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'test-webhook-secret');
  vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL', 'bot@example.com');
  vi.stubEnv('GOOGLE_PRIVATE_KEY', 'test-key');
  vi.stubEnv('GOOGLE_SHEET_ID', 'test-sheet');
  vi.stubEnv('CRON_SECRET', CRON);
  vi.stubEnv('STATS_TOKEN', STATS);
}

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<void>;

type Req = {
  method?: string;
  headers?: Record<string, string | string[]>;
  body?: unknown;
  query?: Record<string, string | string[]>;
  socket?: { remoteAddress?: string };
};

const request = (req: Req): VercelRequest =>
  ({ method: 'POST', headers: {}, query: {}, ...req }) as unknown as VercelRequest;

async function call(handler: Handler, req: VercelRequest) {
  const reply: { status: number; body: unknown } = { status: 0, body: undefined };
  const res = {
    status(code: number) {
      reply.status = code;
      return res;
    },
    json(body: unknown) {
      reply.body = body;
      return res;
    },
    end() {
      return res;
    },
  };
  await handler(req, res as unknown as VercelResponse);
  return reply;
}

const form = (over: Record<string, unknown> = {}) => ({
  childName: NAME,
  phone: '90 123 45 67',
  course: 'web',
  source: 'instagram',
  website: '',
  elapsedMs: 5000,
  utm: { source: 'instagram', medium: 'bio' },
  referrer: '',
  lang: 'uz',
  ...over,
});

const submit = (body: unknown = form(), ip = '203.0.113.7') =>
  request({ headers: { 'x-forwarded-for': ip }, body });

describe('POST /api/lead', () => {
  const handler = makeLead(getDeps);

  it('stores a valid lead, sends the card and answers with the id', async () => {
    expect(await call(handler, submit())).toEqual({ status: 200, body: { ok: true, id: 1 } });
    expect(await store.getLead(1)).toMatchObject({
      childName: NAME,
      phone: PHONE,
      channel: 'site',
      stage: 'yangi',
      telegramMessageId: 501,
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a filled honeypot', { website: 'http://spam.example' }],
    ['a form sent too fast', { elapsedMs: 800 }],
  ])('answers ok to %s and stores nothing', async (_what, over) => {
    expect(await call(handler, submit(form(over)))).toEqual({ status: 200, body: { ok: true } });
    expect(await store.listLeads()).toEqual([]);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it.each([
    ['phone', { phone: '12345' }],
    ['childName', { childName: '  ' }],
  ])('answers 400 naming the bad field %s', async (field, over) => {
    expect(await call(handler, submit(form(over)))).toEqual({
      status: 400,
      body: { ok: false, error: field },
    });
    expect(await store.listLeads()).toEqual([]);
  });

  it('answers 400 when the body cannot be parsed', async () => {
    const req = submit();
    // Vercel parses the body on first access and throws there on invalid JSON.
    Object.defineProperty(req, 'body', {
      get() {
        throw new Error('Invalid JSON');
      },
    });

    expect(await call(handler, req)).toEqual({ status: 400, body: { ok: false, error: 'body' } });
  });

  it.each(['GET', 'PUT', 'DELETE', 'OPTIONS'])('answers 405 to %s', async (method) => {
    const req = request({ method, body: form() });

    expect(await call(handler, req)).toEqual({ status: 405, body: { ok: false } });
    expect(await store.listLeads()).toEqual([]);
  });

  const bad = (ip?: string) => submit(form({ phone: 'x' }), ip);
  const times = async (count: number, req: () => VercelRequest) => {
    const statuses: number[] = [];
    for (let n = 1; n <= count; n++) statuses.push((await call(handler, req())).status);
    return statuses;
  };
  const refused = { status: 429, body: { ok: false, error: 'rate' } };

  it('answers 429 to the 11th invalid post from one address within an hour', async () => {
    expect(await times(10, () => bad())).toEqual(Array(10).fill(400));

    expect(await call(handler, bad())).toEqual(refused);
    // The address is blocked as a whole, a good form included; others are not.
    expect(await call(handler, submit())).toEqual(refused);
    expect(await store.listLeads()).toEqual([]);
    expect((await call(handler, submit(form(), '198.51.100.9'))).status).toBe(200);
  });

  it.each([
    ['Telegram is up', false],
    ['Telegram is down', true],
  ])('does not count stored leads while %s', async (_when, down) => {
    if (down) sendMessage.mockRejectedValue(new Error('down'));

    expect(await times(12, () => submit())).toEqual(Array(12).fill(200));
    expect(await store.listLeads()).toHaveLength(12);
    // None of the 12 took a place: all 10 are still free.
    expect(await times(11, () => bad())).toEqual([...Array(10).fill(400), 429]);
  });

  it('counts spam posts towards the limit', async () => {
    expect(await times(10, () => submit(form({ website: 'spam' })))).toEqual(Array(10).fill(200));

    expect(await call(handler, submit())).toEqual(refused);
    expect(await store.listLeads()).toEqual([]);
  });

  it('counts posts that fail to save towards the limit', async () => {
    const append = vi.spyOn(store, 'appendLead').mockRejectedValue(new Error('down'));

    expect(await times(10, () => submit())).toEqual(Array(10).fill(500));
    expect(await call(handler, submit())).toEqual(refused);
    expect(append).toHaveBeenCalledTimes(10);
  });

  it('answers 429 to the 31st post from one address, stored leads included', async () => {
    expect(await times(30, () => submit())).toEqual(Array(30).fill(200));

    expect(await call(handler, submit())).toEqual(refused);
    expect(await store.listLeads()).toHaveLength(30);
    expect(sendMessage).toHaveBeenCalledTimes(30);
    expect((await call(handler, submit(form(), '198.51.100.9'))).status).toBe(200);
  });

  // A refused post is recorded by neither limit, so retrying does not push a block further out.
  it.each([
    ['the limit on unstored posts', () => bad(), 10],
    ['the cap on all posts', () => submit(), 30],
  ])('frees an address an hour after it reached %s', async (_limit, post, allowed) => {
    const start = MONDAY_10.getTime();
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    await times(allowed, post);

    now.mockReturnValue(start + 30 * 60_000);
    expect(await times(40, post)).toEqual(Array(40).fill(429));

    now.mockReturnValue(start + 60 * 60_000);
    expect(await times(allowed, post)).not.toContain(429);
  });

  it('does not count requests that are not POSTs', async () => {
    const get = () => request({ method: 'GET', headers: { 'x-forwarded-for': '203.0.113.7' } });
    await times(11, get);

    expect((await call(handler, bad())).status).toBe(400);
  });

  it('keys the limit by the first x-forwarded-for entry', async () => {
    let hop = 0;
    await times(10, () => bad(`203.0.113.7, 10.0.0.${++hop}`));

    expect((await call(handler, bad('203.0.113.7'))).status).toBe(429);
  });

  it('falls back to the socket address, then to "unknown"', async () => {
    const bySocket = (remoteAddress: string) => () =>
      request({ body: form({ phone: 'x' }), socket: { remoteAddress } });
    await times(10, bySocket('192.0.2.1'));
    expect((await call(handler, bySocket('192.0.2.1')())).status).toBe(429);
    expect((await call(handler, bySocket('192.0.2.2')())).status).toBe(400);

    const anonymous = () => request({ body: form({ phone: 'x' }) });
    await times(10, anonymous);
    expect((await call(handler, anonymous())).status).toBe(429);
  });

  it('answers 500 and logs nothing personal when the lead cannot be saved', async () => {
    vi.spyOn(store, 'appendLead').mockRejectedValue(new Error(`down for ${NAME} ${PHONE}`));

    expect(await call(handler, submit())).toEqual({ status: 500, body: { ok: false } });
    expect(consoleLog.mock.calls).toEqual([['lead endpoint failed']]);
    expect(logs.join('\n')).not.toMatch(new RegExp(`${NAME}|998`));
    expect(sendMessage).not.toHaveBeenCalled();
  });

  // Review Focus 5: Telegram being down must not lose the lead or fail the form.
  it('saves the lead and answers ok when Telegram is down; the cron sends the card', async () => {
    sendMessage.mockRejectedValue(new Error(`down for ${NAME} ${PHONE}`));

    expect(await call(handler, submit())).toEqual({ status: 200, body: { ok: true, id: 1 } });
    expect(await store.getLead(1)).toMatchObject({ phone: PHONE, telegramMessageId: null });
    expect(logs).toEqual(['lead 1: telegram failed']);

    sendMessage.mockReset().mockResolvedValue({ message_id: 900 });
    clock.now = new Date(MONDAY_10.getTime() + 15 * 60_000);
    const cron = makeCron(getDeps, { cronSecret: CRON });

    expect(await call(cron, request({ headers: { authorization: `Bearer ${CRON}` } }))).toEqual({
      status: 200,
      body: { reminded: 0, resent: 1 },
    });
    expect(await store.getLead(1)).toMatchObject({ telegramMessageId: 900 });
  });

  describe('default export', () => {
    it('builds the real services from the environment', async () => {
      stubEnv();

      expect((await call(leadHandler, submit())).body).toEqual({ ok: true, id: 1 });
      expect(buildDeps).toHaveBeenCalledWith(expect.objectContaining({ chatId: CHAT }));
    });

    it('answers 500 when the configuration is missing', async () => {
      stubEnv();
      vi.stubEnv('GOOGLE_SHEET_ID', '');

      expect(await call(leadHandler, submit())).toEqual({ status: 500, body: { ok: false } });
      expect(consoleLog.mock.calls).toEqual([['lead endpoint failed']]);
    });
  });
});

const badAuth: [string, Record<string, string>][] = [
  ['no header', {}],
  ['a wrong secret', { authorization: 'Bearer nope' }],
  ['a secret without "Bearer"', { authorization: CRON }],
  ['another scheme', { authorization: `Basic ${CRON}` }],
  ['an empty bearer', { authorization: 'Bearer ' }],
];

describe('POST /api/cron/remind', () => {
  const handler = makeCron(getDeps, { cronSecret: CRON });
  const run = (headers: Record<string, string> = { authorization: `Bearer ${CRON}` }) =>
    request({ headers });

  const lead = () => ({
    childName: NAME,
    phone: PHONE,
    course: null,
    sourceAnswer: null,
    utmSource: '',
    utmMedium: '',
    utmCampaign: '',
    utmContent: '',
    referrer: '',
    lang: 'uz',
    channel: 'site' as const,
  });

  it.each([...badAuth, ['the stats token', { authorization: `Bearer ${STATS}` }]] as typeof badAuth)(
    'answers 401 to %s and touches nothing',
    async (_what, headers) => {
      const list = vi.spyOn(store, 'listLeads');

      expect(await call(handler, run(headers))).toEqual({ status: 401, body: { ok: false } });
      expect(list).not.toHaveBeenCalled();
    },
  );

  it('answers with what it reminded and re-sent', async () => {
    await createLead(deps, lead());
    clock.now = new Date('2026-12-21T12:30:00+05:00');

    expect(await call(handler, run())).toEqual({ status: 200, body: { reminded: 1, resent: 0 } });
  });

  it('answers 405 to GET', async () => {
    const req = request({ method: 'GET', headers: { authorization: `Bearer ${CRON}` } });

    expect(await call(handler, req)).toEqual({ status: 405, body: { ok: false } });
  });

  it('answers 500 and logs nothing personal when the run fails', async () => {
    vi.spyOn(store, 'listLeads').mockRejectedValue(new Error(`down for ${NAME} ${PHONE}`));

    expect(await call(handler, run())).toEqual({ status: 500, body: { ok: false } });
    expect(consoleLog.mock.calls).toEqual([['cron endpoint failed']]);
  });

  describe('default export', () => {
    it('checks the secret from the environment', async () => {
      stubEnv();

      expect((await call(cronHandler, run({ authorization: 'Bearer nope' }))).status).toBe(401);
      expect(buildDeps).not.toHaveBeenCalled();
      expect(await call(cronHandler, run())).toEqual({
        status: 200,
        body: { reminded: 0, resent: 0 },
      });
    });

    it('answers 500 when the configuration is missing', async () => {
      stubEnv();
      vi.stubEnv('CRON_SECRET', '');

      expect(await call(cronHandler, run({ authorization: 'Bearer ' }))).toEqual({
        status: 500,
        body: { ok: false },
      });
      expect(consoleLog.mock.calls).toEqual([['cron endpoint failed']]);
    });
  });
});

describe('GET /api/stats', () => {
  const handler = makeStats(getDeps, { statsToken: STATS });
  const auth = { authorization: `Bearer ${STATS}` };
  const week = { from: '2026-12-21', to: '2026-12-28' };
  const get = (
    query: Record<string, string | string[]> = week,
    headers: Record<string, string> = auth,
  ) => request({ method: 'GET', headers, query });

  const append = (createdAt: string) =>
    store.appendLead(
      {
        childName: NAME,
        phone: PHONE,
        course: null,
        sourceAnswer: 'instagram',
        utmSource: 'instagram',
        utmMedium: 'bio',
        utmCampaign: '',
        utmContent: '',
        referrer: '',
        lang: 'uz',
        channel: 'site',
      },
      new Date(createdAt),
      'yangi',
    );

  it.each([...badAuth, ['the cron secret', { authorization: `Bearer ${CRON}` }]] as typeof badAuth)(
    'answers 401 to %s',
    async (_what, headers) => {
      const list = vi.spyOn(store, 'listLeads');

      expect(await call(handler, get(week, headers))).toEqual({ status: 401, body: { ok: false } });
      expect(list).not.toHaveBeenCalled();
    },
  );

  it('returns counts for the Tashkent days [from, to) and no personal data', async () => {
    await append('2026-12-20T23:59:59+05:00');
    await append('2026-12-21T00:00:00+05:00');
    await append('2026-12-27T23:59:59+05:00');
    await append('2026-12-28T00:00:00+05:00');

    const reply = await call(handler, get());

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      from: '2026-12-21',
      to: '2026-12-28',
      total: 2,
      reached: { yangi: 2, qongiroq: 0, sinov: 0, keldi: 0, yozildi: 0 },
      byUtmSource: { instagram: 2 },
    });
    expect(JSON.stringify(reply.body)).not.toMatch(new RegExp(`${NAME}|998901`));
  });

  it.each<[string, Record<string, string | string[]>]>([
    ['no dates', {}],
    ['no "to"', { from: '2026-12-21' }],
    ['a wrong format', { from: '21.12.2026', to: '2026-12-28' }],
    ['a date with a time', { from: '2026-12-21T00:00', to: '2026-12-28' }],
    ['a day that does not exist', { from: '2026-02-30', to: '2026-12-28' }],
    ['a month that does not exist', { from: '2026-12-21', to: '2026-13-01' }],
    ['a repeated parameter', { from: ['2026-12-21', '2026-12-22'], to: '2026-12-28' }],
    ['an empty range', { from: '2026-12-21', to: '2026-12-21' }],
    ['a reversed range', { from: '2026-12-28', to: '2026-12-21' }],
  ])('answers 400 to %s', async (_what, query) => {
    expect(await call(handler, get(query))).toEqual({
      status: 400,
      body: { ok: false, error: 'date' },
    });
  });

  it('answers 405 to POST', async () => {
    const req = request({ headers: auth, query: week });

    expect(await call(handler, req)).toEqual({ status: 405, body: { ok: false } });
  });

  it('answers 500 and logs nothing personal when the store fails', async () => {
    vi.spyOn(store, 'listLeads').mockRejectedValue(new Error(`down for ${NAME} ${PHONE}`));

    expect(await call(handler, get())).toEqual({ status: 500, body: { ok: false } });
    expect(consoleLog.mock.calls).toEqual([['stats endpoint failed']]);
  });

  describe('default export', () => {
    it('checks the token from the environment', async () => {
      stubEnv();

      expect((await call(statsHandler, get(week, {}))).status).toBe(401);
      expect((await call(statsHandler, get())).status).toBe(200);
    });

    it('answers 500 when the configuration is missing', async () => {
      stubEnv();
      vi.stubEnv('STATS_TOKEN', '');

      expect(await call(statsHandler, get())).toEqual({ status: 500, body: { ok: false } });
      expect(consoleLog.mock.calls).toEqual([['stats endpoint failed']]);
    });
  });
});

describe('rateLimit', () => {
  const HOUR = 3_600_000;

  it('allows 10 hits per key in any hour', () => {
    const hits = Array.from({ length: 10 }, (_, n) => rateLimit('a', n * 1000));
    expect(hits).toEqual(Array(10).fill(true));
    expect(rateLimit('a', 10_000)).toBe(false);
    expect(rateLimit('b', 10_000)).toBe(true);
    expect(rateLimit('a', HOUR - 1)).toBe(false);
    // The first hit is now an hour old, so one place is free.
    expect(rateLimit('a', HOUR)).toBe(true);
    expect(rateLimit('a', HOUR)).toBe(false);
  });

  it('takes another limit and window', () => {
    expect(rateLimit('a', 0, 1, 1000)).toBe(true);
    expect(rateLimit('a', 999, 1, 1000)).toBe(false);
    expect(rateLimit('a', 1000, 1, 1000)).toBe(true);
  });

  it('gives back one released hit', () => {
    rateLimit('a', 5, 2);
    rateLimit('a', 5, 2);
    releaseHit('a', 5);
    releaseHit('a', 99);
    releaseHit('nobody', 5);

    expect(rateLimit('a', 6, 2)).toBe(true);
    expect(rateLimit('a', 6, 2)).toBe(false);
  });

  it('forgets everything on reset', () => {
    rateLimit('a', 0, 1);
    resetRateLimit();
    expect(rateLimit('a', 0, 1)).toBe(true);
  });
});

describe('secret comparison', () => {
  it('matches only the exact string', () => {
    expect(secretMatches('abc', 'abc')).toBe(true);
    for (const given of ['abd', 'ab', 'abcd', '', undefined, null, ['abc'], 42]) {
      expect(secretMatches(given, 'abc')).toBe(false);
    }
  });

  it('matches only "Bearer <secret>"', () => {
    expect(bearerMatches('Bearer abc', 'abc')).toBe(true);
    for (const header of ['abc', 'Bearer  abc', 'Bearer abc ', 'bearer abc', undefined, ['Bearer abc']]) {
      expect(bearerMatches(header, 'abc')).toBe(false);
    }
  });
});
