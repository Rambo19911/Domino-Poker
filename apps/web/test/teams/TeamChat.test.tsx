// @vitest-environment happy-dom
import type { KeptChat, MyTeam, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { SwitchBoard } from "../../lib/switches/SwitchBoard";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { inView, layOut, scrollTo } from "../social/fakeLayout";
import { asLeader, asMember, NOW, person, wants } from "./answers";
import { onClose, openLayer as open, settle, type Setup } from "./openLayer";
import { server, startServer, type Fate } from "./server";

/** The chat of a team, as its members see it: what they write to each other, what has happened, and who asks for coins. */

const t = teamTexts("en");
const labels = getAppStrings("en");
type Line = social.TeamLine;

/** Every test has a team of its own: what somebody has begun to write stays in the page. */
let teams = 0;
const team = (): string => `team-${teams}`;
const openAs = async (who: "Ann" | "Ben" | "Cid", chat: Partial<KeptChat> = {}, { mine, ...setup }: Partial<Setup> & { readonly mine?: Partial<MyTeam> } = {}) => {
  server.mine = { ...(who === "Ann" ? asLeader({ applicants: [] }) : asMember()), teamId: team(), ...mine } as MyTeam;
  server.chat = { lines: [], requests: [], readSeq: chat.lines?.at(-1)?.seq ?? 0, ...chat };
  const page = await open({ who, isOnLine: true, ...setup });
  act(() => void StubSocket.last.up());
  return page;
};
/** Behind another tab of a phone it is there, and has no name for whoever hears the page. */
const part = (): HTMLElement => document.querySelector<HTMLElement>(".tmChat")!;
const row = (seq: number): HTMLElement => part().querySelector<HTMLElement>(`[data-seq="${seq}"]`)!;
const drawn = (): readonly number[] => [...part().querySelectorAll<HTMLElement>("[data-seq]")].map(({ dataset }) => Number(dataset.seq));
const signs = (seq: number): readonly string[] => [...row(seq).querySelectorAll(".yesNo")].map((one) => one.getAttribute("title")!);
const sign = (seq: number, word: string): HTMLElement => within(row(seq)).getByTitle(word);
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const field = (): HTMLInputElement => within(part()).getByRole<HTMLInputElement>("textbox", { hidden: true });
const write = (text: string): void => {
  fireEvent.change(field(), { target: { value: text } });
  act(() => void fireEvent.submit(field().form!));
};
const tell = (message: object): void => act(() => StubSocket.last.emit(message));
const nothingWaits = { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 };
const lineOpens = (team = 0): void => tell({ type: "SOCIAL_STATE", now: 1, online: [], unread: { ...nothingWaits, team } });
const hear = (line: Line, unread?: number): void => tell({ type: "SOCIAL_TEAM_LINE", line, notice: false, ...(unread === undefined ? {} : { unread: { team: unread, teamRequests: 0 } }) });
const came = (path: string): readonly object[] => server.came.filter((one) => one.path === path).map(({ body }) => body);
const chatAsked = (): number => server.asked.filter((address) => address === "chat").length;

const who = (name: string) => ({ u: person(name).u, name });
const says = (seq: number, name: string, text = `words ${seq}`): Line => ({ seq, at: NOW, kind: "text", author: person(name), text });
const ofBen = wants("Ben", 300);
const benAsks = (seq = 1): Line => ({ seq, at: NOW, kind: "request", player: who("Ben"), requestId: ofBen.requestId, amount: 300, reason: "The cup" });
const outcome = (state: KeptChat["requests"][number]["state"], more: { readonly granted?: number; readonly answer?: string } = {}): KeptChat["requests"] => [{ requestId: ofBen.requestId, state, granted: null, answer: null, ...more }];
const asks = { lines: [benAsks()], requests: outcome("open") };
const waiting = { mine: { requests: [ofBen] } };
/** A press does nothing until the lines have stood still for so long. */
const rest = (): Promise<void> => settle(620);
const ended = (end: object): void => tell({ type: "SOCIAL_TEAM_REQUEST", requestId: ofBen.requestId, notice: false, ...end });

beforeEach(() => {
  teams += 1;
  startServer();
  stubSockets();
  layOut();
  onClose.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("a request for coins in the chat", () => {
  it("has a cross and a tick for the leader and none for the others, and says to all the same when it is answered", async () => {
    const after: string[] = [];
    for (const [reader, theirs] of [["Ann", [t("decline"), t("approve")]], ["Cid", []], ["Ben", [labels.cancel]]] as const) {
      await openAs(reader, asks, waiting);
      expect(row(1).textContent).toMatch(/Ben.*asks for.*300.*The cup/u);
      expect(signs(1)).toEqual(theirs);
      ended({ state: "approved", granted: 200 });
      expect(signs(1)).toEqual([]);
      after.push(row(1).querySelector("[data-end]")!.textContent!);
      cleanup();
    }
    expect(after).toEqual(["Approved: 200", "Approved: 200", "Approved: 200"]);
  });

  it("is answered by the leader's tick with what was asked, once, and says so also without the line", async () => {
    await openAs("Ann", asks, waiting);
    await rest();
    server.slow = [30];
    press(sign(1, t("approve")));
    press(sign(1, t("approve")));
    expect(sign(1, t("approve")).getAttribute("aria-disabled")).toBe("true");
    await settle(60);
    expect(came("grant")).toEqual([expect.objectContaining({ teamId: team(), items: [{ requestId: ofBen.requestId, amount: 300 }] })]);
    expect([signs(1), row(1).querySelector("[data-end]")!.textContent]).toEqual([[], t("requestApproved")]);
  });

  it("is declined in the window that asks why, and only whoever asked reads the reason", async () => {
    await openAs("Ann", asks, waiting);
    await rest();
    press(sign(1, t("decline")));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Later" } });
    press(within(dialog).getByRole("button", { name: t("decline") }));
    await settle(20);
    expect(came("decline")).toEqual([expect.objectContaining({ requestId: ofBen.requestId, reason: "Later" })]);
    expect(row(1).textContent).toContain(t("requestDeclined"));
    expect(row(1).textContent).not.toContain("Later");
    cleanup();
    await openAs("Ben", asks, waiting);
    ended({ state: "declined", answer: "Later" });
    expect(row(1).textContent).toMatch(/Later.*Declined/u);
  });

  it("is for the leader the way to give less, and says what the bank has too few", async () => {
    await openAs("Ann", asks, { mine: { requests: [ofBen], bank: 200 } });
    expect(row(1).textContent).toContain(t("bankMissing", { missing: 100 }));
    expect(sign(1, t("approve")).getAttribute("aria-disabled")).toBe("true");
    await rest();
    press(within(row(1)).getByRole("button", { name: `${t("lessInstead")}: Ben` }));
    expect(screen.getByRole("dialog").textContent).toContain("Ben");
    cleanup();
    await openAs("Cid", asks, { mine: { requests: [ofBen], bank: 200 } });
    expect(row(1).textContent).not.toContain(t("bankMissing", { missing: 100 }));
    expect(within(row(1)).queryByRole("button", { name: /Give less/u })).toBeNull();
  });

  it("says on the card why the press was not done", async () => {
    await openAs("Ann", asks, waiting);
    await rest();
    server.fates = ["insufficient_bank"];
    press(sign(1, t("approve")));
    await settle(20);
    expect(within(row(1)).getByRole("alert").textContent).toBe(t("refusedBank"));
    expect(signs(1).length).toBe(2);
  });

  it("does nothing for a moment after the lines have moved under the hand", async () => {
    await openAs("Ann", asks, waiting);
    await rest();
    hear(says(2, "Cid"));
    press(sign(1, t("approve")));
    await settle(20);
    expect(came("grant")).toEqual([]);
    await rest();
    press(sign(1, t("approve")));
    await settle(20);
    expect(came("grant").length).toBe(1);
  });

  it.each([
    [outcome("approved", { granted: 300 }), "Approved"],
    [outcome("approved", { granted: 100 }), "Approved: 100"],
    [outcome("declined", { answer: "Not today" }), "Declined"],
    [outcome("cancelled"), "Cancelled"],
    [outcome("expired"), "Expired"],
    // The account is gone, and with it what it asked for.
    [[], undefined]
  ])("says how it ended to whoever opens the page later: %j", async (requests, words) => {
    await openAs("Ben", { lines: [benAsks()], requests }, { mine: { requests: [] } });
    expect(row(1).querySelector("[data-end]")?.textContent).toBe(words);
    expect(signs(1)).toEqual([]);
    expect(row(1).textContent!.includes("Not today")).toBe(words === "Declined");
  });

  it("does not wait again when an answer that was late still says so", async () => {
    await openAs("Ann", asks, waiting);
    server.waits = [50];
    lineOpens();
    ended({ state: "cancelled" });
    await settle(80);
    expect(row(1).textContent).toContain(t("requestCancelled"));
  });
});

describe("what has happened", () => {
  it("stands between the words of the members in the reader's language, and a kind of a later release is passed over", async () => {
    const lines = [{ seq: 1, at: NOW, kind: "created", player: who("Ann") }, says(2, "Cid"), { seq: 3, at: NOW, kind: "later" }, { seq: 4, at: NOW, kind: "deposit", player: who("Ben"), amount: 500 }] as readonly Line[];
    await openAs("Ann", { lines }, { locale: "lv" });
    const chat = screen.getByRole("region", { name: teamTexts("lv")("chat") });
    expect([...chat.querySelectorAll("[data-seq]")].map((one) => one.textContent)).toEqual(["Ann izveidoja komandu15:00", expect.stringContaining("words 2"), "Ben iemaksāja bankā 50015:00"]);
  });

  it.each(["Ann", "Cid"] as const)("is new to %s when the house has changed the name, and is read once it is seen", async (reader) => {
    const lines = [says(1, "Ben"), { seq: 2, at: NOW, kind: "renamed" }] as readonly Line[];
    await openAs(reader, { lines, readSeq: 1 });
    expect(row(2).textContent).toContain(t("eventChanged"));
    expect(row(2).previousElementSibling!.textContent).toBe(t("newLines"));
    expect(came("chat/read")).toEqual([{ teamId: team(), seq: 2 }]);
  });
});

describe("who writes", () => {
  it("has the picture and the name they have now, also when they leave meanwhile; without an account neither", async () => {
    const left = { seq: 4, at: NOW, kind: "request", player: { u: null, name: "Eve" }, requestId: "r", amount: 1, reason: "a" } as const;
    // Dan has left before, and only his own line has his picture; Ben has written nothing, and his is among the members.
    const lines: readonly Line[] = [says(1, "Dan"), { ...says(2, "x"), author: null } as Line, benAsks(3), left];
    await openAs("Ann", { lines });
    expect(screen.queryByText("Ben", { selector: ".tmMembers *" })).not.toBeNull();
    const look = () => [1, 2, 3, 4].map((seq) => [row(seq).querySelector("b")!.textContent, row(seq).querySelectorAll("img").length]);
    const seen = [["Dan", 1], [t("formerMember"), 0], ["Ben", 1], ["Eve", 0]];
    expect(look()).toEqual(seen);
    const all = asLeader();
    // Somebody new has Ben's place.
    server.mine = { ...all, teamId: team(), members: all.members.map((mate) => (mate.player.name === "Ben" ? { ...mate, player: person("Fay") } : mate)) };
    tell({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: null });
    await vi.waitFor(() => expect(screen.queryByText("Ben", { selector: ".tmMembers *" })).toBeNull(), 3_000);
    expect(look()).toEqual(seen);
  });
});

describe("what one writes", () => {
  const texts = (): readonly string[] => drawn().map((seq) => row(seq).querySelector(".talkWords")!.textContent!);

  it("is there with the answer, and once when the line brings it too", async () => {
    await openAs("Ben", { lines: [says(1, "Ann")] });
    write(" hello ");
    expect(field().value).toBe("");
    await settle();
    expect(texts()).toEqual(["words 1", "hello"]);
    hear(server.chat!.lines[1]!);
    expect(texts()).toEqual(["words 1", "hello"]);
    expect(came("chat")).toEqual([{ teamId: team(), pressId: expect.any(String), text: "hello" }]);
  });

  it("is there once when the answer was lost", async () => {
    await openAs("Ben", { lines: [says(1, "Ann")] });
    server.fates = ["lost"];
    write("hello");
    await settle(1_100);
    expect(texts()).toEqual(["words 1", "hello"]);
    const [first, again] = came("chat");
    expect(again).toEqual(first);
    expect(field().value).toBe("");
  });

  it("is back in the field when there is no connection, and gone from it when it had come after all", async () => {
    await openAs("Ben", { lines: [says(1, "Ann")] });
    server.fates = ["lost", "lost"];
    write("hello");
    await settle(1_100);
    expect([texts(), field().value]).toEqual([["words 1"], "hello"]);
    expect(screen.getByRole("alert").textContent).toBe(t("noConnection"));
    lineOpens();
    await settle();
    expect([texts(), field().value]).toEqual([["words 1", "hello"], ""]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([[429, "tooFast"], ["not_member", "refusedNotMember"], ["switched_off", "teamsOff"], [400, "failed"], [401, "logInAgain"]] as const satisfies readonly (readonly [Fate, string])[])("is back in the field when the server says %s, with why", async (fate, why) => {
    await openAs("Ben", { lines: [says(1, "Ann")] });
    server.fates = [fate];
    write("hello");
    await settle();
    expect([texts(), field().value, screen.getByRole("alert").textContent]).toEqual([["words 1"], "hello", t(why)]);
  });
});

describe("what the others write", () => {
  it("comes by the line, and a hole in it is asked for", async () => {
    await openAs("Ben", { lines: [says(1, "Ann")] });
    const first = row(1);
    hear(says(2, "Ann"));
    expect([drawn(), chatAsked()]).toEqual([[1, 2], 1]);
    server.chat = { lines: [1, 2, 3, 4].map((seq) => says(seq, "Ann")), requests: [], readSeq: 2 };
    hear(says(4, "Ann"));
    expect(drawn()).toEqual([1, 2]);
    await settle();
    expect([drawn(), chatAsked()]).toEqual([[1, 2, 3, 4], 2]);
    expect(row(1)).toBe(first);
  });

  it("is asked for when the line opens again, and what comes meanwhile is not lost", async () => {
    await openAs("Ben", { lines: [says(1, "Ann"), says(2, "Ann")] });
    server.waits = [40];
    lineOpens();
    hear(says(3, "Ann"));
    expect(drawn()).toEqual([1, 2, 3]);
    await settle(70);
    expect([drawn(), chatAsked()]).toEqual([[1, 2, 3], 2]);
  });

  it("is asked for once more when it came before the first answer", async () => {
    // The first question is of the team, the second of its chat.
    server.waits = [0, 40];
    await openAs("Ben", { lines: [says(1, "Ann")] });
    expect(drawn()).toEqual([]);
    server.chat = { lines: [says(1, "Ann"), says(2, "Ann")], requests: [], readSeq: 0 };
    hear(says(2, "Ann"));
    await settle(60);
    expect(drawn()).toEqual([1, 2]);
  });

  it("does not come: the page says so, and asks again when it is told to", async () => {
    await openAs("Ben");
    cleanup();
    teams += 1;
    server.mine = { ...asMember(), teamId: team() };
    server.chat = null;
    await open({ who: "Ben" });
    expect(within(part()).getByRole("alert").textContent).toBe(t("noConnection"));
    expect(screen.queryByText(t("chatEmpty"))).toBeNull();
    server.chat = { lines: [says(1, "Ann")], requests: [], readSeq: 1 };
    press(within(part()).getByRole("button", { name: labels.leaderboardRetry }));
    await settle();
    expect(drawn()).toEqual([1]);
    expect(within(part()).queryByRole("alert")).toBeNull();
  });
});

describe("where the reader is", () => {
  const forty = Array.from({ length: 40 }, (_, nth) => says(nth + 1, "Ann"));

  it("opens where they stopped reading, and tells the server how far they have seen", async () => {
    await openAs("Ben", { lines: forty, readSeq: 10 });
    expect(inView()[0]).toBe(11);
    expect(row(11).previousElementSibling!.textContent).toBe(t("newLines"));
    expect(came("chat/read")).toEqual([{ teamId: team(), seq: 19 }]);
  });

  it("is told again to a server that has not heard of it", async () => {
    server.fates = [500];
    await openAs("Ben", { lines: forty, readSeq: 39 });
    expect(came("chat/read")).toEqual([{ teamId: team(), seq: 40 }]);
    lineOpens();
    await settle();
    expect(came("chat/read").length).toBe(2);
    server.chat = { ...server.chat!, readSeq: 40 };
    lineOpens();
    await settle();
    expect(came("chat/read").length).toBe(2);
  });

  it("stays at their line when a card above is answered", async () => {
    await openAs("Ben", { lines: [benAsks(), ...forty.slice(1)], requests: outcome("open") }, waiting);
    scrollTo(1_030);
    const before = inView();
    ended({ state: "approved", granted: 300 });
    expect(inView()).toEqual(before);
  });
});

describe("the sign that translates", () => {
  const translating = async (off: readonly ("privateTranslate")[] = []) => {
    const switches = new SwitchBoard(async () => []);
    switches.told([...off]);
    await openAs("Ann", { lines: [says(1, "Ben", "labrīt"), benAsks(2)], requests: outcome("open") }, { ...waiting, switches });
  };
  const icon = (seq: number): HTMLElement | null => within(row(seq)).queryByRole("button", { name: labels.mpTranslateMessage });

  it("asks by the number of the line for the page's language, for words and for a reason", async () => {
    await translating();
    press(icon(1)!);
    press(icon(2)!);
    await settle();
    expect(came("chat/translate")).toEqual([1, 2].map((seq) => ({ teamId: team(), seq, targetLanguage: labels.localeCode })));
    expect(row(1).textContent).toContain(`labrīt (${labels.localeCode})`);
    expect(row(2).textContent).toContain(`The cup (${labels.localeCode})`);
  });

  it("says that it failed, whatever the reason", async () => {
    await translating();
    server.fates = [429];
    press(icon(1)!);
    await settle();
    expect(row(1).textContent).toContain(labels.mpTranslationFailed);
  });

  it("is not there while it is switched off", async () => {
    await translating(["privateTranslate"]);
    expect([icon(1), icon(2)]).toEqual([null, null]);
  });
});

describe("on a phone, where each part has a tab", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  });
  const go = (name: string): void => press(screen.getByRole("tab", { name }));
  const tabs = (): HTMLElement => screen.getByRole("tablist");

  it("goes on behind the other tabs, and its tab says that something new is there until it is seen", async () => {
    await openAs("Ben", { lines: [says(1, "Ann")] });
    lineOpens();
    fireEvent.change(field(), { target: { value: "half a" } });
    expect(tabs().className).not.toContain("tmChatWaits");
    go(t("bank"));
    expect(part().hidden).toBe(true);
    hear(says(2, "Ann"), 1);
    expect(tabs().className).toContain("tmChatWaits");
    expect(tabs().getAttribute("aria-label")).toBe(`Owls. ${t("tabChat")}: ${t("newBelow", { count: 1 })}`);
    go(t("tabChat"));
    expect(tabs().className).not.toContain("tmChatWaits");
    expect([drawn(), field().value, part().hidden]).toEqual([[1, 2], "half a", false]);
  });
});

describe("the emoji", () => {
  it("are closed by Escape, and the screen behind them stays", async () => {
    await openAs("Ben");
    press(screen.getByRole("button", { name: labels.mpEmojiPicker }));
    expect(screen.queryByRole("listbox")).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
