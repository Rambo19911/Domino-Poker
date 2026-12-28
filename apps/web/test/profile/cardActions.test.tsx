// @vitest-environment happy-dom
import type { FriendDeedDone, FriendLists, FriendRefusal, PublicKey } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerCardDialog } from "../../components/profile/PlayerCardDialog";
import { PlayerWindows, usePlayerOpener } from "../../components/profile/PlayerWindows";
import { OpenPlayer } from "../../components/profile/OpenPlayer";
import { TableReactions } from "../../components/reactions/TableReactions";
// A card asks for its words as it opens, and the first test would not wait for the file to be read.
import "../../lib/friends/texts";
import { viewer } from "../../lib/friends/viewer";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { accountOf, type Player } from "../../lib/profile/player";
import { NOTHING_PLAYED } from "../../lib/profile/tablePlay";
import type { ReactionLine } from "../../lib/reactions/news";
import type { ReactionSeat } from "../../lib/reactions/seat";
import { keyOf, PUBLIC_KEY } from "../publicKey";
import { profileServer, type ProfileServer } from "./profileServer";

/** What can be done about a player from their card, wherever it was opened. The server knows one card, Marta's. */

/** The words of friends come in a file of their own; false: that is still on its way. */
const words = vi.hoisted(() => ({ areHere: true }));
vi.mock("../../lib/friends/useFriendWords", async (original) => {
  const { useFriendWords } = await original<typeof import("../../lib/friends/useFriendWords")>();
  return {
    useFriendWords: (...asked: Parameters<typeof useFriendWords>) => {
      const known = useFriendWords(...asked);
      return words.areHere ? known : null;
    }
  };
});

const ME = keyOf("me");
const OWN = "K7QM2X";
const click = vi.fn();
const noop = (): void => {};

type Reply = FriendDeedDone | FriendRefusal | number | "offline";
const friends = {
  lists: null as FriendLists | null,
  replies: {} as Readonly<Record<string, Reply>>,
  /** Every question about friends, in order. */
  sent: [] as { readonly path: string; readonly player?: PublicKey; readonly accept?: boolean }[],
  /** Holds every answer until it is let go. */
  held: null as null | (() => void)[]
};
const letGo = (): void => friends.held?.splice(0).forEach((go) => go());

const NOBODY: FriendLists = { friends: [], asked: [], asking: [], blocked: [], code: OWN };
const MARTA = { u: PUBLIC_KEY, name: "Marta", avatar: "avatar-02" };
const martaOn = (list: "friends" | "asked" | "asking" | "blocked"): FriendLists => ({ ...NOBODY, [list]: [MARTA] });

const DONE: readonly Reply[] = ["asked", "friends", "declined", "removed", "blocked", "unblocked"];
function replied(reply: Reply): Response {
  if (reply === "offline") throw new TypeError("offline");
  if (typeof reply === "number") return Response.json({ error: "rate_limited" }, { status: reply });
  return DONE.includes(reply) ? Response.json({ answer: reply }) : Response.json({ error: reply }, { status: 409 });
}

let server: ProfileServer;
let token: string;
let tests = 0;
beforeEach(() => {
  server = profileServer();
  const cards = vi.mocked(fetch).getMockImplementation()!;
  Object.assign(friends, { lists: NOBODY, replies: {}, sent: [], held: null });
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const path = new URL(String(url), "http://localhost").pathname;
    if (!path.startsWith("/friends")) return cards(url, init);
    friends.sent.push({ path, ...(init?.body === undefined ? {} : (JSON.parse(String(init.body)) as object)) });
    const lists = friends.lists;
    if (friends.held !== null) await new Promise<void>((resolve) => friends.held!.push(resolve));
    if (path !== "/friends") return replied(friends.replies[path.split("/").at(-1)!]!);
    if (lists === null) throw new TypeError("offline");
    return Response.json(lists);
  });
  // What is known of an account stays for the next card: another account for each test.
  token = `token-of-${(tests += 1)}`;
  viewer.is({ token, key: ME });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: noop, removeEventListener: noop }));
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 9, 9)] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  viewer.is(null);
  words.areHere = true;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  click.mockReset();
});

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 5))));
const marta = accountOf(PUBLIC_KEY, { name: "Marta", avatarSrc: null, loadout: undefined })!;

