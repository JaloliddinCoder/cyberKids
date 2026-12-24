import { describe, expect, it } from 'vitest';
import { loadConfig } from '../api/_lib/config.js';

const fullEnv = (): NodeJS.ProcessEnv => ({
  TELEGRAM_BOT_TOKEN: 'fake-bot-token',
  TELEGRAM_CHAT_ID: '-1001234567890',
  TELEGRAM_WEBHOOK_SECRET: 'fake-webhook-secret',
  GOOGLE_SERVICE_ACCOUNT_EMAIL: 'bot@example.iam.gserviceaccount.com',
  GOOGLE_PRIVATE_KEY: 'fake-private-key',
  GOOGLE_SHEET_ID: 'fake-sheet-id',
  CRON_SECRET: 'fake-cron-secret',
  STATS_TOKEN: 'fake-stats-token',
});

const errorMessage = (env: NodeJS.ProcessEnv): string => {
  try {
    loadConfig(env);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('loadConfig did not throw');
};

describe('loadConfig', () => {
  it('returns typed config when all 8 vars are set', () => {
    expect(loadConfig(fullEnv())).toEqual({
      botToken: 'fake-bot-token',
      chatId: -1001234567890,
      webhookSecret: 'fake-webhook-secret',
      saEmail: 'bot@example.iam.gserviceaccount.com',
      saKey: 'fake-private-key',
      sheetId: 'fake-sheet-id',
      cronSecret: 'fake-cron-secret',
      statsToken: 'fake-stats-token',
    });
  });

  it('throws naming the missing variable', () => {
    const env = fullEnv();
    delete env.CRON_SECRET;

    expect(() => loadConfig(env)).toThrowError(new Error('Missing env: CRON_SECRET'));
  });

  it.each(Object.keys(fullEnv()))('treats an empty %s as missing', (name) => {
    expect(errorMessage({ ...fullEnv(), [name]: '' })).toBe(`Missing env: ${name}`);
  });

  it('does not leak any provided value in the error message', () => {
    const env = fullEnv();
    delete env.CRON_SECRET;
    const message = errorMessage(env);

    for (const value of Object.values(env)) {
      expect(message).not.toContain(value);
    }
  });

  it.each(['not-a-number', '12.5', '   ', '99999999999999999999'])(
    'rejects TELEGRAM_CHAT_ID %j without echoing it',
    (chatId) => {
      expect(errorMessage({ ...fullEnv(), TELEGRAM_CHAT_ID: chatId })).toBe(
        'Invalid env: TELEGRAM_CHAT_ID',
      );
    },
  );

  it('turns literal \\n in GOOGLE_PRIVATE_KEY into newlines', () => {
    const env = {
      ...fullEnv(),
      GOOGLE_PRIVATE_KEY: '-----BEGIN KEY-----\\nabc\\ndef\\n-----END KEY-----\\n',
    };

    expect(loadConfig(env).saKey).toBe('-----BEGIN KEY-----\nabc\ndef\n-----END KEY-----\n');
  });
});
