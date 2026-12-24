import { tashkentDay, tashkentTime } from './hours.js';
import { changeStage, createLead, type Deps } from './leads.js';
import { normalizePhone } from './phone.js';
import { escapeHtml, parseCallback } from './render.js';
import { SOURCES, STAGE_BUTTON } from './stages.js';
import type { Lead, StageEvent } from './types.js';
import type { LeadInput } from './validate.js';

type Yangi = { childName: string; phone: string; source: string | null; callback: boolean };

const MAX_NAME = 60;
const UNCALLED_SHOWN = 5;
const SECTION_LINES = 30;
const EMPTY = '—';
const OPEN_STAGES = ['yangi', 'qongiroq', 'sinov', 'keldi'] as const;
const SAVE_FAILED = "⚠️ Saqlab bo'lmadi. Birozdan keyin qayta urinib ko'ring.";
const TAP_FAILED = '⚠️ Saqlanmadi, qayta bosing';

const FORMAT_ERROR =
  'Format: /yangi <ism> <telefon> [manba] [qayta]\nMasalan: /yangi Ali +998 90 123 45 67 instagram';

/** Plain text: it is escaped when sent. */
export const YORDAM_TEXT = [
  'Buyruqlar:',
  "/yangi <ism> <telefon> [manba] [qayta] — telefon orqali kelgan arizani qo'shish",
  "/holat — bosqichlar bo'yicha arizalar soni va qo'ng'iroq kutayotganlar",
  "/bugun — bugungi yangi arizalar va holat o'zgarishlari",
  "/yordam — buyruqlar ro'yxati",
  '',
  `Manba: ${Object.keys(SOURCES).join(', ')}`,
  "qayta — ota-onaga qayta qo'ng'iroq qilish kerak bo'lsa",
].join('\n');

/** The first, then shortest, run of words that reads as a phone number. */
function findPhone(words: string[]): { start: number; end: number; phone: string } | null {
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= words.length; end++) {
      const phone = normalizePhone(words.slice(start, end).join(' '));
      if (phone !== null) return { start, end, phone };
    }
  }
  return null;
}

/** `<ism> <telefon> [manba] [qayta]`: the arguments of `/yangi`. */
export function parseYangi(args: string): Yangi | { error: string } {
  const error = { error: FORMAT_ERROR };
  const words = args.split(/\s+/).filter(Boolean);
  const found = findPhone(words);
  if (!found) return error;

  const childName = words.slice(0, found.start).join(' ');
  if (childName === '' || childName.length > MAX_NAME) return error;

  let source: string | null = null;
  let callback = false;
  for (const word of words.slice(found.end)) {
    const key = word.toLowerCase();
    if (key === 'qayta' && !callback) callback = true;
    else if (Object.hasOwn(SOURCES, key) && source === null) source = key;
    else return error;
  }
  return { childName, phone: found.phone, source, callback };
}

const leadLine = (lead: Lead): string =>
  `#${lead.id} ${escapeHtml(lead.childName)} · ${tashkentTime(lead.createdAt)}`;

/** The lines of one list, cut so that a busy day still fits in a Telegram message. */
const section = (lines: string[]): string[] => {
  if (lines.length === 0) return [EMPTY];
  const hidden = lines.length - SECTION_LINES;
  return hidden > 0 ? [...lines.slice(0, SECTION_LINES), `… va yana ${hidden} ta`] : lines;
};

/** How many leads are at each open stage, and who has waited longest for a call. */
export function renderHolat(leads: Lead[], _now: Date): string {
  const uncalled = leads
    .filter((lead) => lead.stage === 'yangi')
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id)
    .slice(0, UNCALLED_SHOWN);

  return [
    '📊 Holat',
    ...OPEN_STAGES.map(
      (stage) => `${STAGE_BUTTON[stage]}: ${leads.filter((lead) => lead.stage === stage).length}`,
    ),
    '',
    "Qo'ng'iroq kutayotganlar (eng eskisi birinchi):",
    ...section(uncalled.map(leadLine)),
  ].join('\n');
}

