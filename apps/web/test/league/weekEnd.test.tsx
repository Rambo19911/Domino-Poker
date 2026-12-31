// @vitest-environment happy-dom
import type { Parcel } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeagueLayer } from "../../components/league/LeagueLayer";
import { soundEffects } from "../../lib/audio/soundEffects";
import { getAppStrings, locales } from "../../lib/i18n";
import { climbTo, medalOf } from "../../lib/league/leaguePictures";
import { leagueTexts } from "../../lib/league/texts";
import { myLeague as latest } from "../../lib/league/useLeague";
import { forgetClips } from "../../lib/live/clips";
import { drawShut } from "../../lib/parcels/draw";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { hidePage } from "../effects/flights";
import { stubPens } from "../teams/fakePen";
import { groupOf, myLeague, type Open } from "./answers";
import { SERVER_NOON } from "./leagueServer";

/** The first look at the league in a new week, with a server that remembers what was seen. */

vi.mock("../../lib/parcels/art", async (load) => ({ ...(await load<object>()), loadParcelArt: async () => ({}) }));
vi.mock("../../lib/parcels/draw", () => ({ drawShut: vi.fn() }));
vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

type Closed = NonNullable<Open["closed"]>;
type Result = NonNullable<Closed["result"]>;
const LAST_WEEK = "20261221";
const result = (more: Partial<Result> = {}): Result => ({
  week: LAST_WEEK, level: 7, newLevel: 8, outcome: "up", place: 3, people: 23, hasWon: false, points: 934, isBest: false,
  prize: { done: 4, days: 5, earned: 28_000, whole: 35_000 }, topWeeks: 0, rating: { now: 1_012, change: 12 }, ...more
});
const ended = (more: Partial<Result> = {}): Closed => ({ week: LAST_WEEK, result: result(more), away: null });
const PRIZE: Parcel = { ref: "p", kind: "club", coins: 28_000, item: null, why: { of: "leagueWeek", week: LAST_WEEK, level: 7, days: 4 } };

const server = { closed: null as Closed | null, level: 8, bestLevel: 8, parcels: [] as readonly Parcel[], seen: [] as string[], hears: true, answers: true };
const page = { isStill: false, missing: false };
let visits = 0;
const onClose = vi.fn();
/** Every sound of a scene, and whether it was cut off. */
const sounds: { readonly name: string; readonly signal: AbortSignal }[] = [];
const heard = (): (readonly [string, boolean])[] => sounds.map(({ name, signal }) => [name, signal.aborted]);

const pass = async (ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= 50) await act(async () => void (await vi.advanceTimersByTimeAsync(Math.min(50, left))));
};
/** The player opens the league: on another device each time, if none is named. */
async function look(device = `device ${(visits += 1)}`, locale: "en" | (typeof locales)[number]["code"] = "en"): Promise<void> {
  render(<LeagueLayer token={device} audio={{ play: vi.fn() } as unknown as AudioSettings} labels={getAppStrings(locale)} locale={locale} onPlay={undefined} onClose={onClose} />);
  await pass(100);
}
const scene = (): HTMLElement | null => document.querySelector(".weekEnd");
const film = (): string | null => document.querySelector(".weekEnd .liveFilm")?.getAttribute("src") ?? null;
const medal = (): string | null => document.querySelector('.weColumn[data-at="own"] img:not(.liveBefore, .liveFilm)')?.getAttribute("src") ?? null;
const title = (): string => document.querySelector("#week-end-title")!.textContent!;
/** Those that can be read: before the film is over they only keep their place. */
const words = (): string => document.querySelector('.weWords[aria-hidden="false"]')?.textContent ?? "";
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass(50);
};
/** Longer than the window takes to open and any film to play. */
const WHOLE = 3_500;

