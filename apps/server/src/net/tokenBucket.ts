/**
 * Žetonu spainis: pieļauj `burst` darbības pēc kārtas, tad vienu ik `refillMs`.
 * Stāvoklis ir vienkāršs objekts, lai izsaucējs pats izlemj, kur to glabāt
 * (uz savienojuma, kartē pēc spēlētāja) un kad aizmirst.
 */
export interface TokenBucket {
  tokens: number;
  updatedAt: number;
}

export function createTokenBucket(burst: number, now: number): TokenBucket {
  return { tokens: burst, updatedAt: now };
}

/** Papildina spaini pēc pagājušā laika un mēģina paņemt vienu žetonu. */
export function takeToken(
  bucket: TokenBucket,
  now: number,
  burst: number,
  refillMs: number
): boolean {
  const elapsed = Math.max(0, now - bucket.updatedAt);
  bucket.tokens = Math.min(burst, bucket.tokens + elapsed / refillMs);
  bucket.updatedAt = now;
  if (bucket.tokens < 1) {
    return false;
  }
  bucket.tokens -= 1;
  return true;
}
