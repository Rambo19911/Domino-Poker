// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import type { ClientError } from "../../lib/mp/clientView";
import { useLobbyTransientErrors } from "../../lib/mp/useLobbyTransientErrors";

const t = getAppStrings("en");

const chatError: ClientError = { code: "RATE_LIMITED", requestId: "line-1" };
const lobbyErr: ClientError = { code: "ROOM_FULL" };

function renderErrors(initial: ClientError | undefined) {
  return renderHook(({ err }: { err: ClientError | undefined }) => useLobbyTransientErrors(err, "en"), {
    initialProps: { err: initial }
  });
}

describe("useLobbyTransientErrors (transient lobby/chat error timers)", () => {
  beforeEach(() => vi.useFakeTimers());
  // cleanup() PIRMS useRealTimers(): hooka effect cleanup (clearTimeout) jānostrādā,
  // kamēr fake pulkstenis vēl aktīvs, lai testi paliek idempotenti (nav globāla
  // afterEach → RTL auto-cleanup neizpildās).
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("routes a chat-class error to the chat bucket and clears it after 4s", () => {
    const { result } = renderErrors(chatError);
    expect(result.current.chatError).toBe(t.mpChatRateLimited);
    expect(result.current.lobbyError).toBeNull();

    act(() => vi.advanceTimersByTime(3999));
    expect(result.current.chatError).toBe(t.mpChatRateLimited); // vēl nav izgaisis
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.chatError).toBeNull(); // izgaisis pēc 4000 ms
  });

  it("routes a non-chat error to the lobby bucket and clears it after 6s", () => {
    const { result } = renderErrors(lobbyErr);
    expect(result.current.lobbyError).toBe(t.mpSeatTaken);
    expect(result.current.chatError).toBeNull();

    act(() => vi.advanceTimersByTime(5999));
    expect(result.current.lobbyError).toBe(t.mpSeatTaken);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.lobbyError).toBeNull(); // izgaisis pēc 6000 ms
  });

  it("clears BOTH buckets immediately when lastError becomes undefined", () => {
    const { result, rerender } = renderErrors(chatError);
    expect(result.current.chatError).toBe(t.mpChatRateLimited);

    act(() => rerender({ err: undefined }));
    expect(result.current.chatError).toBeNull();
    expect(result.current.lobbyError).toBeNull();
  });

  it("does NOT clear the opposite bucket when a new error arrives (single-bucket set)", () => {
    // Vispirms lobby kļūda (6 s grozs), tad uzreiz čata kļūda — lobby paliek redzama
    // (pretējais grozs netiek tīrīts), kamēr tā taimeris vēl nav nostrādājis.
    const { result, rerender } = renderErrors(lobbyErr);
    expect(result.current.lobbyError).toBe(t.mpSeatTaken);

    act(() => rerender({ err: chatError }));
    expect(result.current.chatError).toBe(t.mpChatRateLimited);
    expect(result.current.lobbyError).toBe(t.mpSeatTaken); // NETIEK notīrīta

    // Jaunā kļūda re-palaida efektu → iepriekšējā efekta cleanup atcēla veco 6 s
    // lobby taimeri, tāpēc lobby paliek redzama arī pēc 6000 ms (līdz nākamai kļūdai).
    act(() => vi.advanceTimersByTime(6000));
    expect(result.current.lobbyError).toBe(t.mpSeatTaken);
    // Čata 4 s taimeris joprojām nostrādā.
    expect(result.current.chatError).toBeNull();
  });
});
