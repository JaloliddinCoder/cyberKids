import { describe, expect, it, vi } from 'vitest';
import { createTelegramApi } from '../api/_lib/telegram.js';

const TOKEN = '123456:SECRET-test-token';

const reply = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

const sent = (fetchFn: ReturnType<typeof reply>) => {
  const [url, init] = fetchFn.mock.calls[0]!;
  return { url, init: init!, body: JSON.parse(String(init!.body)) as unknown };
};

const keyboard = { inline_keyboard: [[{ text: 'a', callback_data: 'st:1:keldi' }]] };

/** The message of the rejection; fails the test if the call resolves. */
const failure = async (call: Promise<unknown>): Promise<Error> => {
  try {
    await call;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a rejection');
};

describe('createTelegramApi', () => {
  it('sends an HTML message and returns its id', async () => {
    const fetchFn = reply({ ok: true, result: { message_id: 55, date: 0 } });
    const result = await createTelegramApi(TOKEN, fetchFn).sendMessage(-100, '<b>hi</b>', {
      reply_markup: keyboard,
      reply_to_message_id: 7,
    });

    expect(result).toEqual({ message_id: 55 });
    const { url, init, body } = sent(fetchFn);
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(body).toEqual({
      chat_id: -100,
      text: '<b>hi</b>',
      parse_mode: 'HTML',
      reply_markup: keyboard,
      reply_to_message_id: 7,
    });
  });

  it('edits a message text and keyboard', async () => {
    const fetchFn = reply({ ok: true, result: true });
    await createTelegramApi(TOKEN, fetchFn).editMessageText(-100, 55, 'new', keyboard);

    const { url, body } = sent(fetchFn);
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/editMessageText`);
    expect(body).toEqual({
      chat_id: -100,
      message_id: 55,
      text: 'new',
      parse_mode: 'HTML',
      reply_markup: keyboard,
    });
  });

  it('answers a callback query with and without a text', async () => {
    const fetchFn = reply({ ok: true, result: true });
    await createTelegramApi(TOKEN, fetchFn).answerCallbackQuery('cb1');
    expect(sent(fetchFn).url).toBe(`https://api.telegram.org/bot${TOKEN}/answerCallbackQuery`);
    expect(sent(fetchFn).body).toEqual({ callback_query_id: 'cb1' });

    const withText = reply({ ok: true, result: true });
    await createTelegramApi(TOKEN, withText).answerCallbackQuery('cb2', 'Saqlandi');
    expect(sent(withText).body).toEqual({ callback_query_id: 'cb2', text: 'Saqlandi' });
  });

  it('throws the Telegram description, without the token or URL', async () => {
    const api = createTelegramApi(TOKEN, reply({ ok: false, description: 'x' }, 400));
    const error = await failure(api.sendMessage(1, 'hi'));
    expect(error.message).toBe('telegram sendMessage failed: x');
    expect(String(error.stack)).not.toContain(TOKEN);
  });

  it('reports the HTTP status when the body is not JSON', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response('<html>', { status: 502 }));
    const error = await failure(createTelegramApi(TOKEN, fetchFn).answerCallbackQuery('cb'));
    expect(error.message).toBe('telegram answerCallbackQuery failed: HTTP 502');
  });

  it('drops a network error that quotes the URL', async () => {
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      throw new TypeError(`Failed to fetch ${String(input)}`);
    });
    const error = await failure(createTelegramApi(TOKEN, fetchFn).sendMessage(1, 'hi'));
    expect(error.message).toBe('telegram sendMessage failed: network error');
    expect(error.cause).toBeUndefined();
    expect(String(error.stack)).not.toContain(TOKEN);
  });

  it('uses the global fetch by default', async () => {
    const fetchFn = reply({ ok: true, result: { message_id: 1 } });
    vi.stubGlobal('fetch', fetchFn);
    try {
      await createTelegramApi(TOKEN).sendMessage(1, 'hi');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetchFn).toHaveBeenCalledOnce();
  });
});
