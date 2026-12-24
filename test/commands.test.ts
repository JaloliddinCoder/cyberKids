import { describe, expect, it, vi } from 'vitest';
import {
  YORDAM_TEXT,
  handleUpdate,
  parseYangi,
  renderBugun,
  renderHolat,
} from '../api/_lib/commands.js';
import type { Deps } from '../api/_lib/leads.js';
import type { Stage } from '../api/_lib/stages.js';
import { MemoryStore } from '../api/_lib/store.js';
import type { TelegramApi } from '../api/_lib/telegram.js';
import type { Lead, StageEvent } from '../api/_lib/types.js';
import type { LeadInput } from '../api/_lib/validate.js';

const CHAT = -100123;
const OTHER_CHAT = -100999;
const PHONE = '+998901234567';
const FORMAT_ERROR =
  'Format: /yangi <ism> <telefon> [manba] [qayta]\nMasalan: /yangi Ali +998 90 123 45 67 instagram';

/** 2026-12-21 is a Monday. */
const at = (day: string, time = '10:00') => new Date(`${day}T${time}:00+05:00`);
const TODAY = '2026-12-21';
const YESTERDAY = '2026-12-20';

const input = (over: Partial<LeadInput> = {}): LeadInput => ({
  childName: 'Ali',
  phone: PHONE,
  course: null,
  sourceAnswer: null,
  utmSource: '',
  utmMedium: '',
  utmCampaign: '',
  utmContent: '',
  referrer: '',
  lang: 'uz',
  channel: 'site',
  ...over,
});

const lead = (id: number, over: Partial<Lead> = {}): Lead => ({
  ...input(),
  id,
  createdAt: at(TODAY),
  stage: 'yangi',
  stageChangedAt: null,
  stageChangedBy: '',
  telegramMessageId: null,
  remindedAt: null,
  note: '',
  ...over,
});

const event = (leadId: number, over: Partial<StageEvent> = {}): StageEvent => ({
  leadId,
  at: at(TODAY),
  from: 'yangi',
  to: 'qongiroq',
  by: '@admin',
  ...over,
});

function setup() {
  const store = new MemoryStore();
  let nextId = 500;
  const sendMessage = vi.fn<TelegramApi['sendMessage']>(async () => ({ message_id: ++nextId }));
  const editMessageText = vi.fn<TelegramApi['editMessageText']>(async () => {});
  const answerCallbackQuery = vi.fn<TelegramApi['answerCallbackQuery']>(async () => {});
  const logs: string[] = [];
  const deps: Deps = {
    store,
    tg: { sendMessage, editMessageText, answerCallbackQuery },
    chatId: CHAT,
    now: () => at(TODAY, '12:00'),
    log: (msg) => logs.push(msg),
  };
  const run = (update: unknown) => handleUpdate(deps, { chatId: CHAT }, update);
  return { store, deps, run, logs, sendMessage, editMessageText, answerCallbackQuery };
}

const from = { id: 7, first_name: 'Dilnoza', username: 'admin_d' };

const message = (text: string, over: object = {}) => ({
  update_id: 1,
  message: { message_id: 10, chat: { id: CHAT }, from, text, ...over },
});

const callback = (data: unknown, over: object = {}, chatId = CHAT) => ({
  update_id: 2,
  callback_query: {
    id: 'cb1',
    from,
    message: { message_id: 501, chat: { id: chatId } },
    data,
    ...over,
  },
});

