// @vitest-environment happy-dom
import type { LoadoutChoice, Parcel } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeagueLayer } from "../../components/league/LeagueLayer";
import { soundEffects } from "../../lib/audio/soundEffects";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { drawBefore, drawBehind } from "../../lib/league/firstTop/draw";
import { MOMENTS } from "../../lib/league/firstTop/moments";
import { climbTo, medalOf, TOP_FILM } from "../../lib/league/leaguePictures";
import { TOP_GIFTS } from "../../lib/league/topGifts";
import { forgetClips } from "../../lib/live/clips";
import { OwnedContext } from "../../lib/store/OwnedContext";
import { screenShake } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { hidePage } from "../effects/flights";
import { stubPens } from "../teams/fakePen";
import { groupOf, myLeague, type Open } from "./answers";
import { SERVER_NOON } from "./leagueServer";

/** The first time on the highest level, in the league's window, with a server that keeps what was seen, opened and worn. */

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

vi.mock("../../lib/league/firstTop/draw", async (load) => {
  const real = await load<typeof import("../../lib/league/firstTop/draw")>();
  return { drawBehind: vi.fn(real.drawBehind), drawBefore: vi.fn(real.drawBefore) };
});

type Closed = NonNullable<Open["closed"]>;
type Result = NonNullable<Closed["result"]>;
const LAST_WEEK = "20261221";
const ended = (more: Partial<Result> = {}, away: Closed["away"] = null): Closed => ({
  week: LAST_WEEK,
  result: {
    week: LAST_WEEK, level: 9, newLevel: 10, outcome: "up", place: 1, people: 23, hasWon: true, points: 1_203, isBest: true,
    prize: { done: 5, days: 5, earned: 45_000, whole: 45_000 }, topWeeks: 1, rating: null, ...more
  },
  away
});
const THREE = Object.values(TOP_GIFTS).map(({ id }) => id);

const server = { closed: null as Closed | null, parcels: [] as Parcel[], opened: [] as string[], seen: 0, saves: true, loadout: {} as LoadoutChoice, /** So long an opening takes, in milliseconds. */ takes: 0 };
const page = { isStill: false, missing: false };
const sounds: { readonly name: string; readonly signal: AbortSignal }[] = [];
const motions: { readonly part: string; readonly startTime: number; cancelled: boolean }[] = [];
const storeAsked = vi.fn(async () => undefined);
let visits = 0;

const pass = async (ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= 50) await act(async () => void (await vi.advanceTimersByTimeAsync(Math.min(50, left))));
};
async function look(device = `device ${(visits += 1)}`, locale: Locale = "en"): Promise<void> {
  render(
    <OwnedContext.Provider value={{ owned: [], load: storeAsked }}>
      <LeagueLayer token={device} audio={{ play: vi.fn() } as unknown as AudioSettings} labels={getAppStrings(locale)} locale={locale} onPlay={undefined} onClose={vi.fn()} />
    </OwnedContext.Provider>
  );
  await pass(100);
}
const scene = (): HTMLElement | null => document.querySelector(".firstTop");
const part = (): string | undefined => document.querySelector<HTMLElement>(".ftPage")?.dataset.is;
/** The moments of which the light was drawn. */
const drawn = (canvas: typeof drawBehind | typeof drawBefore): number[] => vi.mocked(canvas as typeof drawBehind).mock.calls.map(([, time]) => time);
const widths = (): number[] => [...document.querySelectorAll<HTMLCanvasElement>(".ftThings > canvas")].map(({ width }) => width);
/** The one that is seen: the last of them lies over the others. */
const medal = (): string | null => document.querySelector(".ftMedal img:last-child")?.getAttribute("src") ?? null;
const words = (): string => document.querySelector('.ftWords[aria-hidden="false"]')?.textContent ?? "";
const week = (): string => document.querySelector('.weWords[aria-hidden="false"]')?.textContent ?? "";
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass(100);
};
/** Until its pictures are here and the window has opened. */
const BEGINS = 400;

