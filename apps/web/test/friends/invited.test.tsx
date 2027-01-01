// @vitest-environment happy-dom
import { FRIENDS_CONFIG, NO_FACTS, REWARDS } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { hostThing } from "../../lib/friends/invited";
import { locales, type Locale } from "../../lib/i18n";
import { came, invitedOf, listsOf, onPhone, open, server, settle, state, tell } from "./friendsWindow";

/** Under the own link: how far each invited friend is, what the player has to do who came by a link, and what comes next. */

const { inviteGames, inviteDaysPlayed, hostSteps } = FRIENDS_CONFIG;
const LAST = hostSteps.trophy;

const invitedRows = (): HTMLElement[] => {
  const list = screen.queryByRole("list", { name: "Inviting friends" });
  return list === null ? [] : within(list).getAllByRole("listitem");
};
/** What a screen reader says of each, the name first. */
const said = (): string[][] => invitedRows().map((row) => [...row.querySelectorAll("b, .inviteMarks > span")].map((part) => part.textContent!));
const next = (): string => document.querySelector(".hostNext")!.textContent!;
const own = (): HTMLElement | null => document.querySelector(".ownMarks");

describe("each invited friend", () => {
  it("has three marks: five games in one evening leave two of them open", async () => {
    server.invited = invitedOf([came("Joao", inviteGames, 1, false)]);
    await open();
    expect(said()).toEqual([["Joao", "5 of 5 games Done", "1 of 3 days", "Online or league"]]);
  });

  it("stands with those who still play first, then who waits for a free place, then who has done all", async () => {
    const done = [inviteGames, inviteDaysPlayed, true] as const;
    server.invited = invitedOf([came("Paid", ...done, "paid"), came("Waits", ...done, "waits"), came("New", 0, 0, false), came("Half", 3, 2, true)], 12);
    await open();
    const full = ["5 of 5 games Done", "3 of 3 days Done", "Online or league Done"];
    expect(said()).toEqual([
      ["New", "0 of 5 games", "0 of 3 days", "Online or league"],
      ["Half", "3 of 5 games", "2 of 3 days", "Online or league Done"],
      ["Waits", ...full, "Your bonus waits its turn"],
      ["Paid", ...full]
    ]);
  });

  it("brings one gift, and no line that says the coins of it", async () => {
    server.invited = invitedOf([came("Joao", inviteGames, inviteDaysPlayed, true, "paid")], 1);
    await open();
    expect(invitedRows()[0]!.textContent).not.toMatch(/25,000|coins|thanks to you/u);
  });

  it("who is banned looks like anybody who has done all", async () => {
    const marks = (): string => invitedRows()[0]!.querySelector(".inviteMarks")!.outerHTML;
    server.invited = invitedOf([came("Joao", inviteGames, inviteDaysPlayed, true, "plays")]);
    await open();
    const banned = marks();
    cleanup();
    server.invited = invitedOf([came("Joao", inviteGames, inviteDaysPlayed, true, "paid")]);
    await open();
    expect(marks()).toBe(banned);
  });

  it("shows as much lit as it says, and of who waits only the ticks beside the words", async () => {
    server.invited = invitedOf([came("Joao", 3, 1, false), came("Waits", inviteGames, inviteDaysPlayed, true, "waits")]);
    await open();
    const [plays, waits] = invitedRows().map((row) => [...row.querySelectorAll(".inviteMarks > span")]);
    const pieces = (mark: Element): string => `${mark.querySelectorAll("circle[data-lit]").length} of ${mark.querySelectorAll("circle").length}`;
    expect(plays!.map(pieces)).toEqual(["3 of 5", "1 of 3", "0 of 1"]);
    const isSeen = (mark: Element): boolean => [...mark.querySelectorAll("span")].some(({ className }) => className !== "srOnly");
    expect([plays!.map(isSeen), waits!.slice(0, 3).map(isSeen)]).toEqual([[true, true, true], [false, false, false]]);
  });

  it("opens the friend's card", async () => {
    server.invited = invitedOf([came("Joao", 0, 0, false)]);
    await open();
    expect(within(invitedRows()[0]!).getByRole("button", { name: "Profile of Joao" })).toBeTruthy();
  });

  it("whose card closes has the keyboard again, though the same friend stands in the list of friends too", async () => {
    server.lists = listsOf(["Joao"]);
    server.invited = invitedOf([came("Joao", 0, 0, false)]);
    await open();
    const buttons = (): HTMLElement[] => screen.getAllByRole("button", { name: "Profile of Joao" });
    expect(buttons()).toHaveLength(2);
    for (const nth of [0, 1]) {
      fireEvent.click(buttons()[nth]!);
      await settle();
      act(() => void fireEvent.keyDown(document, { key: "Escape" }));
      await settle();
      expect(buttons().indexOf(document.activeElement as HTMLElement)).toBe(nth);
    }
  });

  it("is nobody yet: no list, and the friends are found as ever", async () => {
    await open();
    expect(invitedRows()).toEqual([]);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });
});

