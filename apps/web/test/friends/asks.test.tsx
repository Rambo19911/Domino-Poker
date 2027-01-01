// @vitest-environment happy-dom
import { FRIENDS_CONFIG } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { friendTexts } from "../../lib/friends/texts";
import { keyOf } from "../publicKey";
import { card, here, line, listsOf, names, news, open, pass, presence, row, server, settle, state, stubMedia, tell, type Reply } from "./friendsWindow";

/** Finding somebody, asking, answering, removing and blocking, as a player does it in the window Friends. */

/** Everything over the friends: what each row says, from the top. A row that only keeps its place is "". */
const over = (): string[] => [...document.querySelectorAll(".friendsAsks > li")].map((each) => each.querySelector(".personWords")?.textContent ?? "");
const rowOver = (name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(".friendsAsks > li")].find((each) => each.textContent!.includes(name))!;
const sign = (word: string, name: string): HTMLElement => within(rowOver(name)).getByRole("button", { name: `${word} ${name}` });
const field = (): HTMLInputElement => screen.getByRole("textbox", { name: "Exact name of a player" });
/** What is said under the field. */
const said = (): string => document.querySelector(".askField > p")!.textContent!;
const rowsBox = (): HTMLElement => document.querySelector<HTMLElement>(".friendsRows")!;

/** The keyboard is on it, not a finger: happy-dom does not tell them apart. */
function withKeyboard(element: HTMLElement, focuses = true): void {
  if (focuses) element.focus();
  vi.spyOn(element, "matches").mockImplementation((selector) => selector === ":focus-visible");
}

async function ask(name: string): Promise<void> {
  fireEvent.change(field(), { target: { value: name } });
  fireEvent.submit(field());
  await settle();
}
/** The server knows of it from now on, and has told the page. */
async function hears(kind: "asked" | "waits" | "accepted" | "gone", name: string, lists: ReturnType<typeof listsOf>): Promise<void> {
  server.lists = lists;
  tell(news(kind, name));
  await settle();
}

