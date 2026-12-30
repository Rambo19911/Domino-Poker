// @vitest-environment happy-dom
import { CRYSTAL_BONUSES, TEAM_CONFIG, type MyTeam } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { crystalPictures } from "../../lib/teams/crystalPictures";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { asLeader, asMember, inDays, NOW, outside, person } from "./answers";
import { onClose, openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** The windows after which somebody is not in the team, or does not lead it, any more: what each says before the press, and what the press does. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const TEAM = asLeader().teamId;
const WAIT = t("leaveWait", { count: TEAM_CONFIG.rejoinDays });
const CLOSES = { at: inDays(3), by: person("Ann") };

const openAs = (mine: MyTeam, setup: Partial<Setup> = {}) => {
  server.mine = mine;
  return open({ who: mine.role === "leader" ? "Ann" : "Ben", ...setup });
};
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const window = (): HTMLElement => screen.getByRole("dialog");
const isOpen = (): boolean => screen.queryByRole("dialog") !== null;
const button = (name: string | RegExp): HTMLElement => within(window()).getByRole("button", { name });
const title = (): string => within(window()).getByRole("heading").textContent!;
/** All it says before the press but its question, in order. */
const says = (): readonly string[] => [...window().querySelectorAll("p, li")].map((line) => line.textContent!);
const choose = (name: string, word: string): void => {
  press(screen.getByRole("button", { name: t("memberMore", { name }) }));
  press(screen.getByRole("menuitem", { name: word }));
};
const sent = () => server.came.filter(({ path }) => path !== "seen").map(({ path, body: { teamId, pressId: _press, ...rest } }) => [path, teamId === TEAM, rest]);
/** The same team with a crystal, in which each of them has so many coins, by their names; it holds what others left in it besides. */
const withCrystal = <Mine extends MyTeam>(mine: Mine, sums: Readonly<Record<string, number>>, left = 0): Mine => {
  if (mine.role === "none") return mine;
  const invested = Object.values(sums).reduce((sum, coins) => sum + coins, left);
  return { ...mine, level: 7, crystal: { invested, playedDays: 9, isOpen: true }, members: mine.members.map((mate) => ({ ...mate, invested: sums[mate.player.name] ?? 0 })) };
};
/** The picture beside the sentence that counts most. */
const picture = (): string | null => window().querySelector(".tmAbout img")?.getAttribute("src") ?? null;
/** The team with nobody but who looks. */
const alone = (bank: number): MyTeam => {
  const { members, ...mine } = asLeader({ bank, nextLeader: null, applicants: [] });
  return { ...mine, members: members.slice(0, 1) };
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  startServer();
  stubSockets();
  for (const spy of [play, onClose]) spy.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("a member who leaves", () => {
  it("reads what stays, how long they wait for another team, and how they come back; the press on Stay is the near one", async () => {
    await openAs(asMember());
    choose("Ben", t("leaveTeam"));
    expect(title()).toBe("Leave Owls?");
    expect(says()).toEqual([t("depositStays"), WAIT, t("leaveBack")]);
    expect(document.activeElement).toBe(button(t("stay")));
    press(button(t("stay")));
    expect([isOpen(), sent()]).toEqual([false, []]);
    choose("Ben", t("leaveTeam"));
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect([isOpen(), onClose.mock.calls]).toEqual([false, []]);
  });

  it("leaves by one press, however often it is made, and the keyboard is on the page of who is in no team", async () => {
    await openAs(asMember());
    choose("Ben", t("leaveTeam"));
    const go = button(t("leaveTeam"));
    expect(document.getElementById(go.getAttribute("aria-describedby")!)!.textContent).toContain(WAIT);
    server.slow = [200];
    press(go);
    press(go);
    expect(go.getAttribute("aria-busy")).toBe("true");
    server.mine = outside();
    await settle(600);
    expect(sent()).toEqual([["leave", true, {}]]);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Teams" }));
  });

  it("reads that their share is lost while the team is being closed, also when its day has come and nothing is paid", async () => {
    for (const at of [CLOSES.at, inDays(-1)]) {
      await openAs(asMember({ closes: { ...CLOSES, at }, bank: 1_000 }));
      choose("Ben", t("leaveTeam"));
      expect(says(), String(at)).toEqual([t("leaveNoShare", { coins: 333 }), WAIT]);
      cleanup();
    }
  });
});

describe("whoever leaves a crystal behind", () => {
  it("reads first how much of it was theirs, and that they begin anew if they come back; each thing once", async () => {
    await openAs(withCrystal(asMember(), { Ann: 5, Ben: 6_900_000 }));
    choose("Ben", t("leaveTeam"));
    expect(says()).toEqual([t("leaveInvested", { coins: 6_900_000 }), t("depositStays"), WAIT, t("leaveBack"), t("leaveAgain")]);
    expect(picture()).toBe(crystalPictures(7).still);
    expect(document.getElementById(button(t("leaveTeam")).getAttribute("aria-describedby")!)!.textContent).toContain("6,900,000");
  });

  it("reads nothing of it where nothing of it is theirs, whatever the others have put in", async () => {
    await openAs(withCrystal(asMember(), { Ann: 5 }));
    choose("Ben", t("leaveTeam"));
    expect(says()).toEqual([t("depositStays"), WAIT, t("leaveBack")]);
  });

  it("reads first of the share that is lost while the team is being closed, and nothing of coming back", async () => {
    await openAs(withCrystal(asMember({ closes: CLOSES }), { Ben: 6_900_000 }));
    choose("Ben", t("leaveTeam"));
    expect(says()).toEqual([t("leaveNoShare", { coins: 333 }), t("leaveInvested", { coins: 6_900_000 }), WAIT]);
  });

  it("hears as the leader who leads after them, too", async () => {
    await openAs(withCrystal(asLeader(), { Ann: 12_400_000 }));
    choose("Ann", t("leaveTeam"));
    press(within(window()).getByRole("button", { name: new RegExp(`^${t("leaveWay")}`, "u") }));
    expect(says()).toEqual([t("leaveInvested", { coins: 12_400_000 }), t("depositStays"), t("leaveNextLeader", { name: "Ben" }), WAIT, t("leaveBack"), t("leaveAgain")]);
  });

  it.each([
    ["with their own coins in it", { Ann: 12_400_000 }, 0, 18_450, [t("leaveBurned", { coins: 18_450 }), t("leaveLast"), t("disbandCrystal"), WAIT]],
    ["with those of others who left before", {}, 700, 0, [t("leaveLast"), t("disbandCrystal"), WAIT]],
    ["but not of one with nothing in it", {}, 0, 0, [t("leaveLast"), WAIT]]
  ])("is told as the last one that the crystal goes with the team, %s", async (_what, sums, left, bank, lines) => {
    await openAs(withCrystal(alone(bank), sums, left));
    choose("Ann", t("leaveTeam"));
    expect(says()).toEqual(lines);
  });
});

describe("whoever leaves a team whose crystal opens something", () => {
  const atLevel = <Mine extends MyTeam>(mine: Mine, level: number): Mine => ({ ...mine, level });
  /** The names of the pictures of what goes, under the words for it. */
  const going = (): readonly (string | null)[] => [...window().querySelectorAll(".tmGoing img")].map((one) => one.getAttribute("alt"));
  const leaveAs = async (mine: MyTeam, name: string): Promise<void> => {
    await openAs(mine);
    choose(name, t("leaveTeam"));
  };

  it.each([
    [20, []],
    [21, ["Frozen Crest"]],
    [23, ["Frozen Crest", "Crystal Nameplate", "Living Frame"]],
    [30, CRYSTAL_BONUSES.map(({ name }) => name)]
  ])("at level %i sees what goes with it", async (level, names) => {
    await leaveAs(atLevel(asMember(), level), "Ben");
    expect(going()).toEqual(names);
    expect(says().includes(t("leaveLose"))).toBe(names.length > 0);
    // It belongs to what is read to who stands on the button that does it.
    const told = document.getElementById(button(t("leaveTeam")).getAttribute("aria-describedby")!)!;
    expect(told.querySelectorAll("img[alt]:not([alt=''])")).toHaveLength(names.length);
  });

  it("sees it also as the last one, as the leader, and while the team is being closed", async () => {
    const all = CRYSTAL_BONUSES.slice(0, 2).map(({ name }) => name);
    await leaveAs(atLevel(alone(0), 22), "Ann");
    expect(going()).toEqual(all);
    cleanup();
    await leaveAs(atLevel(asMember({ closes: CLOSES }), 22), "Ben");
    expect(going()).toEqual(all);
    cleanup();
    await leaveAs(atLevel(asLeader(), 22), "Ann");
    expect(window().querySelector(".tmGoing"), "nothing is said of it beside the two ways").toBeNull();
    press(within(window()).getByRole("button", { name: new RegExp(`^${t("leaveWay")}`, "u") }));
    expect(going()).toEqual(all);
  });
});

describe("a leader who leaves", () => {
  it("is shown both ways first, with who leads after them, and then what the one they chose comes to", async () => {
    await openAs(asLeader());
    choose("Ann", t("leaveTeam"));
    expect(title()).toBe("Leave Owls?");
    const ways = within(window()).getAllByRole("button").filter((one) => one.getAttribute("aria-label") !== labels.close);
    expect(ways.map(({ textContent }) => textContent)).toEqual([`${t("leaveWay")}${t("leaveNextLeader", { name: "Ben" })}`, `${t("disbandWay")}${t("disbandWayMeans", { count: TEAM_CONFIG.disbandDays })}`]);
    press(ways[0]!);
    expect(says()).toEqual([t("depositStays"), t("leaveNextLeader", { name: "Ben" }), WAIT, t("leaveBack")]);
    expect(document.activeElement).toBe(button(t("stay")));
    press(button(t("leaveTeam")));
    await settle();
    expect(sent()).toEqual([["leave", true, {}]]);
  });

  it("can only leave while the team is being closed already", async () => {
    await openAs(asLeader({ closes: CLOSES, may: { save: false, pay: true, disband: false, takeBack: true } }));
    choose("Ann", t("leaveTeam"));
    expect(says()).toEqual([t("leaveNoShare", { coins: 333 }), t("leaveNextLeader", { name: "Ben" }), WAIT]);
  });

  it("is told, as the last one, that the team closes and its coins burn; of an empty bank nothing is said", async () => {
    await openAs(alone(18_450));
    choose("Ann", t("leaveTeam"));
    expect(says()).toEqual([t("leaveBurned", { coins: 18_450 }), t("leaveLast"), WAIT]);
    cleanup();
    await openAs(alone(0));
    choose("Ann", t("leaveTeam"));
    expect(says()).toEqual([t("leaveLast"), WAIT]);
  });

  it("does not press another button than the one they saw when the others are gone meanwhile", async () => {
    await openAs(asLeader(), { isOnLine: true });
    act(() => void StubSocket.last.up());
    choose("Ann", t("leaveTeam"));
    server.mine = alone(1_000);
    act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: null }));
    await settle(200);
    expect(isOpen()).toBe(false);
  });
});