describe("what comes next", () => {
  it.each([
    [0, "The Host0 of 3 friends who play"],
    [hostSteps.title - 1, "The Host2 of 3 friends who play"],
    [hostSteps.title, "Open House3 of 10 friends who play"],
    [7, "Open House7 of 10 friends who play"],
    [hostSteps.frame, "Club Host10 of 25 friends who play"],
    [LAST - 1, "Club Host24 of 25 friends who play"],
    [LAST, "Club Host25 friends play thanks to you"],
    [LAST + 6, "Club Host31 friends play thanks to you"]
  ])("with %i friends who play", async (played, words) => {
    // How many there are the server counts, for whose account is gone is not in the list.
    server.invited = invitedOf([came("Joao", 1, 1, false)], played);
    await open();
    expect(next()).toBe(words);
  });

  it.each([
    [1, ["title/the-host"], "33%", true],
    [7, ["avatars/avatar-07", "frame/open-house-192"], "70%", false],
    [LAST, ["trophy/club-host"], undefined, false]
  ])("with %i friends: its picture, a frame round the player's own face, and how much of the way is done", async (played, pictures, way, isTitle) => {
    server.invited = invitedOf([], played);
    await open();
    const thing = document.querySelector<HTMLElement>(".hostNext")!;
    const shown = [...thing.querySelectorAll("img")].map((image) => /([\w-]+\/[\w-]+)\.\w+$/u.exec(image.src)![1]);
    expect(shown).toEqual(pictures);
    expect(thing.querySelector<HTMLElement>("i > i")?.style.width.replace(/\..*%/u, "%")).toBe(way);
    expect(thing.querySelector(".titleLook") !== null).toBe(isTitle);
  });

  it("is what so many friends bring", () => {
    for (const played of [0, hostSteps.title, hostSteps.title + 1]) {
      const { thing, need } = hostThing(played);
      const { earned } = REWARDS.find(({ id }) => id === thing.id)!;
      expect([need! - 1, need!].map((friendsPlayed) => earned([], { ...NO_FACTS, friendsPlayed }, []))).toEqual([false, true]);
    }
  });

  it("has a word for every number of friends, in every language", async () => {
    server.invited = invitedOf([], LAST);
    for (const { code } of locales) {
      for (const played of [LAST, 31, 32, 100, 101, 1_002]) {
        server.invited = invitedOf([], played);
        await open({ locale: code as Locale });
        tell(state());
        await settle();
        expect(next(), `${code}, ${played}`).toMatch(new RegExp(`${String(played).slice(-3)}|1.002`, "u"));
        cleanup();
      }
    }
  });
});

