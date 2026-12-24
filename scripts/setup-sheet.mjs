// One-time setup of the lead spreadsheet: `node scripts/setup-sheet.mjs`.
// Reads GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY and GOOGLE_SHEET_ID from the
// environment, is safe to run again, and prints only "ok" or "error: <type/status>".
import { JWT } from 'google-auth-library';

// Column order must match api/_lib/sheets-store.ts.
const TABS = {
  Arizalar: [
    'id',
    'created_at',
    'child_name',
    'phone',
    'course',
    'source_answer',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'referrer',
    'lang',
    'channel',
    'stage',
    'stage_changed_at',
    'stage_changed_by',
    'telegram_message_id',
    'reminded_at',
    'note',
  ],
  Tarix: ['lead_id', 'at', 'from_stage', 'to_stage', 'by'],
};
const NOTE = "Bu jadvalni bot yuritadi. Qo'lda tahrirlamang.";
const PROTECTION = 'cyberkids-bot: header row';

/** Its message is safe to print: it never holds a value from the environment or a response. */
class SetupError extends Error {}

const env = (name) => {
  const value = process.env[name];
  if (!value) throw new SetupError(`missing ${name}`);
  return value;
};

async function signIn() {
  const email = env('GOOGLE_SERVICE_ACCOUNT_EMAIL');
  // Dashboards store the PEM on one line with literal "\n" sequences.
  const key = env('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n');
  try {
    const client = new JWT({ email, key, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
    const { token } = await client.getAccessToken();
    if (token) return token;
  } catch {
    // The library's error may quote the credentials.
  }
  throw new SetupError('auth');
}

async function main() {
  const sheetId = encodeURIComponent(env('GOOGLE_SHEET_ID'));
  const token = await signIn();

  const request = async (method, suffix, body) => {
    let response;
    try {
      response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}${suffix}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new SetupError('network');
    }
    if (!response.ok) throw new SetupError(`HTTP ${response.status}`);
    return response.json();
  };

  const readSheets = async () => {
    const fields = 'sheets(properties(sheetId,title),protectedRanges(description))';
    return (await request('GET', `?fields=${fields}`)).sheets ?? [];
  };
  const update = (requests) => request('POST', ':batchUpdate', { requests });
  const findTab = (sheets, title) => sheets.find((sheet) => sheet.properties.title === title);

  let sheets = await readSheets();
  const missing = Object.keys(TABS).filter((title) => !findTab(sheets, title));
  if (missing.length) {
    await update(missing.map((title) => ({ addSheet: { properties: { title } } })));
    sheets = await readSheets();
  }

  for (const [title, header] of Object.entries(TABS)) {
    const current = (await request('GET', `/values/${title}!1:1`)).values?.[0] ?? [];
    if (current.length === 0) {
      await request('PUT', `/values/${title}!A1?valueInputOption=RAW`, { values: [header] });
    } else if (JSON.stringify(current) !== JSON.stringify(header)) {
      // Someone else's data: stop rather than overwrite it.
      throw new SetupError('header_mismatch');
    }
  }

  // The API leaves out zero values, so a missing sheetId means 0.
  const headerRow = (title) => ({
    sheetId: findTab(sheets, title).properties.sheetId ?? 0,
    startRowIndex: 0,
    endRowIndex: 1,
  });

  const requests = Object.keys(TABS)
    .filter(
      (title) =>
        !findTab(sheets, title).protectedRanges?.some((range) => range.description === PROTECTION),
    )
    .map((title) => ({
      addProtectedRange: {
        protectedRange: { range: headerRow(title), description: PROTECTION, warningOnly: true },
      },
    }));

  const cell = await request('GET', '?ranges=Arizalar!A1&fields=sheets(data(rowData(values(note))))');
  if (cell.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.note !== NOTE) {
    requests.push({
      updateCells: {
        range: { ...headerRow('Arizalar'), startColumnIndex: 0, endColumnIndex: 1 },
        rows: [{ values: [{ note: NOTE }] }],
        fields: 'note',
      },
    });
  }

  if (requests.length) await update(requests);
}

try {
  await main();
  console.log('ok');
} catch (error) {
  console.log(`error: ${error instanceof SetupError ? error.message : 'unexpected'}`);
  process.exitCode = 1;
}
