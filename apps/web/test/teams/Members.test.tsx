// @vitest-environment happy-dom
import type { MyTeam, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MEMBER_WINDOWS, type MemberWindowProps } from "../../components/teams/MemberMenu";
// The page asks for these words as it needs them, and the first test would not wait for the file to be read.
import "../../lib/friends/texts";
import { cupTexts } from "../../lib/cup/texts";
import { getAppStrings } from "../../lib/i18n";
import type { MemberDeed } from "../../lib/teams/model";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { asLeader, asMember, FULL, inDays, NOW, person, toJoin } from "./answers";
import { onClose, openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** Who is in the team, as the players see it: how long each was away, what can be done about them, and the empty places. */

type Mate = Extract<MyTeam, { role: "leader" }>["members"][number];
const t = teamTexts("en");
const labels = getAppStrings("en");
const CODE = "Z2Z2Z2";

const mate = (name: string, seen: "here" | number | null, more: Partial<Mate> = {}): Mate => ({
  player: person(name),
  isLeader: false,
  presence: seen === "here" ? { online: true } : { online: false, seenAt: seen === null ? null : inDays(-seen) },
  canLead: true,
  removal: { share: 0 },
  ...more
});
const ANN = mate("Ann", "here", { isLeader: true, canLead: false, removal: null });
/** Ann leads; Ben is here; the others were here so many days ago. */
const AWAY: readonly Mate[] = [ANN, mate("Ben", "here"), mate("Six", 6), mate("Seven", 7), mate("Ten", 10), mate("Never", null)];
const forMember = (mates: readonly Mate[]): Extract<MyTeam, { role: "member" }> => asMember({ members: mates.map(({ canLead: _canLead, removal: _removal, ...rest }) => rest) });
const forLeader = (mates: readonly Mate[]) => asLeader({ members: [...mates] });

/** The one part of the screen this is about. */
const part = (): HTMLElement => screen.getByRole("region", { name: t("members") });
const rows = (): readonly HTMLElement[] => within(part()).getAllByRole("listitem").filter((row) => row.querySelector(".openPlayer") !== null);
const row = (name: string): HTMLElement => rows().find((one) => within(one).queryByText(name) !== null)!;
const places = (): readonly HTMLElement[] => [...part().querySelectorAll<HTMLElement>("button")].filter((button) => button.textContent === t("inviteToTeam"));
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const dots = (name: string) => within(row(name)).queryByRole("button", { name: t("memberMore", { name }) });
/** What can be chosen about somebody; empty: they have no menu. */
const menuOf = (name: string): readonly string[] => {
  const button = dots(name);
  if (button === null) return [];
  press(button);
  const words = screen.getAllByRole("menuitem").map(({ textContent }) => textContent!);
  press(button);
  return words;
};
const choose = (name: string, word: string): void => {
  press(dots(name)!);
  press(screen.getByRole("menuitem", { name: word }));
};

/** The window of a deed, as a later part of the game brings it. */
const windowOf = (deed: MemberDeed) =>
  function Window({ mate: { player }, state, onClose }: MemberWindowProps) {
    return (
      <div role="dialog" aria-label={`${deed} ${player.name} of ${state.name}`}>
        <button onClick={onClose}>done</button>
      </div>
    );
  };
const bringWindows = (...deeds: readonly MemberDeed[]): void => deeds.forEach((deed) => void (MEMBER_WINDOWS[deed] = windowOf(deed)));
const ALL = ["give", "leader", "remove", "leave"] as const;
const theirs = { ...MEMBER_WINDOWS };

const openAs = async (mine: MyTeam, setup: Partial<Setup> = {}) => {
  server.mine = mine;
  return open({ who: mine.role === "leader" ? "Ann" : "Ben", ...setup });
};

beforeEach(() => {
  // The clock alone is the test's: the page waits for its answers as ever.
  vi.useFakeTimers({ now: NOW, toFake: ["Date", "setInterval", "clearInterval"] });
  startServer();
  stubSockets();
  for (const spy of [play, onClose]) spy.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  for (const deed of ALL) delete MEMBER_WINDOWS[deed];
  Object.assign(MEMBER_WINDOWS, theirs);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "share");
});

