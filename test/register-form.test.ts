// @vitest-environment jsdom
/// <reference lib="dom" />
// The register form as index.html wires it: its own inline scripts run against its own markup.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const html = read('index.html');
const LANGS = ['uz', 'ru', 'en', 'es', 'fr', 'id'];
const PHONE = '+998 95 868 72 02';
const UZ_ERROR = `Ariza yuborilmadi. Iltimos, qo'ng'iroq qiling: ${PHONE}`;

const fetchMock = vi.fn();
const alertMock = vi.fn();
let clock = 0;

/** Loads the page the way a browser does: markup, lead-form.js, inline scripts, DOMContentLoaded. */
function loadPage({ helpers = true } = {}): void {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const inline = Array.from(page.querySelectorAll('script:not([src])')).map((s) => s.textContent ?? '');
  const i18n = inline.find((code) => code.includes('const I18N'));
  const main = inline.find((code) => code.includes('REGISTER FORM'));
  document.body.innerHTML = page.body.innerHTML;

  if (helpers) (0, eval)(read('js/lead-form.js'));
  else delete (window as { CKLeadForm?: unknown }).CKLeadForm;
  const ready: Array<() => void> = [];
  const spy = vi.spyOn(document, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'DOMContentLoaded') ready.push(listener as () => void);
  });
  (0, eval)(`${i18n}\n${main}`);
  spy.mockRestore();
  ready.forEach((run) => run());
}

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`not found: ${selector}`);
  return found;
};
const form = () => $<HTMLFormElement>('#registerForm');
const field = (name: string) => $<HTMLInputElement>(`#registerForm [name="${name}"]`);
const select = (name: string) => $<HTMLSelectElement>(`#registerForm select[name="${name}"]`);
const button = () => $<HTMLButtonElement>('#registerForm button[type="submit"]');
const errorBox = () => $('#registerForm [role="alert"]');
const consent = () => $('#registerForm [data-i18n="form.consent"]');
const options = (name: string) => Array.from(select(name).options).map((o) => [o.value, o.textContent]);
const switchTo = (lang: string) => $(`.lang-menu button[data-lang="${lang}"]`).click();

function fill(): void {
  field('childName').value = 'Ali';
  field('phone').value = '90 123 45 67';
  select('course').value = 'web';
  select('source').value = 'tanish';
}

/** Presses the button, so a disabled one refuses as it would in a browser. */
const press = () => button().click();

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/?utm_source=instagram&utm_medium=bio');
  clock = 1_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('alert', alertMock);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
    },
  );
  loadPage();
});

