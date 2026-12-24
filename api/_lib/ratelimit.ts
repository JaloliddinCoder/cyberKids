// In memory, so each warm instance counts on its own: enough to stop a flood at this volume.
const hits = new Map<string, number[]>();
let sweptAt = 0;

/** Keys that went quiet are dropped once per window, so the map does not only grow. */
function sweep(now: number, windowMs: number): void {
  if (now - sweptAt < windowMs) return;
  sweptAt = now;
  for (const [key, times] of hits) {
    if (times.every((at) => now - at >= windowMs)) hits.delete(key);
  }
}

/**
 * `true` if `key` is still within `limit` hits per sliding window, and counts this one.
 * A refused hit is not recorded, so retrying does not push the block further out.
 */
export function rateLimit(key: string, now: number, limit = 5, windowMs = 3_600_000): boolean {
  sweep(now, windowMs);
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
  const allowed = recent.length < limit;
  if (allowed) recent.push(now);
  hits.set(key, recent);
  return allowed;
}

/** For tests. */
export function resetRateLimit(): void {
  hits.clear();
  sweptAt = 0;
}