describe("a member who is removed by the leader", () => {
  it("gets the share the window names, and the reason only if there is one", async () => {
    await openAs(asLeader());
    choose("Ben", t("remove"));
    expect(title()).toBe("Remove Ben?");
    expect(says()[0]).toBe(t("removeShare", { name: "Ben", coins: 100 }));
    expect(document.activeElement).toBe(button(labels.cancel));
    press(button(t("remove")));
    await settle();
    expect(sent()).toEqual([["remove", true, { player: keyOf("Ben") }]]);
    expect(isOpen()).toBe(false);
    // Their row goes a moment later: the keyboard is not on what comes in its place.
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));

    choose("Cid", t("remove"));
    expect(says()[0]).toBe(t("removeNoShare", { name: "Cid" }));
    act(() => void fireEvent.change(within(window()).getByRole("textbox", { name: t("removeReason") }), { target: { value: "  Two weeks away " } }));
    press(button(t("remove")));
    await settle();
    expect(sent().at(-1)).toEqual(["remove", true, { player: keyOf("Cid"), reason: "Two weeks away" }]);
  });

  it("is shown with what they have put into the crystal, if they have", async () => {
    await openAs(withCrystal(asLeader(), { Ann: 9, Ben: 5_200_000 }));
    choose("Ben", t("remove"));
    expect(says().slice(0, 2)).toEqual([t("removeShare", { name: "Ben", coins: 100 }), t("removeInvested", { name: "Ben", coins: 5_200_000 })]);
    press(button(labels.cancel));
    choose("Cid", t("remove"));
    expect(window().querySelectorAll("li")).toHaveLength(0);
  });

  it("is another one than whose removal is still on its way: only that button waits", async () => {
    await openAs(asLeader());
    server.slow = [200];
    choose("Ben", t("remove"));
    press(button(t("remove")));
    press(button(labels.cancel));
    choose("Cid", t("remove"));
    expect(button(t("remove")).getAttribute("aria-busy")).toBeNull();
    press(button(labels.cancel));
    choose("Ben", t("remove"));
    expect(button(t("remove")).getAttribute("aria-busy")).toBe("true");
    press(button(t("remove")));
    await settle(600);
    expect(sent()).toEqual([["remove", true, { player: keyOf("Ben") }]]);
    // It is done in the window they had closed: the keyboard stays in the one that is open.
    expect(window().contains(document.activeElement)).toBe(true);
  });

  it("is told why when it was not done, and the window stays with what was written in it", async () => {
    server.fates = ["not_leader"];
    await openAs(asLeader());
    choose("Ben", t("remove"));
    const reason = within(window()).getByRole<HTMLInputElement>("textbox", { name: t("removeReason") });
    act(() => void fireEvent.change(reason, { target: { value: "Two weeks away" } }));
    press(button(t("remove")));
    await settle();
    expect(within(window()).getByRole("alert").textContent).toBe(t("refusedNotLeader"));
    expect(reason.value).toBe("Two weeks away");
  });

  it("reads once who removed them from what, with the reason, or without an empty line for it, and what they got", async () => {
    const ended = { how: "removed", team: "Owls", at: NOW, share: 100 } as const;
    const read = (): readonly string[] => [...document.querySelectorAll(".tmEnded p")].map((line) => line.textContent!);
    await openAs(outside({ ended: { ...ended, reason: "Two weeks away" } }), { who: "Ben" });
    expect(read()).toEqual([t("youWereRemoved", { team: "Owls" }), "Two weeks away", t("yourShare", { coins: 100 })]);
    cleanup();
    await openAs(outside({ ended: { ...ended, reason: null, share: 0 } }), { who: "Ben" });
    expect(read()).toEqual([t("youWereRemoved", { team: "Owls" })]);
  });

  it("is told so also while a window of theirs is open, and the keyboard is on that page", async () => {
    await openAs(asMember(), { isOnLine: true });
    act(() => void StubSocket.last.up());
    choose("Ben", t("leaveTeam"));
    server.mine = outside({ ended: { how: "removed", team: "Owls", at: NOW, share: 100, reason: null } });
    act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: null }));
    await settle(200);
    expect(isOpen()).toBe(false);
    expect(screen.getByText(t("youWereRemoved", { team: "Owls" }))).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Teams" }));
  });
});