function Openers({ people }: { readonly people: readonly Player[] }) {
  const openerOf = usePlayerOpener();
  return people.map((person) => {
    const opener = openerOf(person, 1);
    return opener === undefined ? null : <OpenPlayer key={person.name} {...opener} />;
  });
}

const card = (): HTMLElement => document.querySelector<HTMLElement>(".playerCardDialog")!;
const buttons = (): string[] => within(card()).getAllByRole("button").map((each) => each.getAttribute("aria-label") ?? each.textContent!);
const button = (name: string): HTMLElement => within(card()).getByRole("button", { name });
/** The place at the foot of the card. */
const foot = (): HTMLElement | null => card().querySelector(".cardActions");
const said = (): string => foot()!.querySelector('[role="status"]')!.textContent!;
const deeds = () => friends.sent.filter(({ path }) => path !== "/friends");

/** Marta's card, or that of another of the `people`, opened from a list. */
async function openFrom({ locale = "en" as Locale, people = [marta] as readonly Player[], who = "Marta" } = {}): Promise<void> {
  render(<PlayerWindows labels={getAppStrings(locale)} playClick={click}><Openers people={people} /></PlayerWindows>);
  fireEvent.click(document.querySelectorAll<HTMLElement>(".openPlayer")[people.findIndex(({ name }) => name === who)]!);
  await settle();
}

/** The same at a table whose match is on: `who` sits across. */
async function openAtTable(who: Player = marta, { hasReactions = true } = {}): Promise<{ readonly rerender: (turn: string | null) => void }> {
  const seats: readonly ReactionSeat[] = [
    { seat: 0, at: 0, self: true, name: "Me", player: accountOf(ME, { name: "Me", avatarSrc: null, loadout: undefined }) },
    { seat: 1, at: 1, self: false, name: who.name, player: who }
  ];
  const line: ReactionLine | null = hasReactions ? { send: () => true, give: () => true, subscribe: () => noop } : null;
  const labels = getAppStrings("en");
  const drawn = (ownTurn: string | null) => (
    <TableReactions labels={labels} room="r1" on seats={seats} line={line} clock={null}>
      <PlayerWindows labels={labels} playClick={click} table={{ play: { ...NOTHING_PLAYED, round: 1, ownTurn }, clock: null }}><Openers people={[who]} /></PlayerWindows>
    </TableReactions>
  );
  const view = render(drawn(null));
  expect(friends.sent, "nothing is asked before a card opens").toEqual([]);
  fireEvent.click(document.querySelector<HTMLElement>(".openPlayer")!);
  await settle();
  return { rerender: (turn) => view.rerender(drawn(turn)) };
}

/** What is asked first, over the card. */
const question = (name: string): HTMLElement => screen.getByRole("dialog", { name });
function choose(word: string): void {
  fireEvent.click(button("Marta: more"));
  fireEvent.click(screen.getByRole("menuitem", { name: word }));
}

