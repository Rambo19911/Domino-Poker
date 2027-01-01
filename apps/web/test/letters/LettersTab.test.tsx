// @vitest-environment happy-dom
import { LETTERS_CONFIG, type Letters, type LettersFrom, type MayWrite, type PublicKey, type Reported, type social } from "@domino-poker/shared";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { letterTexts } from "../../lib/letters/texts";
import { isTalkOnScreen } from "../../lib/notices/talkOnScreen";
import { here, listsOf, news, onPhone, open, person, server, settle, state, stubMedia, tell } from "../friends/friendsWindow";
import { keyOf } from "../publicKey";

/** The tab Letters as a player uses it: the talks, one of them open, and the people of today's tables. */

const NOW = Date.now();
const letter = (seq: number, text: string, mine = false): social.Letter => ({ seq, at: NOW - 60_000 + seq, mine, text });

/** The server of letters, by the names of the others. */
const post = {
  talks: {} as Record<string, readonly social.Letter[]>,
  /** How far the player has read. */
  read: {} as Record<string, number>,
  /** Of a talk that is not simply open. */
  states: {} as Record<string, social.ThreadRow["state"]>,
  /** Where the player may not simply write. */
  may: {} as Record<string, MayWrite>,
  from: "all" as LettersFrom,
  reports: "reported" as Reported["answer"],
  met: [] as readonly string[],
  /** What the next letter, answer, choice or report comes to, if it does not go. */
  refuses: null as { readonly status: number; readonly error: string } | null,
  isAway: false,
  sent: [] as (readonly [path: string, body: unknown])[]
};
const nameOf = (key: unknown): string => [...Object.keys(post.talks), ...post.met, "Ben", "Anna", "Carl"].find((name) => keyOf(name) === key)!;
const thread = (name: string): social.ThreadRow => {
  const letters = post.talks[name]!;
  const { seq: _seq, ...last } = letters.at(-1)!;
  const readSeq = post.read[name] ?? 0;
  return { id: `talk-${name}`, with: person(name), state: post.states[name] ?? "open", last, unread: letters.filter(({ seq, mine }) => !mine && seq > readSeq).length, readSeq };
};
const lists = (): Letters => {
  const all = Object.keys(post.talks).map(thread).sort((a, b) => b.last.at - a.last.at);
  return { threads: all.filter(({ state }) => state === "open" || state === "waits"), requests: all.filter(({ state }) => state === "asks"), from: post.from };
};
const unread = () => ({ letters: lists().threads.reduce((sum, one) => sum + one.unread, 0), requests: lists().requests.length });

function answer(path: string, body: unknown): Response | null {
  if (body !== null) post.sent.push([path, body]);
  if (post.isAway) return null;
  const asked = body as { readonly to: PublicKey; readonly text: string; readonly threadId: string; readonly seq: number; readonly targetLanguage: string; readonly accept: boolean; readonly from: LettersFrom };
  if (path === "") return Response.json(lists());
  if (path === "/met") return Response.json({ met: post.met.map(person) });
  if (path.startsWith("/with/")) {
    const [key, before] = path.slice("/with/".length).split("?before=");
    const name = nameOf(key);
    const letters = post.talks[name] ?? [];
    const isThere = letters.length > 0 && post.states[name] !== "gone";
    return Response.json({ thread: isThere ? thread(name) : null, letters: isThere ? letters.filter(({ seq }) => before === undefined || seq < Number(before)).slice(-LETTERS_CONFIG.pageLetters) : [], may: post.may[name] ?? "open" });
  }
  if (path !== "/read" && path !== "/translate" && post.refuses !== null) return Response.json({ error: post.refuses.error }, { status: post.refuses.status });
  if (path === "/settings") {
    post.from = asked.from;
    return Response.json({ from: post.from });
  }
  if (path === "/send") {
    const name = nameOf(asked.to);
    const said = letter((post.talks[name]?.at(-1)?.seq ?? 0) + 1, asked.text, true);
    post.talks[name] = [...(post.talks[name] ?? []), said];
    if (post.may[name] === "request") [post.states[name], post.may[name]] = ["waits", "waits"];
    return Response.json({ letter: said, thread: thread(name) });
  }
  const name = asked.threadId.slice("talk-".length);
  if (path === "/read") {
    post.read[name] = asked.seq;
    return Response.json({ thread: thread(name) });
  }
  if (path === "/report") return Response.json({ answer: post.reports });
  if (path === "/answer") {
    // Only the first answer counts.
    if (post.states[name] === "asks") post.states[name] = asked.accept ? "open" : "gone";
    return Response.json({ thread: thread(name) });
  }
  return Response.json({ translatedText: `${asked.targetLanguage}: ${post.talks[name]!.find(({ seq }) => seq === asked.seq)!.text}` });
}

