import { normalizePhone } from './phone.js';
import { COURSES, SOURCES } from './stages.js';

export interface LeadInput {
  childName: string;
  phone: string;
  course: string | null;
  sourceAnswer: string | null;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  referrer: string;
  lang: string;
  channel: 'site' | 'phone';
}

export type ParsedLead =
  | { kind: 'ok'; input: LeadInput }
  | { kind: 'spam' }
  | { kind: 'invalid'; field: string };

const MIN_FILL_MS = 3000;
const MAX_NAME = 60;

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Collapses line breaks and control characters, so a value stays on its own line in a card. */
const oneLine = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/[\s\p{Cc}]+/gu, ' ').trim() : '';

/** Cuts to `max` chars without leaving half of a surrogate pair behind. */
const cut = (value: unknown, max: number): string =>
  oneLine(value)
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '');

// Own keys only: "toString" or "__proto__" are not courses.
const knownKey = (names: Record<string, string>, value: unknown): string | null =>
  typeof value === 'string' && Object.hasOwn(names, value) ? value : null;

/**
 * Validates an untrusted site form body.
 * `now` is part of the interface; the fill time is measured by the form as `elapsedMs`.
 */
export function parseLeadInput(body: unknown, now: number): ParsedLead {
  if (!isObject(body)) return { kind: 'invalid', field: 'body' };

  const { website, elapsedMs } = body;
  const honeypotFilled = website !== undefined && website !== null && website !== '';
  const tooFast =
    typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < MIN_FILL_MS;
  if (honeypotFilled || tooFast) return { kind: 'spam' };

  const childName = oneLine(body.childName);
  if (childName === '' || childName.length > MAX_NAME) return { kind: 'invalid', field: 'childName' };

  const phone = typeof body.phone === 'string' ? normalizePhone(body.phone) : null;
  if (phone === null) return { kind: 'invalid', field: 'phone' };

  const utm = isObject(body.utm) ? body.utm : {};

  return {
    kind: 'ok',
    input: {
      childName,
      phone,
      course: knownKey(COURSES, body.course),
      sourceAnswer: knownKey(SOURCES, body.source),
      utmSource: cut(utm.source, 100),
      utmMedium: cut(utm.medium, 100),
      utmCampaign: cut(utm.campaign, 100),
      utmContent: cut(utm.content, 100),
      referrer: cut(body.referrer, 300),
      lang: cut(body.lang, 5) || 'uz',
      channel: 'site',
    },
  };
}