describe("the members of a team", () => {
  it("stand with those who are here first, each with how long they were away, in three tones", async () => {
    await openAs(forMember(AWAY));
    expect(rows().map((one) => [one.querySelector(".tmMate")!.textContent, one.querySelector(".tmSeen")?.textContent ?? null, one.querySelector(".tmSeen")?.getAttribute("data-tone") ?? null])).toEqual([
      ["Ann", "", "here"],
      ["Ben", "", "here"],
      ["Six", "6d", "fine"],
      ["Seven", "7d", "late"],
      ["Ten", "10d", "gone"],
      ["Never", null, null]
    ]);
    // Who is here has the green dot and no word; the word is for who hears the page.
    expect(rows().filter((one) => one.querySelector(".onlineSign") !== null)).toEqual([row("Ann"), row("Ben")]);
    expect(within(row("Ben")).getByRole("img", { name: "online" })).toBe(row("Ben").querySelector(".onlineSign"));
    // What the number is of is said in full to who hears the page, and to who points at it.
    expect(within(row("Seven")).getByRole("img", { name: "Last here: 7 days" }).textContent).toBe("7d");
    expect([row("Seven").title, row("Never").title]).toEqual(["Seven · Last here: 7 days", "Never"]);
    expect(within(part()).getByRole("img", { name: "6 of 10 members" }).textContent).toBe("6 / 10");
  });

  it("turn a day older at midnight, on a page that nobody touches", async () => {
    await openAs(forMember([ANN, mate("Ben", "here"), mate("Six", 6), mate("Today", 0)]));
    const words = () => ["Six", "Today"].map((name) => row(name).querySelector(".tmSeen")!.textContent);
    expect(words()).toEqual(["6d", "today"]);
    act(() => void vi.advanceTimersByTime(inDays(1, 0) - NOW + 60_000));
    expect(words()).toEqual(["7d", "1d"]);
    expect(within(row("Today")).getByRole("img", { name: "Last here: 1 day" }).textContent).toBe("1d");
    expect(row("Six").querySelector(".tmSeen")!.getAttribute("data-tone")).toBe("late");
    expect(server.asked).toEqual(["mine", "chat"]);
  });

  it("are led by one, and one of them is who looks", async () => {
    await openAs(forMember(AWAY));
    expect(within(part()).getAllByRole("img", { name: t("leader") })).toEqual([within(row("Ann")).getByRole("img", { name: t("leader") })]);
    expect(rows().filter((one) => one.hasAttribute("data-me"))).toEqual([row("Ben")]);
  });

  it("wear what they wear everywhere, and a press on one opens their card", async () => {
    const mine = forMember(AWAY);
    await openAs({ ...mine, members: mine.members.map((one, n) => (n === 2 ? { ...one, loadout: { plate: "plate.emerald" } } : one)) });
    expect(within(row("Six")).getByText("Six").getAttribute("data-plate")).toBe("emerald");
    press(row("Six").querySelector<HTMLElement>(".openPlayer")!);
    expect(screen.getByRole("dialog").textContent).toContain("Six");
    expect(play.mock.calls).toEqual([["uiClick"]]);
  });

  it("who are at a table are shown with the game they play, and in a private room only as online", async () => {
    await openAs(forMember([ANN, mate("Ben", "here"), mate("Cid", "here"), mate("Dan", "here"), mate("Eve", "here")]), { isOnLine: true });
    const at = (name: string, place: social.Place) => ({ u: keyOf(name), friend: false, online: true, place });
    act(() => void StubSocket.last.up());
    act(() =>
      StubSocket.last.emit({
        type: "SOCIAL_STATE",
        now: 1,
        online: [at("Ann", { kind: "classic", state: "playing" } as social.Place), at("Cid", { kind: "private" }), at("Dan", { kind: "cup" }), at("Eve", { kind: "league" })],
        unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 }
      })
    );
    await settle();
    const seen = (name: string) => row(name).querySelector(".tmSeen > .onlineSign")!;
    expect(["Ann", "Ben", "Cid", "Dan", "Eve"].map((name) => seen(name).textContent)).toEqual(["Classic Domino", "", "", cupTexts("en")("title"), "Weekly League"]);
    expect(["Ann", "Ben", "Cid", "Eve"].map((name) => seen(name).getAttribute("aria-label"))).toEqual(["Classic Domino, playing", "online", "In a private room", "Weekly League, playing"]);
  });
});

