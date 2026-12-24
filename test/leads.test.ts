import { describe, expect, it, vi } from 'vitest';
import { changeStage, createLead, runReminders, stats, type Deps } from '../api/_lib/leads.js';
import { MemoryStore } from '../api/_lib/store.js';
import type { TelegramApi } from '../api/_lib/telegram.js';
import type { InlineKeyboard } from '../api/_lib/types.js';
import type { LeadInput } from '../api/_lib/validate.js';

const CHAT = -100123;
const NAME = 'Jasurbek';
const PHONE = '+998901234567';
const DUP = 'ham yozilgan';

/** 2026-12-21 is a Monday. */
const at = (day: string, time = '09:00') => new Date(`${day}T${time}:00+05:00`);
const MONDAY = '2026-12-21';

const input = (over: Partial<LeadInput> = {}): LeadInput => ({
  childName: NAME,
  phone: PHONE,
  course: 'web',
  sourceAnswer: 'instagram',
  utmSource: 'instagram',
  utmMedium: 'bio',
  utmCampaign: 'qish',
  utmContent: '',
  referrer: '',
  lang: 'uz',
  channel: 'site',
  ...over,
});

type SendOpts = Parameters<TelegramApi['sendMessage']>[2];

function fakeTelegram() {
  const sent: { chatId: number; text: string; opts: SendOpts }[] = [];
  const edits: { chatId: number; messageId: number; text: string; keyboard: InlineKeyboard }[] = [];
  let nextId = 500;

  const sendMessage = vi.fn<TelegramApi['sendMessage']>(async (chatId, text, opts) => {
    sent.push({ chatId, text, opts });
    return { message_id: ++nextId };
  });
  const editMessageText = vi.fn<TelegramApi['editMessageText']>(
    async (chatId, messageId, text, keyboard) => {
      edits.push({ chatId, messageId, text, keyboard });
    },
  );
  const api: TelegramApi = { sendMessage, editMessageText, answerCallbackQuery: async () => {} };
  return { api, sent, edits, sendMessage, editMessageText };
}

function setup(start = at(MONDAY)) {
  const store = new MemoryStore();
  const tg = fakeTelegram();
  const logs: string[] = [];
  const clock = { now: start };
  const deps: Deps = {
    store,
    tg: tg.api,
    chatId: CHAT,
    now: () => clock.now,
    log: (msg) => logs.push(msg),
  };
  return { store, tg, logs, clock, deps };
}

const down = () => new Error(`down for ${NAME} ${PHONE}`);