/** Today's new leads and stage changes; "today" is the Tashkent calendar day. */
export function renderBugun(leads: Lead[], events: StageEvent[], now: Date): string {
  const today = tashkentDay(now);
  const added = leads.filter((lead) => tashkentDay(lead.createdAt) === today);
  // An event with no `from` is a lead being created: it is already listed as new.
  const changes = events.filter((event) => event.from !== null && tashkentDay(event.at) === today);

  return [
    '📅 Bugun',
    '',
    'Yangi arizalar:',
    ...section(added.map(leadLine)),
    '',
    "Holat o'zgarishlari:",
    ...section(
      changes.map(
        ({ leadId, to, by }) => `#${leadId} → ${STAGE_BUTTON[to]} (${escapeHtml(by)})`,
      ),
    ),
  ].join('\n');
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Whether a message was posted in the one group the bot serves. */
const inChat = (message: unknown, chatId: number): message is Record<string, unknown> =>
  isObject(message) && isObject(message.chat) && message.chat.id === chatId;

/** `@username`, or the person's name if there is none. */
function userName(from: unknown): string {
  if (!isObject(from)) return '';
  const { username, first_name, last_name } = from;
  if (typeof username === 'string' && username) return `@${username}`;
  return [first_name, last_name].filter((part) => typeof part === 'string' && part).join(' ');
}

async function onCallback(
  deps: Deps,
  chatId: number,
  query: Record<string, unknown>,
): Promise<void> {
  const { id, data, from, message } = query;
  if (typeof id !== 'string' || !inChat(message, chatId)) return;

  let reply: string | undefined;
  // Whatever happens, the query is answered so the button stops spinning.
  try {
    const tap = typeof data === 'string' ? parseCallback(data) : null;
    if (!tap) return;
    const result = await changeStage(deps, tap.id, tap.stage, userName(from));
    if (result === 'changed') reply = 'Saqlandi';
    if (result === 'missing') reply = 'Ariza topilmadi';
  } catch (error) {
    reply = TAP_FAILED;
    throw error;
  } finally {
    await deps.tg.answerCallbackQuery(id, reply);
  }
}

async function onMessage(
  deps: Deps,
  chatId: number,
  message: Record<string, unknown>,
): Promise<void> {
  const { text, from } = message;
  const match = typeof text === 'string' ? /^(\/\S+)([\s\S]*)$/.exec(text) : null;
  if (!match) return;
  // In a group Telegram may write the command as `/yangi@BotName`.
  const command = match[1]!.split('@')[0]!.toLowerCase();

  // Telegram reads every message as HTML, so plain texts are escaped here.
  const send = async (html: string) => {
    await deps.tg.sendMessage(chatId, html);
  };

  if (command === '/yangi') {
    const parsed = parseYangi(match[2]!);
    if ('error' in parsed) return send(escapeHtml(parsed.error));
    const input: LeadInput = {
      childName: parsed.childName,
      phone: parsed.phone,
      course: null,
      sourceAnswer: parsed.source,
      utmSource: '',
      utmMedium: '',
      utmCampaign: '',
      utmContent: '',
      referrer: '',
      lang: 'uz',
      channel: 'phone',
    };
    // A phone lead has already been spoken to, unless they are to be called back.
    const opts = { stage: parsed.callback ? 'yangi' : 'qongiroq', by: userName(from) } as const;
    try {
      // createLead sends the card itself: that is the reply.
      await createLead(deps, input, opts);
    } catch (error) {
      // It rejects only if nothing was saved, so the admin has to send the command again.
      await send(SAVE_FAILED);
      throw error;
    }
  } else if (command === '/holat') {
    await send(renderHolat(await deps.store.listLeads(), deps.now()));
  } else if (command === '/bugun') {
    const [leads, events] = await Promise.all([deps.store.listLeads(), deps.store.listEvents()]);
    await send(renderBugun(leads, events, deps.now()));
  } else if (command === '/yordam') {
    await send(escapeHtml(YORDAM_TEXT));
  }
}

/** Acts on one Telegram update. Anything not from the group, or not understood, is ignored. */
export async function handleUpdate(
  deps: Deps,
  cfg: { chatId: number },
  update: unknown,
): Promise<void> {
  if (!isObject(update)) return;
  const { message, callback_query: query } = update;

  if (isObject(query)) await onCallback(deps, cfg.chatId, query);
  else if (inChat(message, cfg.chatId)) await onMessage(deps, cfg.chatId, message);
}