afterEach(() => {
  vi.useRealTimers();
  fetchMock.mockReset();
  alertMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('register form markup', () => {
  it('loads lead-form.js, deferred, before the main script', () => {
    const tag = html.indexOf('<script src="js/lead-form.js" defer></script>');
    expect(tag).toBeGreaterThan(-1);
    expect(tag).toBeLessThan(html.indexOf('Main application script'));
  });

  it('requires only the name and the phone', () => {
    expect(field('childName').required).toBe(true);
    expect(field('childName').maxLength).toBe(60);
    expect(field('phone').required).toBe(true);
    expect(select('course').required).toBe(false);
    expect(select('source').required).toBe(false);
  });

  it('never puts the name and phone into the url if the script is not there to send them', () => {
    expect(form().method).toBe('post');
  });

  it('hides the honeypot off screen without hiding the input itself', () => {
    const trap = field('ck_hp_x');
    // A name browsers and password managers would fill in loses a real parent's lead.
    expect(document.querySelector('#registerForm [name="website"]')).toBeNull();
    expect(trap.type).toBe('text');
    expect(trap.getAttribute('tabindex')).toBe('-1');
    expect(trap.getAttribute('autocomplete')).toBe('off');
    expect(trap.getAttribute('aria-hidden')).toBe('true');
    expect(trap.closest('.hp-field')).not.toBeNull();
    const rule = /\.hp-field\s*\{([^}]*)\}/.exec(html)?.[1] ?? '';
    expect(rule).toMatch(/position:\s*absolute/);
    expect(rule).toMatch(/left:\s*-9999px/);
    expect(rule).not.toMatch(/display:\s*none/);
  });

  it('offers the courses, "not sure" and the sources in the agreed order', () => {
    expect(options('course')).toEqual([
      ['', 'Kurs (ixtiyoriy)'],
      ['cyber', 'Kiber Xavfsizlik — 12 oy'],
      ['web', 'Web dasturlash — 9 oy'],
      ['itkids', 'IT Kids — 4 oy'],
      ['ai', "AI (Sun'iy intellekt) — 2 oy"],
      ['bilmayman', 'Bilmayman / maslahat kerak'],
    ]);
    expect(options('source')).toEqual([
      ['', 'Bizni qayerdan bildingiz?'],
      ['instagram', 'Instagram'],
      ['telegram', 'Telegram'],
      ['tanish', 'Tanish-bilish'],
      ['google', 'Google'],
      ['boshqa', 'Boshqa'],
    ]);
    expect(consent().textContent?.trim()).toBe(
      "Yuborish orqali ma'lumotlaringiz siz bilan bog'lanish uchun ishlatilishiga rozilik bildirasiz.",
    );
  });

  it('translates every new label into all six languages', () => {
    const seen = LANGS.map((lang) => {
      switchTo(lang);
      expect(options('course')).toHaveLength(6);
      expect(options('source')).toHaveLength(6);
      const texts = [
        consent().textContent,
        options('course')[0]?.[1],
        options('course')[5]?.[1],
        options('source')[0]?.[1],
        options('source')[5]?.[1],
      ];
      for (const text of texts) expect(text).not.toMatch(/^$|undefined/);
      return texts.join('|');
    });
    expect(new Set(seen).size).toBe(LANGS.length);
  });

  it('keeps the chosen course and source when the language changes', () => {
    fill();
    switchTo('en');
    expect(select('course').value).toBe('web');
    expect(select('source').value).toBe('tanish');
  });
});

describe('sending the form', () => {
  it('posts the lead once, showing that it is sending', async () => {
    let finish: (response: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (finish = resolve)));
    fill();
    clock = 9_000;
    press();
    press();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe('Yuborilmoqda...');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/lead');
    expect(init.method).toBe('POST');
    expect(init.signal?.aborted).toBe(false);
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      childName: 'Ali',
      phone: '90 123 45 67',
      course: 'web',
      source: 'tanish',
      website: '',
      elapsedMs: 8_000,
      utm: { source: 'instagram', medium: 'bio', campaign: '', content: '' },
      referrer: '',
      lang: 'uz',
    });

    finish(answer(200, { ok: true, id: 7 }));
    await vi.waitFor(() => expect(button().disabled).toBe(false));
  });

  it('thanks the parent and clears the form on success', async () => {
    fetchMock.mockResolvedValue(answer(200, { ok: true, id: 7 }));
    fill();
    press();

    await vi.waitFor(() => expect(button().disabled).toBe(false));
    expect(alertMock).toHaveBeenCalledWith(
      'Rahmat! Arizangiz qabul qilindi. Tez orada siz bilan bog\'lanamiz.',
    );
    expect(field('childName').value).toBe('');
    expect(field('phone').value).toBe('');
    expect(button().textContent).toBe('Sinov darsiga yozilish');
    expect(errorBox().textContent).toBe('');
  });

  it.each([
    ['a server error', () => Promise.resolve(answer(500, { ok: false }))],
    ['a rejected phone', () => Promise.resolve(answer(400, { ok: false, error: 'phone' }))],
    ['the rate limit', () => Promise.resolve(answer(429, { ok: false, error: 'rate' }))],
    ['a reply that is not json', () => Promise.resolve(new Response('<html>', { status: 502 }))],
    ['no network', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('shows the phone number and keeps the typed values on %s', async (_case, reply) => {
    fetchMock.mockImplementation(reply);
    fill();
    press();

    await vi.waitFor(() => expect(errorBox().textContent).toBe(UZ_ERROR));
    expect(alertMock).not.toHaveBeenCalled();
    expect(field('childName').value).toBe('Ali');
    expect(field('phone').value).toBe('90 123 45 67');
    expect(select('course').value).toBe('web');
    expect(select('source').value).toBe('tanish');
    expect(button().disabled).toBe(false);
    expect(button().textContent).toBe('Sinov darsiga yozilish');
  });

  /** Like the real fetch: without a reply it settles only if its signal aborts it. */
  const silence = (_url: string, init: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });

  it('gives up after 25 seconds without a reply and shows the phone number', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fetchMock.mockImplementation(silence);
    fill();
    press();

    await vi.advanceTimersByTimeAsync(24_999);
    expect(button().disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1);

    expect(errorBox().textContent).toBe(UZ_ERROR);
    expect(button().disabled).toBe(false);
    expect(button().textContent).toBe('Sinov darsiga yozilish');
    expect(field('childName').value).toBe('Ali');
    expect(field('phone').value).toBe('90 123 45 67');
  });

  it('stops the timeout once the reply is in', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fetchMock.mockResolvedValue(answer(200, { ok: true, id: 7 }));
    fill();
    press();
    await vi.advanceTimersByTimeAsync(25_000);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.signal?.aborted).toBe(false);
  });

  it('still shows the phone number if lead-form.js did not load', async () => {
    loadPage({ helpers: false });
    fill();
    press();

    await vi.waitFor(() => expect(errorBox().textContent).toBe(UZ_ERROR));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(button().disabled).toBe(false);
  });

  it('clears the old error when the parent tries again', async () => {
    fetchMock.mockResolvedValueOnce(answer(500, { ok: false }));
    fill();
    press();
    await vi.waitFor(() => expect(errorBox().textContent).toBe(UZ_ERROR));

    fetchMock.mockReturnValueOnce(new Promise<Response>(() => {}));
    press();
    expect(errorBox().textContent).toBe('');
  });

  it('sends and answers in the chosen language', async () => {
    fetchMock.mockResolvedValue(answer(500, { ok: false }));
    switchTo('en');
    fill();
    press();

    await vi.waitFor(() =>
      expect(errorBox().textContent).toBe(`Your application was not sent. Please call: ${PHONE}`),
    );
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string).lang).toBe('en');
    expect(button().textContent).toBe('Book a trial lesson');
  });
});
