// @vitest-environment jsdom
/// <reference lib="dom" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

interface Utm {
  source: string;
  medium: string;
  campaign: string;
  content: string;
}

interface LeadFormApi {
  captureUtm(search: string, storage: Storage): Utm;
  buildPayload(
    form: HTMLFormElement,
    ctx: { utm: Utm; referrer: string; lang: string; startedAt: number; now: number },
  ): object;
  FALLBACK_PHONE: string;
}

const NO_UTM: Utm = { source: '', medium: '', campaign: '', content: '' };
let leadForm: LeadFormApi;

beforeAll(() => {
  // A plain browser script: evaluated in the window, as a <script> tag would.
  (0, eval)(readFileSync(join(process.cwd(), 'js/lead-form.js'), 'utf8'));
  leadForm = (window as unknown as { CKLeadForm: LeadFormApi }).CKLeadForm;
});

beforeEach(() => sessionStorage.clear());

describe('FALLBACK_PHONE', () => {
  it('is the number parents are told to call', () => {
    expect(leadForm.FALLBACK_PHONE).toBe('+998 95 868 72 02');
  });
});

describe('captureUtm', () => {
  const landing = '?utm_source=instagram&utm_medium=bio';
  const captured = { ...NO_UTM, source: 'instagram', medium: 'bio' };

  it('returns the utm values of the landing url and stores them under ck_utm', () => {
    expect(leadForm.captureUtm(landing, sessionStorage)).toEqual(captured);
    expect(JSON.parse(sessionStorage.getItem('ck_utm') ?? 'null')).toEqual(captured);
  });

  it('returns the stored values when a later url has none', () => {
    leadForm.captureUtm(landing, sessionStorage);
    expect(leadForm.captureUtm('', sessionStorage)).toEqual(captured);
    expect(leadForm.captureUtm('?fbclid=1', sessionStorage)).toEqual(captured);
  });

  it('replaces the stored values as a whole on a new tagged landing', () => {
    leadForm.captureUtm(landing, sessionStorage);
    const story = leadForm.captureUtm(
      '?utm_source=telegram&utm_campaign=p1&utm_content=c2',
      sessionStorage,
    );
    expect(story).toEqual({ source: 'telegram', medium: '', campaign: 'p1', content: 'c2' });
    expect(leadForm.captureUtm('', sessionStorage)).toEqual(story);
  });

  it('returns empty values when there is nothing to read', () => {
    expect(leadForm.captureUtm('', sessionStorage)).toEqual(NO_UTM);
  });

  it.each(['not json', 'null', '"x"', '{"source":5,"extra":"y"}'])(
    'ignores a damaged stored value: %s',
    (stored) => {
      sessionStorage.setItem('ck_utm', stored);
      expect(leadForm.captureUtm('', sessionStorage)).toEqual(NO_UTM);
    },
  );

  it('still returns the url values when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(leadForm.captureUtm(landing, blocked)).toEqual(captured);
    expect(leadForm.captureUtm('', blocked)).toEqual(NO_UTM);
  });
});

describe('buildPayload', () => {
  function filledForm(website = ''): HTMLFormElement {
    document.body.innerHTML = `
      <form>
        <input name="childName">
        <input name="phone">
        <select name="course"><option value=""></option><option value="web">web</option></select>
        <select name="source"><option value=""></option><option value="tanish">t</option></select>
        <input name="ck_hp_x">
      </form>`;
    const form = document.querySelector('form') as HTMLFormElement;
    const set = (name: string, value: string) => {
      (form.elements.namedItem(name) as HTMLInputElement).value = value;
    };
    set('childName', 'Ali');
    set('phone', '90 123 45 67');
    set('course', 'web');
    set('source', 'tanish');
    set('ck_hp_x', website);
    return form;
  }

  const ctx = {
    utm: { ...NO_UTM, source: 'instagram' },
    referrer: 'https://l.instagram.com/',
    lang: 'ru',
    startedAt: 1_000,
    now: 9_500,
  };

  it('returns exactly the fields the api expects', () => {
    expect(leadForm.buildPayload(filledForm(), ctx)).toStrictEqual({
      childName: 'Ali',
      phone: '90 123 45 67',
      course: 'web',
      source: 'tanish',
      website: '',
      elapsedMs: 8_500,
      utm: ctx.utm,
      referrer: 'https://l.instagram.com/',
      lang: 'ru',
    });
  });

  it('carries the honeypot value so the server can drop the post', () => {
    expect(leadForm.buildPayload(filledForm('http://spam'), ctx)).toMatchObject({
      website: 'http://spam',
    });
  });
});
