// @vitest-environment happy-dom
import { renderHook, waitFor } from "@testing-library/react";
import { hintsPerRound, SUPPORT_HUMAN_ITEM_ID } from "@domino-poker/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/store/storeApi", () => ({ apiFetchOwned: vi.fn() }));
import { apiFetchOwned } from "../../lib/store/storeApi";
import { useOwned } from "../../lib/store/useOwned";

/** As a room counts them: none until it is known what the player owns. */
const useHintsPerRound = (token: string | null): number => hintsPerRound(useOwned(token) ?? []);

beforeEach(() => {
  vi.mocked(apiFetchOwned).mockReset();
});

describe("useHintsPerRound", () => {
  it("is none for an anonymous user (no fetch)", () => {
    const { result } = renderHook(() => useHintsPerRound(null));
    expect(result.current).toBe(0);
    expect(apiFetchOwned).not.toHaveBeenCalled();
  });

  it.each([
    [["bot.sage.apprentice"], 1],
    [["bot.sage.apprentice", "bot.sage.tactician"], 2],
    [[SUPPORT_HUMAN_ITEM_ID], 3]
  ])("follows the level owned once /store/owned answers: %j", async (owned, hints) => {
    vi.mocked(apiFetchOwned).mockResolvedValue({ ok: true, data: { owned } });
    const { result } = renderHook(({ token }) => useHintsPerRound(token), {
      initialProps: { token: "tok-a" as string | null }
    });
    await waitFor(() => expect(result.current).toBe(hints));
  });

  it("stays at none when the user has no level", async () => {
    vi.mocked(apiFetchOwned).mockResolvedValue({ ok: true, data: { owned: ["theme.rain"] } });
    const { result } = renderHook(() => useHintsPerRound("tok-a"));
    await waitFor(() => expect(apiFetchOwned).toHaveBeenCalled());
    expect(result.current).toBe(0);
  });

  it("goes back to none on token change and stays there if the new fetch errors", async () => {
    vi.mocked(apiFetchOwned).mockResolvedValueOnce({ ok: true, data: { owned: [SUPPORT_HUMAN_ITEM_ID] } });
    const { result, rerender } = renderHook(({ token }) => useHintsPerRound(token), {
      initialProps: { token: "tok-a" as string | null }
    });
    await waitFor(() => expect(result.current).toBe(3));

    // Jauns lietotājs; /store/owned atgriež kļūdu → īpašnieka līmenis NEnoplūst.
    vi.mocked(apiFetchOwned).mockResolvedValueOnce({ ok: false, status: 500, error: "err" });
    rerender({ token: "tok-b" });
    expect(result.current).toBe(0); // sinhrona atiestatīšana pie tokena maiņas
    await waitFor(() => expect(result.current).toBe(0));
  });
});