beforeEach(() => {
  vi.useFakeTimers({ now: SERVER_NOON });
  Object.assign(server, { closed: ended(), parcels: THREE.map((item): Parcel => ({ ref: item, kind: "egg", coins: 0, item, why: { of: "newThing" } })), opened: [], seen: 0, saves: true, loadout: {}, takes: 0 });
  Object.assign(page, { isStill: false, missing: false });
  sounds.length = 0;
  motions.length = 0;
  storeAsked.mockClear();
  vi.mocked(drawBehind).mockClear();
  vi.mocked(drawBefore).mockClear();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1_366);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(768);
  stubPens();
  Object.assign(Element.prototype, {
    animate(this: HTMLElement) {
      const motion = { part: this.dataset.part!, startTime: -1, cancelled: false, element: this, cancel: () => (motion.cancelled = true) };
      motions.push(motion);
      return motion;
    },
    getAnimations(this: Element) {
      return motions.filter((motion) => (motion as unknown as { element: Element }).element === this);
    }
  });
  vi.spyOn(soundEffects, "voice").mockImplementation((_pack, signal) => ({ load: async () => undefined, play: (name) => void sounds.push({ name, signal }) }));
  vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: page.isStill && query.includes("reduced-motion"), addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    if (address.startsWith("/assets/")) return { ok: !page.missing, blob: async () => Object.assign(new Blob(["film"]), { address }) };
    const body = init.body === undefined ? {} : (JSON.parse(String(init.body)) as { readonly ref: string; readonly loadout: LoadoutChoice });
    switch (`${init.method ?? "GET"} ${new URL(address).pathname}`) {
      case "GET /league/me":
        return Response.json(myLeague({ level: 10, bestLevel: 10, closed: server.closed }));
      case "GET /league/group":
        return Response.json(groupOf(23));
      case "GET /parcels":
        return Response.json({ parcels: server.parcels });
      case "POST /parcels/open":
        server.opened.push((body as { readonly ref: string }).ref);
        if (server.takes > 0) await new Promise((done) => setTimeout(done, server.takes));
        server.parcels = server.parcels.filter(({ ref }) => ref !== (body as { readonly ref: string }).ref);
        return Response.json({ awarded: 0, balance: 5_000 });
      case "POST /league/seen":
        server.seen += 1;
        server.closed = null;
        return Response.json({ read: true });
      case "GET /store/owned":
        return Response.json({ owned: THREE });
      case "PUT /store/loadout":
        if (!server.saves) return Response.json({}, { status: 503 });
        server.loadout = (body as { readonly loadout: LoadoutChoice }).loadout;
        return Response.json({ loadout: server.loadout, public: {}, saved: true });
      case "GET /store/loadout":
        return Response.json({ loadout: server.loadout, public: {}, saved: true });
      default:
        return Response.json({}, { status: 404 });
    }
  });
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => (blob as Blob & { readonly address: string }).address);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.stubGlobal("Image", class { src = ""; decode = async (): Promise<void> => undefined; });
});
afterEach(() => {
  hidePage(false);
  cleanup();
  forgetClips();
  screenShake.set(true);
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the first time on the highest level", () => {
  it("is a scene of its own: the medal is struck, and at its end the title and the emblem are there to be put on", async () => {
    await look();
    expect(part()).toBe("comes");
    expect(document.querySelector(".weekEnd"), "not the end of any other week").toBeNull();
    expect(screen.getByRole("dialog").textContent, "nothing is told ahead").not.toMatch(/^You are/u);
    await pass(BEGINS);
    expect([part(), medal()]).toEqual(["plays", TOP_FILM]);
    expect(words()).toBe("");
    await pass(MOMENTS.title * 1_000);
    expect(words()).toContain("You are a League Champion");
    expect(words()).toContain("Grand ChampionNew title");
    expect(words()).toContain("Domino LeagueNew table emblem");
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    expect(document.activeElement?.textContent).toBe("Equip");
    expect(part()).toBe("plays");
    await pass(2_400);
    expect([part(), medal()]).toEqual(["stands", medalOf(10)]);
    expect(motions.every(({ cancelled }) => cancelled)).toBe(true);
  });

  it("moves all of its parts by one clock, from the moment its sound begins", async () => {
    await look();
    await pass(BEGINS);
    expect(motions.map((motion) => motion.part).sort()).toEqual(["emblem", "medal", "shaken", "stand", "title", "title", "trophy"]);
    expect(new Set(motions.map(({ startTime }) => startTime)).size).toBe(1);
    expect(sounds.map(({ name }) => name)).toEqual(["leagueTop"]);
    await pass(5_100);
    expect(sounds[0]!.signal.aborted, "its last tone may ring on").toBe(false);
  });

  it("has its light behind and before the things until its end, and then only the one behind them, also in a window of another size", async () => {
    await look();
    await pass(BEGINS + 1_000);
    for (const canvas of [drawBehind, drawBefore]) {
      expect(drawn(canvas)[0]).toBe(0);
      expect(drawn(canvas).at(-1)).toBeGreaterThan(0.85);
    }
    expect(widths()).toEqual([1_366, 1_366]);
    await pass(4_500);
    expect(drawn(drawBehind).at(-1)).toBe(MOMENTS.end);
    expect(widths(), "what nobody sees needs no room").toEqual([1_366, 0]);
    const [behind, before] = [drawn(drawBehind).length, drawn(drawBefore).length];
    await pass(3_000);
    expect([drawn(drawBehind).length, drawn(drawBefore).length], "nothing is drawn while nothing moves").toEqual([behind, before]);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    await act(async () => void window.dispatchEvent(new Event("resize")));
    expect(widths()).toEqual([800, 0]);
  });

  it("has the still medal on the page before its film goes: one that comes only then is missing for a picture", async () => {
    await look();
    await pass(BEGINS + 1_000);
    const still = document.querySelector(`.ftMedal img[src="${medalOf(10)}"]`);
    expect(still).not.toBeNull();
    await pass(4_500);
    expect([part(), document.querySelector(".ftMedal img:last-child")]).toEqual(["stands", still]);
  });

  it("is not shaken where the player has switched that off", async () => {
    screenShake.set(false);
    await look();
    await pass(BEGINS);
    expect(motions.map((motion) => motion.part)).not.toContain("shaken");
  });

  it("opens the three gifts at its end, once, and after it comes what the week was, without another climb", async () => {
    await look();
    await pass(BEGINS + 4_500);
    expect(server.opened, "whoever closes the page now finds them in the lobby").toEqual([]);
    await pass(700);
    expect([...server.opened].sort()).toEqual([...THREE].sort());
    await press("Later");
    expect(server.opened).toHaveLength(3);
    expect(server.loadout).toEqual({});
    await pass(300);
    expect(scene()).toBeNull();
    expect(week()).toContain("You go up to level 10");
    expect(week()).toContain("1st of 23 with 1,203 points");
    expect(document.querySelector(".liveFilm")).toBeNull();
    expect(sounds.map(({ name }) => name)).toEqual(["leagueTop"]);
    await press("Continue");
    await pass(300);
    expect(screen.getByRole("dialog", { name: "Weekly League" })).toBeTruthy();
  });

  it("asks for each of them once, however slowly the server answers and whatever is pressed meanwhile", async () => {
    server.takes = 5_000;
    await look();
    await pass(BEGINS + 5_200);
    await press("Later");
    await pass(20_000);
    expect([...server.opened].sort()).toEqual([...THREE].sort());
  });

  it("opens none of them when the window is gone before the end, and is silent then", async () => {
    await look();
    await pass(BEGINS + 2_000);
    cleanup();
    await pass(10_000);
    expect(server.opened).toEqual([]);
    expect(sounds[0]!.signal.aborted).toBe(true);
  });

  it("is seen once in a life: not again there, and not on a second device", async () => {
    await look("phone");
    expect(scene()).not.toBeNull();
    cleanup();
    for (const device of ["phone", "computer"]) {
      await look(device);
      expect(scene(), device).toBeNull();
      cleanup();
    }
    expect(server.seen).toBe(1);
  });

  it("is shown also to who was away since, and has fallen again", async () => {
    server.closed = ended({}, { weeks: 3, from: 10, to: 8 });
    await look();
    expect(scene()).not.toBeNull();
    await press("Skip");
    await press("Later");
    await pass(300);
    expect(week()).toContain("You are now on level 8");
  });

  it("is the ordinary end of a week the second time, with the weeks at the top", async () => {
    server.closed = ended({ topWeeks: 2 });
    await look();
    await pass(BEGINS);
    expect(scene()).toBeNull();
    expect(document.querySelector(".weekEnd .liveFilm")?.getAttribute("src")).toBe(climbTo(10));
    await pass(3_000);
    expect(week()).toContain("2 weeks at the top");
    expect(server.opened).toEqual([]);
  });
});