describe("away from a table", () => {
  it("a stranger can be made a friend with one press, and there is no gift and no mute", async () => {
    friends.replies = { ask: "asked" };
    await openFrom();
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
    expect(button("Add friend").getAttribute("data-variant")).toBe("primary");
    friends.lists = martaOn("asked");
    fireEvent.click(button("Add friend"));
    fireEvent.click(button("Add friend"));
    await settle();
    expect(deeds()).toEqual([{ path: "/friends/ask", player: PUBLIC_KEY }]);
    expect(said()).toBe("Asked");
    expect(buttons()).toEqual(["Close", "Cancel", "Marta: more"]);
    expect(within(card()).queryByRole("alert")).toBeNull();
    expect(click).toHaveBeenCalled();
  });

  it("one's own card has the own link, and no way to add, remove or block oneself", async () => {
    viewer.is({ token, key: PUBLIC_KEY });
    await openFrom();
    expect(buttons()).toEqual(["Close", "Share your link"]);
    fireEvent.click(button("Share your link"));
    const window = question("Share your link");
    expect(window.closest(".playerCardDialog"), "beside the card, not in it").toBeNull();
    expect(within(window).getByRole<HTMLInputElement>("textbox", { name: "Your link" }).value).toContain(`/i/${OWN}`);
    expect(within(window).getAllByRole("link")).toHaveLength(4);
  });

  it("on a phone the own link goes to its list of apps", async () => {
    viewer.is({ token, key: PUBLIC_KEY });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: /reduce|coarse/u.test(query), media: query, addEventListener: noop, removeEventListener: noop }));
    const given = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { share: given });
    await openFrom();
    fireEvent.click(button("Share your link"));
    await settle();
    Reflect.deleteProperty(navigator, "share");
    expect(given).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: expect.stringContaining(`/i/${OWN}`) as string }));
    expect(screen.queryByRole("dialog", { name: "Share your link" })).toBeNull();
  });

  it("who was asked is said to be, and the ask can be taken back", async () => {
    friends.lists = martaOn("asked");
    friends.replies = { remove: "removed" };
    await openFrom();
    friends.lists = NOBODY;
    fireEvent.click(button("Cancel Marta"));
    await settle();
    expect(deeds()).toEqual([{ path: "/friends/remove", player: PUBLIC_KEY }]);
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
  });

  it.each([
    ["Accept", true, "friends", martaOn("friends"), "Your friend"],
    ["Decline", false, "declined", NOBODY, ""]
  ] as const)("who asks is answered: %s", async (word, accept, answer, lists, says) => {
    friends.lists = martaOn("asking");
    friends.replies = { answer };
    await openFrom();
    expect(said()).toBe("wants to be your friend");
    expect(buttons()).toEqual(["Close", "Decline", "Accept", "Marta: more"]);
    friends.lists = lists;
    fireEvent.click(button(`${word} Marta`));
    // While the server is asked both signs say that they do nothing.
    expect(button(`${word} Marta`).getAttribute("aria-disabled")).toBe("true");
    await settle();
    expect(deeds()).toEqual([{ path: "/friends/answer", player: PUBLIC_KEY, accept }]);
    expect(said()).toBe(says);
  });

  it("who asks can be blocked, after the player has read what that does, and be let back in", async () => {
    friends.lists = martaOn("asking");
    friends.replies = { block: "blocked", unblock: "unblocked" };
    await openFrom();
    // The hand has just been here: what it did itself shows all the same.
    fireEvent.pointerMove(foot()!);
    choose("Block");
    expect(deeds()).toEqual([]);
    const asks = question("Block Marta?");
    expect(asks.closest(".playerCardDialog")).toBeNull();
    friends.lists = martaOn("blocked");
    fireEvent.click(within(asks).getByRole("button", { name: "Block" }));
    await settle();
    expect(screen.queryByRole("dialog", { name: "Block Marta?" })).toBeNull();
    expect(said()).toBe("You have blocked Marta");
    expect(buttons()).toEqual(["Close", "Unblock"]);
    friends.lists = NOBODY;
    fireEvent.click(button("Unblock"));
    await settle();
    expect(deeds().map(({ path }) => path)).toEqual(["/friends/block", "/friends/unblock"]);
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
  });

  it("a friend can be removed", async () => {
    friends.lists = martaOn("friends");
    friends.replies = { remove: "removed" };
    await openFrom();
    expect(said()).toBe("Your friend");
    expect(buttons()).toEqual(["Close", "Marta: more"]);
    fireEvent.click(button("Marta: more"));
    expect(screen.getAllByRole("menuitem").map((each) => [each.textContent, each.dataset.danger])).toEqual([["Remove", "false"], ["Block", "true"]]);
    fireEvent.click(button("Marta: more"));
    choose("Remove");
    friends.lists = NOBODY;
    fireEvent.click(within(question("Remove Marta from your friends?")).getByRole("button", { name: "Remove" }));
    await settle();
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
  });

  it("a guest is offered nothing, and nothing is asked of the server", async () => {
    viewer.is(null);
    await openFrom();
    expect(buttons()).toEqual(["Close"]);
    expect(foot()).toBeNull();
    expect(friends.sent).toEqual([]);
  });

  it("says it in the reader's language", async () => {
    friends.lists = martaOn("friends");
    await openFrom({ locale: "lv" });
    expect(said()).toBe("Jūs esat draugi");
  });

  it("an account that is gone cannot be asked", async () => {
    server.read = 404;
    await openFrom();
    expect(foot()).toBeNull();
  });
});

