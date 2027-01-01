// @vitest-environment happy-dom
import { LETTERS_CONFIG, type Letters, type PublicKey, type social } from "@domino-poker/shared";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { letterTexts } from "../../lib/letters/texts";
import { here, listsOf, news, onPhone, open, person, server, settle, state, tell } from "../friends/friendsWindow";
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
  met: [] as readonly string[],
  /** What the next letter comes to, if it does not go. */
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
const lists = (): Letters => ({
  threads: Object.keys(post.talks).map(thread).filter((one) => one.state !== "gone").sort((a, b) => b.last.at - a.last.at),
  requests: [],
  from: "all"
});
const unread = () => ({ letters: lists().threads.reduce((sum, one) => sum + one.unread, 0), requests: 0 });

function answer(path: string, body: unknown): Response | null {
  if (body !== null) post.sent.push([path, body]);
  if (post.isAway) return null;
  const asked = body as { readonly to: PublicKey; readonly text: string; readonly threadId: string; readonly seq: number; readonly targetLanguage: string };
  if (path === "") return Response.json(lists());
  if (path === "/met") return Response.json({ met: post.met.map(person) });
  if (path.startsWith("/with/")) {
    const [key, before] = path.slice("/with/".length).split("?before=");
    const name = nameOf(key);
    const letters = post.talks[name] ?? [];
    return Response.json({ thread: letters.length === 0 ? null : thread(name), letters: letters.filter(({ seq }) => before === undefined || seq < Number(before)).slice(-LETTERS_CONFIG.pageLetters), may: "open" });
  }
  if (path === "/send") {
    if (post.refuses !== null) return Response.json({ error: post.refuses.error }, { status: post.refuses.status });
    const name = nameOf(asked.to);
    const said = letter((post.talks[name]?.at(-1)?.seq ?? 0) + 1, asked.text, true);
    post.talks[name] = [...(post.talks[name] ?? []), said];
    return Response.json({ letter: said, thread: thread(name) });
  }
  const name = asked.threadId.slice("talk-".length);
  if (path === "/read") {
    post.read[name] = asked.seq;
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
/** The talk leaves the player's list. */
function goes(name: string): void {
  post.states[name] = "gone";
  tell({ type: "SOCIAL_THREAD", thread: { ...thread(name), unread: 0 }, unread: unread() });
}

beforeEach(() => {
  Object.assign(post, { talks: { Anna: [letter(1, "Dobry wieczór"), letter(3, "Hello", true)], Ben: [letter(2, "Good luck")] }, read: { Anna: 1 }, states: {}, met: [], refuses: null, isAway: false, sent: [] });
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
    expect(screen.getByRole("heading", { name: "Friends" }).className).not.toContain("srOnly");
    fireEvent.click(screen.getByRole("button", { name: "How friends work" }));
    expect(screen.getByRole("dialog", { name: "How friends work" }).textContent).not.toMatch(/letter/iu);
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
    fireEvent.click(screen.getByRole("button", { name: "How friends work" }));
    const rules = screen.getByRole("dialog", { name: "How friends work" }).textContent!;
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
    fireEvent.click(screen.getByRole("button", { name: "How friends work" }));
    const rules = screen.getByRole("dialog", { name: "How friends work" });
    for (const words of ["last 24 hours", "up to 10 requests a day", "after 90 days", "its last 20", "sent to Google"]) expect(rules.textContent).toContain(words);
    expect(rules.textContent).not.toMatch(/\{/u);
  });

  it("are in the player's language, as the rest of the tab", async () => {
    await openLetters({ locale: "lv" });
    expect(tab(letterTexts("lv")("tab")).getAttribute("aria-selected")).toBe("true");
    expect(field().placeholder).toBe(letterTexts("lv")("write"));
  });
});