/** Somebody writes to the player. */
function comes(name: string, text: string): void {
  const said = { ...letter((post.talks[name]?.at(-1)?.seq ?? 0) + 1, text), at: NOW };
  post.talks[name] = [...(post.talks[name] ?? []), said];
  tell({ type: "SOCIAL_LETTER", letter: said, thread: thread(name), notice: true, unread: unread() });
}
/** How a talk stands has changed elsewhere, and every page is told. */
function becomes(name: string, how: social.ThreadRow["state"]): void {
  post.states[name] = how;
  tell({ type: "SOCIAL_THREAD", thread: { ...thread(name), ...(how === "gone" ? { unread: 0 } : {}) }, unread: unread() });
}
/** The talk leaves the player's list. */
const goes = (name: string): void => becomes(name, "gone");

beforeEach(() => {
  Object.assign(post, { talks: { Anna: [letter(1, "Dobry wieczór"), letter(3, "Hello", true)], Ben: [letter(2, "Good luck")] }, read: { Anna: 1 }, states: {}, may: {}, from: "all", reports: "reported", met: [], refuses: null, isAway: false, sent: [] });
  server.letters = answer;
});

const tab = (name: string): HTMLElement => screen.getByRole("tab", { name });
async function openLetters(options: Parameters<typeof open>[0] = {}) {
  const ways = await open(options);
  fireEvent.click(screen.getAllByRole("tab")[1]!);
  await settle();
  return ways;
}
const talks = (): string[] => [...document.querySelectorAll(".ltThread")].map((row) => `${row.querySelector(".personWords b")!.textContent}: ${row.querySelector("small")!.textContent}`);
const talkRow = (name: string): HTMLElement => screen.getAllByRole("button").find((each) => each.dataset.with === keyOf(name))!;
const isListSeen = (): boolean => !document.querySelector<HTMLElement>(".ltList")!.hidden;
const pane = (): HTMLElement | null => document.querySelector<HTMLElement>(".ltTalk[aria-label]");
const said = (): string[] => [...document.querySelectorAll(".ltTalk [data-seq] .talkWords")].map((words) => words.textContent!);
const field = (): HTMLInputElement => pane()!.querySelector("input")!;
async function write(text: string): Promise<void> {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.submit(field().form!);
  await settle();
}
const bodies = (path: string): unknown[] => post.sent.filter(([to]) => to === path).map(([, body]) => body);

describe("while letters are switched off", () => {
  it("there is no trace of them: no tab, no way to write, no rule, and nothing is asked", async () => {
    server.letters = null;
    await open({ tells: [{ ...state(here("Ben")), unread: { letters: 3, requests: 1, team: 0, teamRequests: 0, friends: 0 } }] });
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: "Write to Ben" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Friends and letters" }).className).not.toContain("srOnly");
    fireEvent.click(screen.getByRole("button", { name: "How friends and letters work" }));
    expect(within(screen.getByRole("dialog", { name: "How friends and letters work" })).getAllByRole("heading").map((each) => each.textContent!.trim())).toEqual(["How friends and letters work", "Inviting friends"]);
    expect(post.sent).toEqual([]);
  });

  it("they go from a window that is open, and the friends are there", async () => {
    await openLetters();
    expect(pane()).not.toBeNull();
    tell({ type: "SOCIAL_SWITCHES", off: ["letters"] });
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByRole("heading", { name: "3 of 100 friends" })).toBeTruthy();
  });
});

