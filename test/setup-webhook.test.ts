import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../scripts/setup-webhook.mjs', import.meta.url));
const TOKEN = '123456:test-bot-token';
const SECRET = 'test-webhook-secret';
const URL_ARG = 'https://www.cyberkids.uz/api/telegram';
const HTTPS_ONLY = 'error: --url must be an https URL\n';

// Replaces fetch inside the script's process: each request is reported on fd 3.
const FAKE_FETCH = `
  import { writeSync } from 'node:fs';
  globalThis.fetch = async (url, init) => {
    writeSync(3, JSON.stringify({ url, method: init.method, body: JSON.parse(init.body) }) + '\\n');
    const { status, body } = JSON.parse(process.env.FAKE_REPLY);
    if (status === 0) throw new Error('connect failed: ' + url + ' ' + init.body);
    return new Response(body, { status });
  };
`;

type Request = { url: string; method: string; body: unknown };

function run(
  args: string[],
  env: Record<string, string> = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET },
  reply: { status: number; body: string } = { status: 200, body: '{"ok":true,"result":true}' },
) {
  const preload = `data:text/javascript,${encodeURIComponent(FAKE_FETCH)}`;
  const child = spawnSync(process.execPath, ['--import', preload, SCRIPT, ...args], {
    env: { ...env, FAKE_REPLY: JSON.stringify(reply) },
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  const requests: Request[] = (child.output[3] ?? '')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  return { code: child.status, out: child.stdout, err: child.stderr, requests };
}

describe('scripts/setup-webhook.mjs', () => {
  it('registers the webhook with the secret and the two update types, and prints ok', () => {
    const result = run(['--url', URL_ARG]);

    expect(result).toMatchObject({ code: 0, out: 'ok\n', err: '' });
    expect(result.requests).toEqual([
      {
        url: `https://api.telegram.org/bot${TOKEN}/setWebhook`,
        method: 'POST',
        body: {
          url: URL_ARG,
          secret_token: SECRET,
          allowed_updates: ['message', 'callback_query'],
        },
      },
    ]);
  });

  it("prints Telegram's description when it refuses, and nothing else", () => {
    const description = 'Bad Request: bad webhook: Failed to resolve host';
    const reply = { status: 400, body: JSON.stringify({ ok: false, description }) };

    const result = run(['--url', URL_ARG], undefined, reply);

    expect(result).toMatchObject({ code: 1, out: `${description}\n`, err: '' });
  });

  it.each([
    ['an http URL', ['--url', 'http://www.cyberkids.uz/api/telegram']],
    ['a value that is no URL', ['--url', 'www.cyberkids.uz']],
    ['no value', ['--url']],
    ['no --url', []],
    ['an unknown argument', ['--token', TOKEN]],
  ])('sends nothing for %s', (_name, args) => {
    const result = run(args);

    expect(result).toMatchObject({ code: 1, out: HTTPS_ONLY, err: '', requests: [] });
  });

  it.each(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET'])(
    'names %s when it is missing, and sends nothing',
    (name) => {
      const env: Record<string, string> = {
        TELEGRAM_BOT_TOKEN: TOKEN,
        TELEGRAM_WEBHOOK_SECRET: SECRET,
      };
      delete env[name];

      const result = run(['--url', URL_ARG], env);

      expect(result).toMatchObject({ code: 1, out: `error: missing ${name}\n`, requests: [] });
    },
  );

  it('keeps the token and the secret out of a network error', () => {
    const result = run(['--url', URL_ARG], undefined, { status: 0, body: '' });

    expect(result).toMatchObject({ code: 1, out: 'error: network\n', err: '' });
  });

  it('prints only the status for a reply that is not JSON', () => {
    const reply = { status: 502, body: '<html>bad gateway</html>' };

    const result = run(['--url', URL_ARG], undefined, reply);

    expect(result).toMatchObject({ code: 1, out: 'error: HTTP 502\n', err: '' });
  });
});