describe('createLead', () => {
  it('stores the lead, sends one card and remembers the message', async () => {
    const { deps, store, tg, logs } = setup();

    const lead = await createLead(deps, input());

    expect(lead).toMatchObject({ id: 1, stage: 'yangi', telegramMessageId: 501 });
    expect(await store.getLead(1)).toEqual(lead);
    expect(lead.createdAt).toEqual(at(MONDAY));
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0]!.chatId).toBe(CHAT);
    expect(tg.sent[0]!.text).toContain('Yangi ariza #1');
    expect(tg.sent[0]!.text).toContain(NAME);
    expect(tg.sent[0]!.text).not.toContain(DUP);
    expect(tg.sent[0]!.opts?.reply_markup?.inline_keyboard.flat()).toHaveLength(5);
    expect(logs).toEqual([]);
  });

  it('records the initial event, from the site by default', async () => {
    const { deps, store } = setup();

    await createLead(deps, input());

    expect(await store.listEvents()).toEqual([
      { leadId: 1, at: at(MONDAY), from: null, to: 'yangi', by: 'sayt' },
    ]);
    expect(await store.getLead(1)).toMatchObject({ stageChangedAt: null, stageChangedBy: '' });
  });

  it('starts in the given stage and says who set it', async () => {
    const { deps, store, tg } = setup();

    const lead = await createLead(deps, input({ channel: 'phone' }), {
      stage: 'qongiroq',
      by: 'Admin',
    });

    const expected = { stage: 'qongiroq', stageChangedAt: at(MONDAY), stageChangedBy: 'Admin' };
    expect(lead).toMatchObject(expected);
    expect(await store.getLead(1)).toMatchObject(expected);
    expect(await store.listEvents()).toEqual([
      { leadId: 1, at: at(MONDAY), from: null, to: 'qongiroq', by: 'Admin' },
    ]);
    expect(tg.sent[0]!.text).toContain("Holat: 📞 Qo'ng'iroq qilindi — Admin, 09:00");
  });

  it('leaves the changer empty when a later stage is set without a name', async () => {
    const { deps, store } = setup();

    await createLead(deps, input(), { stage: 'sinov' });

    expect(await store.getLead(1)).toMatchObject({
      stageChangedAt: at(MONDAY),
      stageChangedBy: '',
    });
    expect((await store.listEvents())[0]).toMatchObject({ to: 'sinov', by: 'sayt' });
  });

  it('keeps the lead when Telegram is down, logging the id only', async () => {
    const { deps, store, tg, logs } = setup();
    tg.sendMessage.mockRejectedValue(down());

    const lead = await createLead(deps, input());

    expect(lead.telegramMessageId).toBeNull();
    expect(await store.getLead(1)).toMatchObject({ telegramMessageId: null });
    expect(logs).toEqual(['lead 1: telegram failed']);
    expect(logs.join()).not.toContain(NAME);
    expect(logs.join()).not.toContain('901234567');
  });

  it('rejects and sends nothing when the lead cannot be saved', async () => {
    const { deps, store, tg, logs } = setup();
    const error = new Error('sheets POST failed: HTTP 500');
    vi.spyOn(store, 'appendLead').mockRejectedValue(error);

    await expect(createLead(deps, input())).rejects.toBe(error);

    expect(logs).toEqual(['lead append failed']);
    expect(tg.sent).toEqual([]);
    expect(await store.listEvents()).toEqual([]);
  });

  it('still sends the card when the event cannot be written', async () => {
    const { deps, store, tg, logs } = setup();
    vi.spyOn(store, 'appendEvent').mockRejectedValue(down());

    const lead = await createLead(deps, input());

    expect(lead.telegramMessageId).toBe(501);
    expect(tg.sent).toHaveLength(1);
    expect(logs).toEqual(['lead 1: event failed']);
  });

  it('still sends the card when the stage details cannot be written', async () => {
    const { deps, store, tg, logs } = setup();
    vi.spyOn(store, 'updateLead').mockRejectedValueOnce(down());

    await createLead(deps, input(), { stage: 'qongiroq', by: 'Admin' });

    expect(tg.sent[0]!.text).toContain('— Admin, 09:00');
    expect(logs).toEqual(['lead 1: stage details failed']);
  });

  it('still sends the card when the duplicate check fails', async () => {
    const { deps, store, tg, logs } = setup();
    vi.spyOn(store, 'listLeads').mockRejectedValue(down());

    const lead = await createLead(deps, input());

    expect(lead.telegramMessageId).toBe(501);
    expect(tg.sent[0]!.text).not.toContain(DUP);
    expect(logs).toEqual(['lead 1: duplicate check failed']);
  });

  it('resolves when the message id cannot be stored', async () => {
    const { deps, store, logs } = setup();
    vi.spyOn(store, 'updateLead').mockRejectedValue(down());

    const lead = await createLead(deps, input());

    expect(lead.telegramMessageId).toBeNull();
    expect(logs).toEqual(['lead 1: message id failed']);
  });
});