describe("where it does not play", () => {
  const isWhole = (): void => {
    expect([part(), medal()]).toEqual(["stands", medalOf(10)]);
    expect(document.querySelectorAll(".ftStand, .ftTrophy")).toHaveLength(2);
    expect(words()).toMatch(/League Champion.*Grand Champion.*Domino League/u);
    expect(screen.getByRole("button", { name: "Equip" })).toBeTruthy();
  };

  it("has the same three things from the first moment on without motion, and they are opened", async () => {
    page.isStill = true;
    await look();
    isWhole();
    expect([motions.length, sounds.length]).toEqual([0, 0]);
    expect(server.opened).toHaveLength(3);
  });

  it("has them when its film does not come", async () => {
    page.missing = true;
    await look();
    await pass(BEGINS);
    isWhole();
    expect(sounds).toEqual([]);
  });

  it("has them when its pictures take too long", async () => {
    vi.mocked(URL.createObjectURL).mockClear();
    vi.stubGlobal("Image", class { src = ""; decode = (): Promise<void> => new Promise(() => undefined); });
    await look();
    await pass(7_000);
    expect(part()).toBe("comes");
    await pass(1_500);
    isWhole();
  });

  it.each([["the button", () => press("Skip")], ["Escape", async () => void fireEvent.keyDown(document.activeElement!, { key: "Escape" })]])("goes to its end at once by %s, and its sound with it", async (_, skip) => {
    await look();
    await pass(BEGINS + 1_000);
    await act(skip);
    await pass(50);
    isWhole();
    expect(sounds[0]!.signal.aborted).toBe(true);
    await pass(100);
    expect(server.opened).toHaveLength(3);
    await pass(6_000);
    expect(server.opened, "its end does not come a second time").toHaveLength(3);
  });

  it("stands as it ends after the page was hidden in the middle, and nothing is opened before somebody looks", async () => {
    await look();
    await pass(BEGINS + 1_000);
    await act(async () => hidePage(true));
    await pass(3_000);
    isWhole();
    expect(sounds[0]!.signal.aborted).toBe(true);
    expect(server.opened).toEqual([]);
    await act(async () => hidePage(false));
    await pass(100);
    expect(server.opened).toHaveLength(3);
    expect(sounds).toHaveLength(1);
  });
});

