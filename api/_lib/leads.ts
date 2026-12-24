import { reminderDue, tashkentDay } from './hours.js';
import { escapeHtml, renderLeadCard } from './render.js';
import { STAGE_ORDER, type Stage } from './stages.js';
import type { LeadStore } from './store.js';
import type { TelegramApi } from './telegram.js';
import type { Lead, StageEvent } from './types.js';
import type { LeadInput } from './validate.js';

export type Deps = {
  store: LeadStore;
  tg: TelegramApi;
  chatId: number;
  now: () => Date;
  log: (msg: string) => void;
};

const FUNNEL = ['yangi', 'qongiroq', 'sinov', 'keldi', 'yozildi'] as const;

export type Stats = {
  /** Tashkent calendar days; `to` is not included. */
  from: string;
  to: string;
  total: number;
  reached: Record<(typeof FUNNEL)[number], number>;
  rad: number;
  byUtmSource: Record<string, number>;
  byUtmMedium: Record<string, number>;
  byUtmCampaign: Record<string, number>;
  bySourceAnswer: Record<string, number>;
  byChannel: Record<string, number>;
  medianMinutesToCall: number | null;
};

const MINUTE = 60_000;
const DUPLICATE_WINDOW_SECONDS = 30 * 24 * 60 * 60;
// A younger lead may still be in createLead, about to store its own message id.
const RESEND_GRACE_MS = 120_000;
const NO_VALUE = "(yo'q)";

/**
 * Runs a step that must not fail its caller; `undefined` means it failed.
 * The log gets the lead id and step name only: an error may quote a parent's data.
 */
async function attempt<T>(
  deps: Deps,
  id: number,
  step: string,
  run: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await run();
  } catch {
    deps.log(`lead ${id}: ${step} failed`);
    return undefined;
  }
}

/** The latest lead with the same phone in the 30 days before this one. */
function findDuplicate(lead: Lead, leads: Lead[]): Lead | undefined {
  // The sheet keeps whole seconds, so compare those; the id settles a tie.
  const seconds = (item: Lead) => Math.floor(item.createdAt.getTime() / 1000);
  const own = seconds(lead);

  return leads
    .filter((other) => {
      const age = own - seconds(other);
      const earlier = age > 0 || (age === 0 && other.id < lead.id);
      return other.phone === lead.phone && earlier && age <= DUPLICATE_WINDOW_SECONDS;
    })
    .sort((a, b) => seconds(b) - seconds(a) || b.id - a.id)[0];
}

const lookUpDuplicate = (deps: Deps, lead: Lead): Promise<Lead | undefined> =>
  attempt(deps, lead.id, 'duplicate check', async () =>
    findDuplicate(lead, await deps.store.listLeads()),
  );

/**
 * Sends the lead's card and stores which message it is.
 * `null` means no message id is stored, so the cron will send the card again.
 */
async function sendCard(
  deps: Deps,
  lead: Lead,
  dup: Lead | undefined,
  step: 'telegram' | 'resend',
): Promise<number | null> {
  const sent = await attempt(deps, lead.id, step, () => {
    const card = renderLeadCard(lead, dup);
    return deps.tg.sendMessage(deps.chatId, card.text, { reply_markup: card.reply_markup });
  });
  if (!sent) return null;

  const stored = await attempt(deps, lead.id, 'message id', async () => {
    await deps.store.updateLead(lead.id, { telegramMessageId: sent.message_id });
    return sent.message_id;
  });
  return stored ?? null;
}

/**
 * Saves a lead and announces it to the group.
 * Rejects only if the lead could not be saved; later failures are logged.
 */
export async function createLead(
  deps: Deps,
  input: LeadInput,
  opts: { stage?: Stage; by?: string } = {},
): Promise<Lead> {
  const createdAt = deps.now();
  const stage = opts.stage ?? 'yangi';

  let lead: Lead;
  try {
    lead = await deps.store.appendLead(input, createdAt, stage);
  } catch (error) {
    deps.log('lead append failed');
    throw error;
  }
  const { id } = lead;

  if (stage !== 'yangi') {
    const details = { stageChangedAt: createdAt, stageChangedBy: opts.by ?? '' };
    Object.assign(lead, details);
    await attempt(deps, id, 'stage details', () => deps.store.updateLead(id, details));
  }
  await attempt(deps, id, 'event', () =>
    deps.store.appendEvent({
      leadId: id,
      at: createdAt,
      from: null,
      to: stage,
      by: opts.by ?? 'sayt',
    }),
  );

  const dup = await lookUpDuplicate(deps, lead);
  return { ...lead, telegramMessageId: await sendCard(deps, lead, dup, 'telegram') };
}

/**
 * Moves a lead to a stage and updates its card.
 * The same stage again (a double tap) writes nothing.
 */