describe('parseYangi', () => {
  it('reads a multi-word name, a spaced phone and a source', () => {
    expect(parseYangi('Ali Valiyev +998 90 123 45 67 instagram')).toEqual({
      childName: 'Ali Valiyev',
      phone: PHONE,
      source: 'instagram',
      callback: false,
    });
  });

  it.each([
    'Ali 901234567 instagram qayta',
    'Ali 901234567 qayta instagram',
    'Ali 901234567 QAYTA Instagram',
  ])('reads qayta and the source in any order and case: %s', (args) => {
    expect(parseYangi(args)).toEqual({
      childName: 'Ali',
      phone: PHONE,
      source: 'instagram',
      callback: true,
    });
  });

  it.each([
    '90 123 45 67',
    '+998 (90) 123-45-67',
    '998901234567',
    '901234567',
    '998 90 123 45 67',
    '+998901234567',
  ])('accepts the phone written as %s', (phone) => {
    expect(parseYangi(`Ali ${phone}`)).toEqual({
      childName: 'Ali',
      phone: PHONE,
      source: null,
      callback: false,
    });
  });

  it('collapses extra whitespace and line breaks in the name', () => {
    expect(parseYangi('  Ali \n  Valiyev   901234567  ')).toMatchObject({
      childName: 'Ali Valiyev',
    });
  });

  it('accepts a 60-character name', () => {
    expect(parseYangi(`${'a'.repeat(60)} 901234567`)).toMatchObject({ childName: 'a'.repeat(60) });
  });

  it.each([
    ['nothing', ''],
    ['no phone', 'Ali'],
    ['no name', '+998 90 123 45 67'],
    ['a name over 60 characters', `${'a'.repeat(61)} 901234567`],
    ['too few digits', 'Ali 90 123 45'],
    ['a foreign number', 'Ali +7 901 234 56 78'],
    ['an unknown word', 'Ali 901234567 facebook'],
    ['an inherited key as a source', 'Ali 901234567 toString'],
    ['two sources', 'Ali 901234567 instagram telegram'],
    ['qayta twice', 'Ali 901234567 qayta qayta'],
    ['digits left over after the phone', 'Ali 998 901 234 567'],
  ])('rejects %s with the format line', (_, args) => {
    expect(parseYangi(args)).toEqual({ error: FORMAT_ERROR });
  });
});

describe('renderHolat', () => {
  const now = at(TODAY, '12:00');

  it('counts the open stages and lists the 5 oldest uncalled leads, oldest first', () => {
    const uncalled = [6, 5, 4, 3, 2, 1].map((id) =>
      lead(id, { childName: `Bola${id}`, createdAt: at(TODAY, `0${id}:00`) }),
    );
    const others: Stage[] = ['qongiroq', 'qongiroq', 'sinov', 'keldi', 'yozildi', 'rad'];
    const text = renderHolat(
      [...uncalled, ...others.map((stage, i) => lead(7 + i, { stage }))],
      now,
    );

    expect(text).toContain('🆕 Yangi: 6');
    expect(text).toContain("📞 Qo'ng'iroq qilindi: 2");
    expect(text).toContain('🗓 Sinov darsiga yozildi: 1');
    expect(text).toContain('✅ Keldi: 1');
    // Enrolled and rejected leads are closed.
    expect(text).not.toContain("O'qishga yozildi");
    expect(text).not.toContain('Rad');
    expect(text.split('\n').filter((line) => line.startsWith('#'))).toEqual([
      '#1 Bola1 · 01:00',
      '#2 Bola2 · 02:00',
      '#3 Bola3 · 03:00',
      '#4 Bola4 · 04:00',
      '#5 Bola5 · 05:00',
    ]);
  });

  it('shows zero counts and a dash when there are no leads', () => {
    const lines = renderHolat([], now).split('\n');

    expect(lines).toContain('🆕 Yangi: 0');
    expect(lines).toContain('✅ Keldi: 0');
    expect(lines.at(-1)).toBe('—');
  });

  it('escapes names', () => {
    const text = renderHolat([lead(1, { childName: '<b>Ali & co' })], now);

    expect(text).toContain('&lt;b&gt;Ali &amp; co');
    expect(text).not.toContain('<b>');
  });
});

describe('renderBugun', () => {
  const now = at(TODAY, '23:30');

  it("lists only today's leads and stage events, by the Tashkent date", () => {
    const text = renderBugun(
      [
        lead(1, { childName: 'Kecha', createdAt: at(YESTERDAY, '23:59') }),
        // 00:01 in Tashkent is still the previous day in UTC.
        lead(2, { childName: 'Tun', createdAt: at(TODAY, '00:01') }),
      ],
      [
        event(1, { at: at(YESTERDAY, '23:59'), to: 'rad', by: '@old' }),
        event(2, { at: at(TODAY, '00:02'), to: 'sinov' }),
      ],
      now,
    );

    expect(text).toContain('#2 Tun · 00:01');
    expect(text).toContain('#2 → 🗓 Sinov darsiga yozildi (@admin)');
    expect(text).not.toContain('Kecha');
    expect(text).not.toContain('@old');
  });

  it('shows a dash in each empty section', () => {
    const lines = renderBugun([], [], now).split('\n');

    expect(lines.filter((line) => line === '—')).toHaveLength(2);
  });

  it('escapes names and who made the change', () => {
    const text = renderBugun(
      [lead(1, { childName: '<i>Ali' })],
      [event(1, { by: 'A <b> & B' })],
      now,
    );

    expect(text).toContain('&lt;i&gt;Ali');
    expect(text).toContain('(A &lt;b&gt; &amp; B)');
    expect(text).not.toMatch(/<[a-z]/);
  });
});

