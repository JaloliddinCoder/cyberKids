import { describe, expect, it } from 'vitest';
import type { LeadStore } from '../api/_lib/store.js';
import type { LeadInput } from '../api/_lib/validate.js';

export const input = (over: Partial<LeadInput> = {}): LeadInput => ({
  childName: 'Ali',
  phone: '+998901234567',
  course: 'web',
  sourceAnswer: 'instagram',
  utmSource: 'instagram',
  utmMedium: 'bio',
  utmCampaign: '',
  utmContent: '',
  referrer: 'https://l.instagram.com/',
  lang: 'uz',
  channel: 'site',
  ...over,
});

export const at = (time: string): Date => new Date(`2026-12-24T${time}+05:00`);

/** Behaviour every LeadStore must share, so handlers tested on the fake hold on Sheets. */
export function describeLeadStore(name: string, make: () => LeadStore): void {
  describe(`${name} as a LeadStore`, () => {
    it('gives ids from 1 and returns the stored lead', async () => {
      const store = make();
      const first = await store.appendLead(input(), at('14:32:00'), 'yangi');
      const second = await store.appendLead(
        input({ childName: 'Vali', course: null, sourceAnswer: null, channel: 'phone' }),
        at('14:33:00'),
        'qongiroq',
      );

      expect(first).toEqual({
        ...input(),
        id: 1,
        createdAt: at('14:32:00'),
        stage: 'yangi',
        stageChangedAt: null,
        stageChangedBy: '',
        telegramMessageId: null,
        remindedAt: null,
        note: '',
      });
      expect(second.id).toBe(2);
      expect(await store.getLead(1)).toEqual(first);
      expect(await store.getLead(2)).toEqual(second);
      expect(await store.listLeads()).toEqual([first, second]);
    });

    it('has no leads or events at first', async () => {
      const store = make();
      expect(await store.listLeads()).toEqual([]);
      expect(await store.listEvents()).toEqual([]);
    });

    it('returns null for an id that names no lead', async () => {
      const store = make();
      await store.appendLead(input(), at('14:32:00'), 'yangi');
      for (const id of [2, 0, -1, 1.5, Number.NaN]) {
        expect(await store.getLead(id)).toBeNull();
      }
    });

    it('treats an id far past the stored leads as not found', async () => {
      const store = make();
      await store.appendLead(input(), at('14:32:00'), 'yangi');
      expect(await store.getLead(5000)).toBeNull();
      await expect(store.updateLead(5000, { stage: 'keldi' })).rejects.toThrow(
        'lead 5000 not found',
      );
    });

    it('updates only the patched fields of one lead', async () => {
      const store = make();
      const first = await store.appendLead(input(), at('14:32:00'), 'yangi');
      const second = await store.appendLead(input(), at('14:33:00'), 'yangi');

      await store.updateLead(1, {
        stage: 'sinov',
        stageChangedAt: at('15:10:00'),
        stageChangedBy: 'Admin',
        telegramMessageId: 55,
        remindedAt: at('16:40:00'),
        note: 'qayta',
      });

      expect(await store.getLead(1)).toEqual({
        ...first,
        stage: 'sinov',
        stageChangedAt: at('15:10:00'),
        stageChangedBy: 'Admin',
        telegramMessageId: 55,
        remindedAt: at('16:40:00'),
        note: 'qayta',
      });
      expect(await store.getLead(2)).toEqual(second);
    });

    it('clears a field patched with null and keeps one patched with undefined', async () => {
      const store = make();
      await store.appendLead(input(), at('14:32:00'), 'yangi');
      await store.updateLead(1, { remindedAt: at('16:40:00'), telegramMessageId: 55 });

      await store.updateLead(1, { remindedAt: null, telegramMessageId: undefined });

      expect(await store.getLead(1)).toMatchObject({ remindedAt: null, telegramMessageId: 55 });
    });

    it('rejects an update for an impossible id', async () => {
      const store = make();
      for (const id of [0, -1, 1.5, Number.NaN]) {
        await expect(store.updateLead(id, { stage: 'keldi' })).rejects.toThrow('invalid lead id');
      }
    });

    it('rejects an update for a lead that does not exist, creating nothing', async () => {
      const store = make();
      await store.appendLead(input(), at('14:32:00'), 'yangi');
      await expect(store.updateLead(7, { stage: 'keldi' })).rejects.toThrow('lead 7 not found');
      expect(await store.getLead(7)).toBeNull();
      expect(await store.listLeads()).toHaveLength(1);
    });

    it('keeps events in the order they were added', async () => {
      const store = make();
      const created = { leadId: 1, at: at('14:32:00'), from: null, to: 'yangi', by: 'site' } as const;
      const called = {
        leadId: 1,
        at: at('15:10:00'),
        from: 'yangi',
        to: 'qongiroq',
        by: 'Admin',
      } as const;

      await store.appendEvent(created);
      await store.appendEvent(called);

      expect(await store.listEvents()).toEqual([created, called]);
    });

    it('stores formula-like and markup text literally', async () => {
      const store = make();
      const childName = '=HYPERLINK("x") <b>&</b> 👦';
      await store.appendLead(input({ childName }), at('14:32:00'), 'yangi');
      expect((await store.getLead(1))?.childName).toBe(childName);
    });
  });
}
