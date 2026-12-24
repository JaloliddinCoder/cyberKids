import { createHash, timingSafeEqual } from 'node:crypto';

// Digests have one length, so the comparison takes the same time whatever was sent.
const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

export const secretMatches = (given: unknown, expected: string): boolean =>
  typeof given === 'string' && timingSafeEqual(digest(given), digest(expected));

const BEARER = 'Bearer ';

/** Whether an `Authorization` header is `Bearer <expected>`. */
export const bearerMatches = (header: unknown, expected: string): boolean =>
  typeof header === 'string' &&
  header.startsWith(BEARER) &&
  secretMatches(header.slice(BEARER.length), expected);