describe("while the server answers", () => {
  it("the place is kept: nothing comes into the card that would move it", async () => {
    friends.held = [];
    words.areHere = false;
    await openFrom();
    expect(foot(), "before there are words").not.toBeNull();
    cleanup();
    words.areHere = true;
    await openFrom();
    expect(foot()).not.toBeNull();
    expect(buttons()).toEqual(["Close"]);
    // There is nothing yet that could change under the hand.
    fireEvent.pointerMove(foot()!);
    letGo();
    await settle();
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
  });

  it("the own link cannot be pressed before there is one", async () => {
    viewer.is({ token, key: PUBLIC_KEY });
    friends.held = [];
    await openFrom();
    expect(foot()!.hasAttribute("inert")).toBe(true);
    letGo();
    await settle();
    expect(foot()!.hasAttribute("inert")).toBe(false);
  });

  it("what is known from before stands there at once", async () => {
    friends.lists = martaOn("friends");
    await openFrom();
    cleanup();
    friends.held = [];
    await openFrom();
    expect(said()).toBe("Your friend");
  });

  it("a button does not become another one under the hand: that waits until the hand is still", async () => {
    await openFrom();
    cleanup();
    friends.lists = martaOn("asking");
    friends.held = [];
    await openFrom();
    vi.useFakeTimers();
    fireEvent.pointerMove(foot()!);
    letGo();
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(600)));
    expect(buttons()).toEqual(["Close", "Decline", "Accept", "Marta: more"]);
  });

  it("nor does an open menu get other items, however long it is open", async () => {
    friends.lists = martaOn("friends");
    await openFrom();
    cleanup();
    friends.lists = martaOn("asking");
    friends.held = [];
    await openFrom();
    vi.useFakeTimers();
    fireEvent.click(button("Marta: more"));
    letGo();
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Remove", "Block"]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_100)));
    expect(buttons()).toEqual(["Close", "Decline", "Accept", "Marta: more"]);
  });

  it("but what the player does shows at once, with the hand still there", async () => {
    friends.replies = { ask: "asked" };
    await openFrom();
    fireEvent.pointerDown(button("Add friend"));
    fireEvent.pointerUp(button("Add friend"));
    fireEvent.click(button("Add friend"));
    await settle();
    expect(said()).toBe("Asked");
  });

  it("says when it is not known what is between the two", async () => {
    friends.lists = null;
    await openFrom();
    expect(foot()!.textContent).toBe("Your friends could not be loaded.");
    expect(buttons()).toEqual(["Close"]);
  });
});

describe("why a press came to nothing", () => {
  const why = (): string | undefined => within(card()).queryByRole("alert")?.textContent ?? undefined;

  it.each([
    [429, "Too many tries. Wait a moment."],
    ["offline", "No connection. Try again in a moment."],
    ["own_full", "Your list of friends is full"],
    ["their_full", "The list of friends of Marta is full"],
    ["gone", "No player has this name"]
  ] as const)("is said under it: %s", async (reply, words) => {
    friends.replies = { ask: reply };
    await openFrom();
    fireEvent.click(button("Add friend"));
    await settle();
    expect(why()).toBe(words);
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
    // And it goes with the next press that does come to something.
    friends.replies = { ask: "asked" };
    friends.lists = martaOn("asked");
    fireEvent.click(button("Add friend"));
    await settle();
    expect(why()).toBeUndefined();
  });

  it("is not said where the card shows it by itself: they had asked first, or were friends already", async () => {
    for (const reply of ["friends", "already_friends"] as const) {
      viewer.is({ token: (token += "+"), key: ME });
      friends.lists = NOBODY;
      friends.replies = { ask: reply };
      await openFrom();
      friends.lists = martaOn("friends");
      fireEvent.click(button("Add friend"));
      await settle();
      expect(said(), reply).toBe("Your friend");
      expect(why(), reply).toBeUndefined();
      cleanup();
    }
  });

  it("an answer to somebody who has taken their ask back has no words: the card shows that there is none", async () => {
    friends.lists = martaOn("asking");
    friends.replies = { answer: "gone" };
    await openFrom();
    friends.lists = NOBODY;
    fireEvent.click(button("Accept Marta"));
    await settle();
    expect(why()).toBeUndefined();
    expect(buttons()).toEqual(["Close", "Add friend", "Marta: more"]);
  });
});