describe('duplicate phones', () => {
  const later = async (second: Date, over: Partial<LeadInput> = {}) => {
    const context = setup();
    await createLead(context.deps, input());
    context.clock.now = second;
    await createLead(context.deps, input(over));
    return { ...context, card: context.tg.sent[1]!.text };
  };

  it('warns about the same phone 3 days later', async () => {
    const { card } = await later(at('2026-12-24'));
    expect(card).toContain('⚠️ Bu raqam 21-dekabrda ham yozilgan (#1)');
  });

  it('still warns exactly 30 days later', async () => {
    const { card } = await later(at('2027-01-20'));
    expect(card).toContain('(#1)');
  });

  it('forgets after 30 days', async () => {
    expect((await later(at('2027-01-20', '09:01'))).card).not.toContain(DUP);
    expect((await later(at('2027-01-21'))).card).not.toContain(DUP);
  });

  it('ignores other phones', async () => {
    const { card } = await later(at('2026-12-24'), { phone: '+998931112233' });
    expect(card).not.toContain(DUP);
  });

  it('names the most recent earlier lead', async () => {
    const { deps, clock, tg } = setup();
    for (const day of ['2026-12-21', '2026-12-22', '2026-12-23']) {
      clock.now = at(day);
      await createLead(deps, input());
    }
    expect(tg.sent[2]!.text).toContain('⚠️ Bu raqam 22-dekabrda ham yozilgan (#2)');
  });

  it('keeps the warning when the card is edited', async () => {
    const { deps, tg } = await later(at('2026-12-24'));

    await changeStage(deps, 2, 'qongiroq', 'Admin');

    expect(tg.edits[0]!.text).toContain('⚠️ Bu raqam 21-dekabrda ham yozilgan (#1)');
  });

  it('never points an earlier card at a later lead', async () => {
    const { deps, tg } = await later(at('2026-12-24'));

    await changeStage(deps, 1, 'qongiroq', 'Admin');

    expect(tg.edits[0]!.text).not.toContain(DUP);
  });

  it('orders leads saved within the same second by id', async () => {
    const { deps, clock, tg } = setup(new Date('2026-12-21T09:00:00.700+05:00'));
    await createLead(deps, input());
    // The sheet keeps whole seconds, so the second lead can read as no later.
    clock.now = new Date('2026-12-21T09:00:00.200+05:00');
    await createLead(deps, input());

    await changeStage(deps, 1, 'qongiroq', 'Admin');

    expect(tg.sent[1]!.text).toContain('(#1)');
    expect(tg.edits[0]!.text).not.toContain(DUP);
  });
});

describe('changeStage', () => {
  const withLead = async () => {
    const context = setup();
    await createLead(context.deps, input());
    context.clock.now = at(MONDAY, '15:10');
    return context;
  };

  it('updates the row, records one event and edits the card', async () => {
    const { deps, store, tg } = await withLead();

    expect(await changeStage(deps, 1, 'sinov', 'Admin')).toBe('changed');

    expect(await store.getLead(1)).toMatchObject({
      stage: 'sinov',
      stageChangedAt: at(MONDAY, '15:10'),
      stageChangedBy: 'Admin',
    });
    expect((await store.listEvents()).slice(1)).toEqual([
      { leadId: 1, at: at(MONDAY, '15:10'), from: 'yangi', to: 'sinov', by: 'Admin' },
    ]);
    expect(tg.edits).toHaveLength(1);
    expect(tg.edits[0]).toMatchObject({ chatId: CHAT, messageId: 501 });
    expect(tg.edits[0]!.text).toContain('Holat: 🗓 Sinov darsiga yozildi — Admin, 15:10');
    expect(tg.edits[0]!.keyboard.inline_keyboard.flat()).toHaveLength(5);
  });

  it('does nothing on a second tap of the same stage', async () => {
    const { deps, store, tg } = await withLead();
    await changeStage(deps, 1, 'sinov', 'Admin');
    const update = vi.spyOn(store, 'updateLead');

    expect(await changeStage(deps, 1, 'sinov', 'Admin')).toBe('same');

    expect(update).not.toHaveBeenCalled();
    expect(await store.listEvents()).toHaveLength(2);
    expect(tg.edits).toHaveLength(1);
  });

  it('reports an unknown lead', async () => {
    const { deps, store, tg } = await withLead();

    expect(await changeStage(deps, 99, 'sinov', 'Admin')).toBe('missing');

    expect(await store.listEvents()).toHaveLength(1);
    expect(tg.edits).toEqual([]);
  });

  it('changes a lead whose card never arrived without editing anything', async () => {
    const { deps, store, tg } = setup();
    tg.sendMessage.mockRejectedValue(down());
    await createLead(deps, input());

    expect(await changeStage(deps, 1, 'rad', 'Admin')).toBe('changed');

    expect(await store.getLead(1)).toMatchObject({ stage: 'rad' });
    expect(tg.editMessageText).not.toHaveBeenCalled();
  });

  it('stays changed when the card cannot be edited', async () => {
    const { deps, tg, logs } = await withLead();
    tg.editMessageText.mockRejectedValue(down());

    expect(await changeStage(deps, 1, 'sinov', 'Admin')).toBe('changed');

    expect(logs).toEqual(['lead 1: edit failed']);
  });

  it('still edits the card when the event cannot be written', async () => {
    const { deps, store, tg, logs } = await withLead();
    vi.spyOn(store, 'appendEvent').mockRejectedValue(down());

    expect(await changeStage(deps, 1, 'sinov', 'Admin')).toBe('changed');

    expect(tg.edits).toHaveLength(1);
    expect(logs).toEqual(['lead 1: event failed']);
  });

  it('rejects without an event or edit when the row cannot be updated', async () => {
    const { deps, store, tg } = await withLead();
    vi.spyOn(store, 'updateLead').mockRejectedValue(new Error('sheets POST failed: HTTP 500'));

    await expect(changeStage(deps, 1, 'sinov', 'Admin')).rejects.toThrow('HTTP 500');

    expect(await store.listEvents()).toHaveLength(1);
    expect(tg.edits).toEqual([]);
  });
});

