// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_TOKEN_STORAGE_KEY } from "../../lib/auth/useAuthUser";
import { useAssetsAhead } from "../../lib/preload/useAssetsAhead";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";

const MB = 1024 * 1024;
const GUEST: Pick<UsePlayerStore, "worn" | "season" | "status"> = { status: "ready", worn: null, season: undefined };
const code = { game: vi.fn(async () => undefined), teams: vi.fn(async () => undefined) };
/** Of their team; `null`: they are in none; `undefined`: Teams is switched off, or nobody knows yet. */
type Crest = string | null | undefined;
/** Every file is this large. */
let size = 1;
const asked = (): string[] => vi.mocked(fetch).mock.calls.map(([path]) => String(path));
const rest = () => vi.advanceTimersByTimeAsync(10_000);
interface Page {
  readonly inLobby: boolean;
  readonly store: typeof GUEST;
  readonly crest?: Crest;
}
const open = (inLobby = true, store = GUEST, crest?: Crest) => renderHook((props: Page) => useAssetsAhead(props.store, props.crest, props.inLobby, code), { initialProps: { inLobby, store, crest } as Page });
const network = (connection: object | undefined) => vi.stubGlobal("navigator", { connection });
const media = (matches: (query: string) => boolean) => vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: matches(query) }) as MediaQueryList);
const isAboutMotion = (query: string): boolean => query.includes("reduced-motion");
const phone = (isPhone: boolean) => media((query) => isPhone && !isAboutMotion(query));

beforeEach(() => {
  vi.useFakeTimers();
  size = 1;
  code.game.mockClear();
  code.teams.mockClear();
  phone(false);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, blob: async () => ({ size }) })));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("loading ahead", () => {
  it("begins once the lobby is at rest, with low priority, and takes what earlier visits kept", async () => {
    open();
    expect(asked()).toEqual([]);
    await rest();
    expect(asked().length).toBeGreaterThan(100);
    expect(vi.mocked(fetch).mock.calls[0]![1]).toEqual({ priority: "low", cache: "force-cache" });
    expect(code.game).toHaveBeenCalledOnce();
  });

  it("brings the parcels only to who has an account", async () => {
    const parcels = (): readonly string[] => asked().filter((path) => path.includes("parcel"));
    // As the store has it for a guest, who wears nothing.
    const store: typeof GUEST = { ...GUEST, worn: { loadout: {}, public: {}, saved: false } };
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "");
    open(true, store);
    await rest();
    expect(parcels()).toEqual([]);
    vi.mocked(fetch).mockClear();
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "a token");
    open(true, store);
    expect(asked()).toEqual([]);
    await rest();
    expect(parcels()).toHaveLength(30);
  });

  it("waits until the page has loaded", async () => {
    const state = vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
    open();
    await rest();
    expect(asked()).toEqual([]);
    state.mockReturnValue("complete");
    window.dispatchEvent(new Event("load"));
    await rest();
    expect(asked().length).toBeGreaterThan(100);
  });

  it.each([{ saveData: true }, { effectiveType: "2g" }, { effectiveType: "3g" }])("does not begin on %o", async (connection) => {
    network(connection);
    open();
    await rest();
    expect(asked()).toEqual([]);
    expect(code.game).not.toHaveBeenCalled();
  });

  it.each([undefined, { saveData: false, effectiveType: "4g" }])("begins on %o", async (connection) => {
    network(connection);
    open();
    await rest();
    expect(asked().length).toBeGreaterThan(100);
  });

  it("does not begin during a game, nor before it is known what the player wears", async () => {
    open(false);
    open(true, { ...GUEST, status: "loading" });
    await rest();
    expect(asked()).toEqual([]);
  });

  it("asks for nothing twice when the lobby is come back to", async () => {
    const page = open();
    await rest();
    const before = asked().length;
    page.rerender({ inLobby: false, store: GUEST });
    page.rerender({ inLobby: true, store: GUEST });
    await rest();
    expect(asked()).toHaveLength(before);
  });

  it("brings at most about 30 MB to a computer and 6.5 MB to a phone", async () => {
    size = MB / 4;
    open();
    await rest();
    const computer = asked().length;
    vi.mocked(fetch).mockClear();
    phone(true);
    open();
    await rest();
    expect([computer, asked().length]).toEqual([125, 31]);
  });
});