describe("the talks", () => {
  it("stand with their last words, the newest first, and the first of them is open beside the list", async () => {
    await openLetters({ tells: [state(here("Ben"))] });
    expect(talks()).toEqual(["Anna: You: Hello", "Ben: Good luck"]);
    expect(said()).toEqual(["Dobry wieczór", "Hello"]);
    expect(talkRow("Anna").getAttribute("aria-current")).toBe("true");
    expect(within(talkRow("Ben")).getByRole("img", { name: "Online" })).toBeTruthy();
    expect(within(talkRow("Ben")).getByText("1 new")).toBeTruthy();
    fireEvent.click(talkRow("Ben"));
    await settle();
    expect(said()).toEqual(["Good luck"]);
  });

  it("are in order again with each letter, and the one that is open stays open", async () => {
    await openLetters();
    comes("Ben", "Are you there?");
    await settle();
    expect(talks()).toEqual(["Ben: Are you there?", "Anna: You: Hello"]);
    expect(said()).toEqual(["Dobry wieczór", "Hello"]);
  });

  it("hold nobody who is blocked, also before the server has said so", async () => {
    server.lists = listsOf(["Ben"], { blocked: ["Anna"] });
    post.met = ["Anna", "Dora"];
    await openLetters();
    expect(talks()).toEqual(["Ben: Good luck"]);
    expect(pane()!.getAttribute("aria-label")).toBe("Ben");
    expect(document.querySelector(".ltList")!.textContent).not.toContain("Anna");
  });

  it("close the one that is open when its other one is blocked", async () => {
    await openLetters();
    server.lists = listsOf(["Ben"], { blocked: ["Anna"] });
    tell(news("gone", "Anna"));
    await settle();
    expect([talks(), pane()!.getAttribute("aria-label")]).toEqual([["Ben: Good luck"], "Ben"]);
  });

  it("have all that was missed while there was no connection, and lose nothing that comes as the server answers", async () => {
    await openLetters({ tells: [state()] });
    post.talks.Anna = [...post.talks.Anna!, { ...letter(4, "Missed"), at: NOW }];
    tell(state());
    await settle();
    expect([talks()[0], said().at(-1)]).toEqual(["Anna: Missed", "Missed"]);
    // A letter comes while the server is still asked what was missed: both are there.
    post.talks.Anna = [...post.talks.Anna!, { ...letter(5, "Missed too"), at: NOW }];
    tell(state());
    post.talks.Ben = [{ ...letter(2, "Late"), at: NOW + 1 }];
    tell({ type: "SOCIAL_LETTER", letter: post.talks.Ben[0], thread: thread("Ben"), notice: true, unread: unread() });
    await settle();
    expect(talks()).toEqual(["Ben: Late", "Anna: Missed too"]);
  });

  it("lose one that is gone, and it is closed", async () => {
    await openLetters();
    goes("Anna");
    await settle();
    expect(talks()).toEqual(["Ben: Good luck"]);
    expect(pane()!.getAttribute("aria-label")).toBe("Ben");
    goes("Ben");
    await settle();
    expect(pane()).toBeNull();
    expect(screen.getAllByText("No letters yet")).toHaveLength(1);
  });

  it("are asked for again when they did not come", async () => {
    post.isAway = true;
    await openLetters();
    expect(screen.getByRole("alert").textContent).toBe("Your letters could not be loaded.");
    post.isAway = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(talks()).toHaveLength(2);
  });

  it("have on the tab how many letters are new, until it is open", async () => {
    await open({ tells: [{ ...state(), unread: { letters: 3, requests: 0, team: 0, teamRequests: 0, friends: 1 } }] });
    const row = screen.getByRole("tablist");
    expect(row.getAttribute("aria-label")).toBe("Friends and letters. Letters, 3 new");
    fireEvent.click(tab("Letters"));
    expect(row.getAttribute("aria-label")).toBe("Friends and letters. Friends: somebody wants to be your friend");
  });
});