describe('runReminders', () => {
  const REMINDER = "⏰ #1 Jasurbek — 2 soatdan beri qo'ng'iroq qilinmadi";

  it('replies to the card once a day', async () => {
    const { deps, store, clock, tg } = setup();
    await createLead(deps, input());
    clock.now = at(MONDAY, '11:01');

    expect(await runReminders(deps)).toEqual({ reminded: 1, resent: 0 });

    expect(tg.sent[1]).toEqual({
      chatId: CHAT,
      text: REMINDER,
      opts: { reply_to_message_id: 501, allow_sending_without_reply: true },
    });
    expect(await store.getLead(1)).toMatchObject({ remindedAt: at(MONDAY, '11:01') });

    clock.now = at(MONDAY, '18:00');
    expect(await runReminders(deps)).toEqual({ reminded: 0, resent: 0 });
    expect(tg.sent).toHaveLength(2);
  });

  it('leaves young and already called leads alone', async () => {
    const { deps, clock, tg } = setup();
    await createLead(deps, input());
    await changeStage(deps, 1, 'qongiroq', 'Admin');
    clock.now = at(MONDAY, '10:30');
    await createLead(deps, input({ phone: '+998931112233' }));
    clock.now = at(MONDAY, '11:01');

    expect(await runReminders(deps)).toEqual({ reminded: 0, resent: 0 });
    expect(tg.sent).toHaveLength(2);
  });

  it('escapes the name', async () => {
    const { deps, clock, tg } = setup();
    await createLead(deps, input({ childName: '<b>A&B</b>' }));
    clock.now = at(MONDAY, '11:01');

    await runReminders(deps);

    expect(tg.sent[1]!.text).toContain('#1 &lt;b&gt;A&amp;B&lt;/b&gt; —');
  });

  it('sends the missing card, with its warning, and stores the new id', async () => {
    const { deps, store, clock, tg } = setup();
    await createLead(deps, input());
    clock.now = at(MONDAY, '09:30');
    tg.sendMessage.mockRejectedValueOnce(down());
    await createLead(deps, input());
    clock.now = at(MONDAY, '09:45');

    expect(await runReminders(deps)).toEqual({ reminded: 0, resent: 1 });

    expect(tg.sent[1]!.text).toContain('Yangi ariza #2');
    expect(tg.sent[1]!.text).toContain('(#1)');
    expect(tg.sent[1]!.opts?.reply_markup).toBeDefined();
    expect(await store.getLead(2)).toMatchObject({ telegramMessageId: 502 });

    expect(await runReminders(deps)).toEqual({ reminded: 0, resent: 0 });
  });

  describe('a lead with no card yet', () => {
    const runAfter = async (ms: number) => {
      const context = setup();
      context.tg.sendMessage.mockRejectedValueOnce(down());
      await createLead(context.deps, input());
      context.clock.now = new Date(context.clock.now.getTime() + ms);
      return { ...context, result: await runReminders(context.deps) };
    };

    it('is left to createLead for the first 2 minutes', async () => {
      for (const ms of [30_000, 119_999]) {
        const { result, tg, store } = await runAfter(ms);

        expect(result).toEqual({ reminded: 0, resent: 0 });
        expect(tg.sent).toEqual([]);
        expect(await store.getLead(1)).toMatchObject({ telegramMessageId: null });
      }
    });

    it('gets its card from the cron after that', async () => {
      for (const ms of [120_000, 180_000]) {
        const { result, tg, store } = await runAfter(ms);

        expect(result).toEqual({ reminded: 0, resent: 1 });
        expect(tg.sent).toHaveLength(1);
        expect(await store.getLead(1)).toMatchObject({ telegramMessageId: 501 });
      }
    });
  });

  it('reminds on the card it has just re-sent', async () => {
    const { deps, clock, tg } = setup();
    tg.sendMessage.mockRejectedValueOnce(down());
    await createLead(deps, input());
    clock.now = at(MONDAY, '11:01');

    expect(await runReminders(deps)).toEqual({ reminded: 1, resent: 1 });

    expect(tg.sent[1]!.opts?.reply_to_message_id).toBe(501);
  });

  it('reads the leads once', async () => {
    const { deps, store, clock, tg } = setup();
    tg.sendMessage.mockRejectedValue(down());
    await createLead(deps, input());
    await createLead(deps, input());
    clock.now = at(MONDAY, '11:01');
    const list = vi.spyOn(store, 'listLeads');

    await runReminders(deps);

    expect(list).toHaveBeenCalledTimes(1);
  });

  it('carries on after a card that cannot be sent, and does not remind without one', async () => {
    const { deps, store, clock, tg, logs } = setup();
    tg.sendMessage.mockRejectedValueOnce(down()).mockRejectedValueOnce(down());
    await createLead(deps, input());
    await createLead(deps, input({ phone: '+998931112233' }));
    logs.length = 0;
    clock.now = at(MONDAY, '11:01');
    tg.sendMessage.mockRejectedValueOnce(down());

    expect(await runReminders(deps)).toEqual({ reminded: 1, resent: 1 });

    expect(logs).toEqual(['lead 1: resend failed']);
    expect(await store.getLead(1)).toMatchObject({ telegramMessageId: null, remindedAt: null });
    expect(await store.getLead(2)).toMatchObject({ remindedAt: clock.now });
  });

  it('carries on after a reminder that cannot be sent', async () => {
    const { deps, store, clock, tg, logs } = setup();
    await createLead(deps, input());
    await createLead(deps, input({ phone: '+998931112233' }));
    clock.now = at(MONDAY, '11:01');
    tg.sendMessage.mockRejectedValueOnce(down());

    expect(await runReminders(deps)).toEqual({ reminded: 1, resent: 0 });

    expect(logs).toEqual(['lead 1: reminder failed']);
    expect(await store.getLead(1)).toMatchObject({ remindedAt: null });
    expect(await store.getLead(2)).toMatchObject({ remindedAt: clock.now });
  });

  it('carries on when the reminder time cannot be stored', async () => {
    const { deps, store, clock, logs } = setup();
    await createLead(deps, input());
    await createLead(deps, input({ phone: '+998931112233' }));
    clock.now = at(MONDAY, '11:01');
    vi.spyOn(store, 'updateLead').mockRejectedValueOnce(down());

    expect(await runReminders(deps)).toEqual({ reminded: 2, resent: 0 });

    expect(logs).toEqual(['lead 1: reminder time failed']);
  });
});

