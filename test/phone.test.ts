import { describe, expect, it } from 'vitest';
import { formatPhone, normalizePhone } from '../api/_lib/phone.js';

describe('normalizePhone', () => {
  it.each(['90 123 45 67', '+998 (90) 123-45-67', '998901234567', '901234567', ' (+998) 90.123.45.67 '])(
    'normalizes %j',
    (raw) => {
      expect(normalizePhone(raw)).toBe('+998901234567');
    },
  );

  it.each([
    '',
    '+',
    'abc',
    '12345',
    '+7 901 234 56 78',
    '79012345678',
    '8901234567',
    '9989012345678',
    // A leading + announces a country code, so 9 digits after it are not a local number.
    '+901234567',
    ' +90 123 45 67',
    '(+90) 123 45 67',
    // Only digits, spaces and + - ( ) . may appear.
    '90 123 45 67abc',
    'tel: 901234567',
    '90/123/45/67',
    '901234567\n',
  ])('rejects %j', (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe('normalizePhone with pasted spacing', () => {
  it('accepts the non-breaking spaces that contact apps paste', () => {
    expect(normalizePhone('+998\u00a090\u202f123 45 67')).toBe('+998901234567');
  });
});

describe('formatPhone', () => {
  it('groups a stored number for display', () => {
    expect(formatPhone('+998901234567')).toBe('+998 90 123 45 67');
  });

  it('leaves anything that is not in storage format unchanged', () => {
    expect(formatPhone('12345')).toBe('12345');
  });
});
