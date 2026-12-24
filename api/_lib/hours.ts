import type { Stage } from './stages.js';

// Working hours are Monday-Saturday 09:00-22:00 in Tashkent: fixed UTC+5, no DST.
// "Wall" time is the epoch shifted by that offset, so host time zone never matters.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const OFFSET = 5 * HOUR;
const OPEN = 9 * HOUR;
const CLOSE = 22 * HOUR;
const REMIND_AFTER_MINUTES = 120;

const wall = (d: Date): number => d.getTime() + OFFSET;

/** `day` counts days since 1970-01-01, which was a Thursday (4); Sunday is 0. */
const isSunday = (day: number): boolean => (day + 4) % 7 === 0;

export function isWorkingTime(d: Date): boolean {
  const t = wall(d);
  const day = Math.floor(t / DAY);
  const sinceMidnight = t - day * DAY;
  return !isSunday(day) && sinceMidnight >= OPEN && sinceMidnight < CLOSE;
}

/** Whole working minutes from `from` to `to`; 0 if `to` is not after `from`. */
export function workingMinutesBetween(from: Date, to: Date): number {
  const start = wall(from);
  const end = wall(to);
  if (!(end > start)) return 0;

  let total = 0;
  for (let day = Math.floor(start / DAY); day * DAY < end; day++) {
    if (isSunday(day)) continue;
    const overlap = Math.min(end, day * DAY + CLOSE) - Math.max(start, day * DAY + OPEN);
    total += Math.max(0, overlap);
  }
  return Math.floor(total / MINUTE);
}

/** The Tashkent calendar day as `YYYY-MM-DD`. */
export function tashkentDay(d: Date): string {
  return new Date(wall(d)).toISOString().slice(0, 10);
}

/** The Tashkent wall clock as `HH:MM`. */
export function tashkentTime(d: Date): string {
  return new Date(wall(d)).toISOString().slice(11, 16);
}

/** An uncalled lead is reminded after 2 working hours, at most once per day. */
export function reminderDue(
  lead: { stage: Stage; createdAt: Date; remindedAt: Date | null },
  now: Date,
): boolean {
  return (
    lead.stage === 'yangi' &&
    isWorkingTime(now) &&
    workingMinutesBetween(lead.createdAt, now) >= REMIND_AFTER_MINUTES &&
    (lead.remindedAt === null || tashkentDay(lead.remindedAt) !== tashkentDay(now))
  );
}
