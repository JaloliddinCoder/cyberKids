import { JWT } from 'google-auth-library';
import { isStage } from './stages.js';
import {
  isLeadId,
  leadNotFound,
  patchEntries,
  type LeadPatch,
  type LeadStore,
} from './store.js';
import type { Lead, StageEvent } from './types.js';

export interface SheetsConfig {
  saEmail: string;
  saKey: string;
  sheetId: string;
  /** Replaces the service-account sign-in in tests. */
  getToken?: () => Promise<string>;
}

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 250;
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

// `Arizalar` columns: A id, B created_at, C child_name, D phone, E course, F source_answer,
// G utm_source, H utm_medium, I utm_campaign, J utm_content, K referrer, L lang, M channel,
// N stage, O stage_changed_at, P stage_changed_by, Q telegram_message_id, R reminded_at, S note.
// `Tarix` columns: A lead_id, B at, C from_stage, D to_stage, E by.
// The headers are written by scripts/setup-sheet.mjs; lead #n is appended to row n + 1.
const PATCH_COLUMN: Record<keyof LeadPatch, string> = {
  stage: 'N',
  stageChangedAt: 'O',
  stageChangedBy: 'P',
  telegramMessageId: 'Q',
  remindedAt: 'R',
  note: 'S',
};

// Every write is RAW: text a parent typed must never be run as a formula.
const RAW = { valueInputOption: 'RAW' };
const APPEND = { ...RAW, insertDataOption: 'INSERT_ROWS' };

type Cell = string | number;
type Values = { values?: unknown[][] };

/** ISO with the Tashkent offset, so the sheet reads as local time. */
const isoTashkent = (date: Date): string =>
  `${new Date(date.getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 19)}+05:00`;

const encode = (value: Date | string | number | null): Cell => {
  if (value === null) return '';
  return value instanceof Date ? isoTashkent(value) : value;
};

const text = (cell: unknown): string => (cell === undefined || cell === null ? '' : String(cell));

// The offset is required: without it the result would depend on the host time zone.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const toDate = (cell: unknown): Date | null => {
  if (typeof cell !== 'string' || !ISO.test(cell)) return null;
  const date = new Date(cell);
  return Number.isNaN(date.getTime()) ? null : date;
};

const toId = (cell: unknown): number | null =>
  typeof cell === 'number' && isLeadId(cell) ? cell : null;

/** A row the bot cannot trust (mid-append, hand edited) is no lead. */
function toLead(cells: unknown[]): Lead | null {
  const [
    idCell,
    createdCell,
    childName,
    phone,
    course,
    sourceAnswer,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    referrer,
    lang,
    channel,
    stage,
    stageChangedAt,
    stageChangedBy,
    telegramMessageId,
    remindedAt,
    note,
  ] = cells;

  const id = toId(idCell);
  const createdAt = toDate(createdCell);
  if (id === null || createdAt === null || !isStage(stage)) return null;

  return {
    id,
    createdAt,
    childName: text(childName),
    phone: text(phone),
    course: text(course) || null,
    sourceAnswer: text(sourceAnswer) || null,
    utmSource: text(utmSource),
    utmMedium: text(utmMedium),
    utmCampaign: text(utmCampaign),
    utmContent: text(utmContent),
    referrer: text(referrer),
    lang: text(lang),
    channel: channel === 'phone' ? 'phone' : 'site',
    stage,
    stageChangedAt: toDate(stageChangedAt),
    stageChangedBy: text(stageChangedBy),
    telegramMessageId: toId(telegramMessageId),
    remindedAt: toDate(remindedAt),
    note: text(note),
  };
}

function toEvent(cells: unknown[]): StageEvent | null {
  const [leadCell, atCell, fromCell, to, by] = cells;
  const leadId = toId(leadCell);
  const at = toDate(atCell);
  const from = text(fromCell) || null;
  if (leadId === null || at === null || !isStage(to) || !(from === null || isStage(from))) {
    return null;
  }
  return { leadId, at, from, to, by: text(by) };
}

function serviceAccountToken(email: string, key: string): () => Promise<string> {
  const client = new JWT({ email, key, scopes: [SCOPE] });
  return async () => {
    const { token } = await client.getAccessToken();
    if (!token) throw new Error('no access token');
    return token;
  };
}