describe('stats', () => {
  const FROM = at('2026-12-21', '00:00');
  const TO = at('2026-12-28', '00:00');

  const funnel = async () => {
    const context = setup();
    const { deps } = context;
    await createLead(deps, input({ childName: 'Jasurbek' }));
    await createLead(deps, input({ childName: 'Dilnoza', phone: '+998931112233' }));
    await createLead(deps, input({ childName: 'Sardor', phone: '+998977654321' }));
    await changeStage(deps, 1, 'yozildi', 'Admin');
    await changeStage(deps, 2, 'sinov', 'Admin');
    await changeStage(deps, 3, 'rad', 'Admin');
    return context;
  };

  it('counts each lead in every stage up to its highest, and rad apart', async () => {
    const { deps } = await funnel();

    expect(await stats(deps, FROM, TO)).toMatchObject({
      from: '2026-12-21',
      to: '2026-12-28',
      total: 3,
      reached: { yangi: 3, qongiroq: 2, sinov: 2, keldi: 1, yozildi: 1 },
      rad: 1,
    });
  });

  it('remembers the highest stage of a lead that moved back or was rejected', async () => {
    const { deps } = await funnel();
    await changeStage(deps, 1, 'yangi', 'Admin');
    await changeStage(deps, 2, 'rad', 'Admin');

    expect(await stats(deps, FROM, TO)).toMatchObject({
      reached: { yangi: 3, qongiroq: 2, sinov: 2, keldi: 1, yozildi: 1 },
      rad: 2,
    });
  });

  it('uses the current stage when the event was lost', async () => {
    const { deps, store } = setup();
    vi.spyOn(store, 'appendEvent').mockRejectedValue(down());
    await createLead(deps, input(), { stage: 'keldi' });

    expect((await stats(deps, FROM, TO)).reached).toEqual({
      yangi: 1,
      qongiroq: 1,
      sinov: 1,
      keldi: 1,
      yozildi: 0,
    });
  });

  it('counts a rejected lead as yangi, with or without its events', async () => {
    const { deps, store } = setup();
    await createLead(deps, input());
    await changeStage(deps, 1, 'rad', 'Admin');
    vi.spyOn(store, 'appendEvent').mockRejectedValue(down());
    await createLead(deps, input());
    await changeStage(deps, 2, 'rad', 'Admin');

    const result = await stats(deps, FROM, TO);

    expect(result.total).toBe(2);
    expect(result.reached).toEqual({ yangi: 2, qongiroq: 0, sinov: 0, keldi: 0, yozildi: 0 });
  });

  it('takes leads created in [from, to)', async () => {
    const { deps, clock } = setup();
    for (const now of [new Date(FROM.getTime() - 1000), FROM, new Date(TO.getTime() - 1000), TO]) {
      clock.now = now;
      await createLead(deps, input());
    }

    const result = await stats(deps, FROM, TO);

    expect(result.total).toBe(2);
    expect(result.reached.yangi).toBe(2);
  });

  it('groups by source and channel, bucketing empty values', async () => {
    const { deps } = setup();
    await createLead(deps, input());
    await createLead(deps, input({ utmSource: '', utmMedium: '', utmCampaign: '' }));
    await createLead(deps, input({ sourceAnswer: null, channel: 'phone' }));

    expect(await stats(deps, FROM, TO)).toMatchObject({
      byUtmSource: { instagram: 2, "(yo'q)": 1 },
      byUtmMedium: { bio: 2, "(yo'q)": 1 },
      byUtmCampaign: { qish: 2, "(yo'q)": 1 },
      bySourceAnswer: { instagram: 2, "(yo'q)": 1 },
      byChannel: { site: 2, phone: 1 },
    });
  });

  it('counts utm values that name object internals as ordinary keys', async () => {
    const { deps } = setup();
    for (const utmSource of ['__proto__', 'constructor', 'toString', 'toString']) {
      await createLead(deps, input({ utmSource }));
    }

    const { byUtmSource } = await stats(deps, FROM, TO);

    expect(Object.entries(byUtmSource)).toEqual([
      ['__proto__', 1],
      ['constructor', 1],
      ['toString', 2],
    ]);
  });

  it('never carries names or phones', async () => {
    const { deps } = await funnel();

    const json = JSON.stringify(await stats(deps, FROM, TO));

    for (const secret of ['Jasurbek', 'Dilnoza', 'Sardor', '901234567', '931112233', '977654321']) {
      expect(json).not.toContain(secret);
    }
  });

  it('takes the median of minutes to the first call', async () => {
    const { deps, clock } = setup();
    const lead = async () => (await createLead(deps, input())).id;
    const move = async (id: number, to: 'yangi' | 'qongiroq', time: string) => {
      clock.now = at(MONDAY, time);
      await changeStage(deps, id, to, 'Admin');
    };
    const first = await lead();
    const second = await lead();
    const third = await lead();
    await lead(); // never called

    await move(first, 'qongiroq', '09:10');
    await move(second, 'qongiroq', '09:20');
    await move(third, 'qongiroq', '12:00');
    // A second call after moving back does not count.
    await move(first, 'yangi', '13:00');
    await move(first, 'qongiroq', '14:00');

    expect((await stats(deps, FROM, TO)).medianMinutesToCall).toBe(20);
  });

  it('averages the two middle values of an even count', async () => {
    const { deps, clock } = setup();
    await createLead(deps, input());
    await createLead(deps, input());
    clock.now = at(MONDAY, '09:10');
    await changeStage(deps, 1, 'qongiroq', 'Admin');
    clock.now = at(MONDAY, '09:15');
    await changeStage(deps, 2, 'qongiroq', 'Admin');

    expect((await stats(deps, FROM, TO)).medianMinutesToCall).toBe(12.5);
  });

  it('has no median without a yangi to qongiroq event', async () => {
    const { deps } = setup();
    await createLead(deps, input(), { stage: 'qongiroq', by: 'Admin' });
    await createLead(deps, input());
    await changeStage(deps, 2, 'sinov', 'Admin');

    expect((await stats(deps, FROM, TO)).medianMinutesToCall).toBeNull();
  });
});
