import { describe, expect, it } from 'vitest';
import { isWorkingTime, reminderDue, tashkentDay, workingMinutesBetween } from '../api/_lib/hours.js';
import type { Stage } from '../api/_lib/stages.js';

// 2026-12-26 is a Saturday, 27 a Sunday, 28 a Monday.
const at = (day: number, time: string): Date => new Date(`2026-12-${day}T${time}:00+05:00`);

describe('isWorkingTime', () => {
  it.each([
    [at(28, '09:00'), true],
    [at(28, '21:59'), true],
    [at(26, '12:00'), true],
    [at(28, '08:59'), false],
    [at(28, '22:00'), false],
    [at(27, '12:00'), false],
  ])('%s -> %s', (date, expected) => {
    expect(isWorkingTime(date)).toBe(expected);
  });
});

describe('workingMinutesBetween', () => {
  it('counts minutes inside one working day', () => {
    expect(workingMinutesBetween(at(28, '10:00'), at(28, '12:00'))).toBe(120);
  });

  it('skips the night and Sunday', () => {
    expect(workingMinutesBetween(at(26, '21:30'), at(28, '09:30'))).toBe(60);
  });

  it('starts counting at 09:00 for a late-evening start', () => {
    expect(workingMinutesBetween(at(28, '23:00'), at(29, '11:00'))).toBe(120);
  });

  it('returns 0 when `to` is not after `from`', () => {
    expect(workingMinutesBetween(at(28, '12:00'), at(28, '12:00'))).toBe(0);
    expect(workingMinutesBetween(at(28, '12:00'), at(28, '10:00'))).toBe(0);
  });

  it('returns 0 for an invalid date', () => {
    expect(workingMinutesBetween(new Date('nope'), at(28, '12:00'))).toBe(0);
  });
});

describe('tashkentDay', () => {
  it('uses the Tashkent calendar day, not the UTC one', () => {
    expect(tashkentDay(new Date('2026-12-27T19:00:00Z'))).toBe('2026-12-28');
    expect(tashkentDay(new Date('2026-12-27T18:59:00Z'))).toBe('2026-12-27');
  });
});

describe('reminderDue', () => {
  const lead = (over: { stage?: Stage; createdAt?: Date; remindedAt?: Date | null } = {}) => ({
    stage: 'yangi' as Stage,
    createdAt: at(28, '09:00'),
    remindedAt: null,
    ...over,
  });

  it('is true for an uncalled lead older than 120 working minutes', () => {
    expect(reminderDue(lead(), at(28, '11:01'))).toBe(true);
  });

  it('is true at exactly 120 working minutes and false one minute earlier', () => {
    expect(reminderDue(lead(), at(28, '11:00'))).toBe(true);
    expect(reminderDue(lead(), at(28, '10:59'))).toBe(false);
  });

  it('is false once the lead has left `yangi`', () => {
    expect(reminderDue(lead({ stage: 'qongiroq' }), at(28, '11:01'))).toBe(false);
  });

  it('is false when already reminded on the same Tashkent day', () => {
    expect(reminderDue(lead({ remindedAt: at(28, '11:01') }), at(28, '15:00'))).toBe(false);
  });

  it('is true again on the next working day', () => {
    expect(reminderDue(lead({ remindedAt: at(28, '11:01') }), at(29, '09:00'))).toBe(true);
  });

  it('is false outside working hours', () => {
    expect(reminderDue(lead(), at(28, '22:30'))).toBe(false);
    expect(reminderDue(lead({ createdAt: at(26, '09:00') }), at(27, '12:00'))).toBe(false);
  });
});
