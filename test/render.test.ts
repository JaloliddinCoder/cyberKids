import { describe, expect, it } from 'vitest';
import { callbackData, escapeHtml, parseCallback, renderLeadCard } from '../api/_lib/render.js';
import { STAGES } from '../api/_lib/stages.js';
import type { Lead } from '../api/_lib/types.js';

// Times are given in Tashkent (+05:00), which is what the card must show.
const at = (day: number, time: string): Date => new Date(`2026-12-${day}T${time}:00+05:00`);

const lead = (patch: Partial<Lead> = {}): Lead => ({
  id: 27,
  createdAt: at(24, '14:32'),
  childName: 'Ali',
  phone: '+998901234567',
  course: 'web',
  sourceAnswer: 'instagram',
  utmSource: 'instagram',
  utmMedium: 'bio',
  utmCampaign: '',
  utmContent: '',
  referrer: '',
  lang: 'uz',
  channel: 'site',
  stage: 'yangi',
  stageChangedAt: null,
  stageChangedBy: '',
  telegramMessageId: null,
  remindedAt: null,
  note: '',
  ...patch,
});

const lines = (patch: Partial<Lead> = {}): string[] => renderLeadCard(lead(patch)).text.split('\n');
const sourceLine = (patch: Partial<Lead>): string => lines(patch)[2]!.split(' · 📍 ')[1]!;

describe('escapeHtml', () => {
  it('escapes the characters Telegram HTML treats as markup', () => {
    expect(escapeHtml('<a href="x">&amp;</a>')).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;amp;&lt;/a&gt;',
    );
  });

  it('keeps emoji, apostrophes and formula text as they are', () => {
    expect(escapeHtml("=HYPERLINK('x') Qo'zi 🚀")).toBe("=HYPERLINK('x') Qo'zi 🚀");
  });
});