describe("what can be done about a member", () => {
  it("is not offered as long as nothing would open", async () => {
    for (const deed of ALL) delete MEMBER_WINDOWS[deed];
    await openAs(forLeader(AWAY));
    expect(rows().map((one) => within(one).queryByRole("button", { name: /: more$/u }))).toEqual(AWAY.map(() => null));
    expect(within(part()).queryByRole("button", { name: /remove/iu })).toBeNull();
  });

  it("for a member is nothing of what a leader does, and to leave", async () => {
    bringWindows(...ALL);
    await openAs(forMember(AWAY));
    expect(AWAY.map(({ player }) => [player.name, menuOf(player.name)])).toEqual([["Ann", []], ["Ben", [t("leaveTeam")]], ["Six", []], ["Seven", []], ["Ten", []], ["Never", []]]);
    expect(within(part()).queryByRole("button", { name: /remove/iu })).toBeNull();
  });

  it("for the leader is all of it, and Remove stands beside who was away for ten days", async () => {
    bringWindows(...ALL);
    await openAs(forLeader([ANN, mate("Six", 6), mate("Nine", 9, { canLead: false }), mate("Ten", 10)]));
    const all = [t("giveCoins"), t("makeLeader"), t("remove")];
    expect(["Ann", "Six", "Nine", "Ten"].map((name) => menuOf(name))).toEqual([[t("giveCoins"), t("leaveTeam")], all, [t("giveCoins"), t("remove")], all]);
    const removes = within(part()).getAllByRole("button", { name: /^Remove/u });
    expect(removes.map((button) => button.closest("li"))).toEqual([row("Ten")]);
    // Of ten such buttons each says whom it is about.
    expect(within(row("Ten")).getByRole("button", { name: "Remove Ten" })).toBe(removes[0]);
  });

  it("lies under three dots, which Escape closes alone: the layer stays, and the keyboard is on them again", async () => {
    bringWindows(...ALL);
    await openAs(forLeader(AWAY));
    press(dots("Six")!);
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: t("giveCoins") }));
    // The list scrolls and fades: the menu lies over it, not in it.
    expect(part().contains(screen.getByRole("menu"))).toBe(false);
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(dots("Six"));
  });

  it.each(ALL)("opens the window of what was chosen, about that member, and it closes again (%s)", async (deed) => {
    bringWindows(...ALL);
    await openAs(forLeader(AWAY));
    const [name, word] = { give: ["Six", t("giveCoins")], leader: ["Six", t("makeLeader")], remove: ["Six", t("remove")], leave: ["Ann", t("leaveTeam")] }[deed] as [string, string];
    choose(name, word);
    const dialog = screen.getByRole("dialog", { name: `${deed} ${name} of Owls` });
    // A list that scrolls and fades would cut it off.
    expect(dialog.closest(".teamsLayer")).toBeNull();
    press(within(dialog).getByRole("button", { name: "done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the same window from the row of who was away too long", async () => {
    bringWindows("remove");
    await openAs(forLeader(AWAY));
    press(screen.getByRole("button", { name: "Remove Ten" }));
    expect(screen.getByRole("dialog", { name: "remove Ten of Owls" })).not.toBeNull();
    expect(play.mock.calls).toEqual([["uiClick"]]);
  });

  describe("while its window is open", () => {
    /** The server tells that the team is not as it was. */
    const become = async (mine: MyTeam): Promise<void> => {
      server.mine = mine;
      act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: null }));
      await settle(200);
    };
    const without = (name: string) => forLeader(AWAY.filter(({ player }) => player.name !== name));
    const openWindow = async (): Promise<void> => {
      await openAs(forLeader(AWAY), { isOnLine: true });
      act(() => void StubSocket.last.up());
      choose("Six", t("giveCoins"));
      expect(screen.getByRole("dialog")).not.toBeNull();
    };

    it("ends once they have left the team, and does not come back with them", async () => {
      bringWindows(...ALL);
      await openWindow();
      await become(without("Six"));
      expect(screen.queryByRole("dialog")).toBeNull();
      await become(forLeader(AWAY));
      expect(row("Six")).toBeDefined();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("ends once somebody else leads", async () => {
      bringWindows(...ALL);
      await openWindow();
      await become(forMember(AWAY));
      expect(row("Six")).toBeDefined();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("goes on for another member who leaves, and fades as every window does, with what stood in it", async () => {
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
      const began = vi.fn();
      MEMBER_WINDOWS.give = function Counted() {
        useEffect(() => began(), []);
        return <div role="dialog" />;
      };
      await openWindow();
      await become(without("Ten"));
      expect(screen.getByRole("dialog")).not.toBeNull();
      server.mine = without("Six");
      act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: null }));
      await vi.waitFor(() => expect(rows()).toHaveLength(AWAY.length - 1));
      expect(screen.queryByRole("dialog")).not.toBeNull();
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(began).toHaveBeenCalledOnce();
    });
  });
});

