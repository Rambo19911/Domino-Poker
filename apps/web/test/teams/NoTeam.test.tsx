// @vitest-environment happy-dom
import { TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { friendTexts } from "../../lib/friends/texts";
import { getAppStrings } from "../../lib/i18n";
import { teamTexts } from "../../lib/teams/texts";
import { asMember, FULL, inDays, NOW, outside, toJoin } from "./answers";
import { onSignIn, openLayer, play, settle } from "./openLayer";
import { server, startServer } from "./server";

/** What a player sees who is in no team: the teams, applying, what it takes to found one, how the last one ended, and the team of a leader's link. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const CODE = "K7QM2X";

const section = (name: string): HTMLElement => screen.getByRole("region", { name });
/** The rows of the list, each as it is read: the words without the crest. */
const rows = (): readonly string[] => within(section(t("join"))).queryAllByRole("listitem").map((row) => row.textContent!);
const rowOf = (name: string): HTMLElement => within(section(t("join"))).getAllByRole("listitem").find((row) => row.textContent!.includes(name))!;
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const create = (): HTMLButtonElement => screen.getByRole("button", { name: /^Create a team/u });
const listOf = (...teams: ReturnType<typeof toJoin>[]): void => void (server.list = { teams, isAnyTeam: true, joinAnotherFrom: null });
const pressed = () => server.came.map(({ path, body }) => [path, body]);

beforeEach(() => {
  startServer();
  sessionStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const spy of [play, onSignIn]) spy.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the presentation", () => {
  const bars = () => screen.queryAllByRole("button", { name: /^(?:Ten players, one crest|One bank for all|A crystal that pays every day)$/u });

  it.each([["an account", "Ben"], ["a guest", null]])("stands in front of %s who is in no team", async (_who, who) => {
    await openLayer({ who });
    expect(bars()).toHaveLength(3);
    expect(section(t("noTeamTitle")).textContent).toContain(t("showCrestMore"));
    fireEvent.click(bars()[1]!);
    expect(play).toHaveBeenCalledExactlyOnceWith("uiClick");
  });

  it("makes room for the team of a leader's link, and stands there again when that is no more", async () => {
    server.links = { [CODE]: toJoin("Foxes") };
    await openLayer({ who: null, invite: CODE });
    expect(bars()).toEqual([]);
    cleanup();
    server.links = {};
    await openLayer({ who: null, invite: CODE });
    expect(bars()).toHaveLength(3);
  });

  it("is not begun while nobody knows yet where a leader's link leads", async () => {
    server.waits = [600, 600, 600];
    await openLayer({ who: null, invite: CODE });
    expect(bars()).toEqual([]);
    await settle(900);
    expect(bars()).toHaveLength(3);
  });
});

