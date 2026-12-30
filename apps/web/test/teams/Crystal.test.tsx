// @vitest-environment happy-dom
import { CRYSTAL_LEVELS, CRYSTAL_PRICE, type MyTeam, type SwitchKey } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { loadClip } from "../../lib/live/clips";
import { crystalGrowth, crystalPictures } from "../../lib/teams/crystalPictures";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { asLeader, asMember, inDays, NOW, person } from "./answers";
import { costOf, grown, matesOf } from "./crystals";
import { askPurse, everyPartIsOn, openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** The team's crystal in the middle of the hall, on a phone behind a tab of its own, and the window in which a member puts coins into it. */

const t = teamTexts("en");
const labels = getAppStrings("en");
let isPhone = false;
let isStill = true;
/** What the page has asked for by itself, to move it. */
let loaded: string[] = [];

const openAs = (mine: MyTeam, setup: Partial<Setup> = {}) => {
  server.mine = mine;
  return open({ who: mine.role === "leader" ? "Ann" : "Ben", balance: 23_640_000, ...setup });
};
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const crystal = (level: number): HTMLElement => screen.getByRole("region", { name: `Level ${level}` });
/** The lines on the front of the pedestal, in the order they are read in. */
const lines = (level: number): readonly string[] => [...crystal(level).querySelectorAll("h3, p, button")].map(({ textContent }) => textContent!);
const bar = (inside: HTMLElement) => {
  const found = within(inside).getByRole("progressbar");
  return [found.getAttribute("aria-valuenow"), found.getAttribute("aria-valuemax"), found.getAttribute("aria-label")];
};
/** What stands on the marble, without the ring round it: the pictures of the crystal, or the crest. */
const pictures = (): readonly (string | null)[] => [...document.querySelectorAll(".tmArt > img, .tmArt > :not(.tmRing) img")].map((picture) => picture.getAttribute("src"));
const lamps = (): readonly string[] => [...document.querySelectorAll(".tmLamps > li")].map((lamp) => `${lamp.textContent!}${lamp.querySelector("[data-lit]") === null ? "" : " *"}`);
const invest = (): HTMLElement | null => screen.queryByRole("button", { name: t("invest") });
const window_ = (): HTMLElement => screen.getByRole("dialog", { name: t("investTitle") });
const button = (name: string): HTMLElement => within(window_()).getByRole("button", { name });
const field = (): HTMLInputElement => within(window_()).getByRole("textbox", { name: t("amount") });
const type = (value: string): void => act(() => void fireEvent.change(field(), { target: { value } }));
const said = (): string | null => within(window_()).queryByRole("alert")?.textContent ?? null;

beforeEach(() => {
  startServer();
  stubSockets();
  [isPhone, isStill, loaded] = [false, true, []];
  play.mockReset();
  askPurse.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") ? isStill : query === "(max-width: 820px)" && isPhone, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      set src(address: string) {
        loaded.push(address);
        setTimeout(() => this.onload?.(), 0);
      }
      decode = async (): Promise<void> => undefined;
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("the crystal in the hall", () => {
  it.each([["a member", grown(7, 6_200_000)], ["the leader", asLeader({ level: 7, crystal: grown(7, 6_200_000).crystal })]])("shows %s its level, how far it is to the next, and what that pays", async (_who, mine) => {
    await openAs(mine);
    expect(lines(7)).toEqual(["Level 7", "6.2M of 15M to level 8", "Level 8 pays the bank up to 220,000 a day", "Invest", "0 of 3 played today"]);
    expect(bar(crystal(7))).toEqual(["6200000", "15000000", "6,200,000 of 15,000,000 to level 8"]);
    expect(pictures()).toEqual([crystalPictures(7).still]);
  });

  it("without a level is the first shard on its pedestal, and tells of the days the team has gathered", async () => {
    await openAs(grown(0, 0, { playedDays: 34 }));
    expect(lines(0)).toEqual(["Level 0", "0 of 1M to level 1", "Days with a game: 34 of 90", "Invest", "0 of 3 played today"]);
    expect(pictures()).toEqual(["/assets/teams/crystal/K000-level-0.avif"]);
  });

  it("tells how many days are missing before the coins suffice, and also when only the days are missing", async () => {
    await openAs(grown(7, 6_200_000, { playedDays: 46 }));
    expect(lines(7).slice(1, 3)).toEqual(["6.2M of 15M to level 8", "Days with a game: 46 of 60"]);
    cleanup();
    await openAs(grown(7, 21_500_000, { playedDays: 46 }));
    expect(lines(7).slice(1, 4)).toEqual(["Already in for the next levels: 21.5M", "14 more days with a game", "Invest"]);
    expect(bar(crystal(7))).toEqual(["15000000", "15000000", "Already in for the next levels: 21,500,000"]);
    expect(crystal(7).querySelector<HTMLElement>(".tmBar > i")!.style.transform, "full, and not beyond its end").toBe("scaleX(1)");
  });

  it("promises nothing from the level on after which the bank gets no more, and at the highest asks for nothing", async () => {
    await openAs(grown(20, 12_000_000));
    expect(lines(20)).toEqual(["Level 20", "12M of 40M to level 21", "Invest", "0 of 3 played today"]);
    cleanup();
    await openAs(grown(CRYSTAL_LEVELS.length, 0, { isOpen: false }));
    expect(lines(30)).toEqual(["Level 30", "Highest level", "0 of 3 played today"]);
    expect(within(crystal(30)).queryByRole("progressbar")).toBeNull();
  });

  it("takes no more once it has the coins for all its levels, also while its last ones wait for days", async () => {
    await openAs(grown(9, CRYSTAL_PRICE - costOf(9), { playedDays: 80, isOpen: false }));
    expect(lines(9)).toEqual(["Level 9", "Already in for the next levels: 928M", "10 more days with a game", t("refusedFinished"), "0 of 3 played today"]);
  });

  it("has a lamp for each member, lit when they have played today, and says what the day brings", async () => {
    const [ann, ben, ...others] = matesOf(10, 8);
    await openAs(grown(7, 0, { members: [ann!, { ...ben!, playedToday: false }, ...others] }));
    expect(lamps()).toHaveLength(10);
    expect(lamps().map((lamp) => lamp.endsWith(" *"))).toEqual([true, true, true, true, true, true, true, false, false, false]);
    expect(lamps()).toContain("Mate 0 played today *");
    expect(lamps()).toContain("Ben has not played today");
    expect(lines(7).at(-1)).toBe("7 of 10 played today: 143,500 for the bank");
  });

  it("is loaded alone: its own still and its own loop, and no large crest", async () => {
    isStill = false;
    await openAs(grown(7), { isOnLine: true });
    await settle(20);
    expect(pictures()).toEqual([crystalPictures(7).loop]);
    server.mine = { ...grown(7), crest: "3-7-12-4-11-3-v1" };
    act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "crest", applicant: null }));
    await settle(200);
    // Another crest of the team is seen in the head, and nowhere else.
    expect(loaded).toEqual([crystalPictures(7).loop, expect.stringMatching(/3-7-12-4-11-3-v1\?s=256$/u)]);
    expect(document.querySelector(".tmHeadCrest img")!.getAttribute("src")).toMatch(/3-7-12-4-11-3-v1/u);
  });

  it("lets go of the films that were held ready for it when it is left", async () => {
    await openAs(grown(7));
    const film = loadClip(crystalGrowth(8));
    expect(loadClip(crystalGrowth(8)), "held while it is here").toBe(film);
    cleanup();
    expect(loadClip(crystalGrowth(8))).not.toBe(film);
  });

  it("is not there while the server knows of none: the crest and the name stand on the marble", async () => {
    await openAs(asMember());
    expect(pictures()).toEqual([expect.stringMatching(/\/teams\/crest\/.*\?s=1024$/u)]);
    expect(document.querySelector(".tmStage .tmNewName")!.textContent).toBe("Owls [OWL]");
    expect([invest(), document.querySelector(".tmFoot"), document.querySelector(".tmLamps")]).toEqual([null, null, null]);
  });
});