describe("a member who is made the leader", () => {
  it("decides from then on, and whoever leads now stays as a member", async () => {
    await openAs(asLeader());
    choose("Ben", t("makeLeader"));
    expect(title()).toBe("Make Ben the leader?");
    expect(says()).toEqual([t("handOverLose", { name: "Ben" }), t("handOverMeans")]);
    expect(document.activeElement).toBe(button(labels.cancel));
    press(button(t("makeLeader")));
    await settle();
    expect(sent()).toEqual([["leader", true, { player: keyOf("Ben") }]]);
    expect(isOpen()).toBe(false);
  });

  it("alone can stop the closing then", async () => {
    await openAs(asLeader({ closes: CLOSES }));
    choose("Ben", t("makeLeader"));
    expect(says()).toEqual([t("handOverLose", { name: "Ben" }), t("handOverMeans"), t("handOverCloses")]);
  });

  it("is not, when they have been away too long: the window says why, and stays", async () => {
    server.fates = ["away" as const].map(() => ({ refused: { error: "away" } }));
    await openAs(asLeader());
    choose("Ben", t("makeLeader"));
    press(button(t("makeLeader")));
    await settle();
    expect(within(window()).getByRole("alert").textContent).toBe(t("refusedAway", { name: "Ben" }));
    expect(button(t("makeLeader")).getAttribute("aria-busy")).toBeNull();
  });
});