describe("a talk", () => {
  it("gets what the player writes, once, and says when it did not go", async () => {
    await openLetters();
    await write("See you at eight");
    expect(said().at(-1)).toBe("See you at eight");
    expect(field().value).toBe("");
    expect(talks()[0]).toBe("Anna: You: See you at eight");
    for (const [refuses, why] of [
      [{ status: 409, error: "closed" }, "Anna is not taking letters."],
      [{ status: 409, error: "gone" }, "Anna is not taking letters."],
      [{ status: 409, error: "waits" }, "Anna has not accepted yet"],
      [{ status: 409, error: "not_allowed" }, "You can write to Anna only after a game together."],
      [{ status: 409, error: "enough_new" }, "You can send no more requests today. Try again tomorrow."],
      [{ status: 429, error: "rate_limited" }, "Too many tries. Wait a moment."],
      [{ status: 500, error: "internal_error" }, "Not sent. Try again."]
    ] as const) {
      post.refuses = refuses;
      await write("And then?");
      expect([within(pane()!).getByRole("alert").textContent, field().value]).toEqual([why, "And then?"]);
    }
    const ids = bodies("/send").map((body) => (body as { pressId: string }).pressId);
    // The words that did not go are the same press each time.
    expect(new Set(ids).size).toBe(2);
    expect(said()).toHaveLength(3);
  });

  it("shows each letter as it comes, once, and asks for all of them when one is missing", async () => {
    await openLetters();
    fireEvent.click(talkRow("Ben"));
    await settle();
    comes("Ben", "One");
    tell({ type: "SOCIAL_LETTER", letter: post.talks.Ben!.at(-1), thread: thread("Ben"), notice: true });
    expect(said()).toEqual(["Good luck", "One"]);
    post.talks.Ben = [...post.talks.Ben!, letter(4, "Two, which nobody told")];
    comes("Ben", "Three");
    await settle();
    expect(said()).toEqual(["Good luck", "One", "Two, which nobody told", "Three"]);
  });

  it("has a letter in the player's language after one press, and asks for it by its number", async () => {
    await openLetters({ locale: "lv" });
    const signs = within(pane()!).getAllByRole("button").filter((each) => each.classList.contains("mpChatTranslateButton"));
    expect(signs, "only the other one's").toHaveLength(1);
    fireEvent.click(signs[0]!);
    await settle();
    expect(said()[0]).toBe("Dobry wieczórlv: Dobry wieczór");
    expect(bodies("/translate")).toEqual([{ threadId: "talk-Anna", seq: 1, targetLanguage: "lv" }]);
  });

  it("has no sign to translate while that is switched off", async () => {
    server.off = ["privateTranslate"];
    await openLetters();
    expect(pane()!.querySelector(".mpChatTranslateButton")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "How friends and letters work" })[0]!);
    const rules = screen.getByRole("dialog", { name: "How friends and letters work" }).textContent!;
    expect([rules.includes("90 days"), rules.includes("Google")]).toEqual([true, false]);
  });

  it("is made with the sign in a friend's row, and the keyboard is in its field", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Write to Carl" }));
    await settle();
    expect(pane()!.getAttribute("aria-label")).toBe("Carl");
    expect(document.activeElement).toBe(field());
    expect(within(pane()!).getByText("No letters yet")).toBeTruthy();
    await write("Hello Carl");
    expect(said()).toEqual(["Hello Carl"]);
    expect(talks()).toContain("Carl: You: Hello Carl");
  });

  it("keeps what was begun to write, and no other talk has it", async () => {
    await openLetters();
    fireEvent.change(field(), { target: { value: "To Anna" } });
    fireEvent.click(talkRow("Ben"));
    await settle();
    expect(field().value).toBe("");
    fireEvent.click(talkRow("Anna"));
    await settle();
    expect(field().value).toBe("To Anna");
  });

  it("is there again after the card of the other one, with what was begun to write", async () => {
    await openLetters();
    fireEvent.click(talkRow("Ben"));
    await settle();
    fireEvent.change(field(), { target: { value: "Half a" } });
    fireEvent.click(pane()!.querySelector(".ltHead .openPlayer")!);
    await settle();
    expect(pane()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await settle();
    expect([pane()!.getAttribute("aria-label"), field().value]).toEqual(["Ben", "Half a"]);
  });
});

/** The field to write in; null: there is none. */
const ownField = (): HTMLInputElement | null => pane()!.querySelector("input");
const foot = (): string | undefined => pane()!.querySelector(".ltFoot")?.textContent ?? undefined;
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(within(pane()!).getByRole("button", { name }));
  await settle();
};

describe("letters that come", () => {
  const seen = (): string[] => ["Anna", "Ben"].filter((name) => isTalkOnScreen(keyOf(name)));

  it("are known to be seen only in the talk that is open, for as long as it is", async () => {
    await openLetters();
    expect(seen()).toEqual(["Anna"]);
    fireEvent.click(talkRow("Ben"));
    await settle();
    expect(seen()).toEqual(["Ben"]);
    fireEvent.click(screen.getAllByRole("tab")[0]!);
    await settle();
    expect(seen(), "under the other tab").toEqual([]);
  });
});

describe("the first letter to somebody", () => {
  /** What was asked to move, as it stood on the page then. */
  let flown: { readonly name: string; readonly isOnPage: boolean }[];
  const sheets = (): number => flown.filter(({ name }) => name === "sentLetter").length;
  beforeEach(() => {
    flown = [];
    Object.assign(Element.prototype, {
      animate(this: Element) {
        flown.push({ name: this.className, isOnPage: this.isConnected });
        return { finished: Promise.resolve() };
      }
    });
    post.talks = {};
  });
  afterEach(() => void Reflect.deleteProperty(Element.prototype, "animate"));

  async function writeToBen(): Promise<void> {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Write to Ben" }));
    await settle();
  }

  it("flies off as a sheet, once; the second one stands among the letters alone", async () => {
    stubMedia(/nothing/u);
    await writeToBen();
    await write("Hello Ben");
    expect([said().length, flown]).toEqual([1, [{ name: "sentLetter", isOnPage: true }]]);
    expect(document.querySelectorAll(".sentLetter, .writtenLetter"), "and nothing of it is left").toHaveLength(0);
    await write("Are you there?");
    expect([said().length, sheets()]).toEqual([2, 1]);
  });

  it("does not fly where the player wants less motion", async () => {
    await writeToBen();
    await write("Hello Ben");
    expect([said().length, sheets()]).toEqual([1, 0]);
  });

  it("flies only once it has gone", async () => {
    stubMedia(/nothing/u);
    await writeToBen();
    post.refuses = { status: 409, error: "closed" };
    await write("Hello Ben");
    expect([said().length, sheets()]).toEqual([0, 0]);
    post.refuses = null;
    fireEvent.submit(field().form!);
    await settle();
    expect([said().length, sheets()]).toEqual([1, 1]);
  });

  it("is no first one where they have written before", async () => {
    stubMedia(/nothing/u);
    post.talks = { Ben: [letter(1, "Good luck")] };
    await writeToBen();
    await write("Thank you");
    expect([said().length, sheets()]).toEqual([2, 0]);
  });
});