beforeEach(() => {
  vi.useFakeTimers({ now: SERVER_NOON });
  Object.assign(server, { closed: null, level: 8, bestLevel: 8, parcels: [], seen: [], hears: true, answers: true });
  Object.assign(page, { isStill: false, missing: false });
  stubPens();
  sounds.length = 0;
  vi.spyOn(soundEffects, "voice").mockImplementation((_pack, signal) => ({ load: async () => undefined, play: (name) => void sounds.push({ name, signal }) }));
  vi.mocked(drawShut).mockClear();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: page.isStill && query.includes("reduced-motion"), addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    if (address.startsWith("/assets/")) return { ok: !page.missing, blob: async () => Object.assign(new Blob(["film"]), { address }) };
    switch (new URL(address).pathname) {
      case "/league/me":
        return server.answers ? Response.json(myLeague({ level: server.level, bestLevel: server.bestLevel, closed: server.closed })) : Response.json({}, { status: 503 });
      case "/league/group":
        return Response.json(groupOf(23));
      case "/parcels":
        return Response.json({ parcels: server.parcels });
      case "/league/seen": {
        if (!server.hears) return Response.json({}, { status: 503 });
        const { week } = JSON.parse(String(init!.body)) as { readonly week: string };
        server.seen.push(week);
        if (server.closed?.week === week) server.closed = null;
        return Response.json({ read: true });
      }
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
  onClose.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("who goes up", () => {
  it("sees the medal of the old level become that of the new one, and then reads what the week was; then the league opens", async () => {
    server.closed = ended();
    server.parcels = [PRIZE];
    await look();
    expect(medal()).toBe(medalOf(7));
    expect(words()).toBe("");
    await pass(600);
    expect(film()).toBe(climbTo(8));
    expect(words(), "nothing is told ahead").toBe("");
    expect(title()).toBe("Weekly League");
    expect(drawShut).not.toHaveBeenCalled();
    await pass(WHOLE);
    expect(film()).toBeNull();
    expect(medal()).toBe(medalOf(8));
    expect(title()).toBe("You go up to level 8");
    expect(words()).toContain("3rd of 23 with 934 points");
    expect(words()).toContain("Rating 1,012 (+12)");
    expect(words()).toContain("4 of 5 days: 28,000");
    expect([...document.querySelectorAll(".weFacts li")].slice(1).map((fact) => fact.textContent), "and nothing that is not so").toEqual(["Rating 1,012 (+12)"]);
    expect(screen.queryByRole("dialog", { name: "Weekly League" })).toBeNull();
    await press("Continue");
    await pass(300);
    expect(scene()).toBeNull();
    expect(screen.getByRole("dialog", { name: "Weekly League" })).toBeTruthy();
  });

  it("sees it once: not again there, and not on a second device", async () => {
    server.closed = ended();
    await look("phone");
    expect(scene()).not.toBeNull();
    expect(server.seen).toEqual([LAST_WEEK]);
    cleanup();
    for (const device of ["phone", "computer"]) {
      await look(device);
      expect(scene(), device).toBeNull();
      expect(screen.getByText("Level 8"), device).toBeTruthy();
      cleanup();
    }
    expect(server.seen).toEqual([LAST_WEEK]);
  });

  it("does not see it on a page that knew of it, once another device has shown it", async () => {
    server.closed = ended();
    server.hears = false;
    await look("tab");
    cleanup();
    expect(latest.known("tab")).toMatchObject({ closed: { week: LAST_WEEK } });
    server.closed = null;
    const opened = look("tab");
    expect(scene(), "it asks first").toBeNull();
    expect(screen.queryByText("Level 8"), "and does not open the league before it knows").toBeNull();
    await opened;
    expect(scene()).toBeNull();
    expect(screen.getByText("Level 8")).toBeTruthy();
  });

  it("can skip it, by the button and by Escape, and the words are not skipped with it", async () => {
    for (const skip of [() => press("Skip"), async () => void fireEvent.keyDown(document.activeElement!, { key: "Escape" })]) {
      server.closed = ended();
      await look();
      await pass(600);
      expect(film()).not.toBeNull();
      await act(skip);
      await pass(50);
      expect(film()).toBeNull();
      expect(medal()).toBe(medalOf(8));
      expect(title()).toBe("You go up to level 8");
      expect(document.activeElement?.textContent).toBe("Continue");
      expect(onClose).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("has all of it at once where nothing may move, or when the film does not come", async () => {
    page.isStill = true;
    server.closed = ended();
    await look();
    expect([medal(), title(), film()]).toEqual([medalOf(8), "You go up to level 8", null]);
    cleanup();
    page.isStill = false;
    page.missing = true;
    server.closed = ended();
    await look();
    await pass(WHOLE);
    expect([medal(), title(), film()]).toEqual([medalOf(8), "You go up to level 8", null]);
  });

  it("is told of the highest level how many weeks they have ended on it", async () => {
    Object.assign(server, { level: 10, bestLevel: 10, closed: ended({ level: 9, newLevel: 10, topWeeks: 3 }) });
    await look();
    await pass(600);
    expect(film()).toBe(climbTo(10));
    expect(document.querySelectorAll(".weColumn")).toHaveLength(2);
    await pass(1_700);
    expect(film(), "the metal changes: that takes longer").not.toBeNull();
    await pass(WHOLE);
    expect(words()).toContain("3 weeks at the top");
  });
});

describe("the sound of a rise", () => {
  const climb = async (level: number): Promise<void> => {
    Object.assign(server, { level, bestLevel: level, closed: ended({ level: level - 1, newLevel: level, topWeeks: level === 10 ? 2 : 0 }) });
    await look();
  };

  it.each([[2, "leagueUp"], [4, "leagueMetal"], [8, "leagueUp"], [10, "leagueMetal"]])("to level %i is %s, and begins with the film", async (level, sound) => {
    await climb(level);
    expect(heard()).toEqual([]);
    await pass(600);
    expect(film()).toBe(climbTo(level));
    expect(heard()).toEqual([[sound, false]]);
    await pass(WHOLE);
    expect(heard(), "once, and to its end").toEqual([[sound, false]]);
  });

  it("goes out with a film that is skipped, or left in the middle", async () => {
    await climb(8);
    await pass(600);
    await press("Skip");
    expect(heard()).toEqual([["leagueUp", true]]);
    cleanup();
    await climb(8);
    await pass(600);
    await act(async () => hidePage(true));
    expect(heard().at(-1)).toEqual(["leagueUp", true]);
    hidePage(false);
    cleanup();
    await climb(8);
    await pass(600);
    cleanup();
    expect(heard().at(-1), "the window is gone").toEqual(["leagueUp", true]);
  });

  it("is not there without the film", async () => {
    page.isStill = true;
    await climb(8);
    cleanup();
    Object.assign(page, { isStill: false, missing: true });
    await climb(8);
    await pass(WHOLE);
    expect(heard()).toEqual([]);
  });
});

describe("a week without a rise", () => {
  const read = async (closed: Closed): Promise<void> => {
    server.closed = closed;
    await look();
    expect(film()).toBeNull();
    expect(document.querySelector(".weRays, .weScene i"), "no scene").toBeNull();
  };

  it("a fall is told at once, with the new medal and what stays", async () => {
    server.level = 6;
    await read(ended({ newLevel: 6, outcome: "down", points: 512, rating: { now: 988, change: -12 } }));
    expect([medal(), title()]).toEqual([medalOf(6), "You are now on level 6"]);
    expect(words()).toContain("Your best level: 8");
    expect(words()).toContain("Rating 988 (−12)");
    await pass(1_000);
    expect(film()).toBeNull();
  });

  it("a sixth place with enough points reads why it stays", async () => {
    server.level = 7;
    await read(ended({ newLevel: 7, outcome: "heldBack", place: 6 }));
    expect(title()).toBe("You stay on level 7");
    expect(words()).toContain("Enough points, but only the best 5 go up");
  });

  it("the winner of the group has the laurel round the place, and everybody else has not", async () => {
    server.level = 7;
    await read(ended({ newLevel: 7, outcome: "stayed", place: 1, hasWon: true, isBest: true, rating: null }));
    expect(document.querySelector(".weWon > span")!.textContent).toBe("1st");
    expect(words()).toContain("You won your group");
    expect(words()).toContain("Your best week so far");
    expect(words()).not.toContain("Rating");
    cleanup();
    await read(ended({ newLevel: 7, outcome: "stayed", place: 1 }));
    expect(document.querySelector(".weWon")).toBeNull();
    expect(words()).not.toContain("won");
  });

  it("four weeks away are one sentence, with what stays, and no scene for the week before them", async () => {
    server.level = 6;
    await read({ week: "20270118", result: null, away: { weeks: 4, from: 8, to: 6 } });
    expect([medal(), title()]).toEqual([medalOf(6), "You are now on level 6"]);
    expect(words().match(/away/giu)).toHaveLength(1);
    expect(words()).toContain("Away for 4 weeks: from level 8 to 6. Your best: 8.");
    expect(words()).not.toMatch(/points|Prize|days/u);
    expect(server.seen).toEqual(["20270118"]);
    cleanup();
    await read({ week: "20270118", result: result({ level: 9, outcome: "down" }), away: { weeks: 4, from: 8, to: 6 } });
    expect(medal()).toBe(medalOf(6));
    expect(words()).toContain("3rd of 23 with 934 points");
    expect(words()).not.toContain("best level");
  });
});

describe("the prize", () => {
  it("is said with its days, and is a gift that waits only while it does", async () => {
    server.closed = ended({ newLevel: 7, outcome: "stayed" });
    server.parcels = [{ ...PRIZE, ref: "other", kind: "small", why: { ...PRIZE.why, week: "20261214" } as Parcel["why"] }, PRIZE];
    await look();
    expect(words()).toContain("4 of 5 days: 28,000");
    expect(words()).toContain("The prize is in the lobby as a gift.");
    await pass(100);
    expect(vi.mocked(drawShut).mock.calls.at(-1)![1]).toMatchObject({ kind: "club" });
    cleanup();
    vi.mocked(drawShut).mockClear();
    server.closed = ended({ newLevel: 7, outcome: "stayed" });
    server.parcels = [server.parcels[0]!];
    await look();
    await pass(100);
    expect(words()).toContain("4 of 5 days: 28,000");
    expect(words(), "it was opened already").not.toContain("lobby");
    expect(drawShut).not.toHaveBeenCalled();
  });

  it("is none when no game was finished", async () => {
    server.closed = ended({ newLevel: 7, outcome: "stayed", points: 0, prize: { done: 0, days: 5, earned: 0, whole: 35_000 } });
    await look();
    expect(words()).toContain("No prize: no game finished");
    expect(words()).not.toContain("of 5 days");
  });
});

describe("when it is shown", () => {
  it("waits until somebody looks at the page, and only then is it seen", async () => {
    hidePage(true);
    server.closed = ended();
    await look();
    expect(scene()).toBeNull();
    expect(server.seen).toEqual([]);
    hidePage(false);
    await pass(50);
    expect(scene()).not.toBeNull();
    expect(server.seen).toEqual([LAST_WEEK]);
  });

  it("comes again the next time when the server has not heard of it, and not a second time in the same window", async () => {
    server.hears = false;
    page.isStill = true;
    server.closed = ended();
    await look("deaf");
    await press("Continue");
    await pass(30_000);
    expect(scene()).toBeNull();
    cleanup();
    await look("deaf");
    expect(scene()).not.toBeNull();
  });

  it("does not hold the league back from who has seen it on a server that does not answer now", async () => {
    server.hears = false;
    server.closed = ended();
    await look("cut off");
    cleanup();
    server.answers = false;
    await look("cut off");
    expect(scene()).toBeNull();
    expect(screen.getByText("Level 8")).toBeTruthy();
  });

  it("is whole in every language", async () => {
    page.isStill = true;
    for (const { code } of locales) {
      server.level = 6;
      server.closed = { week: "20270118", result: result({ outcome: "heldBack", hasWon: true, place: 1, topWeeks: 2, isBest: true }), away: { weeks: 4, from: 8, to: 6 } };
      server.parcels = [PRIZE];
      await look(undefined, code);
      expect(words(), code).not.toMatch(/[{}]|undefined/u);
      expect(title(), code).toBe(leagueTexts(code)("wentDown", { level: 6 }));
      cleanup();
    }
  });
});
