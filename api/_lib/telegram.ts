import type { InlineKeyboard } from './types.js';

export interface TelegramApi {
  sendMessage(
    chatId: number,
    text: string,
    opts?: {
      reply_markup?: InlineKeyboard;
      reply_to_message_id?: number;
      /** Deliver a reply even if the message it answers has been deleted. */
      allow_sending_without_reply?: boolean;
    },
  ): Promise<{ message_id: number }>;
  editMessageText(
    chatId: number,
    messageId: number,
    text: string,
    reply_markup: InlineKeyboard,
  ): Promise<void>;
  answerCallbackQuery(id: string, text?: string): Promise<void>;
}

// A hung Telegram must not hold the form request until the function is killed.
const TIMEOUT_MS = 8000;

type Reply<T> = { ok: true; result: T } | { ok: false; description?: string };

export function createTelegramApi(token: string, fetchFn: typeof fetch = fetch): TelegramApi {
  // The URL carries the token, so errors are rebuilt here and never chain the original.
  const call = async <T>(method: string, params: object): Promise<T> => {
    const fail = (reason: string) => new Error(`telegram ${method} failed: ${reason}`);

    let response: Response;
    try {
      response = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw fail('network error');
    }

    let reply: Reply<T> | null;
    try {
      reply = (await response.json()) as Reply<T> | null;
    } catch {
      throw fail(`HTTP ${response.status}`);
    }
    if (!reply?.ok) throw fail(reply?.description ?? `HTTP ${response.status}`);
    return reply.result;
  };

  return {
    async sendMessage(chatId, text, opts) {
      const params = { chat_id: chatId, text, parse_mode: 'HTML', ...opts };
      const { message_id } = await call<{ message_id: number }>('sendMessage', params);
      return { message_id };
    },
    async editMessageText(chatId, messageId, text, reply_markup) {
      await call('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        reply_markup,
      });
    },
    async answerCallbackQuery(id, text) {
      await call('answerCallbackQuery', { callback_query_id: id, text });
    },
  };
}