describe('/bugun and /holat on a busy day', () => {
  const now = at(TODAY, '23:30');
  const many = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
  const leads = (count: number) => many(count).map((id) => lead(id, { childName: 'a'.repeat(60) }));

  it('leaves creation events out of the stage changes', () => {
    const created = event(1, { from: null, to: 'yangi', by: 'sayt' });

    const text = renderBugun([lead(1)], [created, event(1)], now);

    expect(text).toContain("#1 → 📞 Qo'ng'iroq qilindi (@admin)");
    expect(text).not.toContain('(sayt)');
    expect(renderBugun([], [created], now).split('\n').at(-1)).toBe('—');
  });

  it('cuts each section of /bugun at 30 lines and counts the rest', () => {
    const text = renderBugun(leads(40), many(40).map((id) => event(id)), now);
    const lines = text.split('\n');

    expect(text.length).toBeLessThan(4096);
    expect(lines.filter((line) => line.startsWith('#') && line.includes(' · '))).toHaveLength(30);
    expect(lines.filter((line) => line.startsWith('#') && line.includes(' → '))).toHaveLength(30);
    expect(lines.filter((line) => line === '… va yana 10 ta')).toHaveLength(2);
    expect(lines.at(-1)).toBe('… va yana 10 ta');
  });

  it('adds no tail line for exactly 30', () => {
    const text = renderBugun(leads(30), many(30).map((id) => event(id)), now);

    expect(text).not.toContain('va yana');
  });

  it('keeps /holat to the 5 oldest of 40 uncalled leads', () => {
    const text = renderHolat(leads(40), now);

    expect(text.length).toBeLessThan(4096);
    expect(text.split('\n').filter((line) => line.startsWith('#'))).toHaveLength(5);
  });
});

describe('YORDAM_TEXT', () => {
  it('lists the four commands', () => {
    for (const command of ['/yangi', '/holat', '/bugun', '/yordam']) {
      expect(YORDAM_TEXT).toContain(command);
    }
  });
});

describe('handleUpdate: buttons', () => {
  it('changes the stage and answers the callback', async () => {
    const t = setup();
    await t.store.appendLead(input(), at(TODAY), 'yangi');

    await t.run(callback('st:1:sinov'));

    expect(await t.store.getLead(1)).toMatchObject({
      stage: 'sinov',
      stageChangedBy: '@admin_d',
    });
    expect(t.answerCallbackQuery.mock.calls).toEqual([['cb1', 'Saqlandi']]);
  });

  it.each([
    [{ first_name: 'Dilnoza', last_name: 'Karimova' }, 'Dilnoza Karimova'],
    [{ first_name: 'Dilnoza' }, 'Dilnoza'],
  ])('names a user without a username: %o', async (user, expected) => {
    const t = setup();
    await t.store.appendLead(input(), at(TODAY), 'yangi');

    await t.run(callback('st:1:sinov', { from: user }));

    expect(await t.store.getLead(1)).toMatchObject({ stageChangedBy: expected });
  });

  it('still answers a tap on the current stage, without writing', async () => {
    const t = setup();
    await t.store.appendLead(input(), at(TODAY), 'sinov');

    await t.run(callback('st:1:sinov'));

    expect(t.answerCallbackQuery.mock.calls).toEqual([['cb1', undefined]]);
    expect(await t.store.listEvents()).toEqual([]);
    expect(t.editMessageText).not.toHaveBeenCalled();
  });

  it('says so when the lead does not exist', async () => {
    const t = setup();

    await t.run(callback('st:9:sinov'));

    expect(t.answerCallbackQuery.mock.calls).toEqual([['cb1', 'Ariza topilmadi']]);
  });

  it.each(['st:1:nope', 'garbage', undefined])(
    'answers unparsable data %s without changing anything',
    async (data) => {
      const t = setup();
      await t.store.appendLead(input(), at(TODAY), 'yangi');

      await t.run(callback(data));

      expect(t.answerCallbackQuery.mock.calls).toEqual([['cb1', undefined]]);
      expect(await t.store.listEvents()).toEqual([]);
    },
  );

  it.each(['getLead', 'updateLead'] as const)(
    'asks to tap again when %s fails, and passes the error on',
    async (method) => {
      const t = setup();
      await t.store.appendLead(input(), at(TODAY), 'yangi');
      vi.spyOn(t.store, method).mockRejectedValue(new Error('down'));

      await expect(t.run(callback('st:1:sinov'))).rejects.toThrow('down');

      expect(t.answerCallbackQuery.mock.calls).toEqual([['cb1', '⚠️ Saqlanmadi, qayta bosing']]);
    },
  );

  it('ignores a tap from another chat', async () => {
    const t = setup();
    await t.store.appendLead(input(), at(TODAY), 'yangi');

    await t.run(callback('st:1:sinov', {}, OTHER_CHAT));

    expect(await t.store.getLead(1)).toMatchObject({ stage: 'yangi' });
    expect(t.answerCallbackQuery).not.toHaveBeenCalled();
  });
});

