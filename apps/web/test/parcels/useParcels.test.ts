// @vitest-environment happy-dom
import type { OpenedParcel, Parcel } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchParcels, openParcel } from "../../lib/parcels/parcelApi";
import { useParcels } from "../../lib/parcels/useParcels";

vi.mock("../../lib/parcels/parcelApi", () => ({ fetchParcels: vi.fn(), openParcel: vi.fn() }));

const parcel = (ref: string): Parcel => ({ ref, kind: "club", coins: 10_000, item: null, why: { of: "fiveGames" } });
const PAID: OpenedParcel = { awarded: 10_000, balance: 15_000 };
const TAKEN = "domino-poker-reward-taken";

/** The page of one account after another; `null`: of nobody. */
function pageOf(first: string | null) {
  const { result, rerender } = renderHook(
    ({ account }) => {
      const token = account ?? undefined;
      // As `auth.getToken`: always the same function for as long as nobody else logs in.
      const [getToken] = [tokens.get(token) ?? tokens.set(token, () => token).get(token)!];
      return useParcels(getToken, account !== null);
    },
    { initialProps: { account: first } }
  );
  return { refs: () => result.current.parcels.map(({ id }) => id), now: () => result.current, logIn: (account: string | null) => rerender({ account }) };
}
const tokens = new Map<string | undefined, () => string | undefined>();
const settle = (): Promise<void> => act(async () => void (await vi.dynamicImportSettled()));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(fetchParcels).mockResolvedValue([parcel("a"), parcel("b")]);
  vi.mocked(openParcel).mockResolvedValue(PAID);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("what the server has laid ready, on the page", () => {
  it("goes as it is opened, and the other tabs are told", async () => {
    const page = pageOf("ann");
    await settle();
    let answer: unknown;
    await act(async () => void (answer = await page.now().open("a")));
    expect([answer, page.refs()]).toEqual([PAID, ["b"]]);
    expect(localStorage.getItem(TAKEN)).not.toBeNull();
    expect(fetchParcels).toHaveBeenCalledTimes(1);
  });

  it.each([null, "purse_full"] as const)("is asked for again when the answer to an opening is %s, and no other tab is told", async (answer) => {
    vi.mocked(openParcel).mockResolvedValue(answer);
    const page = pageOf("ann");
    await settle();
    vi.mocked(fetchParcels).mockResolvedValue([parcel("b")]);
    await act(async () => void (await page.now().open("a")));
    await settle();
    expect(page.refs()).toEqual(["b"]);
    expect(localStorage.getItem(TAKEN)).toBeNull();
  });

  it("stays as it was while a question fails", async () => {
    const page = pageOf("ann");
    await settle();
    for (const fail of [() => Promise.resolve(null), () => Promise.reject(new TypeError("no network"))]) {
      vi.mocked(fetchParcels).mockImplementation(fail);
      await act(async () => page.now().refresh());
      expect(page.refs()).toEqual(["a", "b"]);
    }
  });

  it("is what the last question says, whichever is answered first", async () => {
    const page = pageOf("ann");
    await settle();
    let late!: (parcels: readonly Parcel[]) => void;
    vi.mocked(fetchParcels).mockReturnValueOnce(new Promise((resolve) => void (late = resolve)));
    const first = page.now().refresh();
    vi.mocked(fetchParcels).mockResolvedValue([parcel("c")]);
    await act(async () => page.now().refresh());
    late([parcel("a")]);
    await act(async () => first);
    expect(page.refs()).toEqual(["c"]);
  });

  it("of one account is never shown to the next, not even what is still on its way", async () => {
    const page = pageOf("ann");
    await settle();
    let late!: (parcels: readonly Parcel[]) => void;
    vi.mocked(fetchParcels).mockReturnValueOnce(new Promise((resolve) => void (late = resolve)));
    const asked = page.now().refresh();
    page.logIn(null);
    expect(page.refs()).toEqual([]);
    late([parcel("a")]);
    await act(async () => asked);
    expect(page.refs()).toEqual([]);
    vi.mocked(fetchParcels).mockResolvedValue([parcel("c")]);
    page.logIn("bob");
    expect(page.refs()).toEqual([]);
    await settle();
    expect(page.refs()).toEqual(["c"]);
    expect(vi.mocked(fetchParcels).mock.calls.at(-1)).toEqual(["bob"]);
  });
});