describe('renderLeadCard text', () => {
  it('renders a new lead as three lines in order', () => {
    expect(renderLeadCard(lead()).text).toBe(
      [
        '🆕 Yangi ariza #27 · 14:32',
        '👦 Ali · 📞 +998 90 123 45 67',
        '📚 Web dasturlash · 📍 Instagram (bio)',
      ].join('\n'),
    );
  });

  it('shows Tashkent time across the UTC day boundary', () => {
    expect(lines({ createdAt: new Date('2026-12-23T20:05:00Z') })[0]).toBe(
      '🆕 Yangi ariza #27 · 01:05',
    );
  });

  it.each([null, 'toString', 'nope'])('shows a dash for course %s', (course) => {
    expect(lines({ course })[2]).toBe('📚 — · 📍 Instagram (bio)');
  });

  it('escapes the child name', () => {
    expect(lines({ childName: '<b>&' })[1]).toBe('👦 &lt;b&gt;&amp; · 📞 +998 90 123 45 67');
  });

  it('escapes utm values and the name of who changed the stage', () => {
    const { text } = renderLeadCard(
      lead({
        sourceAnswer: null,
        utmSource: '<i>x',
        utmMedium: '"m"&',
        stage: 'keldi',
        stageChangedBy: '<Admin>',
        stageChangedAt: at(24, '15:10'),
      }),
    );
    expect(text).toContain('📍 &lt;i&gt;x (&quot;m&quot;&amp;)');
    expect(text).toContain('Holat: ✅ Keldi — &lt;Admin&gt;, 15:10');
    expect(text).not.toMatch(/[<>"]/);
  });
});

describe('renderLeadCard source', () => {
  it('prefers the answer over the utm source', () => {
    expect(sourceLine({ sourceAnswer: 'tanish', utmMedium: '' })).toBe('Tanish-bilish');
  });

  it('names a known utm source when there is no answer', () => {
    expect(sourceLine({ sourceAnswer: null, utmSource: 'telegram', utmMedium: 'post' })).toBe(
      'Telegram (post)',
    );
  });

  it.each(['newsletter', 'toString', '__proto__'])('shows the unknown utm source %s as is', (s) => {
    expect(sourceLine({ sourceAnswer: null, utmSource: s, utmMedium: '' })).toBe(s);
  });

  it('shows a dash when nothing is known, even with a medium', () => {
    expect(sourceLine({ sourceAnswer: null, utmSource: '', utmMedium: '' })).toBe('—');
    expect(sourceLine({ sourceAnswer: null, utmSource: '', utmMedium: 'bio' })).toBe('—');
  });

  it('marks a phone lead, with the source when it is known', () => {
    const phone = { channel: 'phone', utmSource: '', utmMedium: '' } as const;
    expect(sourceLine({ ...phone, sourceAnswer: null })).toBe('Telefon');
    expect(sourceLine({ ...phone, sourceAnswer: 'tanish' })).toBe('Telefon · Tanish-bilish');
  });
});

describe('renderLeadCard status', () => {
  const changed = { stage: 'sinov', stageChangedBy: 'Admin', stageChangedAt: at(24, '15:10') } as const;

  it('adds the stage line to a lead that moved past yangi', () => {
    expect(lines(changed)).toHaveLength(4);
    expect(lines(changed)[3]).toBe('Holat: 🗓 Sinov darsiga yozildi — Admin, 15:10');
  });

  it('omits the time when it is unknown', () => {
    expect(lines({ ...changed, stageChangedAt: null })[3]).toBe(
      'Holat: 🗓 Sinov darsiga yozildi — Admin',
    );
  });

  it('leaves no dangling separator when nothing is known about the change', () => {
    expect(lines({ ...changed, stageChangedBy: '', stageChangedAt: null })[3]).toBe(
      'Holat: 🗓 Sinov darsiga yozildi',
    );
  });

  it('has no stage line after a move back to yangi', () => {
    expect(lines({ ...changed, stage: 'yangi' })).toHaveLength(3);
  });
});

describe('renderLeadCard duplicate warning', () => {
  it('warns with the Tashkent date and id of the earlier lead', () => {
    const { text } = renderLeadCard(lead(), { id: 14, createdAt: at(12, '10:00') });
    expect(text.split('\n')[3]).toBe('⚠️ Bu raqam 12-dekabrda ham yozilgan (#14)');
  });

  it.each([
    ['2026-01-05', 'yanvar'],
    ['2026-02-05', 'fevral'],
    ['2026-03-05', 'mart'],
    ['2026-04-05', 'aprel'],
    ['2026-05-05', 'may'],
    ['2026-06-05', 'iyun'],
    ['2026-07-05', 'iyul'],
    ['2026-08-05', 'avgust'],
    ['2026-09-05', 'sentabr'],
    ['2026-10-05', 'oktabr'],
    ['2026-11-05', 'noyabr'],
    ['2026-12-05', 'dekabr'],
  ])('names the month of %s', (date, month) => {
    const dup = { id: 3, createdAt: new Date(`${date}T12:00:00+05:00`) };
    expect(renderLeadCard(lead(), dup).text).toContain(`Bu raqam 5-${month}da ham`);
  });

  it('uses the Tashkent day, not the UTC one', () => {
    const dup = { id: 3, createdAt: new Date('2026-11-30T19:30:00Z') };
    expect(renderLeadCard(lead(), dup).text).toContain('1-dekabrda');
  });
});

describe('renderLeadCard keyboard', () => {
  const expected = {
    inline_keyboard: [
      [
        { text: "📞 Qo'ng'iroq qilindi", callback_data: 'st:27:qongiroq' },
        { text: '🗓 Sinov darsiga yozildi', callback_data: 'st:27:sinov' },
      ],
      [
        { text: '✅ Keldi', callback_data: 'st:27:keldi' },
        { text: "🎓 O'qishga yozildi", callback_data: 'st:27:yozildi' },
        { text: '✖️ Rad', callback_data: 'st:27:rad' },
      ],
    ],
  };

  it.each(STAGES)('has the same five buttons in stage %s', (stage) => {
    expect(renderLeadCard(lead({ stage })).reply_markup).toEqual(expected);
  });
});

describe('callback data', () => {
  it.each(STAGES)('round-trips stage %s', (stage) => {
    expect(parseCallback(callbackData(27, stage))).toEqual({ id: 27, stage });
  });

  it.each([
    '',
    'st:27',
    'st:27:',
    'st:0:keldi',
    'st:-1:keldi',
    'st:1.5:keldi',
    'st:1e3:keldi',
    'st:9007199254740993:keldi',
    'st:27:toString',
    'st:27:keldi:x',
    'st:27:keldi\n',
    'xx:27:keldi',
  ])('rejects %j', (data) => {
    expect(parseCallback(data)).toBeNull();
  });
});