describe("on a phone the crystal", () => {
  beforeEach(() => void (isPhone = true));
  const tabs = (): readonly HTMLElement[] => screen.getAllByRole("tab");

  it("has a tab between the bank and the members", async () => {
    await openAs(grown(7, 6_200_000));
    expect(tabs().map(({ textContent }) => textContent)).toEqual(["Chat", "Bank", "Crystal", "Members"]);
    expect(pictures(), "nothing of it is asked for before it is looked at").toEqual([]);
    press(tabs()[2]!);
    expect(lines(7)[0]).toBe("Level 7");
    expect(pictures()).toEqual([crystalPictures(7).still]);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(tabs()[2]!.id);
    press(invest()!);
    expect(window_()).toBeTruthy();
  });

  it("has none while the server knows of no crystal", async () => {
    await openAs(asMember());
    expect(tabs().map(({ textContent }) => textContent)).toEqual(["Chat", "Bank", "Members"]);
  });
});

describe("what others do", () => {
  const line = (kind: string, more: object) => ({ type: "SOCIAL_TEAM_LINE", notice: false, line: { seq: 1, at: NOW, kind, ...more } });

  it("is seen without loading the page again: another sum, and another level with its picture", async () => {
    await openAs(grown(7, 6_200_000), { isOnLine: true });
    server.mine = grown(7, 9_100_000);
    act(() => StubSocket.last.emit(line("invested", { player: person("Cid"), amount: 2_900_000 })));
    await settle(200);
    expect(lines(7)[1]).toBe("9.1M of 15M to level 8");
    server.mine = grown(8, 100_000);
    act(() => StubSocket.last.emit(line("level", { level: 8 })));
    await settle(200);
    expect(lines(8).slice(0, 2)).toEqual(["Level 8", "100K of 19M to level 9"]);
    expect(pictures()).toEqual([crystalPictures(8).still]);
  });

  it("follows the switch of the crystal while the page is open", async () => {
    let off: readonly SwitchKey[] = [];
    const switches = everyPartIsOn();
    await openAs(grown(7), { switches });
    expect(invest()).not.toBeNull();
    server.mine = grown(7, 0, { isOpen: false });
    act(() => switches.told((off = ["crystal"])));
    await settle();
    expect([off, invest(), lines(7).includes(t("investPaused"))]).toEqual([["crystal"], null, true]);
    server.mine = grown(7);
    act(() => switches.told([]));
    await settle();
    expect([invest() === null, lines(7).includes(t("investPaused"))]).toEqual([false, false]);
  });
});

