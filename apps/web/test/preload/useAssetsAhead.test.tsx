// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_TOKEN_STORAGE_KEY } from "../../lib/auth/useAuthUser";
import { useAssetsAhead } from "../../lib/preload/useAssetsAhead";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { RING } from "../../lib/teams/bonuses";
import { FILMS } from "../../lib/teams/films";

const MB = 1024 * 1024;
const GUEST: Pick<UsePlayerStore, "worn" | "season" | "status"> = { status: "ready", worn: null, season: undefined };
const code = { game: vi.fn(async () => undefined), teams: vi.fn(async () => undefined), league: vi.fn(async () => undefined) };
/** Their team; `null`: they are in none; `undefined`: Teams is switched off, or nobody knows yet. */
type Team = Parameters<typeof useAssetsAhead>[1]["team"];
/** Every file is this large. */
let size = 1;
const asked = (): string[] => vi.mocked(fetch).mock.calls.map(([path]) => String(path));
const rest = () => vi.advanceTimersByTimeAsync(10_000);
interface Page {
  readonly inLobby: boolean;
  readonly store: typeof GUEST;
  readonly team?: Team;
  readonly league?: number | null;
}
const open = (inLobby = true, store = GUEST, team?: Team) => renderHook((props: Page) => useAssetsAhead(props.store, { team: props.team, league: props.league }, props.inLobby, code), { initialProps: { inLobby, store, team } as Page });
const network = (connection: object | undefined) => vi.stubGlobal("navigator", { connection });
const media = (matches: (query: string) => boolean) => vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: matches(query) }) as MediaQueryList);
const isAboutMotion = (query: string): boolean => query.includes("reduced-motion");
const phone = (isPhone: boolean) => media((query) => isPhone && !isAboutMotion(query));

beforeEach(() => {
  vi.useFakeTimers();
  size = 1;
  code.game.mockClear();
  code.teams.mockClear();
  code.league.mockClear();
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
  const SEVEN = { level: 7, known: 7, isNextNear: false };
  /** Of the presentation alone: one of its films is of the ring too. */
  const films = (): readonly string[] => asked().filter((path) => path.includes("/film/") && path.endsWith(".avif"));
  const posters = (): readonly string[] => asked().filter((path) => path.includes("/film/") && !path.endsWith(".avif"));
  /** The pictures of crystals, by their names. */
  const crystals = (paths: readonly string[] = asked()): readonly string[] => paths.flatMap((path) => /\/teams\/crystal\/(K\d+)/u.exec(path)?.[1] ?? []);

  it("brings who is in no team the hall the stylesheet draws, the films, last of all, and the code of the screen", async () => {
    document.head.innerHTML = '<style>.teamsLayer { --tm-hall: url("/assets/teams/hall/spring.avif") }</style>';
    open(true, GUEST, null);
    await rest();
    document.head.innerHTML = "";
    expect(asked()).toContain("/assets/teams/hall/spring.avif");
    expect(films()).toHaveLength(4);
    expect(asked().slice(-5)).toEqual(Object.values(FILMS).map(({ film }) => film));
    expect([posters(), crystals()]).toEqual([[], []]);
    expect(code.teams).toHaveBeenCalledOnce();
  });

  it("brings nothing of it while nobody knows what team they have, and then theirs", async () => {
    const page = open();
    await rest();
    const before = asked().length;
    expect([films(), posters(), crystals()]).toEqual([[], [], []]);
    expect(code.teams).not.toHaveBeenCalled();
    page.rerender({ inLobby: true, store: GUEST, team: SEVEN });
    await rest();
    expect(crystals()).toEqual(["K007", "K300", "K107"]);
    expect(asked().length - before, "the crystal and the safe, and of each in the ring its icon, how it turns, its film and the picture of that").toBe(4 + 4 * RING.length);
    expect(films()).toEqual([]);
  });

  it("begins anew when the crystal has grown, or the team is another, and asks only for what is new", async () => {
    const page = open(true, GUEST, SEVEN);
    await rest();
    const turn = async (team: Team): Promise<readonly string[]> => {
      const before = asked().length;
      page.rerender({ inLobby: true, store: GUEST, team });
      await rest();
      return asked().slice(before);
    };
    expect(crystals(await turn({ level: 7, known: 7, isNextNear: true })), "the next level is near").toEqual(["K008", "K207"]);
    expect(crystals(await turn({ level: 8, known: 8, isNextNear: false }))).toEqual(["K108"]);
    expect(await turn(null), "they have left").toEqual(films());
    expect(await turn(SEVEN)).toEqual([]);
  });

  it("goes on with the films after a game that began before they came", async () => {
    const page = open(true, GUEST, null);
    await vi.advanceTimersByTimeAsync(0);
    page.rerender({ inLobby: false, store: GUEST, team: null });
    await rest();
    expect(asked()).toEqual([]);
    page.rerender({ inLobby: true, store: GUEST, team: null });
    await rest();
    expect(films()).toHaveLength(4);
  });

  it("with less motion brings the last pictures of the films and no film", async () => {
    media(isAboutMotion);
    open(true, GUEST, null);
    await rest();
    expect([films().length, posters().length]).toEqual([0, 4]);
  });

  it("brings a phone nothing of it, not the code either", async () => {
    phone(true);
    open(true, GUEST, SEVEN);
    open(true, GUEST, null);
    await rest();
    expect([films(), posters(), crystals()]).toEqual([[], [], []]);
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