describe("founding a team", () => {
  it("can not be begun with too few coins, and says what one has and how many are missing", async () => {
    await openLayer({ who: "Ben", balance: 3_640_000 });
    expect(create().disabled).toBe(true);
    expect(create().textContent).toContain("10,000,000");
    const bar = screen.getByRole("progressbar");
    expect([bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-valuemax")]).toEqual(["3640000", String(TEAM_PRICE)]);
    const words = section(t("noTeamTitle")).textContent!;
    expect(words).toContain("3,640,000");
    expect(words).toContain(t("needMore", { missing: 6_360_000 }));
  });

  it("can be begun with just enough, and one coin less is too few", async () => {
    const page = await openLayer({ who: "Ben", balance: TEAM_PRICE - 1 });
    expect(create().disabled).toBe(true);
    expect(screen.queryByText(t("needMore", { missing: 1 }))).not.toBeNull();
    await page.become({ balance: TEAM_PRICE });
    expect(create().disabled).toBe(false);
    expect(screen.queryByRole("progressbar")).toBeNull();
    await press(/^Create a team/u);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(t("newTeam"));
    await press(t("back"));
    expect(document.activeElement).toBe(create());
    expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
  });

  it("says nothing of coins that are not known yet", async () => {
    await openLayer({ who: "Ben", balance: null });
    expect(create().disabled).toBe(true);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(section(t("noTeamTitle")).textContent).not.toContain("You need");
  });
});

describe("the teams one can join", () => {
  it("says that there is none yet, or that none has a place", async () => {
    const said = () => section(t("join")).querySelector('.emptyPlace[data-place="noTeams"]')?.textContent;
    server.list = { teams: [], isAnyTeam: false, joinAnotherFrom: null };
    await openLayer();
    expect(said()).toBe(t("noTeamsYet"));
    expect(rows()).toEqual([]);
    cleanup();
    listOf();
    await openLayer();
    expect(said()).toBe(t("noTeams"));
    cleanup();
    listOf(toJoin("Foxes"));
    await openLayer();
    expect(said()).toBeUndefined();
  });

  it("shows each with its crest, name, tag, level and members, in the server's order", async () => {
    listOf(toJoin("Foxes", { members: 9, level: 12 }), toJoin("Wolves"));
    await openLayer();
    expect(rows()).toEqual(["Foxes [FOX]Level 129 / 10Apply", "Wolves [WOL]Level 04 / 10Apply"]);
    expect(rowOf("Foxes").querySelector("img")!.getAttribute("src")).toMatch(/\/teams\/crest\/3-7-12-4-11-2-v1\?s=96$/u);
    expect(within(rowOf("Foxes")).getByLabelText(t("membersOf", { members: 9, max: FULL }))).not.toBeNull();
    // Whose button it is, is read aloud with it.
    expect(within(rowOf("Wolves")).getByRole("button").getAttribute("aria-labelledby")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Apply Wolves" })).not.toBeNull();
  });

  it("asks one of them and takes it back, and no row moves for it", async () => {
    const [foxes, wolves] = [toJoin("Foxes"), toJoin("Wolves", { leader: { name: "Tuisku", seenAt: null } })];
    listOf(foxes, wolves);
    await openLayer();
    server.mine = outside({ applied: [wolves] });
    await press("Apply Wolves");
    expect(pressed()).toEqual([["apply", { teamId: wolves.teamId }]]);
    expect(rows()).toEqual(["Foxes [FOX]Level 04 / 10Apply", `Wolves [WOL]${t("waitingFor", { name: "Tuisku" })}${labels.cancel}`]);
    server.mine = outside();
    await press("Cancel Wolves");
    expect(pressed()[1]).toEqual(["apply/cancel", { teamId: wolves.teamId }]);
    expect(rows()).toEqual(["Foxes [FOX]Level 04 / 10Apply", "Wolves [WOL]Level 04 / 10Apply"]);
    expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
  });

  it("begins with those that were asked before, also one that is full by now and whose leader is gone", async () => {
    const bears = toJoin("Bears", { members: FULL, leader: null });
    listOf(toJoin("Foxes"));
    server.mine = outside({ applied: [bears] });
    await openLayer();
    expect(rows()).toEqual([`Bears [BEA]${t("waitingForLeader")}${labels.cancel}`, "Foxes [FOX]Level 04 / 10Apply"]);
  });

  it("takes the keyboard to no team by itself", async () => {
    listOf(toJoin("Foxes"));
    (document.activeElement as HTMLElement | null)?.blur();
    const page = await openLayer();
    (document.activeElement as HTMLElement).blur();
    server.list = { teams: [toJoin("Foxes"), toJoin("Owls")], isAnyTeam: true, joinAnotherFrom: null };
    await page.become({ who: "Cid" });
    expect(rows()).toHaveLength(2);
    expect(document.activeElement).toBe(document.body);
  });

  it("does a press once, however often it comes, and shows that it is on its way", async () => {
    listOf(toJoin("Foxes"));
    server.slow = [200];
    await openLayer();
    const button = screen.getByRole("button", { name: "Apply Foxes" });
    fireEvent.click(button);
    expect(button.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(button);
    await settle(600);
    expect(pressed()).toHaveLength(1);
    expect(play).toHaveBeenCalledOnce();
    expect(button.getAttribute("aria-busy")).toBeNull();
  });

  it("says why a team could not be asked, also when that team is not in the list any more, until the next press", async () => {
    listOf(toJoin("Foxes"), toJoin("Wolves"));
    await openLayer();
    server.fates = ["full"];
    listOf(toJoin("Wolves"));
    await press("Apply Foxes");
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toBe(`Foxes ${t("linkTeamFull")}`);
    await press("Apply Wolves");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names the days one still has to wait, on the buttons too; the team one has left can be asked before", async () => {
    server.list = { teams: [toJoin("Foxes", { applyFrom: inDays(3) }), toJoin("Owls")], isAnyTeam: true, joinAnotherFrom: inDays(3) };
    await openLayer();
    expect(section(t("join")).textContent).toContain(t("joinAgainIn", { count: 3 }));
    const waits = within(rowOf("Foxes")).getByRole("button") as HTMLButtonElement;
    expect([waits.textContent, waits.disabled, waits.title]).toEqual(["3d", true, t("applyIn", { count: 3 })]);
    expect(within(rowOf("Foxes")).getByRole("button", { name: `${t("applyIn", { count: 3 })} Foxes` })).toBe(waits);
    expect((within(rowOf("Owls")).getByRole("button") as HTMLButtonElement).disabled).toBe(false);
  });

  it("says when they did not come, and asks again", async () => {
    server.list = null;
    await openLayer();
    expect(screen.getByRole("alert").textContent).toBe(t("listFailed"));
    listOf(toJoin("Foxes"));
    await press(labels.leaderboardRetry);
    expect(rows()).toHaveLength(1);
  });
});

describe("how it ended", () => {
  const removed = { how: "removed", team: "Owls", at: NOW, share: 1_250_000, reason: "Away too long" } as const;
  const ended = (): string | undefined => document.querySelector(".tmEnded")?.textContent ?? undefined;

  it.each([
    ["put out, with the leader's reason and the share", removed, `${t("youWereRemoved", { team: "Owls" })}Away too long${t("yourShare", { coins: 1_250_000 })}`],
    ["put out, without either", { ...removed, share: 0, reason: null }, t("youWereRemoved", { team: "Owls" })],
    ["disbanded", { how: "closed", team: "Owls", at: NOW, share: 7 } as const, `${t("teamClosed", { team: "Owls" })}${t("yourShare", { coins: 7 })}`],
    ["saved by somebody else", { how: "saved", team: "Owls", at: NOW } as const, t("teamSaved", { team: "Owls" })]
  ])("with the last team is read once: %s", async (_how, ending, words) => {
    server.mine = outside({ ended: ending });
    server.slow = [200];
    await openLayer();
    expect(ended()).toBe(words);
    // The server hears that it was read, and has nothing to tell the next time.
    server.mine = outside();
    await settle(600);
    expect(pressed()).toEqual([["seen", { ended: NOW }]]);
    expect(ended(), "it stays for as long as Teams is open").toBe(words);
    expect(play).not.toHaveBeenCalled();
    cleanup();
    await openLayer();
    expect(ended()).toBeUndefined();
  });

  it("gives its place to a newer one, which is read as well", async () => {
    server.mine = outside({ ended: removed });
    listOf(toJoin("Foxes"));
    await openLayer();
    server.mine = outside({ ended: { how: "closed", team: "Bears", at: NOW + 5, share: 0 } });
    await press("Apply Foxes");
    expect(ended()).toBe(t("teamClosed", { team: "Bears" }));
    expect(pressed()).toEqual([["seen", { ended: NOW }], ["apply", { teamId: "team-Foxes" }], ["seen", { ended: NOW + 5 }]]);
  });

  it("with the teams that did not let one in is read once too", async () => {
    server.mine = outside({ refusedBy: [{ teamId: "team-Bears", name: "Bears" }, { teamId: "team-Foxes", name: "Foxes" }] });
    server.slow = [200, 200];
    await openLayer();
    const words = [t("notLetIn", { team: "Bears" }), t("notLetIn", { team: "Foxes" })].join("");
    expect(ended()).toBe(words);
    server.mine = outside();
    await settle(600);
    expect(pressed()).toEqual([["apply/read", { teamId: "team-Bears" }], ["apply/read", { teamId: "team-Foxes" }]]);
    expect(ended()).toBe(words);
  });
});

describe("a team that did not let one in", () => {
  const bears = { teamId: "team-Bears", name: "Bears" };
  const told = () => document.querySelector(".tmEnded")?.textContent ?? null;

  it("is told of while the page is open too, beside what stands there", async () => {
    listOf(toJoin("Foxes"));
    server.mine = outside({ refusedBy: [bears] });
    await openLayer();
    server.mine = outside({ refusedBy: [{ teamId: "team-Owls", name: "Owls" }] });
    await press("Apply Foxes");
    expect(told()).toBe([t("notLetIn", { team: "Bears" }), t("notLetIn", { team: "Owls" })].join(""));
  });

  it("is told of no more once it is asked again", async () => {
    listOf(toJoin("Bears"));
    server.mine = outside({ refusedBy: [bears] });
    await openLayer();
    expect(told()).not.toBeNull();
    server.mine = outside({ applied: [toJoin("Bears")] });
    await press("Apply Bears");
    expect(told()).toBeNull();
  });
});

describe("a leader's link", () => {
  const foxes = toJoin("Foxes", { members: 7 });
  /** The team of the link, which stands by itself. */
  const invited = (): HTMLElement => section("Foxes [FOX]");

  it("brings an account to the application of its team", async () => {
    server.links = { [CODE]: foxes };
    listOf(foxes, toJoin("Wolves"));
    await openLayer({ who: "Ben", invite: CODE });
    expect(invited().querySelector(".tmArt img")!.getAttribute("src")).toMatch(/\?s=1024$/u);
    expect(invited().textContent).toContain(`${t("leader")} Luna`);
    expect(invited().textContent).toContain("7 / 10");
    expect(rows(), "it stands there once").toEqual(["Wolves [WOL]Level 04 / 10Apply"]);
    server.mine = outside({ applied: [foxes] });
    await press("Apply Foxes");
    expect(pressed()).toEqual([["apply", { teamId: foxes.teamId }]]);
    expect(invited().textContent).toContain(t("waitingFor", { name: "Luna" }));
    expect(within(invited()).queryByRole("button", { name: "Cancel Foxes" })).not.toBeNull();
    server.mine = asMember();
    await press("Cancel Foxes");
    // The leader was quicker: the page is that of the team now.
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Owls");
  });

  it("asks a guest to register, with the name of the team, and shows nothing of coins or of a list", async () => {
    server.links = { [CODE]: foxes };
    const page = await openLayer({ who: null, invite: CODE });
    await settle(20);
    expect(screen.queryByRole("region", { name: t("join") })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Create a team/u })).toBeNull();
    await press(labels.register);
    expect(onSignIn.mock.calls).toEqual([[friendTexts("en")("reasonTeamLink", { team: "Foxes" })]]);
    expect(pressed()).toEqual([]);
    // Registered: the window for that is gone, and what was pressed to open it. The same team is here, and the keyboard at the button to ask it.
    screen.getByRole("button", { name: labels.register }).focus();
    await page.become({ who: "Ben" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Apply Foxes" }));
  });

  it.each([
    ["full", foxes, { members: FULL }, t("linkTeamFull")],
    ["asleep", foxes, { isAwake: false }, t("linkTeamAsleep", { days: TEAM_CONFIG.awayDays })]
  ])("says of a team that it is %s, and offers no press", async (_how, team, more, words) => {
    server.links = { [CODE]: { ...team, ...more } };
    await openLayer({ who: "Ben", invite: CODE });
    expect(invited().textContent).toContain(words);
    expect(within(invited()).queryAllByRole("button").map(({ textContent }) => textContent)).toEqual([expect.stringMatching(/^Create a team/u)]);
  });

  it("of a team that can not be asked still leads a guest to an account, and leaves out a leader there is none of", async () => {
    server.links = { [CODE]: { ...foxes, members: FULL, leader: null } };
    await openLayer({ who: null, invite: CODE });
    await settle(20);
    expect(invited().textContent).toBe(`Foxes [FOX]10 / 10${t("linkTeamFull")}${labels.register}`);
    await press(labels.register);
    expect(onSignIn.mock.calls).toEqual([[friendTexts("en")("reasonTeam")]]);
  });

  it("to the only team there is leaves no empty list beside it", async () => {
    server.links = { [CODE]: foxes };
    listOf(foxes);
    await openLayer({ who: "Ben", invite: CODE });
    expect(screen.queryByRole("region", { name: t("join") })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Apply Foxes" })).toHaveLength(1);
  });

  it("names the days one has to wait for it", async () => {
    server.links = { [CODE]: { ...foxes, applyFrom: inDays(6) } };
    await openLayer({ who: "Ben", invite: CODE });
    expect((within(invited()).getByRole("button", { name: `${t("applyIn", { count: 6 })} Foxes` }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([["an account", "Ben"], ["a guest", null]])("tells %s that its team is no more, beside what is there without a link", async (_who, who) => {
    await openLayer({ who, invite: CODE });
    expect(screen.getByRole("status").textContent).toBe(t("linkTeamGone"));
    expect(section(t("noTeamTitle"))).not.toBeNull();
  });

  it("can be asked for again when no answer came", async () => {
    const offline = globalThis.fetch;
    vi.stubGlobal("fetch", (address: string, init?: RequestInit) => (address.includes("by-invite") ? Promise.reject(new TypeError("no network")) : offline(address, init)));
    await openLayer({ who: null, invite: CODE });
    expect(screen.getByRole("alert").textContent).toBe(t("loadFailed"));
    vi.stubGlobal("fetch", offline);
    server.links = { [CODE]: foxes };
    await press(labels.leaderboardRetry);
    expect(invited()).not.toBeNull();
  });

  it("says at the team itself why it could not be asked", async () => {
    server.links = { [CODE]: foxes };
    await openLayer({ who: "Ben", invite: CODE });
    server.fates = ["in_team"];
    await press("Apply Foxes");
    expect(within(invited()).getByRole("alert").textContent).toBe(t("refusedInTeam"));
  });
});

describe("a guest who came without a link", () => {
  it("can register from here", async () => {
    await openLayer({ who: null });
    await settle(20);
    await press(labels.register);
    expect(onSignIn.mock.calls).toEqual([[friendTexts("en")("reasonTeam")]]);
    expect(server.asked).toEqual([]);
  });
});