describe("Teams ahead", () => {
  const OWL = "1-11-1-1-2-1-v1";
  const WOLF = "3-7-12-4-11-2-v1";
  const films = (): readonly string[] => asked().filter((path) => path.includes("/film/") && path.endsWith(".avif"));
  const posters = (): readonly string[] => asked().filter((path) => path.includes("/film/") && !path.endsWith(".avif"));
  const crests = (): readonly string[] => asked().flatMap((path) => /\/teams\/crest\/([^?]+)/u.exec(path)?.[1] ?? []);

  it("brings who is in no team the hall the stylesheet draws, the films, last of all, and the code of the screen", async () => {
    document.head.innerHTML = '<style>.teamsLayer { --tm-hall: url("/assets/teams/hall/spring.avif") }</style>';
    open(true, GUEST, null);
    await rest();
    document.head.innerHTML = "";
    expect(asked()).toContain("/assets/teams/hall/spring.avif");
    expect(films()).toHaveLength(2);
    expect(asked().slice(-2)).toEqual(films());
    expect([posters(), crests()]).toEqual([[], []]);
    expect(code.teams).toHaveBeenCalledOnce();
  });

  it("brings nothing of it while nobody knows what team they have, and then theirs", async () => {
    const page = open();
    await rest();
    const before = asked().length;
    expect([films(), posters(), crests()]).toEqual([[], [], []]);
    expect(code.teams).not.toHaveBeenCalled();
    page.rerender({ inLobby: true, store: GUEST, crest: OWL });
    await rest();
    expect(crests()).toEqual([OWL]);
    expect(asked().length - before, "the crest and the safe").toBe(2);
    expect(films()).toEqual([]);
  });

  it("begins anew when the team changes, and asks only for what is new", async () => {
    const page = open(true, GUEST, OWL);
    await rest();
    const turn = async (crest: Crest): Promise<readonly string[]> => {
      const before = asked().length;
      page.rerender({ inLobby: true, store: GUEST, crest });
      await rest();
      return asked().slice(before);
    };
    expect(await turn(WOLF)).toEqual([expect.stringContaining(WOLF)]);
    expect(await turn(null), "they have left").toEqual(films());
    expect(await turn(OWL)).toEqual([]);
  });

  it("goes on with the films after a game that began before they came", async () => {
    const page = open(true, GUEST, null);
    await vi.advanceTimersByTimeAsync(0);
    page.rerender({ inLobby: false, store: GUEST, crest: null });
    await rest();
    expect(asked()).toEqual([]);
    page.rerender({ inLobby: true, store: GUEST, crest: null });
    await rest();
    expect(films()).toHaveLength(2);
  });

  it("with less motion brings the last pictures of the films and no film", async () => {
    media(isAboutMotion);
    open(true, GUEST, null);
    await rest();
    expect([films().length, posters().length]).toEqual([0, 2]);
  });

  it("brings a phone nothing of it, not the code either", async () => {
    phone(true);
    open(true, GUEST, OWL);
    open(true, GUEST, null);
    await rest();
    expect([films(), posters(), crests()]).toEqual([[], [], []]);
    expect(asked().filter((path) => path.includes("/teams/"))).toEqual([]);
    expect(code.teams).not.toHaveBeenCalled();
  });

  it.each([{ saveData: true }, { effectiveType: "3g" }])("brings nothing on %o", async (connection) => {
    network(connection);
    open(true, GUEST, null);
    await rest();
    expect(asked()).toEqual([]);
    expect(code.teams).not.toHaveBeenCalled();
  });
});