describe("a stranger's request", () => {
  const requests = (): HTMLElement | null => screen.queryByRole("region", { name: "Requests" });
  beforeEach(() => {
    post.talks.Dora = [{ ...letter(1, "Good game! Once more?"), at: NOW }];
    post.states.Dora = "asks";
  });
  const openRequest = async (options: Parameters<typeof open>[0] = {}): Promise<void> => {
    await openLetters(options);
    fireEvent.click(talkRow("Dora"));
    await settle();
  };

  it("stands over the letters, and is neither opened nor read by itself", async () => {
    await openLetters();
    expect(talks()).toEqual(["Dora: Good game! Once more?", "Anna: You: Hello", "Ben: Good luck"]);
    expect(within(requests()!).getAllByRole("button")).toEqual([talkRow("Dora")]);
    expect(within(screen.getByRole("region", { name: "Letters" })).getAllByRole("button")).toEqual([talkRow("Anna"), talkRow("Ben")]);
    expect(pane()!.getAttribute("aria-label")).toBe("Anna");
    expect(bodies("/read")).toEqual([]);
  });

  it("is not opened by itself where it is all there is", async () => {
    post.talks = { Dora: post.talks.Dora! };
    await openLetters();
    expect([pane(), talks()]).toEqual([null, ["Dora: Good game! Once more?"]]);
    expect(bodies("/read")).toEqual([]);
  });

  it("is counted on the tab beside the letters that are new", async () => {
    await open({ tells: [{ ...state(), unread: { letters: 1, requests: 2, team: 0, teamRequests: 0, friends: 0 } }] });
    expect(screen.getByRole("tablist").getAttribute("aria-label")).toBe("Friends and letters. Letters, 3 new");
  });

  it("has no field before the yes, not for a moment; with it there is one, and the talk is among the letters", async () => {
    await openLetters();
    server.delay = 200;
    fireEvent.click(talkRow("Dora"));
    expect([ownField(), foot()]).toEqual([null, "Dora wants to write to you"]);
    await settle(500);
    server.delay = 0;
    expect([said(), ownField(), foot()]).toEqual([["Good game! Once more?"], null, "Dora wants to write to you"]);
    within(pane()!).getByRole("button", { name: "Accept Dora wants to write to you" }).focus();
    await press("Accept Dora wants to write to you");
    expect(bodies("/answer")).toEqual([{ threadId: "talk-Dora", accept: true }]);
    expect([requests(), foot(), talks()[0]]).toEqual([null, undefined, "Dora: Good game! Once more?"]);
    expect(document.activeElement).toBe(field());
    await write("With pleasure");
    expect(said()).toEqual(["Good game! Once more?", "With pleasure"]);
  });

  it("is gone after a no, and the keyboard is on the tab", async () => {
    await openRequest();
    within(pane()!).getByRole("button", { name: "Decline Dora wants to write to you" }).focus();
    await press("Decline Dora wants to write to you");
    expect(bodies("/answer")).toEqual([{ threadId: "talk-Dora", accept: false }]);
    expect([talks(), pane()!.getAttribute("aria-label")]).toEqual([["Anna: You: Hello", "Ben: Good luck"], "Anna"]);
    expect(document.activeElement).toBe(tab("Letters"));
  });

  it("is as the first answer has it when another page was faster, whether this page was told or not", async () => {
    await openRequest();
    post.states.Dora = "open";
    await press("Decline Dora wants to write to you");
    expect([pane()!.getAttribute("aria-label"), foot(), ownField() !== null]).toEqual(["Dora", undefined, true]);

    post.talks.Carl = [letter(1, "Hello")];
    becomes("Carl", "asks");
    fireEvent.click(talkRow("Carl"));
    await settle();
    post.states.Carl = "gone";
    await press("Accept Carl wants to write to you");
    expect([talks().length, pane()!.getAttribute("aria-label")]).toEqual([3, "Dora"]);
  });

  it("is answered on this page too when it was answered on another", async () => {
    await openRequest();
    becomes("Dora", "open");
    await settle();
    expect([foot(), ownField() !== null, requests()]).toEqual([undefined, true, null]);
  });

  it("goes when its writer has no account any more, whatever is pressed", async () => {
    await openRequest();
    delete post.talks.Dora;
    post.refuses = { status: 404, error: "not_found" };
    await press("Accept Dora wants to write to you");
    expect([talks(), pane()!.getAttribute("aria-label")]).toEqual([["Anna: You: Hello", "Ben: Good luck"], "Anna"]);
  });

  it("stays when the answer did not arrive, and says so", async () => {
    await openRequest();
    for (const [refuses, why] of [
      [{ status: 429, error: "rate_limited" }, "Too many tries. Wait a moment."],
      [{ status: 500, error: "internal_error" }, "That did not work. Try again."]
    ] as const) {
      post.refuses = refuses;
      await press("Accept Dora wants to write to you");
      expect([within(pane()!).getByRole("alert").textContent, ownField()]).toEqual([why, null]);
    }
    post.refuses = null;
    await press("Accept Dora wants to write to you");
    expect([foot(), ownField() !== null]).toEqual([undefined, true]);
  });

  it("is answered once, however often the sign is pressed", async () => {
    await openRequest();
    server.delay = 100;
    for (let n = 0; n < 3; n += 1) fireEvent.click(within(pane()!).getByRole("button", { name: /^Accept/u }));
    await settle(500);
    expect(bodies("/answer")).toHaveLength(1);
  });

  it("is not shown from somebody who is blocked", async () => {
    server.lists = listsOf(["Ben"], { blocked: ["Dora"] });
    await openLetters();
    expect([requests(), talks()]).toEqual([null, ["Anna: You: Hello", "Ben: Good luck"]]);
  });

  it("on a phone leads back to the list after a no, without the envelope while there is another", async () => {
    onPhone();
    post.talks = { Dora: post.talks.Dora!, Carl: [letter(1, "Hello")] };
    post.states.Carl = "asks";
    await openRequest();
    await press("Decline Dora wants to write to you");
    expect([isListSeen(), pane(), talks()]).toEqual([true, null, ["Carl: Hello"]]);
    expect(screen.queryByText("No letters yet")).toBeNull();
    expect(document.activeElement).toBe(tab("Letters"));
  });
});