describe("the answer", () => {
  it("puts on the title and the emblem, tells the page of it, and goes on", async () => {
    page.isStill = true;
    await look();
    await press("Equip");
    await pass(300);
    expect(server.loadout).toEqual({ title: TOP_GIFTS.title.id, medallion: TOP_GIFTS.emblem.id });
    expect(storeAsked).toHaveBeenCalledTimes(1);
    expect(scene()).toBeNull();
    expect(week()).toContain("level 10");
  });

  it("can be given before the end, and the gifts are opened with it", async () => {
    await look();
    await pass(BEGINS + 3_100);
    await press("Equip");
    await pass(300);
    expect(server.opened).toHaveLength(3);
    expect(server.loadout.title).toBe(TOP_GIFTS.title.id);
    expect(scene()).toBeNull();
    expect(sounds[0]!.signal.aborted).toBe(true);
  });

  it("stays and says so when it was not saved, and can be given again", async () => {
    page.isStill = true;
    server.saves = false;
    await look();
    await press("Equip");
    expect(screen.getByRole("alert").textContent).toBe("That did not work. Try again.");
    server.saves = true;
    await press("Equip");
    await pass(300);
    expect(server.loadout.medallion).toBe(TOP_GIFTS.emblem.id);
    expect(scene()).toBeNull();
  });
});

it("is whole in every language", async () => {
  page.isStill = true;
  for (const { code } of locales) {
    server.closed = ended();
    await look(undefined, code);
    expect(words(), code).toMatch(/League Champion.*Grand Champion.*Domino League/u);
    expect(words(), code).not.toMatch(/[{}]|undefined/u);
    expect(document.querySelectorAll(".ftAnswers button"), code).toHaveLength(2);
    cleanup();
  }
});
