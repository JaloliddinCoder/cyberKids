import { describe, expect, it } from 'vitest';
import { COURSES, SOURCES, STAGES, STAGE_BUTTON, STAGE_ORDER, isStage } from '../api/_lib/stages.js';
import { parseLeadInput, type LeadInput } from '../api/_lib/validate.js';

const NOW = Date.parse('2026-12-28T10:00:00+05:00');

const validBody = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  childName: 'Ali',
  phone: '90 123 45 67',
  course: 'web',
  source: 'instagram',
  website: '',
  elapsedMs: 5000,
  utm: { source: 'instagram', medium: 'bio', campaign: 'winter', content: 'reel-1' },
  referrer: 'https://instagram.com/',
  lang: 'ru',
  ...over,
});

const parse = (over: Record<string, unknown> = {}) => parseLeadInput(validBody(over), NOW);

const inputOf = (over: Record<string, unknown> = {}): LeadInput => {
  const result = parse(over);
  if (result.kind !== 'ok') throw new Error(`expected ok, got ${result.kind}`);
  return result.input;
};

describe('parseLeadInput', () => {
  it('accepts a valid body', () => {
    expect(parse()).toEqual({
      kind: 'ok',
      input: {
        childName: 'Ali',
        phone: '+998901234567',
        course: 'web',
        sourceAnswer: 'instagram',
        utmSource: 'instagram',
        utmMedium: 'bio',
        utmCampaign: 'winter',
        utmContent: 'reel-1',
        referrer: 'https://instagram.com/',
        lang: 'ru',
        channel: 'site',
      },
    });
  });

  it('fills defaults for the optional fields', () => {
    const result = parseLeadInput({ childName: 'Ali', phone: '901234567', elapsedMs: 3000 }, NOW);
    expect(result).toEqual({
      kind: 'ok',
      input: {
        childName: 'Ali',
        phone: '+998901234567',
        course: null,
        sourceAnswer: null,
        utmSource: '',
        utmMedium: '',
        utmCampaign: '',
        utmContent: '',
        referrer: '',
        lang: 'uz',
        channel: 'site',
      },
    });
  });

  it.each([null, undefined, 'text', 42, []])('rejects a non-object body: %j', (body) => {
    expect(parseLeadInput(body, NOW)).toEqual({ kind: 'invalid', field: 'body' });
  });

  it('treats a filled honeypot as spam', () => {
    expect(parse({ website: 'http://spam.example' })).toEqual({ kind: 'spam' });
  });

  it.each([2999, 0, -1, undefined, null, '5000', Number.NaN, Number.POSITIVE_INFINITY])(
    'treats elapsedMs %j as spam',
    (elapsedMs) => {
      expect(parse({ elapsedMs })).toEqual({ kind: 'spam' });
    },
  );

  it.each(['12345', 'abc', '+7 901 234 56 78', undefined, 901234567])('rejects phone %j', (phone) => {
    expect(parse({ phone })).toEqual({ kind: 'invalid', field: 'phone' });
  });

  it.each(['', '   ', '\n\t', 'a'.repeat(61), undefined, 7])('rejects childName %j', (childName) => {
    expect(parse({ childName })).toEqual({ kind: 'invalid', field: 'childName' });
  });

  it('accepts a childName of exactly 60 chars after trimming', () => {
    expect(inputOf({ childName: `  ${'a'.repeat(60)}  ` }).childName).toBe('a'.repeat(60));
  });

  it('keeps markup and formula text in childName literally', () => {
    expect(inputOf({ childName: '=HYPERLINK("x") <b>&' }).childName).toBe('=HYPERLINK("x") <b>&');
  });

  it('keeps childName on one line so it cannot forge lines in a card', () => {
    expect(inputOf({ childName: 'Ali\r\n📞 +998 00\u0000\u2028x' }).childName).toBe('Ali 📞 +998 00 x');
  });

  it.each(['java', 'toString', '__proto__', 5])('turns unknown course %j into null', (course) => {
    expect(inputOf({ course }).course).toBeNull();
  });

  it.each(['facebook', 'constructor', '', 5])('turns unknown source %j into null', (source) => {
    expect(inputOf({ source }).sourceAnswer).toBeNull();
  });

  it('cuts utm values to 100 chars and referrer to 300', () => {
    const long = 'x'.repeat(500);
    const input = inputOf({ utm: { source: long, medium: long, campaign: long, content: long }, referrer: long });
    expect(input.utmSource).toHaveLength(100);
    expect(input.utmMedium).toHaveLength(100);
    expect(input.utmCampaign).toHaveLength(100);
    expect(input.utmContent).toHaveLength(100);
    expect(input.referrer).toHaveLength(300);
  });

  it('does not leave half an emoji when cutting', () => {
    const utm = { source: `${'x'.repeat(99)}😀` };
    expect(inputOf({ utm }).utmSource).toBe('x'.repeat(99));
  });

  it.each([null, 'instagram', 5, { source: 5 }])('ignores malformed utm %j', (utm) => {
    expect(inputOf({ utm }).utmSource).toBe('');
  });

  it('cuts lang to 5 chars and defaults it to uz', () => {
    expect(inputOf({ lang: 'en-US-extra' }).lang).toBe('en-US');
    expect(inputOf({ lang: '' }).lang).toBe('uz');
    expect(inputOf({ lang: 5 }).lang).toBe('uz');
  });

  it('always sets channel to site', () => {
    expect(inputOf({ channel: 'phone' }).channel).toBe('site');
  });
});

describe('domain constants', () => {
  it('lists the stages in order with rad outside the funnel', () => {
    expect(STAGES).toEqual(['yangi', 'qongiroq', 'sinov', 'keldi', 'yozildi', 'rad']);
    expect(STAGE_ORDER).toEqual({ yangi: 0, qongiroq: 1, sinov: 2, keldi: 3, yozildi: 4, rad: -1 });
  });

  it('has the exact button labels', () => {
    expect(STAGE_BUTTON).toEqual({
      yangi: '🆕 Yangi',
      qongiroq: "📞 Qo'ng'iroq qilindi",
      sinov: '🗓 Sinov darsiga yozildi',
      keldi: '✅ Keldi',
      yozildi: "🎓 O'qishga yozildi",
      rad: '✖️ Rad',
    });
  });

  it('has the exact course and source names', () => {
    expect(COURSES).toEqual({
      cyber: 'Kiber Xavfsizlik',
      web: 'Web dasturlash',
      itkids: 'IT Kids',
      ai: "AI (Sun'iy intellekt)",
      bilmayman: 'Maslahat kerak',
    });
    expect(SOURCES).toEqual({
      instagram: 'Instagram',
      telegram: 'Telegram',
      tanish: 'Tanish-bilish',
      google: 'Google',
      boshqa: 'Boshqa',
    });
  });

  it('recognises stages only', () => {
    expect(isStage('keldi')).toBe(true);
    for (const value of ['done', 'toString', '', null, 1]) expect(isStage(value)).toBe(false);
  });
});
