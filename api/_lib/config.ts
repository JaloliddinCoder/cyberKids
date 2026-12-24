export interface Config {
  botToken: string;
  chatId: number;
  webhookSecret: string;
  saEmail: string;
  saKey: string;
  sheetId: string;
  cronSecret: string;
  statsToken: string;
}

/** Errors name the variable only: values are secrets and must never reach logs. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const required = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`Missing env: ${name}`);
    return value;
  };

  const integer = (name: string): number => {
    const value = required(name);
    const parsed = Number(value);
    if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(parsed)) {
      throw new Error(`Invalid env: ${name}`);
    }
    return parsed;
  };

  return {
    botToken: required('TELEGRAM_BOT_TOKEN'),
    chatId: integer('TELEGRAM_CHAT_ID'),
    webhookSecret: required('TELEGRAM_WEBHOOK_SECRET'),
    saEmail: required('GOOGLE_SERVICE_ACCOUNT_EMAIL'),
    // Dashboards store the PEM on one line with literal "\n" sequences.
    saKey: required('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n'),
    sheetId: required('GOOGLE_SHEET_ID'),
    cronSecret: required('CRON_SECRET'),
    statsToken: required('STATS_TOKEN'),
  };
}
