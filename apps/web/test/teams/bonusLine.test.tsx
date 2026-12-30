// @vitest-environment happy-dom
import { CRYSTAL_BONUSES, type LoadoutChoice, type social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shopTexts } from "../../lib/store/texts";
import { bonusAt } from "../../lib/teams/bonuses";
import { levelWords } from "../../lib/teams/newLevel";
import { teamTexts } from "../../lib/teams/texts";
import type { Wardrobe } from "../../lib/teams/wardrobe";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { layOut } from "../social/fakeLayout";
import { NOW, person } from "./answers";
import { grown, type Grown } from "./crystals";
import { after, endWorld, later, missing, picturesCome, startWorld, world } from "./filmKit";
import { openLayer, play, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** What the crystal has opened, as the team's chat tells of it: with the film's picture, which plays there when it is pressed. */

const t = teamTexts("en");
const shop = shopTexts("en");
type Line = social.TeamLine;

const wear = vi.fn<Wardrobe["wear"]>();
const load = vi.fn<Wardrobe["load"]>();
const storeAt = (level: number, loadout: LoadoutChoice = {}): Partial<Wardrobe> => ({
  owned: CRYSTAL_BONUSES.filter((bonus) => bonus.level <= level).map(({ id }) => id),
  worn: { loadout, public: {}, saved: true },
  wear,
  load
});

const reached = (level: number, seq = level): Line => ({ seq, at: NOW, kind: "level", level });
const says = (seq: number): Line => ({ seq, at: NOW, kind: "text", author: person("Ann"), text: `words ${seq}` });
/** Every test has a team of its own: this tab remembers which level it has shown of one. */
let teams = 0;
const team = (level: number, more: Grown = {}) => grown(level, 0, { teamId: `team-${teams}`, knownLevel: level, ...more });
/** Ben's team has reached this level, and its chat has these lines. */
const openAt = async (level: number, lines: readonly Line[], setup: Partial<Setup> = {}) => {
  server.mine = team(level);
  server.chat = { lines: [...lines], requests: [], readSeq: lines.at(-1)!.seq };
  const page = await openLayer({ who: "Ben", isOnLine: true, store: storeAt(level), ...setup });
  act(() => void StubSocket.last.up());
  await later();
  return page;
};
const tell = (message: object): void => act(() => StubSocket.last.emit(message));

const row = (seq: number): HTMLElement => document.querySelector<HTMLElement>(`.tmChat [data-seq="${seq}"]`)!;
const drawn = (): readonly number[] => [...document.querySelectorAll<HTMLElement>(".tmChat [data-seq]")].map(({ dataset }) => Number(dataset.seq));
const words = (seq: number): readonly string[] => [...row(seq).querySelectorAll("b, p")].map(({ textContent }) => textContent!);
const buttons = (seq: number): readonly string[] => [...row(seq).querySelectorAll("button")].map((button) => button.getAttribute("aria-label") ?? button.textContent!);
const button = (seq: number, name: string): HTMLElement => within(row(seq)).getByRole("button", { name });
/** The pictures of a line, from the lowest up: the poster, and over it the film until it has gone. */
const films = (seq: number): readonly string[] => [...row(seq).querySelectorAll("img")].map((picture) => picture.getAttribute("src")!);
/** A film is seen, and its poster is not. */
const isSeenIn = (part: Element | null): boolean => part!.querySelector("img[data-under] + img")?.getAttribute("src")!.startsWith("blob:") === true;
const plays = (seq: number): boolean => isSeenIn(row(seq));
const playsInRing = (): boolean => isSeenIn(document.querySelector(".tmBonus"));
/** One picture goes over into the other. */
const fade = (): Promise<void> => later(250);
const icon = (level: number): HTMLElement => document.querySelectorAll<HTMLElement>(".tmRing button")[level - 21]!;
const press = async (one: HTMLElement): Promise<void> => {
  act(() => void fireEvent.click(one, { detail: 1 }));
  await picturesCome();
};
/** The picture of a line is pressed. */
const pressFilm = (seq: number): Promise<void> => press(button(seq, bonusAt(seq)!.bonus.name));

beforeEach(() => {
  teams += 1;
  startWorld();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  startServer();
  const toServer = fetch;
  vi.stubGlobal("fetch", (address: string, init?: RequestInit) => (address.startsWith("/assets/") ? (world.asked.push(address), (world.answers.get(address) ?? (async () => ({ ok: true, blob: async () => new Blob([address]) })))()) : toServer(address, init)));
  vi.stubGlobal("Image", class { onload: (() => void) | null = null; src = ""; decode = async (): Promise<void> => undefined; });
  stubSockets();
  layOut();
  for (const one of [play, wear, load]) one.mockReset();
  wear.mockResolvedValue(true);
  load.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  endWorld();
  sessionStorage.clear();
});

describe("the line of a level", () => {
  it("shows from level 21 on what it has opened: its picture, its name, and that of the team", async () => {
    await openAt(30, CRYSTAL_BONUSES.map(({ level }) => reached(level)));
    for (const { level, name } of CRYSTAL_BONUSES) {
      expect(words(level)).toEqual([`Level ${level} reached!`, `All of you now have ${name}.`, "Congratulations, Owls!"]);
      expect(films(level)).toEqual([bonusAt(level)!.film.poster]);
      expect(row(level).textContent).toMatch(/15:00$/u);
    }
    expect(world.asked.filter((path) => path.includes("/films/")), "no film before it is wanted").toEqual([]);
  });

  it("is words alone before that", async () => {
    await openAt(24, [reached(8), reached(20)]);
    expect([row(8).textContent, row(20).textContent, films(20).length]).toEqual([`${levelWords(t, 8)}15:00`, `${levelWords(t, 20)}15:00`, 0]);
  });

  it("stays whatever is said after it: 200 later lines, and those that come while one looks", async () => {
    const later200 = Array.from({ length: 200 }, (_, nth) => says(301 + nth));
    await openAt(24, [reached(24, 7), ...later200]);
    for (const { seq } of later200) tell({ type: "SOCIAL_TEAM_LINE", line: says(seq + 200), notice: false });
    expect([drawn().length, drawn()[0], words(7)[0], films(7)]).toEqual([401, 7, "Level 24 reached!", [bonusAt(24)!.film.poster]]);
    // The page asks again: the server has let go of all but the last ones, and of what stays for good.
    server.chat = { ...server.chat!, lines: [reached(24, 7), ...later200.map(({ seq }) => says(seq + 200))] };
    tell({ type: "SOCIAL_STATE", now: 1, online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
    await later();
    expect([drawn().length, drawn()[0], words(7)[0]]).toEqual([201, 7, "Level 24 reached!"]);
  });
});

describe("its film", () => {
  it("is asked for when it is pressed, plays over its picture once, and then that stands there again", async () => {
    const { film, poster } = bonusAt(24)!.film;
    world.answers.set(film, after(4_000));
    await openAt(24, [reached(24)]);
    await pressFilm(24);
    expect(play).toHaveBeenCalledWith("uiClick");
    expect([films(24), world.asked.filter((path) => path.includes("/films/"))]).toEqual([[poster], [film]]);
    expect(button(24, "Crest Hologram").getAttribute("aria-pressed")).toBe("true");
    await later(4_100);
    await picturesCome();
    expect([plays(24), films(24)[0]]).toEqual([true, poster]);
    await later(5_800);
    expect(plays(24)).toBe(true);
    await later(200);
    expect([plays(24), button(24, "Crest Hologram").getAttribute("aria-pressed")]).toEqual([false, "false"]);
    await fade();
    expect([films(24), world.held.size]).toEqual([[poster], 0]);
    await later(20_000);
    expect(films(24)).toEqual([poster]);
  });

  it("shows by a sign on its picture that it can be played, until it is", async () => {
    await openAt(24, [reached(24)]);
    const signs = (): number => button(24, "Crest Hologram").querySelectorAll("svg").length;
    expect(signs()).toBe(1);
    await pressFilm(24);
    expect(signs()).toBe(0);
    await later(6_200);
    expect(signs()).toBe(1);
  });

  it("ends with a second press, and begins anew with a third", async () => {
    await openAt(24, [reached(24)]);
    await pressFilm(24);
    const [, first] = films(24);
    await pressFilm(24);
    expect(plays(24)).toBe(false);
    // Also at once, while the one before is still going.
    await pressFilm(24);
    const [, second] = films(24);
    expect([plays(24), second === first, [...world.held]]).toEqual([true, false, [second]]);
    await pressFilm(24);
    await fade();
    await pressFilm(24);
    expect([plays(24), films(24)[1] === second]).toEqual([true, false]);
  });

  it("gives way to that of another line: one plays at a time", async () => {
    await openAt(24, [reached(23), reached(24)]);
    await pressFilm(23);
    await pressFilm(24);
    expect([plays(23), plays(24)]).toEqual([false, true]);
    await fade();
    expect(world.held.size).toBe(1);
    await pressFilm(23);
    expect([plays(23), plays(24)]).toEqual([true, false]);
  });

  it("lets go of its button when it does not come, and is asked for again by the next press", async () => {
    world.answers.set(bonusAt(24)!.film.film, missing);
    await openAt(24, [reached(24)]);
    await pressFilm(24);
    expect([films(24).length, button(24, "Crest Hologram").getAttribute("aria-pressed")]).toEqual([1, "false"]);
    world.answers.delete(bonusAt(24)!.film.film);
    await pressFilm(24);
    expect(plays(24)).toBe(true);
  });

  it("is over when a window lies on it, and does not come back by itself", async () => {
    await openAt(24, [reached(24)], { balance: 50_000_000 });
    await pressFilm(24);
    await press(screen.getByRole("button", { name: t("deposit") }));
    await later(50);
    expect(plays(24)).toBe(false);
    act(() => void fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    await later(1_000);
    await picturesCome();
    expect([screen.queryByRole("dialog"), films(24).length]).toEqual([null, 1]);
  });

  it.each([
    ["for who wants less motion", () => void (world.lessMotion = true)],
    ["on a phone", () => void (world.isPhone = true)]
  ])("does not play %s: there its picture is no button", async (_where, given) => {
    given();
    await openAt(24, [reached(24)]);
    expect([films(24), buttons(24), row(24).querySelectorAll(".talkOpened svg").length]).toEqual([[bonusAt(24)!.film.poster], [shop("equip")], 0]);
  });
});

describe("beside the crystal", () => {
  const isAtRest = (): boolean => document.querySelector(".tmCrystal")!.hasAttribute("data-rests");
  const ringIsCalm = (): boolean => document.querySelector(".tmRing")!.hasAttribute("data-calm");

  it("moves alone: the crystal rests, and the ring round it", async () => {
    await openAt(24, [reached(24)]);
    expect([isAtRest(), ringIsCalm()]).toEqual([false, false]);
    await pressFilm(24);
    expect([isAtRest(), ringIsCalm()]).toEqual([true, true]);
    await later(6_200);
    expect([isAtRest(), ringIsCalm()]).toEqual([false, false]);
  });

  it("stops the film in the crystal's place, which goes on when it is over", async () => {
    await openAt(24, [reached(24)]);
    await press(icon(22));
    expect(playsInRing()).toBe(true);
    await pressFilm(24);
    expect([plays(24), playsInRing()]).toEqual([true, false]);
    await fade();
    expect(world.held.size).toBe(1);
    await later(6_000);
    await picturesCome();
    expect([plays(24), playsInRing()]).toEqual([false, true]);
  });

  it("gives way when something of the ring is pressed", async () => {
    await openAt(24, [reached(24)]);
    await pressFilm(24);
    await press(icon(22));
    expect([plays(24), playsInRing()]).toEqual([false, true]);
    await fade();
    expect(world.held.size).toBe(1);
  });

  it("gives way when the crystal grows, and waits until that has been seen", async () => {
    await openAt(23, [reached(23)]);
    await pressFilm(23);
    server.mine = team(24, { knownLevel: 23 });
    tell({ type: "SOCIAL_TEAM_CHANGED", what: "crystal", applicant: null });
    await vi.waitFor(async () => {
      await later(50);
      expect(document.querySelector(".tmCrystal img.liveFilm")).not.toBeNull();
    });
    await fade();
    expect(films(23)).toHaveLength(1);
    await pressFilm(23);
    await later(100);
    expect(films(23)).toHaveLength(1);
  });
});

describe("what it has opened", () => {
  it("is put on from there, and the line says so then", async () => {
    const page = await openAt(24, [reached(23)]);
    expect(buttons(23)).toEqual(["Living Frame", shop("equip")]);
    await press(button(23, shop("equip")));
    expect([wear.mock.calls, play.mock.calls.length]).toEqual([[["frame", "reward.frame.living"]], 1]);
    await page.become({ store: storeAt(24, { frame: "reward.frame.living" }) });
    expect(buttons(23)).toEqual(["Living Frame", shop("equipped")]);
    expect(button(23, shop("equipped"))).toHaveProperty("disabled", true);
  });

  it("leaves the keyboard among the lines when its button goes", async () => {
    const page = await openAt(24, [reached(23)]);
    button(23, shop("equip")).focus();
    await page.become({ store: storeAt(24, { frame: "reward.frame.living" }) });
    expect(document.activeElement).toBe(screen.getByRole("log"));
  });

  it("says when it was not saved", async () => {
    await openAt(24, [reached(23), reached(24)]);
    wear.mockResolvedValueOnce(false);
    await press(button(23, shop("equip")));
    expect([within(row(23)).getByRole("alert").textContent, within(row(24)).queryByRole("alert")]).toEqual([shop("saveFailed"), null]);
    await press(button(23, shop("equip")));
    expect(within(row(23)).queryByRole("alert")).toBeNull();
  });

  it("has no way to be worn where it is no look, nor while the store does not know that it is open; that is asked", async () => {
    const page = await openAt(30, [reached(24), reached(30)], { store: storeAt(23) });
    expect([buttons(24), buttons(30)]).toEqual([["Crest Hologram"], ["Crystal Eye"]]);
    expect(load).toHaveBeenCalled();
    // The one that will come has its place already.
    expect([24, 30].map((seq) => row(seq).querySelectorAll(".talkOpenedDeed").length)).toEqual([1, 0]);
    await page.become({ store: storeAt(30) });
    expect([buttons(24), buttons(30)]).toEqual([["Crest Hologram", shop("equip")], ["Crystal Eye"]]);
  });
});
