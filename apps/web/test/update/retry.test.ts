import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthResult } from "../../lib/auth/authApi";
import { RETRY_DELAYS_MS, retryUnanswered, unanswered } from "../../lib/auth/retryUnanswered";

const failed = (status: number): AuthResult<string> => ({ ok: false, status, error: "x" });
const done: AuthResult<string> = { ok: true, data: "coins" };

describe("unanswered", () => {
  it("is a lost network or a proxy with no server behind it, not a server's own answer", () => {
    expect([0, 502, 503, 504].map(unanswered)).toEqual([true, true, true, true]);
    expect([400, 401, 404, 409, 429, 500, 501, 505].filter(unanswered)).toEqual([]);
  });
});

describe("retryUnanswered", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends again after each wait until the server answers", async () => {
    const send = vi.fn<() => Promise<AuthResult<string>>>().mockResolvedValue(done).mockResolvedValueOnce(failed(0)).mockResolvedValueOnce(failed(502));
    const answer = retryUnanswered(send);
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]! - 1);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[1]!);
    await expect(answer).resolves.toEqual(done);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("takes a server's refusal as the answer", async () => {
    const send = vi.fn(async () => failed(409));
    await expect(retryUnanswered(send)).resolves.toEqual(failed(409));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("gives up after the last wait, which is longer than a server's restart", async () => {
    const send = vi.fn(async () => failed(503));
    const answer = retryUnanswered(send);
    const waited = RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);
    expect(waited).toBeGreaterThanOrEqual(60_000);
    await vi.advanceTimersByTimeAsync(waited);
    await expect(answer).resolves.toEqual(failed(503));
    expect(send).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
  });
});