describe("who came by a link", () => {
  it("sees their own three marks and the coins until they have played enough; then it goes, and the gift says the rest", async () => {
    server.invited = invitedOf([], 0, { games: inviteGames, days: 1, online: false });
    await open();
    expect(own()!.textContent).toBe("Play, and 10,000 coins are yours5 of 5 games Done1 of 3 daysOnline or league");
    server.invited = invitedOf([]);
    tell({ type: "SOCIAL_PARCEL" });
    await settle();
    expect(own()).toBeNull();
  });

  it("sees them beside the friends they have invited themselves", async () => {
    server.invited = invitedOf([came("Joao", 3, 1, false)], 0, { games: 1, days: 1, online: true });
    await open();
    expect(own()!.textContent).toContain("1 of 5 games");
    expect(said()).toEqual([["Joao", "3 of 5 games", "1 of 3 days", "Online or league"]]);
  });

  it("is not told of anything to do when nobody invited them", async () => {
    await open();
    expect(own()).toBeNull();
  });
});

describe("when it is asked for", () => {
  const newGame = (): void => void (server.invited = invitedOf([came("Joao", 4, 2, true)]));

  it("once as the window opens, and again when the line to the server is back, a gift is laid, or somebody becomes a friend", async () => {
    server.invited = invitedOf([came("Joao", 3, 1, false)]);
    await open({ tells: [] });
    expect(server.askedInvited).toBe(1);
    for (const [nth, news] of [state(), { type: "SOCIAL_PARCEL" }, { type: "SOCIAL_FRIEND", kind: "accepted", player: came("Eve", 0, 0, false).player, waiting: 0 }].entries()) {
      newGame();
      tell(news);
      await settle();
      expect(server.askedInvited).toBe(nth + 2);
      expect(said()[0]).toContain("4 of 5 games");
    }
    // It costs the server more than the lists do.
    tell({ type: "SOCIAL_FRIEND", kind: "asked", player: came("Eve", 0, 0, false).player, waiting: 1 });
    await settle();
    expect(server.askedInvited).toBe(4);
  });

  it("is there at once the second time, and stays when the server does not answer", async () => {
    server.invited = invitedOf([came("Joao", 3, 1, false)]);
    await open();
    cleanup();
    server.invited = null;
    await open();
    expect(said()).toEqual([["Joao", "3 of 5 games", "1 of 3 days", "Online or league"]]);
  });

  it("without an answer the link and the friends are there all the same, and nothing is said that is not known", async () => {
    server.invited = null;
    await open();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect([invitedRows(), own(), document.querySelector(".hostNext")]).toEqual([[], null, null]);
  });
});

it("a phone leaves out who has done all", async () => {
  onPhone();
  server.invited = invitedOf([came("Paid", inviteGames, inviteDaysPlayed, true, "paid"), came("Joao", 3, 1, false)], 1);
  await open();
  expect(said().map(([name]) => name)).toEqual(["Joao"]);
});

describe("while no coins are given for it", () => {
  const all = (): string => document.body.textContent!;

  it("no line promises any, and all else is there", async () => {
    server.off = ["inviteBonus"];
    server.invited = invitedOf([came("Waits", inviteGames, inviteDaysPlayed, true, "waits"), came("Joao", 3, 1, false)], 1, { games: 2, days: 1, online: false });
    await open();
    expect([own(), document.querySelector(".ownLinkCoins")]).toEqual([null, null]);
    expect(said()).toEqual([["Joao", "3 of 5 games", "1 of 3 days", "Online or league"], ["Waits", "5 of 5 games Done", "3 of 3 days Done", "Online or league Done"]]);
    expect(next()).toBe("The Host1 of 3 friends who play");
    fireEvent.click(screen.getByRole("button", { name: "How friends and letters work" }));
    await settle();
    const rules = document.querySelector(".rulesDialog")!.textContent!;
    expect(rules).toContain("within 30 days, you are friends at once.");
    expect(rules).toContain("a title for 3 friends");
    expect(all()).not.toMatch(/coins|bonus|[0-9],000/iu);
  });

  it("they are promised again as soon as they are given", async () => {
    server.off = ["inviteBonus"];
    server.invited = invitedOf([], 0, { games: 2, days: 1, online: false });
    await open();
    expect(all()).not.toContain("10,000");
    tell({ type: "SOCIAL_SWITCHES", off: [] });
    await settle();
    expect(own()!.textContent).toContain("10,000");
    expect(document.querySelector(".ownLinkCoins")!.textContent).toContain("25,000");
  });
});