describe("the window to invest", () => {
  const openInvest = (): void => press(invest()!);
  const told = (): string => button("Invest 5,000,000").getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent).join(" ");

  it("says what the next level costs and pays, what is given, what stays, and that it is for good", async () => {
    server.purse = 23_640_000;
    await openAs(grown(7, 6_200_000, { playedDays: 46 }));
    openInvest();
    const about = window_().querySelector<HTMLElement>(".tmAmountPicture")!;
    expect([...about.querySelectorAll("strong, p")].map(({ textContent }) => textContent)).toEqual(["Level 7", "6.2M of 15M to level 8", "Days with a game: 46 of 60", "Level 8 pays the bank up to 220,000 a day"]);
    expect(about.querySelector("img")!.getAttribute("src"), "it does not move there").toBe(crystalPictures(7).still);
    expect(field().value).toBe("");
    press(button("5,000,000"));
    expect(told()).toBe(`You have23,640,000Left after18,640,000 ${t("staysForGood")}`);

    server.mine = grown(7, 11_200_000, { playedDays: 46 });
    press(button("Invest 5,000,000"));
    await settle();
    expect(server.came.map(({ path, body }) => [path, body])).toEqual([["invest", { teamId: grown(7).teamId, amount: 5_000_000, pressId: expect.any(String) }]]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lines(7)[1]).toBe("11.2M of 15M to level 8");
    expect(server.purse).toBe(18_640_000);
  });

  it("warns whoever would invest in a team that is closing", async () => {
    await openAs(grown(7, 0, { closes: { at: inDays(6), by: person("Ann") } }));
    openInvest();
    press(button("5,000,000"));
    expect(told()).toContain(t("investCloses"));
    expect(told()).not.toContain(t("staysForGood"));
  });

  it("takes no more than the crystal does", async () => {
    await openAs(grown(29, 85_000_000));
    openInvest();
    type("1000001");
    expect(document.getElementById(field().getAttribute("aria-describedby")!)!.textContent).toBe("The crystal takes at most 1,000,000 more.");
    press(button("Invest 1,000,001"));
    expect(server.came).toEqual([]);
    press(button(t("all")));
    expect(field().value).toBe("1,000,000");
  });

  it("says to an account that is too new what it needs, also when only the server knows", async () => {
    const needs = { days: { done: 3, needed: 5 }, games: { done: 12, needed: 20 } };
    const steps = () => within(window_()).queryAllByRole("progressbar").map((step) => step.getAttribute("aria-label"));
    await openAs(grown(7, 0, { depositNeeds: needs }));
    openInvest();
    expect([steps(), within(window_()).queryByRole("textbox")]).toEqual([expect.arrayContaining(["3 of 5 days", "12 of 20 online games"]), null]);
    cleanup();
    await openAs(grown(7));
    openInvest();
    type("100");
    server.fates = [{ refused: { error: "not_ready", notReady: needs } }];
    press(button("Invest 100"));
    await settle();
    expect(steps()).toEqual(expect.arrayContaining(["3 of 5 days", "12 of 20 online games"]));
  });

  it.each([["switched_off", "investPaused"], ["finished", "refusedFinished"], ["insufficient_coins", "refusedCoins"], ["not_member", "refusedNotMember"]] as const)("that is refused with %s says why", async (word, key) => {
    await openAs(grown(7));
    openInvest();
    type("100");
    server.fates = [word];
    press(button("Invest 100"));
    await settle();
    expect(said()).toBe(t(key));
    expect(button("Invest 100").getAttribute("aria-busy")).toBeNull();
  });

  it("whose answer never came asks what is in the purse now, and is the same press again", async () => {
    await openAs(grown(7));
    openInvest();
    askPurse.mockReset();
    type("100");
    server.fates = ["lost", "away"];
    press(button("Invest 100"));
    await settle(2_500);
    expect(said()).toBe(t("noConnection"));
    press(button("Invest 100"));
    await settle();
    expect(new Set(server.came.map(({ body }) => body.pressId)).size).toBe(1);
    expect(server.purse).toBe(900);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is closed by its cross", async () => {
    await openAs(grown(7));
    openInvest();
    press(button(labels.close));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(play.mock.calls).toEqual(Array(2).fill(["uiClick"]));
  });
});
