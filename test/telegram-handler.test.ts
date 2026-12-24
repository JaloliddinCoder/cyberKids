import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDeps } from '../api/_lib/deps.js';
import type { Deps } from '../api/_lib/leads.js';
import { MemoryStore } from '../api/_lib/store.js';
import handler from '../api/telegram.js';

vi.mock('../api/_lib/deps.js', () => ({ buildDeps: vi.fn() }));

const CHAT = -100123;
const SECRET = 'test-webhook-secret';

const sendMessage = vi.fn(async () => ({ message_id: 1 }));
let store: MemoryStore;
let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', String(CHAT));
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', SECRET);
  vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL', 'bot@example.com');
  vi.stubEnv('GOOGLE_PRIVATE_KEY', 'test-key');
  vi.stubEnv('GOOGLE_SHEET_ID', 'test-sheet');
  vi.stubEnv('CRON_SECRET', 'test-cron');
  vi.stubEnv('STATS_TOKEN', 'test-stats');

  store = new MemoryStore();
  const deps: Deps = {
    store,
    tg: { sendMessage, editMessageText: async () => {}, answerCallbackQuery: async () => {} },
    chatId: CHAT,
    now: () => new Date(),
    log: () => {},
  };
  vi.mocked(buildDeps).mockReset().mockReturnValue(deps);
  sendMessage.mockClear();
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const request = (body: unknown, secret?: string): VercelRequest =>
  ({
    method: 'POST',
    headers: secret === undefined ? {} : { 'x-telegram-bot-api-secret-token': secret },
    body,
  }) as unknown as VercelRequest;

async function call(req: VercelRequest) {
  const reply = { status: 0, ended: false };
  const res = {
    status(code: number) {
      reply.status = code;
      return res;
    },
    end() {
      reply.ended = true;
      return res;
    },
  };
  await handler(req, res as unknown as VercelResponse);
  return reply;
}

const yordam = { update_id: 1, message: { chat: { id: CHAT }, text: '/yordam' } };

describe('POST /api/telegram', () => {
  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['wrong, same length', 'x'.repeat(SECRET.length)],
    ['a prefix of the secret', SECRET.slice(0, -1)],
    ['longer than the secret', `${SECRET}x`],
  ])('answers 401 and does nothing when the secret is %s', async (_, secret) => {
    expect(await call(request(yordam, secret))).toEqual({ status: 401, ended: true });
    expect(buildDeps).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('handles the update and answers 200', async () => {
    expect(await call(request(yordam, SECRET))).toEqual({ status: 200, ended: true });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(buildDeps).toHaveBeenCalledWith(expect.objectContaining({ chatId: CHAT }));
  });

  it.each([undefined, null, 'not json', 42, []])('answers 200 to the body %j', async (body) => {
    expect(await call(request(body, SECRET))).toEqual({ status: 200, ended: true });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  // Vercel parses the body on first access and throws there on invalid JSON.
  it('answers 200 when reading the body throws', async () => {
    const req = request(undefined, SECRET);
    Object.defineProperty(req, 'body', {
      get() {
        throw new Error('Invalid JSON');
      },
    });

    expect(await call(req)).toEqual({ status: 200, ended: true });
  });

  it('answers 200 and logs nothing personal when handling fails', async () => {
    vi.spyOn(store, 'listLeads').mockRejectedValue(new Error('down for Jasurbek +998901234567'));

    const update = { update_id: 2, message: { chat: { id: CHAT }, text: '/holat' } };

    expect(await call(request(update, SECRET))).toEqual({ status: 200, ended: true });
    expect(log.mock.calls).toEqual([['telegram update failed']]);
  });

  it('answers 200 and logs nothing personal when /yangi cannot be saved', async () => {
    vi.spyOn(store, 'appendLead').mockRejectedValue(new Error('down for Jasurbek +998901234567'));
    const text = '/yangi Jasurbek 901234567';
    const update = { update_id: 3, message: { chat: { id: CHAT }, text } };

    expect(await call(request(update, SECRET))).toEqual({ status: 200, ended: true });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toEqual([['telegram update failed']]);
  });
});

describe('buildDeps', () => {
  it('wires the real clients to the configured chat', async () => {
    const actual = await vi.importActual<typeof import('../api/_lib/deps.js')>(
      '../api/_lib/deps.js',
    );
    const before = Date.now();

    const deps = actual.buildDeps({
      botToken: 'test-token',
      chatId: CHAT,
      webhookSecret: SECRET,
      saEmail: 'bot@example.com',
      saKey: 'test-key',
      sheetId: 'test-sheet',
      cronSecret: 'test-cron',
      statsToken: 'test-stats',
    });

    expect(deps.chatId).toBe(CHAT);
    expect(deps.now().getTime()).toBeGreaterThanOrEqual(before);
    expect(Object.keys(deps).sort()).toEqual(['chatId', 'log', 'now', 'store', 'tg']);
  });
});