describe("at a table", () => {
  it("the actions of today stand first, as they are, and what is between the two under them", async () => {
    await openAtTable();
    expect(buttons()).toEqual(["Close", "Send a gift", "Mute", "Add friend", "Marta: more"]);
    expect([...card().querySelectorAll(".playerActions button")].map((each) => each.textContent)).toEqual(["Send a gift", "Mute"]);
    expect(button("Send a gift").getAttribute("data-variant")).toBe("primary");
    expect(button("Add friend").getAttribute("data-variant")).toBe("secondary");
  });

  it("who is blocked there is muted there too, and stays so when the block is taken back", async () => {
    friends.replies = { block: 429, unblock: "unblocked" };
    await openAtTable();
    choose("Block");
    const block = within(question("Block Marta?")).getByRole("button", { name: "Block" });
    fireEvent.click(block);
    await settle();
    expect(buttons(), "nothing was done").toContain("Mute");
    friends.replies = { block: "blocked", unblock: "unblocked" };
    friends.lists = martaOn("blocked");
    fireEvent.click(block);
    await settle();
    expect(buttons()).toEqual(["Close", "Send a gift", "Unmute", "Unblock"]);
    friends.lists = NOBODY;
    fireEvent.click(button("Unblock"));
    await settle();
    expect(buttons()).toEqual(["Close", "Send a gift", "Unmute", "Add friend", "Marta: more"]);
    fireEvent.click(button("Unmute"));
    expect(buttons()).toContain("Mute");
  });

  it("who is removed there is not muted", async () => {
    friends.replies = { remove: "removed" };
    friends.lists = martaOn("friends");
    await openAtTable();
    choose("Remove");
    friends.lists = NOBODY;
    fireEvent.click(within(screen.getAllByRole("dialog").at(-1)!).getByRole("button", { name: "Remove" }));
    await settle();
    expect(buttons()).toEqual(["Close", "Send a gift", "Mute", "Add friend", "Marta: more"]);
  });

  it("one's own card has the link there too", async () => {
    viewer.is({ token, key: PUBLIC_KEY });
    await openAtTable(marta, { hasReactions: false });
    expect(buttons()).toEqual(["Close", "Share your link"]);
  });

  it("the turn that comes closes the question with the card", async () => {
    const table = await openAtTable();
    choose("Block");
    expect(question("Block Marta?")).toBeTruthy();
    act(() => table.rerender("t1"));
    expect(screen.queryAllByRole("dialog")).toEqual([]);
    expect(deeds()).toEqual([]);
  });

  it.each(["guest", "bot"] as const)("a %s has nothing to be asked", async (kind) => {
    await openAtTable({ kind, name: "Cids", avatarSrc: null, loadout: undefined });
    const note = document.querySelector<HTMLElement>(".playerNoteDialog")!;
    expect(within(note).queryByRole("button", { name: "Add friend" })).toBeNull();
    expect(note.querySelector(".cardActions")).toBeNull();
    expect(friends.sent).toEqual([]);
  });
});

describe("the keyboard", () => {
  const withKeyboard = (element: HTMLElement): void => {
    element.focus();
    // happy-dom does not tell a keyboard from a finger.
    vi.spyOn(element, "matches").mockImplementation((selector) => selector === ":focus-visible");
  };

  it("stays on the card when the button it pressed goes: not on the next one, which does something else", async () => {
    friends.replies = { ask: "asked", block: "blocked" };
    await openFrom();
    const add = button("Add friend");
    withKeyboard(add);
    friends.lists = martaOn("asked");
    fireEvent.click(add);
    await settle();
    expect(document.activeElement).toBe(card().querySelector(".playerCard"));

    choose("Block");
    const go = within(question("Block Marta?")).getByRole("button", { name: "Block" });
    withKeyboard(go);
    friends.lists = martaOn("blocked");
    fireEvent.click(go);
    await settle();
    expect(document.activeElement).toBe(card().querySelector(".playerCard"));
  });
});

describe("the player's own card, from the profile", () => {
  const own = async (): Promise<void> => {
    render(<PlayerCardDialog labels={getAppStrings("en")} locale="en" playerKey={PUBLIC_KEY} ownToken="token-1" playClick={click} onClose={noop} />);
    await settle();
  };

  it("has the own link at its foot, but not while the trophies are chosen", async () => {
    await own();
    expect(buttons().at(-1)).toBe("Share your link");
    fireEvent.click(within(card()).getAllByRole("listitem")[0]!.querySelector("button")!);
    expect(within(card()).queryByRole("button", { name: "Share your link" })).toBeNull();
    fireEvent.click(button("OK"));
    fireEvent.click(button("Share your link"));
    expect(question("Share your link")).toBeTruthy();
  });
});