describe('handleUpdate: /yangi', () => {
  it('creates a called phone lead and sends only its card', async () => {
    const t = setup();

    await t.run(message('/yangi@CyberKidsBot Ali 901234567'));

    expect(await t.store.getLead(1)).toMatchObject({
      childName: 'Ali',
      phone: PHONE,
      channel: 'phone',
      stage: 'qongiroq',
      stageChangedBy: '@admin_d',
      course: null,
      sourceAnswer: null,
      utmSource: '',
      utmMedium: '',
      utmCampaign: '',
      utmContent: '',
      referrer: '',
      lang: 'uz',
    });
    expect(t.sendMessage).toHaveBeenCalledTimes(1);
    expect(t.sendMessage.mock.calls[0]![1]).toContain('#1');
    expect(t.sendMessage.mock.calls[0]![2]?.reply_markup).toBeDefined();
  });

  it('starts in yangi with qayta, and keeps the source', async () => {
    const t = setup();

    await t.run(message('/YANGI Ali 901234567 telegram qayta'));

    expect(await t.store.getLead(1)).toMatchObject({ stage: 'yangi', sourceAnswer: 'telegram' });
    expect(await t.store.listEvents()).toMatchObject([{ to: 'yangi', by: '@admin_d' }]);
  });

  it('tells the group when the lead cannot be saved, and passes the error on', async () => {
    const t = setup();
    vi.spyOn(t.store, 'appendLead').mockRejectedValue(new Error('down'));

    await expect(t.run(message('/yangi Ali 901234567'))).rejects.toThrow('down');

    expect(t.sendMessage.mock.calls).toEqual([
      [CHAT, "⚠️ Saqlab bo'lmadi. Birozdan keyin qayta urinib ko'ring."],
    ]);
  });

  it('replies with the format, HTML-escaped, on bad input', async () => {
    const t = setup();

    await t.run(message('/yangi Ali'));

    expect(await t.store.listLeads()).toEqual([]);
    expect(t.sendMessage.mock.calls).toEqual([
      [
        CHAT,
        'Format: /yangi &lt;ism&gt; &lt;telefon&gt; [manba] [qayta]\nMasalan: /yangi Ali +998 90 123 45 67 instagram',
      ],
    ]);
  });
});

describe('handleUpdate: reports and help', () => {
  it.each([
    ['/holat', '#1 Ali · 10:00'],
    ['/holat@CyberKidsBot', '#1 Ali · 10:00'],
    ['/bugun', '#1 → 📞'],
    ['/yordam', '/yangi &lt;ism&gt; &lt;telefon&gt;'],
  ])('%s sends one message', async (command, expected) => {
    const t = setup();
    await t.store.appendLead(input(), at(TODAY), 'yangi');
    await t.store.appendEvent(event(1));

    await t.run(message(command));

    expect(t.sendMessage).toHaveBeenCalledTimes(1);
    expect(t.sendMessage.mock.calls[0]![0]).toBe(CHAT);
    expect(t.sendMessage.mock.calls[0]![1]).toContain(expected);
  });
});

describe('handleUpdate: ignored updates', () => {
  it.each<[string, unknown]>([
    ['another chat', message('/yangi Ali 901234567', { chat: { id: OTHER_CHAT } })],
    ['a chat id sent as a string', message('/yangi Ali 901234567', { chat: { id: String(CHAT) } })],
    ['an edited message', { update_id: 1, edited_message: message('/yordam').message }],
    ['plain text', message('yordam')],
    ['an unknown command', message('/start')],
    ['a message without text', message('', { text: undefined })],
    ['a callback without a message', callback('st:1:sinov', { message: undefined })],
    ['null', null],
    ['a string', '/yordam'],
    ['an empty object', {}],
    ['a message that is not an object', { message: 5 }],
  ])('does nothing for %s', async (_, update) => {
    const t = setup();

    await t.run(update);

    expect(await t.store.listLeads()).toEqual([]);
    expect(t.sendMessage).not.toHaveBeenCalled();
    expect(t.answerCallbackQuery).not.toHaveBeenCalled();
  });
});
