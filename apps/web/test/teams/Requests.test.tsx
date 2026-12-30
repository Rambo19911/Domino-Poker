// @vitest-environment happy-dom
import { TEAM_CONFIG, type MyTeam, type social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { asLeader, asMember, person, wants } from "./answers";
import { openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** What waits for the leader, as the players see it: who asks for what, the yes and the no of the leader, and what whoever asked hears. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const TEAM = asLeader().teamId;
const QUIET = "Room with a 1M entry at 21:00";

const openAs = (mine: MyTeam, setup: Partial<Setup> = {}) => {
  server.mine = mine;
  return open({ who: mine.role === "leader" ? "Ann" : "Ben", ...setup });
};
const part = (): HTMLElement => screen.getByRole("region", { name: t("requests") });
const isThere = (): boolean => screen.queryByRole("region", { name: t("requests") }) !== null;
const rows = (): readonly HTMLElement[] => within(part()).getAllByRole("listitem");
const row = (name: string): HTMLElement => rows().find((one) => within(one).queryByText(name) !== null)!;
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
/** A sign or a row's own button, by its word and by whom it is of. */
const button = (word: string, name: string): HTMLElement => within(row(name)).getByRole("button", { name: new RegExp(`^${word} ${name}`, "u") });
const CARD_OF = "Profile of ";
const words = (within: HTMLElement): readonly string[] => [...within.querySelectorAll("button")].map((one) => one.getAttribute("title") ?? one.getAttribute("aria-label")!);
const isOff = (one: HTMLElement): boolean => one.getAttribute("aria-disabled") === "true";
const all = (): HTMLElement | null => within(part()).queryByRole("button", { name: /^Approve all/u });
/** What was sent, without the team that is in all of it. */
const sent = () =>
  server.came.map(({ path, body }) => {
    expect(body.teamId).toBe(TEAM);
    const { teamId: _team, pressId: _press, ...rest } = body;
    return [path, rest];
  });
const tell = (message: social.ServerMessage): void => act(() => StubSocket.last.emit(message));
const goOnLine = (): void => {
  act(() => void StubSocket.last.up());
  tell({ type: "SOCIAL_STATE", now: 1, online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
};
/** The server has something new to say of the team, and the page asks for it. */
async function become(mine: MyTeam): Promise<void> {
  server.mine = mine;
  tell({ type: "SOCIAL_TEAM_CHANGED", what: "applications", applicant: null });
  await settle(200);
}
/** The mouse is over the requests. */
const point = (): void => act(() => void fireEvent.pointerMove(part()));
const ofBen = wants("Ben", 300);
const ofCid = wants("Cid", 200);
const leading = (more: Parameters<typeof asLeader>[0] = {}) => asLeader({ applicants: [], requests: [ofBen, ofCid], ...more });

beforeEach(() => {
  startServer();
  stubSockets();
  play.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("what waits", () => {
  it("is for the leader who wants to join, and under them who asks for coins, how much, why and when", async () => {
    await openAs(leading({ applicants: [person("Dan")], requests: [{ ...ofBen, reason: QUIET, at: new Date().setHours(9, 5) }, ofCid] }));
    expect(rows().map((one) => one.querySelector(".tmAskName")!.firstElementChild!.textContent)).toEqual(["Dan", "Ben", "Cid"]);
    expect(row("Dan").textContent).toContain(t("wantsToJoin"));
    expect(row("Ben").textContent).toMatch(/^Ben09:05300Room with a 1M entry at 21:00$/u);
    expect(within(part()).getByRole("heading").textContent).toBe("Requests3");
    expect(words(row("Dan"))).toEqual([`${CARD_OF}Dan`, t("decline"), t("accept")]);
    expect(words(row("Ben"))).toEqual([`${t("lessInstead")}: Ben`, t("decline"), t("approve")]);
    // Read aloud each says of whom it is, and of how much.
    expect(button("Approve", "Ben").getAttribute("aria-labelledby")!.split(" ").map((id) => document.getElementById(id)!).map((one) => one.getAttribute("aria-label") ?? one.textContent)).toEqual(["Approve", "Ben", "300"]);
  });

  it("says of one that waits longer for how many days it does, and in full to who hears the page", async () => {
    const ago = (days: number): number => new Date().setHours(12, 0, 0, 0) - days * 86_400_000;
    await openAs(leading({ requests: [{ ...ofBen, at: ago(1) }, { ...ofCid, at: ago(4) }] }));
    const times = ["Ben", "Cid"].map((name) => row(name).querySelector("time")!);
    expect(times.map(({ textContent }) => textContent)).toEqual(["1d", "4d"]);
    expect(times.map((time) => time.getAttribute("aria-label"))).toEqual(["Yesterday", expect.stringMatching(/^\d+ \p{L}+( \d{4})?$/u)]);
  });

  it("is for a member seen as well, and only their own is theirs to take back", async () => {
    await openAs(asMember({ requests: [ofCid, ofBen], may: { save: false, request: false } }));
    expect(rows()).toEqual([row("Ben"), row("Cid")]);
    expect(row("Ben").textContent).toContain(t("waitingForLeader"));
    expect(row("Cid").textContent).toContain("The cup");
    expect([words(row("Ben")), words(row("Cid"))]).toEqual([[`${CARD_OF}Ben`, labels.cancel], [`${CARD_OF}Cid`]]);
    expect(all()).toBeNull();
    // How many wait is the leader's to know.
    expect(within(part()).getByRole("heading").textContent).toBe("Requests");
    server.slow = [200];
    press(button(labels.cancel, "Ben"));
    press(button(labels.cancel, "Ben"));
    await settle(600);
    expect(sent()).toEqual([["request/cancel", { requestId: ofBen.requestId }]]);
    expect(play.mock.calls).toEqual([["uiClick"]]);
  });

  it("has no place while there is nothing", async () => {
    await openAs(leading({ requests: [] }));
    expect(isThere()).toBe(false);
  });

  it("opens the card of who wants to join: they may be a stranger", async () => {
    await openAs(leading({ applicants: [person("Dan")] }));
    press(row("Dan").querySelector<HTMLElement>(".openPlayer")!);
    expect(screen.getByRole("dialog").textContent).toContain("Dan");
  });
});

describe("the leader's yes", () => {
  it("gives what was asked, once, however quickly it is pressed twice", async () => {
    await openAs(leading());
    server.slow = [200];
    const yes = button("Approve", "Ben");
    press(yes);
    expect(isOff(yes)).toBe(true);
    press(yes);
    await settle(600);
    expect(sent()).toEqual([["grant", { items: [{ requestId: ofBen.requestId, amount: 300 }] }]]);
    expect(play.mock.calls).toEqual([["uiClick"]]);
  });

  it("is the same one when it is pressed again after its answer was lost", async () => {
    await openAs(leading());
    server.fates = ["lost", "away"];
    press(button("Approve", "Ben"));
    await settle(2_500);
    expect(within(row("Ben")).getByRole("alert").textContent).toBe(t("noConnection"));
    press(button("Approve", "Ben"));
    await settle();
    expect(server.bank).toBe(-300);
  });

  it("is off where the bank has too little, with what is missing, and less can be given", async () => {
    await openAs(leading({ bank: 250 }));
    expect([isOff(button("Approve", "Ben")), isOff(button("Approve", "Cid"))]).toEqual([true, false]);
    expect(row("Ben").textContent).toContain("The bank has 50 too few");
    expect(row("Cid").textContent).not.toContain("too few");
    press(button("Approve", "Ben"));
    await settle();
    expect(server.came).toEqual([]);
    press(within(row("Ben")).getByRole("button", { name: `${t("lessInstead")}: Ben` }));
    expect(within(screen.getByRole("dialog")).getByRole<HTMLInputElement>("textbox").value).toBe("250");
  });

  it("counts what is on its way out of the bank already", async () => {
    await openAs(leading({ bank: 400 }));
    expect(isOff(button("Approve", "Cid"))).toBe(false);
    server.slow = [200];
    press(button("Approve", "Ben"));
    expect(isOff(button("Approve", "Cid"))).toBe(true);
    expect(row("Cid").textContent).toContain("The bank has 100 too few");
    press(button("Approve", "Cid"));
    await settle(600);
    expect(sent()).toHaveLength(1);
  });

  it("counts a gift to each as often as there are members", async () => {
    await openAs(leading({ bank: 500 }));
    press(screen.getByRole("button", { name: t("memberMore", { name: "Cid" }) }));
    press(screen.getByRole("menuitem", { name: t("giveCoins") }));
    const gift = within(screen.getByRole("dialog"));
    press(gift.getByRole("button", { name: t("toEach") }));
    press(gift.getByRole("button", { name: "100" }));
    server.slow = [200];
    press(gift.getByRole("button", { name: "Give 100" }));
    expect(row("Ben").textContent).toContain("The bank has 100 too few");
    expect(isOff(button("Approve", "Ben"))).toBe(true);
    await settle(600);
  });

  it("is counted once when the bank shows it before its answer is here", async () => {
    await openAs(leading({ bank: 500 }), { isOnLine: true });
    goOnLine();
    server.slow = [400];
    press(button("Approve", "Ben"));
    await become(leading({ bank: 200, requests: [ofCid] }));
    expect(isOff(button("Approve", "Cid"))).toBe(false);
    await settle(700);
  });

  it("is off while the bank gives nothing out, and the bank says why; a no is still theirs", async () => {
    await openAs(leading({ may: { save: false, pay: false, disband: true, takeBack: false } }));
    expect(isOff(button("Approve", "Ben"))).toBe(true);
    expect(all()).toBeNull();
    expect(within(row("Ben")).queryByRole("button", { name: /^Give less/u })).toBeNull();
    expect(screen.getByRole("region", { name: t("bank") }).textContent).toContain(t("payoutsPaused"));
    press(button("Decline", "Ben"));
    expect(screen.getByRole("dialog", { name: t("declineTitle", { name: "Ben" }) })).toBeTruthy();
  });

  it("that is refused says why where it was pressed, until the next press", async () => {
    await openAs(leading());
    server.fates = [{ refused: { error: "wallet_full", walletFull: { name: "Ben", room: 7 } } }];
    press(button("Approve", "Ben"));
    await settle();
    expect(within(row("Ben")).getByRole("alert").textContent).toBe("Ben can take at most 7 more.");
    press(button("Approve", "Cid"));
    await settle();
    expect(within(part()).queryByRole("alert")).toBeNull();
  });

  it("that is refused is forgotten with the answer to somebody who wants to join as well", async () => {
    await openAs(leading({ applicants: [person("Dan")] }));
    server.fates = ["insufficient_bank", "waits"];
    press(button("Approve", "Ben"));
    await settle();
    expect(within(row("Ben")).getByRole("alert").textContent).toBe(t("refusedBank"));
    press(button("Accept", "Dan"));
    await settle();
    expect(within(part()).getAllByRole("alert").map(({ textContent }) => textContent)).toEqual([t("refusedTheyWait", { name: "Dan" })]);
  });

  it("that came too late says so also when the row is gone", async () => {
    await openAs(leading());
    server.fates = ["gone"];
    server.mine = leading({ requests: [ofCid] });
    press(button("Approve", "Ben"));
    await settle();
    expect(rows()).toHaveLength(1);
    expect(within(part()).getByRole("alert").textContent).toBe(t("refusedGone"));
  });
});

describe("one yes for all", () => {
  it("says the sum and what is left, and gives each what they asked for", async () => {
    await openAs(leading());
    expect(all()!.getAttribute("title")).toBe("Approve all: 500");
    expect(part().querySelector("header")!.textContent).toBe("Requests2All500Left after 500");
    server.slow = [200];
    press(all()!);
    expect([isOff(all()!), isOff(button("Approve", "Ben")), isOff(button("Decline", "Cid"))]).toEqual([true, true, true]);
    press(all()!);
    press(button("Approve", "Cid"));
    await settle(600);
    expect(within(part()).getByRole("status").textContent).toBe("Approved: 500");
    expect(sent()).toEqual([["grant", { items: [{ requestId: ofBen.requestId, amount: 300 }, { requestId: ofCid.requestId, amount: 200 }] }]]);
  });

  it("is off when the bank has too little for all, with what is missing, though it has enough for each", async () => {
    await openAs(leading({ bank: 450 }));
    expect(isOff(all()!)).toBe(true);
    expect(part().querySelector("header")!.textContent).toContain("The bank has 50 too few");
    expect(isOff(button("Approve", "Ben"))).toBe(false);
    press(all()!);
    await settle();
    expect(server.came).toEqual([]);
  });

  it("is not there for one alone: that one says what is left", async () => {
    await openAs(leading({ requests: [ofBen] }));
    expect(all()).toBeNull();
    expect(part().querySelector("header")!.textContent).toBe("Requests1Left after 700");
  });

  it("that is refused says whom it is about", async () => {
    await openAs(leading());
    server.fates = [{ refused: { error: "wallet_full", walletFull: { name: "Cid", room: 7 } } }];
    press(all()!);
    await settle();
    expect(within(part()).getByRole("alert").textContent).toBe("Cid can take at most 7 more.");
  });
});

describe("under the leader's hand", () => {
  const late = { ...wants("Eve", 900), requestId: "late" };

  it("nothing moves and no sum grows: a yes to 500 is none to 1,400", async () => {
    await openAs(leading({ bank: 5_000 }), { isOnLine: true });
    goOnLine();
    point();
    await become(leading({ bank: 5_000, requests: [late, ofBen, ofCid] }));
    expect(rows().map((one) => one.querySelector(".tmAskName")!.firstElementChild!.textContent)).toEqual(["Ben", "Cid"]);
    expect(all()!.getAttribute("title")).toBe("Approve all: 500");
    press(all()!);
    await settle();
    expect(sent()).toEqual([["grant", { items: [expect.objectContaining({ amount: 300 }), expect.objectContaining({ amount: 200 })] }]]);
    // The hand is still, and what came meanwhile takes its place.
    await settle(3_100);
    expect(rows().map((one) => one.querySelector(".tmAskName")!.firstElementChild!.textContent)).toEqual(["Eve", "Ben", "Cid"]);
  });

  it("a row that was answered stays, and says what became of it, so that the next one is not where it was", async () => {
    await openAs(leading({ applicants: [person("Dan")] }), { isOnLine: true });
    goOnLine();
    point();
    server.mine = leading({ requests: [ofCid] });
    press(button("Approve", "Ben"));
    await settle();
    expect(rows().map((one) => one.textContent)).toEqual(["Dan", expect.stringMatching(/^Ben.*Approved$/u), expect.stringMatching(/^Cid/u)]);
    expect(within(rows()[1]!).queryAllByRole("button")).toEqual([]);
    expect(within(part()).getByRole("status").textContent).toBe("Ben: Approved");
    await settle(3_100);
    expect(rows()).toHaveLength(1);
  });

  it("a leader who takes a second and a half for each of them is heard every time: what was answered stays where it is", async () => {
    await openAs(leading({ requests: [ofBen, ofCid, wants("Eve", 100)] }), { isOnLine: true });
    goOnLine();
    for (const [name, left] of [["Ben", ["Cid", "Eve"]], ["Cid", ["Eve"]], ["Eve", []]] as const) {
      point();
      press(button("Approve", name));
      await become(leading({ requests: left.map((one) => wants(one, one === "Cid" ? 200 : 100)) }));
      await settle(1_150);
      expect(rows()).toHaveLength(3);
    }
    expect(sent()).toHaveLength(3);
  });

  it("a request that somebody else has ended says how", async () => {
    await openAs(leading(), { isOnLine: true });
    goOnLine();
    point();
    tell({ type: "SOCIAL_TEAM_REQUEST", requestId: ofBen.requestId, state: "cancelled", notice: false });
    await become(leading({ requests: [ofCid] }));
    expect(rows()[0]!.textContent).toMatch(/^Ben.*Cancelled$/u);
  });

  it("a press right after the rows have moved does nothing: it was meant for what stood there", async () => {
    await openAs(leading({ bank: 5_000 }), { isOnLine: true });
    goOnLine();
    server.mine = leading({ bank: 5_000, requests: [late, ofBen, ofCid] });
    tell({ type: "SOCIAL_TEAM_CHANGED", what: "applications", applicant: null });
    await vi.waitFor(() => expect(rows()).toHaveLength(3));
    press(button("Approve", "Eve"));
    press(all()!);
    expect(server.came).toEqual([]);
    await settle(650);
    press(button("Approve", "Eve"));
    await settle();
    expect(sent()).toEqual([["grant", { items: [{ requestId: "late", amount: 900 }] }]]);
  });

  it("nor does a press right after a line in a row above has moved it", async () => {
    await openAs(leading({ bank: 5_000 }), { isOnLine: true });
    goOnLine();
    server.mine = leading({ bank: 250 });
    tell({ type: "SOCIAL_TEAM_CHANGED", what: "applications", applicant: null });
    await vi.waitFor(() => expect(row("Ben").textContent).toContain("too few"));
    press(button("Approve", "Cid"));
    expect(server.came).toEqual([]);
    await settle(650);
    press(button("Approve", "Cid"));
    expect(server.came).toHaveLength(1);
    await settle();
  });

  it("the keyboard stays with the requests when its row is gone, and on nobody else's yes", async () => {
    await openAs(leading());
    server.mine = leading({ requests: [ofCid] });
    act(() => button("Approve", "Ben").focus());
    press(button("Approve", "Ben"));
    await settle();
    expect(rows()).toHaveLength(1);
    expect(document.activeElement).toBe(part());
  });

  it("the empty list goes when the keyboard goes on to something else, but not to a window of its own", async () => {
    await openAs(leading({ requests: [ofBen] }), { isOnLine: true });
    goOnLine();
    act(() => button("Decline", "Ben").focus());
    press(button("Decline", "Ben"));
    const why = within(screen.getByRole("dialog")).getByRole("textbox");
    act(() => why.focus());
    await become(leading({ requests: [] }));
    expect(part().textContent).toContain(t("noRequests"));
    act(() => part().focus());
    act(() => screen.getByRole("button", { name: t("take") }).focus());
    expect(isThere()).toBe(false);
  });
});

describe("the leader's no", () => {
  const window = (): HTMLElement => screen.getByRole("dialog", { name: t("declineTitle", { name: "Ben" }) });
  const decline = (): HTMLElement => within(window()).getByRole("button", { name: t("decline") });

  it("asks for a reason that may be left out, and is one press then", async () => {
    await openAs(leading());
    press(button("Decline", "Ben"));
    expect(server.came).toEqual([]);
    expect(window().textContent).toContain("300");
    server.slow = [200];
    press(decline());
    // What is written after the press is none of it.
    act(() => void fireEvent.change(within(window()).getByRole("textbox"), { target: { value: "Later" } }));
    press(decline());
    await settle(600);
    expect(sent()).toEqual([["decline", { requestId: ofBen.requestId }]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("takes the reason along", async () => {
    await openAs(leading());
    press(button("Decline", "Ben"));
    act(() => void fireEvent.change(within(window()).getByRole("textbox", { name: t("declineWhy") }), { target: { value: "  After the cup " } }));
    press(decline());
    await settle();
    expect(sent()).toEqual([["decline", { requestId: ofBen.requestId, reason: "After the cup" }]]);
  });

  it("closes by itself when the request is over", async () => {
    await openAs(leading(), { isOnLine: true });
    goOnLine();
    press(button("Decline", "Ben"));
    await become(leading({ requests: [ofCid] }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("to who wants to join is one press, and so is the yes", async () => {
    await openAs(leading({ applicants: [person("Dan"), person("Eve")] }));
    press(button("Decline", "Dan"));
    press(button("Accept", "Eve"));
    await settle();
    expect(sent()).toEqual([["applications/answer", { player: keyOf("Dan"), accept: false }], ["applications/answer", { player: keyOf("Eve"), accept: true }]]);
  });

  it("is all that is left for who wants to join a full team, and it says so", async () => {
    const ten = Array.from({ length: TEAM_CONFIG.maxMembers }, (_, nth) => ({ ...asLeader().members[nth === 0 ? 0 : 1]!, player: person(nth === 0 ? "Ann" : `M${nth}`) }));
    await openAs(leading({ applicants: [person("Dan")], members: ten }));
    expect(isOff(button("Accept", "Dan"))).toBe(true);
    expect(row("Dan").textContent).toContain(t("refusedFull"));
    press(button("Accept", "Dan"));
    expect(server.came).toEqual([]);
    press(button("Decline", "Dan"));
    await settle();
    expect(sent()).toHaveLength(1);
  });

  it("to one of two who want the last place is not said for the player: the second yes waits for the first", async () => {
    const nine = Array.from({ length: TEAM_CONFIG.maxMembers - 1 }, (_, nth) => ({ ...asLeader().members[nth === 0 ? 0 : 1]!, player: person(nth === 0 ? "Ann" : `M${nth}`) }));
    await openAs(leading({ applicants: [person("Dan"), person("Eve")], members: nine }));
    server.slow = [200];
    press(button("Accept", "Dan"));
    press(button("Accept", "Eve"));
    await settle(600);
    expect(sent()).toHaveLength(1);
  });
});

describe("whoever asked", () => {
  const mine = (more: Parameters<typeof asMember>[0] = {}) => asMember({ requests: [ofBen, ofCid], may: { save: false, request: false }, ...more });
  const ended = async (news: Partial<social.ServerMessage>): Promise<void> => {
    await openAs(mine(), { isOnLine: true });
    goOnLine();
    tell({ type: "SOCIAL_TEAM_REQUEST", requestId: ofBen.requestId, notice: false, ...news } as social.ServerMessage);
    await become(mine({ requests: [ofCid], may: { save: false, request: true } }));
    // Longer than a hand would hold the row.
    await settle(3_100);
  };

  it("reads that it was declined, and why, until they put it away", async () => {
    await ended({ state: "declined", answer: "After the cup" });
    expect(row("Ben").textContent).toMatch(/300.*Declined.*After the cup/u);
    expect(words(row("Ben"))).toEqual([`${CARD_OF}Ben`, labels.close]);
    // It goes at once, though the hand is there.
    point();
    press(button(labels.close, "Ben"));
    expect(rows()).toHaveLength(1);
  });

  it.each([
    ["all of it", 300, "Approved"],
    ["less than they asked for", 120, "Approved: 120"]
  ])("reads that they got %s", async (_what, granted, said) => {
    await ended({ state: "approved", granted });
    expect(row("Ben").textContent).toMatch(new RegExp(`${said}$`, "u"));
  });

  it("reads that nobody answered in time", async () => {
    await ended({ state: "expired" });
    expect(row("Ben").textContent).toContain("Expired");
  });

  it("reads nothing of what they took back themselves, nor of what became of others'", async () => {
    await ended({ state: "cancelled" });
    expect(rows()).toHaveLength(1);
    tell({ type: "SOCIAL_TEAM_REQUEST", requestId: ofCid.requestId, state: "declined", answer: null, notice: false });
    await become(mine({ requests: [] }));
    await settle(3_100);
    expect(isThere()).toBe(false);
  });

  it("reads of the last one no more once they ask again", async () => {
    await ended({ state: "declined", answer: null });
    await become(mine({ requests: [{ ...ofBen, requestId: "again" }, ofCid] }));
    expect(rows()).toHaveLength(2);
    expect(row("Ben").textContent).toContain(t("waitingForLeader"));
  });
});
