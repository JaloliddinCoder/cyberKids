import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSheetsStore } from '../api/_lib/sheets-store.js';
import { at, describeLeadStore, input } from './store-contract.js';

const jwt = vi.hoisted(() => ({ options: [] as unknown[] }));
vi.mock('google-auth-library', () => ({
  JWT: class {
    constructor(options: unknown) {
      jwt.options.push(options);
    }
    async getAccessToken() {
      return { token: 'jwt-token' };
    }
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const TOKEN = 'ya29.SECRET-token';
const cfg = {
  saEmail: 'bot@example.iam.gserviceaccount.com',
  saKey: 'PRIVATE-KEY-MATERIAL',
  sheetId: 'sheet123',
  getToken: async () => TOKEN,
};

type Cell = string | number;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Fetch mock that answers with the given responses in order. */
const replies = (...responses: Response[]) =>
  vi.fn<typeof fetch>(async () => {
    const next = responses.shift();
    if (!next) throw new Error('unexpected request');
    return next;
  });

const calls = (fetchFn: ReturnType<typeof replies>) =>
  fetchFn.mock.calls.map(([url, init]) => {
    const parsed = new URL(String(url));
    return {
      method: init?.method,
      path: decodeURIComponent(parsed.pathname).replace('/v4/spreadsheets/sheet123/', ''),
      query: Object.fromEntries(parsed.searchParams),
      body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
      headers: new Headers(init?.headers),
      signal: init?.signal,
      host: parsed.host,
    };
  });

const appended = (row: number) =>
  json({ updates: { updatedRange: `Arizalar!A${row}:S${row}` } });

/** A full `Arizalar` row, columns A to S. */
const row = (over: Record<number, Cell> = {}): Cell[] => {
  const cells: Cell[] = [
    27,
    '2026-12-24T14:32:00+05:00',
    'Ali',
    '+998901234567',
    'web',
    'instagram',
    'instagram',
    'bio',
    '',
    '',
    '',
    'uz',
    'site',
    'yangi',
    '',
    '',
    '',
    '',
    '',
  ];
  for (const [index, value] of Object.entries(over)) cells[Number(index)] = value;
  return cells;
};

const failure = async (call: Promise<unknown>): Promise<Error> => {
  try {
    await call;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a rejection');
};

/** The reply to the single-cell read that locates a lead's row. */
const idCell = (id: Cell = 27) => json({ values: [[id]] });

/** Just enough of the Sheets values API to run the shared store behaviour. */
function fakeSheets(leadRows: Cell[][] = [], gridRows = 1000): typeof fetch {
  const tabs: Record<string, Cell[][]> = {
    Arizalar: [['id'], ...leadRows],
    Tarix: [['lead_id']],
  };
  const column = (letter: string) => letter.charCodeAt(0) - 'A'.charCodeAt(0);

  const write = (range: string, values: Cell[][]) => {
    const [, tab, letter, number] = /^(\w+)!([A-S])(\d+)$/.exec(range)!;
    const rows = tabs[tab!]!;
    while (rows.length < Number(number)) rows.push([]);
    const target = rows[Number(number) - 1]!;
    values[0]!.forEach((value, i) => {
      const index = column(letter!) + i;
      while (target.length < index) target.push('');
      target[index] = value;
    });
  };

  // The API omits trailing empty cells and rows.
  const trim = (rows: Cell[][]) => {
    const out = rows.map((cells) => {
      const copy = [...cells];
      while (copy.length && copy.at(-1) === '') copy.pop();
      return copy;
    });
    while (out.length && out.at(-1)!.length === 0) out.pop();
    return out;
  };

  return async (url, init) => {
    const path = decodeURIComponent(new URL(String(url)).pathname).replace(
      '/v4/spreadsheets/sheet123/',
      '',
    );
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;

    if (path === 'values:batchUpdate') {
      for (const item of body.data) write(item.range, item.values);
      return json({});
    }
    const range = path.replace(/^values\//, '');
    if (init?.method === 'POST' && range.endsWith(':append')) {
      const tab = range.split('!')[0]!;
      const rows = tabs[tab]!;
      rows.push(...structuredClone(body.values as Cell[][]));
      const last = tab === 'Arizalar' ? 'S' : 'E';
      return json({ updates: { updatedRange: `${tab}!A${rows.length}:${last}${rows.length}` } });
    }
    if (init?.method === 'PUT') {
      write(range, body.values);
      return json({});
    }
    // A cell (`A28`), a row (`A28:S28`) or an open block (`A2:A`, `A2:S`).
    const [, tab, left, from, right, to] = /^(\w+)!([A-S])(\d+)(?::([A-S])(\d*))?$/.exec(range)!;
    // Like the API, a range starting past the grid is an error, not an empty result.
    if (Number(from) > Math.max(gridRows, tabs[tab!]!.length)) {
      return json({ error: { message: 'Range exceeds grid limits.' } }, 400);
    }
    const end = right === undefined ? Number(from) : to ? Number(to) : undefined;
    const values = trim(
      tabs[tab!]!.slice(Number(from) - 1, end).map((cells) =>
        cells.slice(column(left!), column(right ?? left!) + 1),
      ),
    );
    return json(values.length ? { range, values } : { range });
  };
}

describeLeadStore('sheets store', () => createSheetsStore(cfg, fakeSheets()));

describe('createSheetsStore appendLead', () => {
  it('appends with an empty id, then writes the id taken from the row', async () => {
    const fetchFn = replies(appended(28), json({}));
    const lead = await createSheetsStore(cfg, fetchFn).appendLead(input(), at('14:32:00'), 'yangi');

    expect(lead.id).toBe(27);
    const [append, setId] = calls(fetchFn);
    expect(append).toMatchObject({
      host: 'sheets.googleapis.com',
      method: 'POST',
      path: 'values/Arizalar!A:S:append',
      query: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
    });
    expect(append!.body).toEqual({
      values: [
        row({ 0: '', 10: 'https://l.instagram.com/' }),
      ],
    });
    expect(setId).toMatchObject({
      method: 'PUT',
      path: 'values/Arizalar!A28',
      query: { valueInputOption: 'RAW' },
      body: { values: [[27]] },
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('sends the token, a timeout and a JSON content type', async () => {
    const fetchFn = replies(appended(2), json({}));
    await createSheetsStore(cfg, fetchFn).appendLead(input(), at('14:32:00'), 'yangi');

    for (const call of calls(fetchFn)) {
      expect(call.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
      expect(call.headers.get('content-type')).toBe('application/json');
      expect(call.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('sends a formula-like name unchanged with RAW', async () => {
    const fetchFn = replies(appended(2), json({}));
    await createSheetsStore(cfg, fetchFn).appendLead(
      input({ childName: '=HYPERLINK("x")' }),
      at('14:32:00'),
      'yangi',
    );

    const [append] = calls(fetchFn);
    expect(append!.query.valueInputOption).toBe('RAW');
    expect((append!.body as { values: Cell[][] }).values[0]![2]).toBe('=HYPERLINK("x")');
  });

  it('writes dates as ISO strings in Tashkent time and nulls as empty cells', async () => {
    const fetchFn = replies(appended(2), json({}));
    await createSheetsStore(cfg, fetchFn).appendLead(
      input({ course: null, sourceAnswer: null }),
      new Date('2026-12-31T21:30:00Z'),
      'yangi',
    );

    const cells = (calls(fetchFn)[0]!.body as { values: Cell[][] }).values[0]!;
    expect(cells).toHaveLength(19);
    expect(cells[1]).toBe('2027-01-01T02:30:00+05:00');
    expect(cells[4]).toBe('');
    expect(cells[5]).toBe('');
  });

  it.each([
    ['no updates', {}],
    ['the header row', { updates: { updatedRange: 'Arizalar!A1:S1' } }],
    ['a shifted table', { updates: { updatedRange: 'Arizalar!B28:T28' } }],
    ['another tab', { updates: { updatedRange: 'Tarix!A28:S28' } }],
  ])('writes no id when the append reports %s', async (_name, body) => {
    const fetchFn = replies(json(body));
    const error = await failure(
      createSheetsStore(cfg, fetchFn).appendLead(input(), at('14:32:00'), 'yangi'),
    );

    expect(error.message).toBe('sheets POST failed: unexpected response');
    expect(fetchFn).toHaveBeenCalledOnce();
  });
});

describe('createSheetsStore reads', () => {
  it('checks the id cell of row id + 1, then reads that row, unformatted', async () => {
    const fetchFn = replies(idCell(), json({ values: [row()] }));
    const lead = await createSheetsStore(cfg, fetchFn).getLead(27);

    const query = { valueRenderOption: 'UNFORMATTED_VALUE' };
    expect(calls(fetchFn)).toMatchObject([
      { method: 'GET', path: 'values/Arizalar!A28', query },
      { method: 'GET', path: 'values/Arizalar!A28:S28', query },
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(lead).toMatchObject({ id: 27, createdAt: at('14:32:00'), childName: 'Ali' });
  });

  it('asks nothing for an impossible id', async () => {
    const fetchFn = replies();
    const store = createSheetsStore(cfg, fetchFn);
    expect(await store.getLead(0)).toBeNull();
    expect(await store.getLead(-3)).toBeNull();
    await expect(store.updateLead(0, { stage: 'rad' })).rejects.toThrow('invalid lead id');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('does not return another lead if the row changes between the two reads', async () => {
    const fetchFn = replies(idCell(), json({ values: [row({ 0: 3 })] }));
    expect(await createSheetsStore(cfg, fetchFn).getLead(27)).toBeNull();
  });

  it('skips rows without a usable id, creation date or stage', async () => {
    const fetchFn = replies(
      json({
        values: [
          row({ 0: 1 }),
          [],
          row({ 0: '' }),
          row({ 0: 'abc' }),
          row({ 0: 5, 1: '' }),
          row({ 0: 6, 1: 'yesterday' }),
          row({ 0: 7, 1: 46015.6 }),
          row({ 0: 8, 13: 'lost' }),
          row({ 0: 9, 13: '' }),
          row({ 0: 10 }),
        ],
      }),
    );
    const leads = await createSheetsStore(cfg, fetchFn).listLeads();

    expect(leads.map((lead) => lead.id)).toEqual([1, 10]);
    expect(calls(fetchFn)[0]).toMatchObject({
      path: 'values/Arizalar!A2:S',
      query: { valueRenderOption: 'UNFORMATTED_VALUE' },
    });
  });

  it('maps unusable optional cells to null and accepts a row cut short', async () => {
    const fetchFn = replies(
      idCell(),
      json({ values: [row({ 4: '', 5: '', 14: 'soon', 16: 'x', 17: '2026-13-45' })] }),
      idCell(),
      json({ values: [row().slice(0, 14)] }),
    );
    const store = createSheetsStore(cfg, fetchFn);
    const empty = {
      stageChangedAt: null,
      stageChangedBy: '',
      telegramMessageId: null,
      remindedAt: null,
      note: '',
    };

    expect(await store.getLead(27)).toMatchObject({ ...empty, course: null, sourceAnswer: null });
    expect(await store.getLead(27)).toMatchObject(empty);
  });

  it('skips broken history rows', async () => {
    const good: Cell[] = [1, '2026-12-24T15:10:00+05:00', 'yangi', 'qongiroq', 'Admin'];
    const fetchFn = replies(
      json({
        values: [
          good,
          ['', good[1]!, 'yangi', 'qongiroq', 'Admin'],
          [1, '', 'yangi', 'qongiroq', 'Admin'],
          [1, good[1]!, 'lost', 'qongiroq', 'Admin'],
          [1, good[1]!, 'yangi', '', 'Admin'],
        ],
      }),
    );
    const events = await createSheetsStore(cfg, fetchFn).listEvents();

    expect(events).toEqual([
      { leadId: 1, at: at('15:10:00'), from: 'yangi', to: 'qongiroq', by: 'Admin' },
    ]);
    expect(calls(fetchFn)[0]!.path).toBe('values/Tarix!A2:E');
  });
});

describe('createSheetsStore when rows drifted', () => {
  // Lead #10 was deleted by hand: every later lead now sits one row higher, #27 in row 27.
  const drifted = () =>
    Array.from({ length: 28 }, (_, i) => i + 1)
      .filter((id) => id !== 10)
      .map((id) => row({ 0: id, 2: `child ${id}` }));

  const setup = () => {
    const fetchFn = vi.fn<typeof fetch>(fakeSheets(drifted()));
    return { fetchFn, store: createSheetsStore(cfg, fetchFn) };
  };
  const paths = (fetchFn: ReturnType<typeof replies>) => calls(fetchFn).map((call) => call.path);

  it('finds the lead by the id column', async () => {
    const { fetchFn, store } = setup();

    expect(await store.getLead(27)).toMatchObject({ id: 27, childName: 'child 27' });
    expect(paths(fetchFn)).toEqual([
      'values/Arizalar!A28',
      'values/Arizalar!A2:A',
      'values/Arizalar!A27:S27',
    ]);
  });

  it('writes to the row that holds the id', async () => {
    const { fetchFn, store } = setup();

    await store.updateLead(27, { stage: 'sinov' });

    expect(calls(fetchFn).at(-1)!.body).toEqual({
      valueInputOption: 'RAW',
      data: [{ range: 'Arizalar!N27', values: [['sinov']] }],
    });
    expect(await store.getLead(27)).toMatchObject({ stage: 'sinov' });
    expect(await store.getLead(28)).toMatchObject({ stage: 'yangi' });
  });

  it('finds a lead past a blank row', async () => {
    const rows = [row({ 0: 2 }), [], row({ 0: 1 })];
    const store = createSheetsStore(cfg, fakeSheets(rows));

    await store.updateLead(1, { stage: 'keldi' });

    expect((await store.listLeads()).map((lead) => [lead.id, lead.stage])).toEqual([
      [2, 'yangi'],
      [1, 'keldi'],
    ]);
  });

  it('finds the lead when its usual row was trimmed off the grid', async () => {
    // Header plus 27 leads and no empty tail: lead #28 sits in the last row, 28.
    const fetchFn = vi.fn<typeof fetch>(fakeSheets(drifted(), 28));
    const store = createSheetsStore(cfg, fetchFn);

    await store.updateLead(28, { stage: 'sinov' });

    expect(paths(fetchFn)).toEqual([
      'values/Arizalar!A29',
      'values/Arizalar!A2:A',
      'values:batchUpdate',
    ]);
    expect(calls(fetchFn).at(-1)!.body).toMatchObject({
      data: [{ range: 'Arizalar!N28', values: [['sinov']] }],
    });
    expect(await store.getLead(28)).toMatchObject({ id: 28, stage: 'sinov' });
  });

  it('returns null and writes nothing for an id that is in no row', async () => {
    const { fetchFn, store } = setup();

    expect(await store.getLead(10)).toBeNull();
    await expect(store.updateLead(10, { stage: 'sinov' })).rejects.toThrow('lead 10 not found');
    expect(calls(fetchFn).every((call) => call.method === 'GET')).toBe(true);
  });
});

describe('createSheetsStore writes', () => {
  it('reads one id cell, then writes only the stage cell', async () => {
    const fetchFn = replies(idCell(), json({}));
    await createSheetsStore(cfg, fetchFn).updateLead(27, { stage: 'sinov' });

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(calls(fetchFn)).toMatchObject([
      { method: 'GET', path: 'values/Arizalar!A28' },
      { method: 'POST', path: 'values:batchUpdate' },
    ]);
    expect(calls(fetchFn)[1]!.body).toEqual({
      valueInputOption: 'RAW',
      data: [{ range: 'Arizalar!N28', values: [['sinov']] }],
    });
  });

  it('writes each patched field to its own column in one request', async () => {
    const fetchFn = replies(idCell(1), json({}));
    await createSheetsStore(cfg, fetchFn).updateLead(1, {
      stage: 'keldi',
      stageChangedAt: at('15:10:00'),
      stageChangedBy: '=Admin',
      telegramMessageId: 55,
      remindedAt: null,
      note: 'n',
    });

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(calls(fetchFn)[1]!.body).toEqual({
      valueInputOption: 'RAW',
      data: [
        { range: 'Arizalar!N2', values: [['keldi']] },
        { range: 'Arizalar!O2', values: [['2026-12-24T15:10:00+05:00']] },
        { range: 'Arizalar!P2', values: [['=Admin']] },
        { range: 'Arizalar!Q2', values: [[55]] },
        { range: 'Arizalar!R2', values: [['']] },
        { range: 'Arizalar!S2', values: [['n']] },
      ],
    });
  });

  it('writes nothing for an empty patch', async () => {
    const fetchFn = replies(idCell(1));
    await createSheetsStore(cfg, fetchFn).updateLead(1, {});
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(calls(fetchFn)[0]!.method).toBe('GET');
  });

  it('appends an event to the history tab with RAW', async () => {
    const fetchFn = replies(json({}));
    await createSheetsStore(cfg, fetchFn).appendEvent({
      leadId: 27,
      at: at('15:10:00'),
      from: null,
      to: 'yangi',
      by: 'site',
    });

    expect(calls(fetchFn)[0]).toMatchObject({
      method: 'POST',
      path: 'values/Tarix!A:E:append',
      query: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
      body: { values: [[27, '2026-12-24T15:10:00+05:00', '', 'yangi', 'site']] },
    });
  });
});

describe('createSheetsStore failures', () => {
  it.each([429, 500, 503])('retries HTTP %i once, within 500 ms', async (status) => {
    vi.useFakeTimers();
    const fetchFn = replies(json({}, status), json({ values: [row()] }));
    const leads = createSheetsStore(cfg, fetchFn).listLeads();

    await vi.advanceTimersByTimeAsync(500);

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(await leads).toHaveLength(1);
  });

  it('gives up after one retry', async () => {
    const fetchFn = replies(json({}, 429), json({}, 429));
    const error = await failure(createSheetsStore(cfg, fetchFn).listLeads());

    expect(error.message).toBe('sheets GET failed: HTTP 429');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 404, 500])('still throws when the row probe gets HTTP %i', async (status) => {
    const fetchFn = replies(json({}, status), json({}, status));
    const error = await failure(createSheetsStore(cfg, fetchFn).getLead(27));

    expect(error.message).toBe(`sheets GET failed: HTTP ${status}`);
  });

  it.each([
    ['the column scan', [json({}, 400), json({}, 400)]],
    ['the lead row', [idCell(), json({}, 400)]],
  ])('still throws on HTTP 400 from %s', async (_name, responses) => {
    const fetchFn = replies(...responses);
    const error = await failure(createSheetsStore(cfg, fetchFn).getLead(27));

    expect(error.message).toBe('sheets GET failed: HTTP 400');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403, 404])('does not retry HTTP %i', async (status) => {
    const fetchFn = replies(json({}, status));
    const error = await failure(createSheetsStore(cfg, fetchFn).listEvents());

    expect(error.message).toBe(`sheets GET failed: HTTP ${status}`);
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it('keeps the token, key and cell values out of errors', async () => {
    const echo = { error: { message: `bad value Ali +998901234567 ${TOKEN}` } };
    const rejected = createSheetsStore(cfg, replies(json(echo, 400)));
    const offline = createSheetsStore(
      cfg,
      vi.fn<typeof fetch>(async (url, init) => {
        throw new TypeError(`failed ${String(url)} ${JSON.stringify(init)}`);
      }),
    );
    const garbled = createSheetsStore(cfg, replies(new Response(`<html>${TOKEN}`)));

    for (const [store, message] of [
      [rejected, 'sheets POST failed: HTTP 400'],
      [offline, 'sheets POST failed: network error'],
      [garbled, 'sheets POST failed: unexpected response'],
    ] as const) {
      const error = await failure(store.appendLead(input(), at('14:32:00'), 'yangi'));
      expect(error.message).toBe(message);
      expect(error.cause).toBeUndefined();
      for (const secret of [TOKEN, cfg.saKey, 'Ali', '998901234567']) {
        expect(String(error.stack)).not.toContain(secret);
      }
    }
  });

  it('hides the reason a token could not be fetched', async () => {
    const fetchFn = replies();
    const getToken = async (): Promise<string> => {
      throw new Error(`bad key ${cfg.saKey}`);
    };
    const error = await failure(createSheetsStore({ ...cfg, getToken }, fetchFn).listLeads());

    expect(error.message).toBe('sheets auth failed');
    expect(error.cause).toBeUndefined();
    expect(String(error.stack)).not.toContain(cfg.saKey);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('createSheetsStore defaults', () => {
  it('signs in as the service account with the spreadsheets scope only', async () => {
    const { saEmail, saKey, sheetId } = cfg;
    const fetchFn = replies(json({}));
    vi.stubGlobal('fetch', fetchFn);

    await createSheetsStore({ saEmail, saKey, sheetId }).listLeads();

    expect(jwt.options).toEqual([
      { email: saEmail, key: saKey, scopes: ['https://www.googleapis.com/auth/spreadsheets'] },
    ]);
    expect(calls(fetchFn)[0]!.headers.get('authorization')).toBe('Bearer jwt-token');
  });
});