export async function changeStage(
  deps: Deps,
  id: number,
  to: Stage,
  by: string,
): Promise<'changed' | 'same' | 'missing'> {
  const lead = await deps.store.getLead(id);
  if (!lead) return 'missing';
  if (lead.stage === to) return 'same';

  const at = deps.now();
  const patch = { stage: to, stageChangedAt: at, stageChangedBy: by };
  await deps.store.updateLead(id, patch);
  // The row has changed: a retry would read "same", so failures from here on are only logged.
  await attempt(deps, id, 'event', () =>
    deps.store.appendEvent({ leadId: id, at, from: lead.stage, to, by }),
  );

  const messageId = lead.telegramMessageId;
  if (messageId !== null) {
    const dup = await lookUpDuplicate(deps, lead);
    await attempt(deps, id, 'edit', async () => {
      const card = renderLeadCard({ ...lead, ...patch }, dup);
      await deps.tg.editMessageText(deps.chatId, messageId, card.text, card.reply_markup);
    });
  }
  return 'changed';
}

/** The cron job: sends cards that never arrived, then reminds about uncalled leads. */
export async function runReminders(deps: Deps): Promise<{ reminded: number; resent: number }> {
  const now = deps.now();
  const leads = await deps.store.listLeads();
  let reminded = 0;
  let resent = 0;

  for (const lead of leads) {
    const age = now.getTime() - lead.createdAt.getTime();
    if (lead.telegramMessageId !== null || age < RESEND_GRACE_MS) continue;
    lead.telegramMessageId = await sendCard(deps, lead, findDuplicate(lead, leads), 'resend');
    if (lead.telegramMessageId !== null) resent++;
  }

  for (const lead of leads) {
    const messageId = lead.telegramMessageId;
    // Without a card there is nothing to reply to; a later run has another go.
    if (messageId === null || !reminderDue(lead, now)) continue;

    const sent = await attempt(deps, lead.id, 'reminder', () =>
      deps.tg.sendMessage(
        deps.chatId,
        `⏰ #${lead.id} ${escapeHtml(lead.childName)} — 2 soatdan beri qo'ng'iroq qilinmadi`,
        { reply_to_message_id: messageId, allow_sending_without_reply: true },
      ),
    );
    if (!sent) continue;

    reminded++;
    await attempt(deps, lead.id, 'reminder time', () =>
      deps.store.updateLead(lead.id, { remindedAt: now }),
    );
  }

  return { reminded, resent };
}

function countBy(leads: Lead[], keyOf: (lead: Lead) => string | null): Record<string, number> {
  const counts = new Map<string, number>();
  for (const lead of leads) {
    const key = keyOf(lead) || NO_VALUE;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // fromEntries defines own properties, so a utm value such as "__proto__" stays a plain key.
  return Object.fromEntries(counts);
}

/** How many leads got at least as far as each funnel stage. */
function countReached(leads: Lead[], events: StageEvent[]): Stats['reached'] {
  const furthest = new Map<number, number>();
  const visit = (id: number, stage: Stage | null) => {
    if (stage === null) return;
    // Every lead starts at `yangi`, so `rad`, which is outside the funnel, never lowers it.
    furthest.set(id, Math.max(furthest.get(id) ?? STAGE_ORDER.yangi, STAGE_ORDER[stage]));
  };
  for (const event of events) {
    visit(event.leadId, event.from);
    visit(event.leadId, event.to);
  }
  for (const lead of leads) visit(lead.id, lead.stage);

  const count = (stage: Stage) =>
    leads.filter((lead) => furthest.get(lead.id)! >= STAGE_ORDER[stage]).length;
  return Object.fromEntries(FUNNEL.map((stage) => [stage, count(stage)])) as Stats['reached'];
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Wall-clock minutes from a lead's creation to its first `yangi` → `qongiroq` event. */
function minutesToCall(leads: Lead[], events: StageEvent[]): number[] {
  const firstCall = new Map<number, number>();
  for (const { leadId, at, from, to } of events) {
    if (from !== 'yangi' || to !== 'qongiroq') continue;
    firstCall.set(leadId, Math.min(firstCall.get(leadId) ?? Infinity, at.getTime()));
  }
  return leads.flatMap((lead) => {
    const called = firstCall.get(lead.id);
    return called === undefined ? [] : [(called - lead.createdAt.getTime()) / MINUTE];
  });
}

/** Aggregates over leads created in [from, to). Carries no names or phones. */
export async function stats(deps: Deps, from: Date, to: Date): Promise<Stats> {
  const [all, events] = await Promise.all([deps.store.listLeads(), deps.store.listEvents()]);
  const leads = all.filter((lead) => lead.createdAt >= from && lead.createdAt < to);

  return {
    from: tashkentDay(from),
    to: tashkentDay(to),
    total: leads.length,
    reached: countReached(leads, events),
    rad: leads.filter((lead) => lead.stage === 'rad').length,
    byUtmSource: countBy(leads, (lead) => lead.utmSource),
    byUtmMedium: countBy(leads, (lead) => lead.utmMedium),
    byUtmCampaign: countBy(leads, (lead) => lead.utmCampaign),
    bySourceAnswer: countBy(leads, (lead) => lead.sourceAnswer),
    byChannel: countBy(leads, (lead) => lead.channel),
    medianMinutesToCall: median(minutesToCall(leads, events)),
  };
}