describe("who the player may not write to", () => {
  it("has the reason in the place of the field", async () => {
    await openLetters();
    for (const [may, why] of [["closed", "Ben is not taking letters."], ["not_allowed", "You can write to Ben only after a game together."], ["waits", "Ben has not accepted yet"]] as const) {
      post.may.Ben = may;
      fireEvent.click(talkRow("Ben"));
      await settle();
      expect([foot(), ownField()]).toEqual([why, null]);
      fireEvent.click(talkRow("Anna"));
      await settle();
      expect([foot(), ownField() !== null]).toEqual([undefined, true]);
    }
  });

  it("is a stranger after the first letter, until the yes", async () => {
    post.met = ["Dora"];
    post.may.Dora = "request";
    await openLetters();
    fireEvent.click(screen.getByRole("button", { name: "Write to Dora" }));
    await settle();
    await write("Good game!");
    expect([said(), foot(), ownField()]).toEqual([["Good game!"], "Dora has not accepted yet", null]);
    expect(document.activeElement, "what had the keyboard is gone").toBe(pane()!.querySelector(".talkFeed"));
    post.may.Dora = "open";
    becomes("Dora", "open");
    await settle();
    expect([foot(), ownField() !== null]).toEqual([undefined, true]);
  });

  it("learns nothing of a block or a no: the letter goes on waiting", async () => {
    post.talks.Dora = [letter(1, "Good game!", true)];
    [post.states.Dora, post.may.Dora] = ["waits", "closed"];
    await openLetters();
    fireEvent.click(talkRow("Dora"));
    await settle();
    expect(foot()).toBe("Dora has not accepted yet");
  });

  it("is a friend from the moment they become one", async () => {
    post.may.Ben = "not_allowed";
    await openLetters();
    fireEvent.click(talkRow("Ben"));
    await settle();
    post.may.Ben = "open";
    tell(news("accepted", "Anna"));
    await settle();
    expect(ownField()).toBeNull();
    tell(news("accepted", "Ben"));
    await settle();
    expect(ownField()).not.toBeNull();
  });
});

