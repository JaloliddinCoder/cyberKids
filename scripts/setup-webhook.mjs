// Registers the bot's webhook: `node scripts/setup-webhook.mjs --url https://<host>/api/telegram`.
// Reads TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET from the environment and prints only
// "ok", Telegram's description of a refusal, or "error: <reason>".
import { parseArgs } from 'node:util';

/** Its message is safe to print: it never holds a value from the environment or the arguments. */
class SetupError extends Error {}

const env = (name) => {
  const value = process.env[name];
  if (!value) throw new SetupError(`missing ${name}`);
  return value;
};

/** Telegram only delivers to https, and the secret header must not travel unencrypted. */
function webhookUrl() {
  try {
    const url = new URL(parseArgs({ options: { url: { type: 'string' } } }).values.url);
    if (url.protocol === 'https:') return url.href;
  } catch {
    // The error may quote an argument.
  }
  throw new SetupError('--url must be an https URL');
}

/** Resolves to Telegram's reason for refusing, or `null` if the webhook is registered. */
async function register() {
  const url = webhookUrl();
  const token = env('TELEGRAM_BOT_TOKEN');
  const secret = env('TELEGRAM_WEBHOOK_SECRET');

  let response;
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url,
        secret_token: secret,
        allowed_updates: ['message', 'callback_query'],
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    // The error may quote the request URL, which holds the token.
    throw new SetupError('network');
  }

  let reply;
  try {
    reply = await response.json();
  } catch {
    throw new SetupError(`HTTP ${response.status}`);
  }
  if (reply?.ok) return null;
  if (typeof reply?.description === 'string') return reply.description;
  throw new SetupError(`HTTP ${response.status}`);
}

try {
  const refusal = await register();
  console.log(refusal ?? 'ok');
  if (refusal !== null) process.exitCode = 1;
} catch (error) {
  console.log(`error: ${error instanceof SetupError ? error.message : 'unexpected'}`);
  process.exitCode = 1;
}
