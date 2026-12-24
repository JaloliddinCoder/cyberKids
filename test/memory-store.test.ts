import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../api/_lib/store.js';
import { at, describeLeadStore, input } from './store-contract.js';

describeLeadStore('MemoryStore', () => new MemoryStore());

describe('MemoryStore copies', () => {
  it('is not changed by mutating what was passed in or returned', async () => {
    const store = new MemoryStore();
    const given = input();
    const createdAt = at('14:32:00');
    const appended = await store.appendLead(given, createdAt, 'yangi');

    given.childName = 'changed';
    createdAt.setTime(0);
    appended.stage = 'rad';
    (await store.getLead(1))!.note = 'changed';
    (await store.listLeads())[0]!.createdAt.setTime(0);

    expect(await store.getLead(1)).toMatchObject({
      childName: 'Ali',
      createdAt: at('14:32:00'),
      stage: 'yangi',
      note: '',
    });
  });

  it('copies events and patch values', async () => {
    const store = new MemoryStore();
    await store.appendLead(input(), at('14:32:00'), 'yangi');
    const event = { leadId: 1, at: at('15:00:00'), from: null, to: 'yangi' as const, by: 'site' };
    const stageChangedAt = at('15:10:00');
    await store.appendEvent(event);
    await store.updateLead(1, { stageChangedAt });

    event.by = 'changed';
    stageChangedAt.setTime(0);
    (await store.listEvents())[0]!.at.setTime(0);

    expect(await store.listEvents()).toEqual([
      { leadId: 1, at: at('15:00:00'), from: null, to: 'yangi', by: 'site' },
    ]);
    expect((await store.getLead(1))?.stageChangedAt).toEqual(at('15:10:00'));
  });

  it('ignores patch keys that are not updatable, like the sheet store', async () => {
    const store = new MemoryStore();
    await store.appendLead(input(), at('14:32:00'), 'yangi');

    await store.updateLead(1, { childName: 'Vali', id: 9 } as never);

    expect(await store.getLead(1)).toMatchObject({ id: 1, childName: 'Ali' });
  });
});