describe("somebody who asks", () => {
  it("is accepted once, however quickly the tick is pressed twice", async () => {
    server.lists = listsOf([], { asking: ["Anna"] });
    server.replies = { answer: "friends" };
    await open();
    server.delay = 50;
    const tick = sign("Accept", "Anna");
    fireEvent.click(tick);
    fireEvent.click(tick);
    await settle();
    fireEvent.click(tick);
    await settle(100);
    expect(server.sent).toEqual([{ path: "answer", player: keyOf("Anna"), accept: true }]);
  });

  it("stands over whom the player has asked, and both over the friends", async () => {
    server.lists = listsOf(["Ben"], { asked: ["Dora"], asking: ["Anna", "Eve"] });
    await open();
    expect(over()).toEqual(["Annawants to be your friend", "Evewants to be your friend", "Dorahas not answered yet"]);
    expect(names()).toEqual(["Ben"]);
    expect(within(rowOver("Dora")).getAllByRole("button").map((button) => button.getAttribute("title"))).toEqual([null, "Cancel"]);
  });

  it("becomes a friend in the place where they asked: it is said for a while, and they are on the list", async () => {
    server.lists = listsOf(["Ben"], { asking: ["Anna", "Eve"] });
    server.replies = { answer: "friends" };
    await open();
    server.lists = listsOf(["Ben", "Anna"], { asking: ["Eve"] });
    fireEvent.click(sign("Accept", "Anna"));
    await settle();
    expect(over()).toEqual(["You and Anna are friends now", "Evewants to be your friend"]);
    expect(rowOver("Anna").querySelectorAll("img")).toHaveLength(2);
    expect(names()).toEqual(["Anna", "Ben"]);
    pass(3_900);
    expect(over()).toHaveLength(2);
    pass(200);
    expect(over()).toEqual(["Evewants to be your friend"]);
  });

  it("is on the list at once although the server does not say so again", async () => {
    server.lists = listsOf([], { asking: ["Anna"] });
    server.replies = { answer: "friends" };
    await open();
    server.lists = null;
    fireEvent.click(sign("Accept", "Anna"));
    await settle();
    expect(names()).toEqual(["Anna"]);
  });

  it("goes with a no, and an answer that was on its way does not bring them back", async () => {
    server.lists = listsOf(["Ben"], { asking: ["Anna", "Eve"] });
    server.replies = { answer: "declined" };
    await open();
    server.delay = 100;
    tell(news("asked", "Eve"));
    server.delay = 0;
    server.lists = null;
    fireEvent.click(sign("Decline", "Anna"));
    await settle();
    expect(server.sent).toEqual([{ path: "answer", player: keyOf("Anna"), accept: false }]);
    expect(over()).toEqual(["Evewants to be your friend"]);
    await settle(200);
    expect(over()).toEqual(["Evewants to be your friend"]);
  });

  it("goes without a word when they have taken it back meanwhile", async () => {
    server.lists = listsOf(["Ben"], { asking: ["Anna"] });
    server.replies = { answer: "gone" };
    await open();
    server.lists = listsOf(["Ben"]);
    fireEvent.click(sign("Accept", "Anna"));
    await settle();
    expect(over()).toEqual([]);
    expect(names()).toEqual(["Ben"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each<readonly [Reply, string]>([
    ["own_full", "Your list of friends is full"],
    ["their_full", "The list of friends of Anna is full"],
    [429, "Too many tries. Wait a moment."],
    [500, "That did not work. Try again."],
    ["offline", "No connection. Try again in a moment."]
  ])("waits on when the answer is %s, says why, and can be answered again", async (reply, why) => {
    server.lists = listsOf([], { asking: ["Anna"] });
    server.replies = { answer: reply };
    await open();
    fireEvent.click(sign("Accept", "Anna"));
    await settle();
    expect(within(rowOver("Anna")).getByRole("alert").textContent).toBe(why);
    server.replies = { answer: "friends" };
    server.lists = null;
    fireEvent.click(sign("Accept", "Anna"));
    await settle();
    expect(over()).toEqual(["You and Anna are friends now"]);
  });

  it("leaves the keyboard on the field, where a second Enter answers nobody else", async () => {
    server.lists = listsOf([], { asking: ["Anna", "Eve"] });
    server.replies = { answer: "friends" };
    await open();
    const tick = sign("Accept", "Anna");
    withKeyboard(tick);
    fireEvent.click(tick);
    await settle();
    expect(document.activeElement).toBe(field());
  });

  it("does not open a phone's keyboard after a finger", async () => {
    server.lists = listsOf([], { asking: ["Anna", "Eve"] });
    server.replies = { answer: "friends" };
    await open();
    const tick = sign("Accept", "Anna");
    tick.focus();
    vi.spyOn(tick, "matches").mockReturnValue(false);
    fireEvent.click(tick);
    await settle();
    expect(document.activeElement).not.toBe(field());
  });
});

describe("somebody who was asked", () => {
  it("is no longer asked after the cross", async () => {
    server.lists = listsOf(["Ben"], { asked: ["Dora"] });
    server.replies = { remove: "removed" };
    await open();
    server.lists = listsOf(["Ben"]);
    fireEvent.click(sign("Cancel", "Dora"));
    await settle();
    expect(server.sent).toEqual([{ path: "remove", player: keyOf("Dora") }]);
    expect(over()).toEqual([]);
  });

  it("says yes while the player looks: the moment is seen once", async () => {
    server.lists = listsOf(["Ben"], { asked: ["Dora"] });
    await open();
    await hears("accepted", "Dora", listsOf(["Ben", "Dora"]));
    expect(over()).toEqual(["You and Dora are friends now"]);
    expect(screen.getAllByRole("status").map((each) => each.textContent)).toContain("You and Dora are friends now");
    pass(4_100);
    expect(over()).toEqual([]);
    await hears("accepted", "Dora", listsOf(["Ben", "Dora"]));
    expect(over()).toEqual([]);
  });

  it("need not have been on the list: who becomes a friend by the player's link is met as well", async () => {
    server.lists = listsOf(["Ben"], { asking: ["Anna"] });
    await open();
    await hears("accepted", "Lars", listsOf(["Ben", "Lars"], { asking: ["Anna"] }));
    expect(over()).toEqual(["You and Lars are friends now", "Annawants to be your friend"]);
  });

  it("goes without a word when they say no", async () => {
    server.lists = listsOf(["Ben"], { asked: ["Dora"] });
    await open();
    await hears("gone", "Dora", listsOf(["Ben"]));
    expect(over()).toEqual([]);
  });
});

describe("the moment two become friends", () => {
  const meet = async (): Promise<HTMLElement> => {
    server.lists = listsOf([], { asked: ["Dora"] });
    await open();
    await hears("accepted", "Dora", listsOf(["Dora"]));
    return rowOver("Dora");
  };
  const wantsMotion = (): void => stubMedia(/^$/u);

  afterEach(() => vi.restoreAllMocks());

  it("moves, but not for who asks for less motion, nor on a computer that is spared", async () => {
    expect((await meet()).hasAttribute("data-moves")).toBe(false);
    cleanup();
    wantsMotion();
    expect((await meet()).hasAttribute("data-moves")).toBe(true);
    cleanup();
    document.documentElement.dataset.themeMotion = "static";
    expect((await meet()).hasAttribute("data-moves")).toBe(false);
    delete document.documentElement.dataset.themeMotion;
  });

  it("waits for a player who is at another tab", async () => {
    wantsMotion();
    const isHidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const met = await meet();
    pass(60_000);
    expect(met.isConnected).toBe(true);
    expect(met.hasAttribute("data-moves")).toBe(false);
    isHidden.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(met.hasAttribute("data-moves")).toBe(true);
    pass(4_100);
    expect(met.isConnected).toBe(false);
  });
});

describe("the rows over the friends while the hand is among them", () => {
  it("keep their places: who goes leaves theirs empty, who comes waits, and a moment later all is in order", async () => {
    server.lists = listsOf(["Ben"], { asking: ["Anna", "Eve"] });
    server.replies = { answer: "declined" };
    await open();
    fireEvent.pointerMove(rowsBox());
    server.lists = listsOf(["Ben"], { asking: ["Eve", "Finn"], asked: ["Gus"] });
    fireEvent.click(sign("Decline", "Anna"));
    await settle();
    expect(over()).toEqual(["", "Evewants to be your friend"]);
    pass(1_100);
    expect(over()).toEqual(["Finnwants to be your friend", "Evewants to be your friend", "Gushas not answered yet"]);
  });

  it("say of who has answered that they are friends, in the same row, until the hand is still", async () => {
    server.lists = listsOf(["Ben"], { asking: ["Anna"], asked: ["Dora"] });
    await open();
    fireEvent.pointerDown(rowsBox());
    await hears("accepted", "Dora", listsOf(["Ben", "Dora"], { asking: ["Anna"] }));
    expect(over()).toEqual(["Annawants to be your friend", "You and Dora are friends now"]);
    pass(10_000);
    expect(over()).toHaveLength(2);
    fireEvent.pointerUp(rowsBox());
    pass(1_100);
    expect(over()).toEqual(["Annawants to be your friend"]);
  });
});

describe("asking by name", () => {
  const FULL = Array.from({ length: FRIENDS_CONFIG.maxFriends }, (_, nth) => `Friend_${nth}`);
  /** How the server has it after such an answer. */
  const AFTER: Partial<Readonly<Record<string, ReturnType<typeof listsOf>>>> = {
    asked: listsOf(FULL, { asked: ["Anna_K"] }),
    already_friends: listsOf([...FULL.slice(1), "Anna_K"]),
    you_blocked: listsOf(FULL, { blocked: ["Anna_K"] })
  };

  it.each<readonly [string, Readonly<Record<string, Reply>>, string]>([
    ["is asked", { ask: "asked" }, "Anna_K has been asked"],
    ["is a friend already", { ask: "already_friends" }, "You and Anna_K are already friends"],
    ["is the player", { ask: "yourself" }, "This is your own name"],
    ["has no room, for the player's own list is full", { ask: "own_full" }, "Your list of friends is full"],
    ["has a list that is full", { ask: "their_full" }, "The list of friends of Anna_K is full"],
    ["is blocked by the player", { ask: "you_blocked" }, "You have blocked Anna_K"],
    ["has gone since the search", { ask: "gone" }, "No player has this name"],
    ["is asked too often", { ask: 429 }, "Too many tries. Wait a moment."],
    ["is searched for too often", { find: 429 }, "Too many tries. Wait a moment."],
    ["is searched for without a connection", { find: "offline" }, "No connection. Try again in a moment."],
    ["is asked as the connection goes", { ask: "offline" }, "No connection. Try again in a moment."],
    ["meets a server that fails", { ask: 500 }, "That did not work. Try again."]
  ])("who %s: the player reads it under the field", async (_who, replies, why) => {
    server.lists = listsOf(FULL);
    server.players = ["Anna_K"];
    server.replies = replies;
    await open();
    server.lists = AFTER[String(replies.ask)] ?? listsOf(FULL);
    await ask("  anna_k ");
    expect(said()).toBe(why);
    expect(server.sent[0]).toEqual({ path: "find", name: "anna_k" });
    if (!("find" in replies)) expect(server.sent[1]).toEqual({ path: "ask", player: keyOf("Anna_K") });
    // Only what was done leaves the field empty: a name that was not right can be mended.
    expect(field().value).toBe(replies.ask === "asked" ? "" : "  anna_k ");
    fireEvent.change(field(), { target: { value: "B" } });
    expect(said()).toBe("");
  });

  const between = (list: "asked" | "asking" | "blocked"): ReturnType<typeof listsOf> => listsOf(["Ben"], { [list]: ["Anna_K"] });
  it.each<readonly [string, Reply, string, ReturnType<typeof listsOf>, ReturnType<typeof listsOf>]>([
    ["was asked and has refused, or was asked no longer", "asked", "Anna_K has been asked", between("asked"), listsOf(["Ben"])],
    ["was asked and is a friend now", "asked", "Anna_K has been asked", between("asked"), listsOf(["Ben", "Anna_K"])],
    ["was a friend and was removed", "already_friends", "You and Anna_K are already friends", listsOf(["Ben", "Anna_K"]), listsOf(["Ben"])],
    ["was a friend and is blocked", "already_friends", "You and Anna_K are already friends", listsOf(["Ben", "Anna_K"]), between("blocked")],
    ["was blocked and is not any more", "you_blocked", "You have blocked Anna_K", between("blocked"), listsOf(["Ben"])],
    ["found the player's list full, which has room again", "own_full", "Your list of friends is full", listsOf(FULL), listsOf(FULL.slice(1))]
  ])("who %s: what was read under the field goes as soon as it is not so", async (_who, reply, why, so, later) => {
    server.lists = listsOf(["Ben"]);
    server.players = ["Anna_K"];
    server.replies = { ask: reply };
    await open();
    // The page has not heard of it from anywhere else: the answer alone has to do.
    server.lists = so;
    await ask("Anna_K");
    expect(said()).toBe(why);
    await hears("gone", "Anna_K", later);
    expect(said()).toBe("");
  });

  it("finds nobody of that name, whatever is written", async () => {
    await open();
    await ask("Anna & Ben?");
    expect(said()).toBe("No player has this name");
    expect(server.sent).toEqual([{ path: "find", name: "Anna & Ben?" }]);
  });

  it("puts a friend on the list whom only the server knew of", async () => {
    server.players = ["Anna_K"];
    server.replies = { ask: "already_friends" };
    await open();
    server.lists = null;
    await ask("Anna_K");
    expect(names()).toContain("Anna_K");
  });

  it("puts who was asked over the friends, and the list back to its beginning", async () => {
    server.players = ["Anna_K"];
    server.replies = { ask: "asked" };
    await open();
    server.lists = null;
    rowsBox().scrollTop = 400;
    await ask("Anna_K");
    expect(over()).toEqual(["Anna_Khas not answered yet"]);
    expect(rowsBox().scrollTop).toBe(0);
  });

  it("makes friends at once of two who ask each other, and says it once", async () => {
    server.lists = listsOf([], { asking: ["Anna_K"] });
    server.players = ["Anna_K"];
    server.replies = { ask: "friends" };
    await open();
    server.lists = listsOf(["Anna_K"]);
    await ask("Anna_K");
    expect(over()).toEqual(["You and Anna_K are friends now"]);
    expect(said()).toBe("");
    expect(names()).toEqual(["Anna_K"]);
  });

  it("sends nothing without a name, and nothing twice", async () => {
    server.players = ["Anna_K"];
    server.replies = { ask: "asked" };
    await open();
    await ask("   ");
    expect(server.sent).toEqual([]);
    server.delay = 50;
    await ask("Anna_K");
    fireEvent.submit(field());
    await settle(40);
    fireEvent.submit(field());
    await settle(100);
    expect(server.sent.map(({ path }) => path)).toEqual(["find", "ask"]);
  });

  it("comes to nothing here when the window is closed before the answer", async () => {
    server.players = ["Anna_K"];
    server.replies = { ask: "asked" };
    await open();
    server.delay = 30;
    await ask("Anna_K");
    cleanup();
    await settle(100);
    expect(server.sent.map(({ path }) => path)).toEqual(["find", "ask"]);
  });

  it("keeps the next name that is written meanwhile", async () => {
    server.players = ["Anna_K"];
    server.replies = { ask: "asked" };
    await open();
    server.lists = null;
    server.delay = 30;
    await ask("Anna_K");
    fireEvent.change(field(), { target: { value: "Ben_T" } });
    await settle(100);
    expect(field().value).toBe("Ben_T");
    expect(over()).toEqual(["Anna_Khas not answered yet"]);
  });
});

describe("what can be done about a friend", () => {
  const more = (name: string): HTMLElement => screen.getByRole("button", { name: `${name}: more` });
  const choose = (name: string, word: string): void => {
    fireEvent.click(more(name));
    fireEvent.click(within(screen.getByRole("menu", { name: `${name}: more` })).getByRole("menuitem", { name: word }));
  };
  const question = (name: string): HTMLElement => screen.getByRole("dialog", { name });
  const press = (key: string): boolean => fireEvent.keyDown(document.activeElement!, { key });

  it("is to block them, after the player has read what that does", async () => {
    server.replies = { block: "blocked" };
    await open({ tells: [state(here("Anna"))] });
    choose("Anna", "Block");
    const asks = question("Block Anna?");
    expect(asks.textContent).toContain("You will not be friends, and neither of you can write a letter to the other.");
    expect(server.sent).toEqual([]);
    server.lists = null;
    fireEvent.click(within(asks).getByRole("button", { name: "Block" }));
    await settle();
    expect(server.sent).toEqual([{ path: "block", player: keyOf("Anna") }]);
    expect(screen.queryByRole("dialog", { name: "Block Anna?" })).toBeNull();
    expect(names()).toEqual(["Ben", "Carl"]);
  });

  it("is to remove them, and both can be left", async () => {
    server.replies = { remove: "removed" };
    await open();
    choose("Anna", "Remove");
    fireEvent.click(within(question("Remove Anna from your friends?")).getByRole("button", { name: "Cancel" }));
    await settle();
    expect(server.sent).toEqual([]);
    expect(document.activeElement).toBe(more("Anna"));
    choose("Anna", "Remove");
    server.lists = listsOf(["Ben", "Carl"]);
    fireEvent.click(within(question("Remove Anna from your friends?")).getByRole("button", { name: "Remove" }));
    await settle();
    expect(server.sent).toEqual([{ path: "remove", player: keyOf("Anna") }]);
    expect(names()).toEqual(["Ben", "Carl"]);
  });

  it("leaves the keyboard on the field when the friend's row has gone", async () => {
    server.replies = { remove: "removed" };
    await open();
    choose("Anna", "Remove");
    server.lists = listsOf(["Ben", "Carl"]);
    const go = within(question("Remove Anna from your friends?")).getByRole("button", { name: "Remove" });
    withKeyboard(go);
    fireEvent.click(go);
    await settle();
    expect(document.activeElement).toBe(field());
  });

  it("says why it did not work, in the same window", async () => {
    server.replies = { block: "offline" };
    await open();
    choose("Anna", "Block");
    fireEvent.click(within(question("Block Anna?")).getByRole("button", { name: "Block" }));
    await settle();
    expect(within(question("Block Anna?")).getByRole("alert").textContent).toBe("No connection. Try again in a moment.");
    expect(names()).toContain("Anna");
  });

  it("closes the question also when the friend has gone meanwhile", async () => {
    server.replies = { remove: "gone" };
    await open();
    choose("Anna", "Remove");
    server.lists = listsOf(["Ben", "Carl"]);
    fireEvent.click(within(question("Remove Anna from your friends?")).getByRole("button", { name: "Remove" }));
    await settle();
    expect(screen.queryByRole("dialog", { name: /Remove/u })).toBeNull();
    expect(names()).toEqual(["Ben", "Carl"]);
  });

  it("can be chosen with the keyboard, and left with Escape without closing the window", async () => {
    const { onClose } = await open();
    more("Anna").focus();
    fireEvent.click(more("Anna"));
    expect(document.activeElement!.textContent).toBe("Remove");
    press("ArrowDown");
    expect(document.activeElement!.textContent).toBe("Block");
    press("ArrowDown");
    expect(document.activeElement!.textContent).toBe("Remove");
    press("ArrowUp");
    expect(document.activeElement!.textContent).toBe("Block");
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more("Anna"));
    expect(onClose).not.toHaveBeenCalled();
    press("Escape");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("goes away with a press beside it, with Tab, and as the list moves, and the keyboard is on its button again", async () => {
    await open();
    const scrollAway = (): void => {
      const button = more("Anna").parentElement!;
      button.getBoundingClientRect = () => new DOMRect(0, -40, 34, 34);
      fireEvent.scroll(rowsBox());
    };
    const leave: readonly (readonly [() => unknown, HTMLElement | null])[] = [
      [() => press("Tab"), more("Anna")],
      [scrollAway, more("Anna")],
      // The press itself says where the focus goes.
      [() => fireEvent.pointerDown(field()), null]
    ];
    for (const [go, focused] of leave) {
      fireEvent.click(more("Anna"));
      expect(more("Anna").getAttribute("aria-expanded")).toBe("true");
      act(() => void go());
      expect(screen.queryByRole("menu")).toBeNull();
      expect(more("Anna").getAttribute("aria-expanded")).toBe("false");
      if (focused !== null) expect(document.activeElement).toBe(focused);
      else expect(document.activeElement).not.toBe(more("Anna"));
    }
  });

  it("does not move the row whose menu is open", async () => {
    await open();
    fireEvent.click(more("Anna"));
    fireEvent.pointerMove(screen.getByRole("menu"));
    tell(presence(here("Carl")));
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
  });
});

describe("whom the player has blocked", () => {
  const list = (): HTMLElement => screen.getByRole("dialog", { name: "Blocked players" });
  const openList = (): void => {
    fireEvent.click(screen.getByRole("button", { name: "Friends: more" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Blocked players" }));
  };

  it("has a place only while there is somebody", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Friends: more" })).toBeNull();
  });

  it("is unblocked one by one, and the window closes with the last", async () => {
    server.lists = listsOf([], { blocked: ["Rolf", "Sten"] });
    server.replies = { unblock: "unblocked" };
    await open();
    openList();
    expect(within(list()).getAllByRole("listitem").map((each) => each.querySelector("b")!.textContent)).toEqual(["Rolf", "Sten"]);
    server.lists = null;
    withKeyboard(within(list()).getByRole("button", { name: "Unblock Rolf" }));
    fireEvent.click(document.activeElement!);
    await settle();
    expect(within(list()).queryByText("Rolf")).toBeNull();
    expect(document.activeElement).toBe(list());
    withKeyboard(within(list()).getByRole("button", { name: "Unblock Sten" }));
    withKeyboard(list(), false);
    fireEvent.click(document.activeElement!);
    await settle();
    expect(document.activeElement).toBe(field());
    expect(server.sent).toEqual(["Rolf", "Sten"].map((name) => ({ path: "unblock", player: keyOf(name) })));
    expect(screen.queryByRole("dialog", { name: "Blocked players" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Friends: more" })).toBeNull();
  });

  it("stays blocked when it did not work, and it says why", async () => {
    server.lists = listsOf([], { blocked: ["Rolf"] });
    server.replies = { unblock: 429 };
    await open();
    openList();
    fireEvent.click(within(list()).getByRole("button", { name: "Unblock Rolf" }));
    await settle();
    expect(within(list()).getByRole("alert").textContent).toBe("Too many tries. Wait a moment.");
  });
});

describe("without the social line", () => {
  it("everything can still be done, and the server is asked what is so now", async () => {
    server.lists = listsOf(["Ben"], { asking: ["Anna"] });
    server.replies = { answer: "friends" };
    await open({ tells: [] });
    const before = server.asked;
    server.lists = listsOf(["Ben", "Anna", "Cora"]);
    fireEvent.click(sign("Accept", "Anna"));
    await settle();
    expect(server.asked).toBe(before + 1);
    expect(names()).toEqual(["Anna", "Ben", "Cora"]);
    expect(line("Anna")).toBeUndefined();
    expect(card("Anna")).toBeTruthy();
    expect(row("Anna").hasAttribute("data-online")).toBe(false);
  });
});

describe("in another language", () => {
  it("says everything in it", async () => {
    const words = friendTexts("lv");
    server.lists = listsOf([], { asking: ["Anna"], asked: ["Dora"], blocked: ["Rolf"] });
    await open({ locale: "lv" });
    expect(over()).toEqual([`Anna${words("wantsToBe")}`, `Dora${words("notAnswered")}`]);
    expect(sign(words("accept"), "Anna").title).toBe(words("accept"));
    expect(sign(getAppStrings("lv").cancel, "Dora").title).toBe("Atcelt");
    expect(screen.getByText(words("empty"))).toBeTruthy();
  });
});
