import { tashkentDay, tashkentTime } from './hours.js';
import { formatPhone } from './phone.js';
import { COURSES, SOURCES, STAGE_BUTTON, isStage, type Stage } from './stages.js';
import type { InlineKeyboard, Lead } from './types.js';

const MONTHS = [
  'yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun',
  'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr',
];

// `yangi` is deliberately absent: a card never offers it as a button.
const KEYBOARD_ROWS: readonly (readonly Stage[])[] = [
  ['qongiroq', 'sinov'],
  ['keldi', 'yozildi', 'rad'],
];

/** For values placed in a Telegram message sent with parse_mode HTML. */
export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function callbackData(id: number, stage: Stage): string {
  return `st:${id}:${stage}`;
}

/** Callback data comes from outside: anything but `st:<id>:<stage>` is null. */
export function parseCallback(data: string): { id: number; stage: Stage } | null {
  const match = /^st:([1-9]\d*):([a-z]+)$/.exec(data);
  if (!match) return null;
  const id = Number(match[1]);
  const stage = match[2];
  return Number.isSafeInteger(id) && isStage(stage) ? { id, stage } : null;
}

// Own keys only: a utm source of "toString" is just an unknown source.
const nameOf = (names: Record<string, string>, key: string | null): string | null =>
  key !== null && Object.hasOwn(names, key) ? names[key]! : null;

function sourceLabel(lead: Lead): string {
  const answer = nameOf(SOURCES, lead.sourceAnswer);
  if (lead.channel === 'phone') return answer ? `Telefon · ${answer}` : 'Telefon';

  const source = answer ?? nameOf(SOURCES, lead.utmSource) ?? lead.utmSource;
  if (!source) return '—';
  return lead.utmMedium ? `${source} (${lead.utmMedium})` : source;
}

function statusLine(lead: Lead): string {
  const by = escapeHtml(lead.stageChangedBy);
  const time = lead.stageChangedAt ? tashkentTime(lead.stageChangedAt) : '';
  const who = [by, time].filter(Boolean).join(', ');
  return `Holat: ${STAGE_BUTTON[lead.stage]}${who ? ` — ${who}` : ''}`;
}

function duplicateLine(dup: { id: number; createdAt: Date }): string {
  const [, month, day] = tashkentDay(dup.createdAt).split('-').map(Number);
  return `⚠️ Bu raqam ${day}-${MONTHS[month! - 1]}da ham yozilgan (#${dup.id})`;
}

export function renderLeadCard(
  lead: Lead,
  dup?: { id: number; createdAt: Date },
): { text: string; reply_markup: InlineKeyboard } {
  const course = nameOf(COURSES, lead.course) ?? '—';
  const lines = [
    `🆕 Yangi ariza #${lead.id} · ${tashkentTime(lead.createdAt)}`,
    `👦 ${escapeHtml(lead.childName)} · 📞 ${escapeHtml(formatPhone(lead.phone))}`,
    `📚 ${escapeHtml(course)} · 📍 ${escapeHtml(sourceLabel(lead))}`,
  ];
  if (dup) lines.push(duplicateLine(dup));
  if (lead.stage !== 'yangi') lines.push(statusLine(lead));

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: KEYBOARD_ROWS.map((row) =>
        row.map((stage) => ({
          text: STAGE_BUTTON[stage],
          callback_data: callbackData(lead.id, stage),
        })),
      ),
    },
  };
}