export function createSheetsStore(cfg: SheetsConfig, fetchFn: typeof fetch = fetch): LeadStore {
  const getToken = cfg.getToken ?? serviceAccountToken(cfg.saEmail, cfg.saKey);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cfg.sheetId)}`;

  // Errors carry the method and status only: responses and causes may quote
  // the token, the key or a parent's data.
  const request = async <T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    query: Record<string, string>,
    body?: object,
    /** An HTTP status to answer as an empty reply instead of throwing. */
    emptyOn?: number,
  ): Promise<T> => {
    const fail = (reason: string) => new Error(`sheets ${method} failed: ${reason}`);

    let token: string;
    try {
      token = await getToken();
    } catch {
      throw new Error('sheets auth failed');
    }

    const search = new URLSearchParams(query).toString();
    const url = `${base}/${path}${search && `?${search}`}`;
    const send = async (): Promise<Response> => {
      try {
        return await fetchFn(url, {
          method,
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: body && JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw fail('network error');
      }
    };

    let response = await send();
    if (response.status === 429 || response.status >= 500) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      response = await send();
    }
    if (response.status === emptyOn) return {} as T;
    if (!response.ok) throw fail(`HTTP ${response.status}`);

    try {
      return (await response.json()) as T;
    } catch {
      throw fail('unexpected response');
    }
  };

  const values = (range: string) => `values/${encodeURIComponent(range)}`;

  const read = async (range: string, emptyOn?: number): Promise<unknown[][]> => {
    const query = { valueRenderOption: 'UNFORMATTED_VALUE' };
    const reply = await request<Values>('GET', values(range), query, undefined, emptyOn);
    return reply.values ?? [];
  };

  const append = <T>(range: string, cells: Cell[]): Promise<T> =>
    request<T>('POST', `${values(range)}:append`, APPEND, { values: [cells] });

  // Sorting or deleting rows by hand moves leads, so the id cell is the authority:
  // row id + 1 is only where to look first.
  const rowOf = async (id: number): Promise<number | null> => {
    // A row past the end of the grid is answered with 400, not with an empty range.
    const [cells] = await read(`Arizalar!A${id + 1}`, 400);
    if (cells?.[0] === id) return id + 1;
    const index = (await read('Arizalar!A2:A')).findIndex(([cell]) => cell === id);
    return index < 0 ? null : index + 2;
  };

  return {
    // Two calls: the sheet picks the row atomically and the id follows from it,
    // so two forms sent at once can never get the same id.
    async appendLead(input, createdAt, stage) {
      const reply = await append<{ updates?: { updatedRange?: string } }>('Arizalar!A:S', [
        '',
        isoTashkent(createdAt),
        input.childName,
        input.phone,
        encode(input.course),
        encode(input.sourceAnswer),
        input.utmSource,
        input.utmMedium,
        input.utmCampaign,
        input.utmContent,
        input.referrer,
        input.lang,
        input.channel,
        stage,
        '',
        '',
        '',
        '',
        '',
      ]);

      // A table that does not start at column A would put the id in the wrong cell.
      const match = /^'?Arizalar'?!A(\d+)(?::|$)/.exec(reply.updates?.updatedRange ?? '');
      const row = Number(match?.[1]);
      if (!isLeadId(row - 1)) throw new Error('sheets POST failed: unexpected response');

      const id = row - 1;
      await request('PUT', values(`Arizalar!A${row}`), RAW, { values: [[id]] });
      return {
        ...input,
        id,
        createdAt,
        stage,
        stageChangedAt: null,
        stageChangedBy: '',
        telegramMessageId: null,
        remindedAt: null,
        note: '',
      };
    },

    async getLead(id) {
      if (!isLeadId(id)) return null;
      const row = await rowOf(id);
      if (row === null) return null;
      const [cells] = await read(`Arizalar!A${row}:S${row}`);
      const lead = cells ? toLead(cells) : null;
      // The rows may have moved since the lookup; never answer with someone else's.
      return lead?.id === id ? lead : null;
    },

    async updateLead(id, patch) {
      // Id 0 would address the header row.
      if (!isLeadId(id)) throw new Error('invalid lead id');
      const row = await rowOf(id);
      if (row === null) throw leadNotFound(id);
      const data = patchEntries(patch).map(([key, value]) => ({
        range: `Arizalar!${PATCH_COLUMN[key]}${row}`,
        values: [[encode(value)]],
      }));
      if (data.length) await request('POST', 'values:batchUpdate', {}, { ...RAW, data });
    },

    async appendEvent({ leadId, at, from, to, by }) {
      await append('Tarix!A:E', [leadId, isoTashkent(at), encode(from), to, by]);
    },

    async listLeads() {
      return (await read('Arizalar!A2:S')).flatMap((cells) => toLead(cells) ?? []);
    },

    async listEvents() {
      return (await read('Tarix!A2:E')).flatMap((cells) => toEvent(cells) ?? []);
    },
  };
}