describe("the choice who may write", () => {
  const choice = (name: string): HTMLInputElement => within(screen.getByRole("radiogroup", { name: "Who may write to me" })).getByRole("radio", { name });
  const chosen = (): string[] => ["Everybody", "Friends", "Nobody"].filter((name) => choice(name).checked);

  it("is as the server has it, and a press changes it there", async () => {
    post.from = "friends";
    await openLetters();
    expect(chosen()).toEqual(["Friends"]);
    fireEvent.click(choice("Nobody"));
    expect(chosen(), "at once").toEqual(["Nobody"]);
    await settle();
    expect([chosen(), post.from, bodies("/settings")]).toEqual([["Nobody"], "none", [{ from: "none" }]]);
    tell(state());
    await settle();
    expect(chosen()).toEqual(["Nobody"]);
  });

  it("is the last one of those pressed while the first is on its way, and only that one is sent", async () => {
    await openLetters();
    server.delay = 100;
    fireEvent.click(choice("Friends"));
    await settle();
    for (const name of ["Nobody", "Friends", "Nobody"]) fireEvent.click(choice(name));
    await settle(1_000);
    expect([chosen(), bodies("/settings")]).toEqual([["Nobody"], [{ from: "friends" }, { from: "none" }]]);
  });

  it("is what it was when it did not arrive, and says so", async () => {
    await openLetters();
    post.refuses = { status: 500, error: "internal_error" };
    fireEvent.click(choice("Nobody"));
    await settle();
    expect(chosen()).toEqual(["Everybody"]);
    expect(screen.getByRole("alert").textContent).toBe("That did not work. Try again.");
    post.refuses = null;
    fireEvent.click(choice("Nobody"));
    await settle();
    expect([chosen(), screen.queryByRole("alert")]).toEqual([["Nobody"], null]);
  });

  it("is not there before it is known", async () => {
    post.isAway = true;
    await openLetters();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("has the rules beside it, for they alone say who everybody is", async () => {
    await openLetters();
    const beside = screen.getByRole("radiogroup").parentElement!;
    fireEvent.click(within(beside).getByRole("button", { name: "How friends and letters work" }));
    expect(screen.getByRole("dialog", { name: "How friends and letters work" }).textContent).toContain("last 24 hours");
  });
});

describe("the menu of a talk", () => {
  const choose = async (word: string): Promise<void> => {
    fireEvent.click(within(pane()!).getByRole("button", { name: "Anna: more" }));
    fireEvent.click(screen.getByRole("menuitem", { name: word }));
    await settle();
  };
  const reportWindow = (): HTMLElement | null => screen.queryByRole("dialog", { name: /^(?:Report Anna\?|Report sent\.|You have already reported this talk\.)$/u });
  const why = (): HTMLElement => within(reportWindow()!).getByRole("textbox", { name: "What happened" });
  const send = async (reason: string): Promise<void> => {
    fireEvent.change(why(), { target: { value: reason } });
    fireEvent.click(within(reportWindow()!).getByRole("button", { name: "Report" }));
    await settle();
  };

  it("blocks after a question that speaks of letters, and the talk is gone", async () => {
    server.replies = { block: "blocked" };
    await openLetters();
    await choose("Block");
    const question = screen.getByRole("dialog", { name: "Block Anna?" });
    expect(question.textContent).toContain("neither of you can write a letter to the other");
    server.lists = listsOf(["Ben", "Carl"], { blocked: ["Anna"] });
    fireEvent.click(within(question).getByRole("button", { name: "Block" }));
    await settle();
    expect(server.sent).toEqual([{ path: "block", player: keyOf("Anna") }]);
    expect([talks(), pane()!.getAttribute("aria-label")]).toEqual([["Ben: Good luck"], "Ben"]);
    expect(screen.queryByRole("dialog", { name: "Block Anna?" })).toBeNull();
  });

  it("reports in the player's own words, and says that it has gone", async () => {
    await openLetters();
    await choose("Report");
    expect(reportWindow()!.textContent).toContain("The administrator will read the last 20 letters of this talk.");
    const button = within(reportWindow()!).getByRole<HTMLButtonElement>("button", { name: "Report" });
    expect(button.disabled).toBe(true);
    fireEvent.change(why(), { target: { value: "   " } });
    expect(button.disabled).toBe(true);
    await send(" Rude words ");
    expect(bodies("/report")).toEqual([{ threadId: "talk-Anna", reason: "Rude words" }]);
    expect(within(reportWindow()!).getByRole("status").textContent).toBe("Report sent.");
    expect(within(reportWindow()!).queryByRole("textbox")).toBeNull();
    fireEvent.click(within(reportWindow()!).getByRole("button", { name: "Close" }));
    expect([reportWindow(), pane()!.getAttribute("aria-label")]).toEqual([null, "Anna"]);
  });

  it("takes as many signs as the server does, as a player counts them", async () => {
    await openLetters();
    await choose("Report");
    await send("\u{1F600}".repeat(LETTERS_CONFIG.reasonLength + 5));
    expect(bodies("/report")).toEqual([{ threadId: "talk-Anna", reason: "\u{1F600}".repeat(LETTERS_CONFIG.reasonLength) }]);
  });

  it("says that the talk is reported already, and keeps the words when they did not go", async () => {
    await openLetters();
    await choose("Report");
    post.refuses = { status: 429, error: "rate_limited" };
    await send("Rude words");
    expect(within(reportWindow()!).getByRole("alert").textContent).toBe("Too many tries. Wait a moment.");
    expect((why() as HTMLInputElement).value).toBe("Rude words");
    [post.refuses, post.reports] = [null, "already"];
    await send("Rude words");
    expect(within(reportWindow()!).getByRole("status").textContent).toBe("You have already reported this talk.");
  });

  it("has no report where nobody has written", async () => {
    await openLetters();
    post.met = [];
    fireEvent.click(tab("Friends"));
    fireEvent.click(screen.getByRole("button", { name: "Write to Carl" }));
    await settle();
    fireEvent.click(within(pane()!).getByRole("button", { name: "Carl: more" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Block"]);
  });

  it("is gone with its windows when letters are switched off", async () => {
    await openLetters();
    await choose("Report");
    tell({ type: "SOCIAL_SWITCHES", off: ["letters"] });
    await settle(500);
    expect([reportWindow(), pane()]).toEqual([null, null]);
    expect(screen.getByRole("heading", { name: "3 of 100 friends" })).toBeTruthy();
  });
});

describe("on a phone", () => {
  beforeEach(onPhone);

  it("the list and a talk come one after the other, and the way back leads to the list and not to the lobby", async () => {
    const { onClose } = await openLetters();
    expect([isListSeen(), pane()]).toEqual([true, null]);
    fireEvent.click(talkRow("Ben"));
    await settle();
    expect([isListSeen(), said()]).toEqual([false, ["Good luck"]]);
    const back = screen.getByRole("button", { name: "All letters" });
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    expect([isListSeen(), pane()]).toEqual([true, null]);
    expect(document.activeElement).toBe(talkRow("Ben"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a letter begun in a friend's row leads back to the letters too", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Write to Carl" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "All letters" }));
    expect([isListSeen(), pane()]).toEqual([true, null]);
    expect(document.activeElement).toBe(tab("Letters"));
  });

  it("without a letter the envelope stands in the list", async () => {
    post.talks = {};
    await openLetters();
    expect(within(document.querySelector<HTMLElement>(".ltList")!).getByText("No letters yet")).toBeTruthy();
  });
});

describe("the people of today's tables", () => {
  const met = (): HTMLElement | null => screen.queryByRole("region", { name: "At your table today" });

  it("have no heading without a table today", async () => {
    await openLetters();
    expect(met()).toBeNull();
    expect(screen.queryByText("At your table today")).toBeNull();
  });

  it("are those who are no friends yet, and can be written to and asked", async () => {
    post.met = ["Ben", "Dora"];
    server.replies = { ask: "asked" };
    await openLetters();
    const row = within(met()!).getByRole("listitem");
    expect(row.textContent).toContain("Dora");
    server.lists = listsOf(["Ben", "Anna", "Carl"], { asked: ["Dora"] });
    fireEvent.click(within(row).getByRole("button", { name: "Add friend Dora" }));
    await settle();
    expect(server.sent).toEqual([{ path: "ask", player: keyOf("Dora") }]);
    expect(row.textContent).toContain("has not answered yet");
    expect(within(row).queryByRole("button", { name: /^Add friend/u })).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Write to Dora" }));
    await settle();
    expect(pane()!.getAttribute("aria-label")).toBe("Dora");
  });

  it("say so when they have asked first, and one press makes them friends", async () => {
    post.met = ["Dora"];
    server.lists = listsOf([], { asking: ["Dora"] });
    server.replies = { answer: "friends" };
    await openLetters();
    expect(met()!.textContent).toContain("wants to be your friend");
    fireEvent.click(within(met()!).getByRole("button", { name: "Accept Dora" }));
    await settle();
    expect(server.sent).toEqual([{ path: "answer", player: keyOf("Dora"), accept: true }]);
  });
});

describe("the rules", () => {
  it("say who can write, how long letters are kept and what a translation does, with the numbers of the game", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "How friends and letters work" }));
    const rules = screen.getByRole("dialog", { name: "How friends and letters work" });
    for (const words of ["last 24 hours", "up to 10 requests a day", "after 90 days", "its last 20", "sent to Google"]) expect(rules.textContent).toContain(words);
    expect(rules.textContent).not.toMatch(/\{/u);
  });

  it("are in the player's language, as the rest of the tab", async () => {
    await openLetters({ locale: "lv" });
    expect(tab(letterTexts("lv")("tab")).getAttribute("aria-selected")).toBe("true");
    expect(field().placeholder).toBe(letterTexts("lv")("write"));
  });
});