describe("the empty places", () => {
  it.each([
    ["the leader sees each of them as a way to invite", forLeader(AWAY), FULL - AWAY.length],
    ["a member sees none", forMember(AWAY), 0],
    ["a leader of ten has none", forLeader([ANN, ...Array.from({ length: 9 }, (_, n) => mate(`M${n}`, 0))]), 0]
  ])("%s", async (_what, mine, many) => {
    await openAs(mine);
    expect(places()).toHaveLength(many);
    // The keyboard and the voice each meet the way once.
    const once = Math.min(1, many);
    expect([places().filter(({ tabIndex }) => tabIndex === 0), within(part()).queryAllByRole("button", { name: t("inviteToTeam") })].map(({ length }) => length)).toEqual([once, once]);
  });

  const asPhone = () => vi.stubGlobal("matchMedia", (query: string) => ({ matches: /reduced-motion|max-width: 820px/u.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const room = (): string | null => part().querySelector('.emptyPlace[data-place="freePlaces"]')?.textContent ?? null;

  it.each([
    ["a member reads how many more there is room for", false, forMember(AWAY), "Room for 4 more players"],
    ["a member of nine reads of one", false, forMember([ANN, ...Array.from({ length: 8 }, (_, n) => mate(`M${n}`, 0))]), "Room for 1 more player"],
    ["a member of ten reads nothing", false, forMember([ANN, ...Array.from({ length: 9 }, (_, n) => mate(`M${n}`, 0))]), null],
    ["the leader sees them one by one", false, forLeader(AWAY), null],
    ["but not on a phone, where one row stands for all", true, forLeader(AWAY), "Room for 4 more players"]
  ])("%s", async (_what, isPhone, mine, said) => {
    if (isPhone) asPhone();
    await openAs(mine);
    if (isPhone) press(screen.getByRole("tab", { name: t("members") }));
    expect(room()).toBe(said);
  });

  it("open the window with the team and its link", async () => {
    await openAs(forLeader(AWAY));
    press(places().at(-1)!);
    const dialog = screen.getByRole("dialog", { name: t("inviteToTeam") });
    expect(dialog.closest(".teamsLayer")).toBeNull();
    expect(dialog.textContent).toContain("Owls[OWL]");
    const field = within(dialog).getByRole<HTMLInputElement>("textbox", { name: t("teamLink") });
    expect(field.value).toMatch(/#team=K7QM2X$/u);
    const ways = within(dialog).getAllByRole<HTMLAnchorElement>("link").map(({ href }) => decodeURIComponent(href));
    expect(ways.length).toBeGreaterThan(0);
    for (const way of ways) expect(way).toContain("/#team=K7QM2X");
    expect(ways.some((way) => way.includes(t("teamLinkSentence", { team: "Owls" })))).toBe(true);
    press(within(dialog).getByRole("button", { name: labels.close }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
  });

  it("on a phone lead to its own list of apps", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: /reduced-motion|pointer: coarse/u.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const share = vi.fn(async (_shared: ShareData) => undefined);
    Object.assign(navigator, { share });
    await openAs(forLeader(AWAY));
    press(places()[0]!);
    expect(share.mock.calls).toEqual([[{ text: t("teamLinkSentence", { team: "Owls" }), url: expect.stringMatching(/\/#team=K7QM2X$/u) }]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the link of another team, opened by who is in one", () => {
  const FOXES = { [CODE]: toJoin("Foxes") };

  it("says once that they are in a team already", async () => {
    server.links = FOXES;
    await openAs(forMember(AWAY), { invite: CODE });
    const dialog = screen.getByRole("dialog", { name: "Foxes [FOX]" });
    expect(dialog.textContent).toContain(t("refusedInTeam"));
    press(within(dialog).getByRole("button", { name: labels.ok }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // The day turns, and the page is drawn again.
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["the own team's", { [CODE]: toJoin("Owls") }],
    ["one that leads nowhere", {}]
  ])("says nothing for %s", async (_which, links) => {
    server.links = links;
    await openAs(forMember(AWAY), { invite: CODE });
    expect(server.asked).toContain(`by-invite/${CODE}`);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says nothing to who came by it without a team, and was let into another one meanwhile", async () => {
    server.links = FOXES;
    await open({ who: "Ben", invite: CODE, isOnLine: true });
    act(() => void StubSocket.last.up());
    server.mine = forMember(AWAY);
    act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: null }));
    await settle(200);
    expect(part()).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
