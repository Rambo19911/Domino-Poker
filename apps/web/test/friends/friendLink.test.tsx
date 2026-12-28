// @vitest-environment happy-dom
import type { ClaimRefusal, FriendDeedDone, FriendRefusal, PublicKey, SwitchKey, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
// The windows ask for their words as they open, and the first test would not wait for the file to be read.
import "../../lib/friends/texts";
import { en } from "../../lib/locales/en";
import { createVisitCounter } from "../../lib/visits/visitCounter";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";

/**
 * Somebody comes by a friend's link, in the whole game with only the server's answers made up and a table that is over
 * at a press: what they are asked, when, and what the server hears.
 */

vi.mock("../../components/DominoPokerGame", async () => {
  const { useState } = await import("react");
  const { useCountedGame } = await import("../../lib/visits/useCountedGame");
  return {
    DominoPokerGame: ({ onExitToLobby }: { readonly onExitToLobby: () => void }) => {
      const [isOver, setIsOver] = useState(false);
      useCountedGame("poker", "the only one", isOver);
      return (
        <main data-testid="table">
          <button onClick={() => setIsOver(true)}>last tile</button>
          <button onClick={onExitToLobby}>leave</button>
        </main>
      );
    }
  };
});

/** The counter of visits of the page that is open: each page has its own, over what the tab keeps. */
const page = vi.hoisted(() => ({ visits: null as unknown as ReturnType<typeof createVisitCounter> }));
vi.mock("../../lib/visits/countVisits", () => ({ visits: { game: (...told: Parameters<typeof page.visits.game>) => page.visits.game(...told) } }));

const DAY = 86_400_000;
const NOON = Date.parse("2026-12-28T12:00:00Z");
const [JOAO, MARIA] = ["K7QM2X", "ABCDEF"];
const person = (name: string): social.Person => ({ u: keyOf(name), name, avatar: "avatar-03" });
const OWNERS: Readonly<Record<string, social.Person>> = { [JOAO!]: person("JoaoR"), [MARIA!]: person("Maria") };

type ClaimReply = "friends" | "not friends" | ClaimRefusal | "lost";
const server = {
  /** Who has the account that is made or logged in to next. */
  name: "Rita",
  /** "nobody": the account is signed out elsewhere. "silent": it is not known yet who plays. */
  account: "known" as "known" | "nobody" | "silent",
  /** Who plays is known after this. */
  accountAfter: Promise.resolve(),
  /** Null: the lists cannot be had now. */
  friends: [] as readonly social.Person[] | null,
  /** The lists come after this. */
  listsAfter: Promise.resolve(),
  /** How many claims it had heard each time a page asked which gifts wait. */
  gifts: [] as number[],
  /** Whose links are nobody's any more. */
  gone: [] as readonly string[],
  /** Null: it does not say. */
  off: [] as readonly SwitchKey[] | null,
  /** What the claims come to, one after another; the last one stays. */
  claims: ["friends"] as readonly ClaimReply[],
  ask: "asked" as FriendDeedDone | FriendRefusal | "offline",
  /** Every claim and every ask, in order. */
  heard: [] as string[]
};

const refused = (error: string, status = 409): Response => Response.json({ error }, { status });
const account = () => ({ id: server.name, publicKey: keyOf(server.name), username: server.name, avatar: "avatar-07" });

function claimed(who: string, { code }: { readonly code: string }): Response {
  server.heard.push(`${who} claims ${code}`);
  const [reply, ...later] = server.claims;
  if (later.length > 0) server.claims = later;
  if (reply === "lost") throw new Error("offline");
  if (reply === "friends") server.friends = [OWNERS[code]!];
  return reply === "friends" || reply === "not friends" ? Response.json({ player: OWNERS[code], friends: reply === "friends" }) : refused(reply!);
}

function asked(who: string, { player }: { readonly player: PublicKey }): Response {
  server.heard.push(`${who} asks ${Object.values(OWNERS).find(({ u }) => u === player)!.name}`);
  if (server.ask === "offline") throw new Error("offline");
  return server.ask === "asked" || server.ask === "friends" ? Response.json({ answer: server.ask }) : refused(server.ask);
}

async function answerTo({ pathname }: URL, init: RequestInit): Promise<Response> {
  const body = init.body === undefined ? {} : JSON.parse(String(init.body));
  const who = new Headers(init.headers).get("authorization")?.replace("Bearer token of ", "") ?? "nobody";
  const [, invited] = /^\/friends\/invite\/(\w+)$/u.exec(pathname) ?? [];
  if (invited !== undefined) return Response.json({ player: server.gone.includes(invited) ? null : (OWNERS[invited] ?? null) });
  switch (pathname) {
    case "/auth/register":
    case "/auth/login":
      return Response.json({ token: `token of ${server.name}`, user: account() });
    case "/auth/me":
      await server.accountAfter;
      if (server.account === "silent") return new Promise(() => undefined);
      if (server.account === "nobody") return refused("unauthorized", 401);
      return Response.json({ user: account(), stats: null, balance: 5_000 });
    case "/auth/logout":
      return Response.json({ ok: true });
    case "/friends":
      await server.listsAfter;
      if (server.friends === null) return refused("unavailable", 503);
      return Response.json({ friends: server.friends, asked: [], asking: [], blocked: [], code: "ZZZZZ2" });
    case "/friends/claim":
      return claimed(who, body);
    case "/friends/ask":
      return asked(who, body);
    case "/parcels":
      server.gifts.push(server.heard.length);
      return Response.json({ parcels: [] });
    case "/switches":
      return server.off === null ? new Promise(() => undefined) : Response.json({ off: server.off });
    default:
      return new Promise(() => undefined);
  }
}

const settle = (ms = 60): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function press(button: HTMLElement): Promise<void> {
  fireEvent.click(button);
  await settle(300);
}
const button = (name: string): HTMLElement => screen.getAllByRole("button", { name })[0]!;
const dialog = (): HTMLElement | null => screen.queryByRole("dialog");
/** The words of the window on the page; null: there is none. */
const said = (): string | null => dialog()?.textContent ?? null;
const bySite = (name: string): Promise<void> => press(within(dialog()!).getByRole("button", { name }));

/** The page comes at this address, or comes anew: what it knew is gone but for what the browser keeps. */
async function open(address = "/"): Promise<void> {
  cleanup();
  window.history.replaceState(null, "", address);
  const key = "domino-poker-visit";
  page.visits = createVisitCounter({ send: () => undefined, storage: { read: () => sessionStorage.getItem(key), write: (text) => sessionStorage.setItem(key, text) }, from: () => ({ referrer: "", host: "" }) });
  render(<AppShell />);
  page.visits.arrive("game");
  await settle();
}
async function play({ toTheEnd = true } = {}): Promise<void> {
  await press(button("Play"));
  expect(screen.getByTestId("table")).toBeTruthy();
  if (toTheEnd) await press(button("last tile"));
}
async function playAGame(how?: { readonly toTheEnd: boolean }): Promise<void> {
  await play(how);
  await press(button("leave"));
}
/** In the window to sign in, which is open. */
async function signIn(way: string): Promise<void> {
  await press(screen.getByRole("tab", { name: way }));
  fireEvent.submit(document.querySelector(".authDialog form")!);
  await settle(300);
}
async function signInFromTheBar(way: string): Promise<void> {
  await press(document.querySelector<HTMLElement>(".lobbyLoginButton")!);
  await signIn(way);
}
async function logOut(): Promise<void> {
  await press(document.querySelector<HTMLElement>(".lobbyProfile")!);
  await press(screen.getByRole("button", { name: en.logOut }));
}

/** A friend waits at a table and calls. */
async function calls(name: string): Promise<void> {
  const line = StubSocket.all.filter(({ url }) => url.endsWith("/ws/social")).at(-1)!;
  act(() => line.up().emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: {} }));
  act(() => line.emit({ type: "SOCIAL_CALL", player: person(name), code: "ABCD2345", over: false }));
  await settle();
}

const TO_BE_FRIENDS = "Create an account to be friends with JoaoR";
const GIFT = "A gift of 5,000 coins waits for you in the lobby";
const NOW_FRIENDS = "You and JoaoR are friends now";
const QUESTION = "Add JoaoR as a friend?";

beforeEach(() => {
  vi.useFakeTimers({ now: NOON });
  stubSockets();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("domino-poker-locale", "en");
  Object.assign(server, { name: "Rita", account: "known", accountAfter: Promise.resolve(), friends: [], listsAfter: Promise.resolve(), gifts: [], gone: [], off: [], claims: ["friends"], ask: "asked", heard: [] });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => answerTo(new URL(address), init));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("a guest who came by a friend's link", () => {
  it("plays first: the link leaves the address, and nothing is asked", async () => {
    await open(`/#friend=${JOAO}`);
    expect(window.location.hash).toBe("");
    expect(dialog()).toBeNull();
    await play();
    expect(dialog()).toBeNull();
  });

  it("is asked once to create an account, after the first game that was played to its end", async () => {
    await open(`/#friend=${JOAO}`);
    await playAGame({ toTheEnd: false });
    expect(dialog()).toBeNull();
    await playAGame();
    expect(said()).toContain(TO_BE_FRIENDS);
    expect(said()).toContain(GIFT);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe(en.register);

    await bySite(en.close);
    await playAGame();
    expect(dialog()).toBeNull();
    await open();
    await playAGame();
    expect(dialog()).toBeNull();
  });

  it("is not asked again when the same link is pressed once more, but for another friend", async () => {
    await open(`/#friend=${JOAO}`);
    await playAGame();
    await bySite(en.close);
    await open(`/#friend=${JOAO}`);
    expect(dialog()).toBeNull();
    await open(`/#friend=${MARIA}`);
    expect(said()).toContain("friends with Maria");
  });

  it("reads whom they came to wherever they create an account: behind Friends, and under Register", async () => {
    await open(`/#friend=${JOAO}`);
    await press(document.querySelector<HTMLElement>(".lobbyFriendsButton")!);
    expect(said()).toContain(TO_BE_FRIENDS);
    await bySite(en.close);
    await press(document.querySelector<HTMLElement>(".lobbyLoginButton")!);
    expect(said()).not.toContain(TO_BE_FRIENDS);
    await press(screen.getByRole("tab", { name: en.register }));
    expect(said()).toContain(TO_BE_FRIENDS);
  });

  it("is a friend with the new account, which claims once and reads it", async () => {
    await open(`/#friend=${JOAO}`);
    await playAGame();
    await signIn(en.register);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(said()).toContain(NOW_FRIENDS);
    expect(said()).toContain(GIFT);
    await bySite(en.ok);
    expect(dialog()).toBeNull();
    // The gift is laid ready with the claim: before it there is none to ask for.
    expect(server.gifts.at(-1)).toBe(1);
    await open();
    expect(dialog()).toBeNull();
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
  });

  it.each([
    [29, [`Rita claims ${JOAO}`]],
    [31, []]
  ])("who creates the account on day %i", async (day, heard) => {
    await open(`/#friend=${JOAO}`);
    vi.setSystemTime(NOON + day * DAY);
    await open();
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual(heard);
  });

  it("of two links has come by the latest", async () => {
    await open(`/#friend=${MARIA}`);
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
  });

  it("leaves nothing for the next to create an account in the same browser", async () => {
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    await bySite(en.ok);
    await logOut();
    server.name = "Sofia";
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(dialog()).toBeNull();
  });

  it("is promised no coins while there are none to be had", async () => {
    server.off = ["inviteBonus"];
    await open(`/#friend=${JOAO}`);
    await playAGame();
    expect(said()).toContain(TO_BE_FRIENDS);
    expect(said()).not.toContain("5,000");
    await signIn(en.register);
    expect(said()).toContain(NOW_FRIENDS);
    expect(said()).not.toContain("5,000");
  });

  it("is promised no coins until it is known whether there are any", async () => {
    server.off = null;
    await open(`/#friend=${JOAO}`);
    await playAGame();
    expect(said()).toContain(TO_BE_FRIENDS);
    expect(said()).not.toContain("5,000");
  });

  it("comes as well by the link to a friend's table, and is told nothing of a link that is nobody's there", async () => {
    // No table can have this code: the player stays in the lobby.
    server.gone = [MARIA!];
    await open(`/#join=nothing&friend=${MARIA}`);
    expect(dialog()).toBeNull();
    await open(`/#join=nothing&friend=${JOAO}`);
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(said()).toContain(NOW_FRIENDS);
  });

  it("is told nothing when the two could not become friends", async () => {
    server.claims = ["not friends"];
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(dialog()).toBeNull();
  });
});

describe("in the multiplayer lobby, where the link to a table leads", () => {
  /** A tab that has played, is at the multiplayer lobby and opens this address; the server of the games welcomes it. */
  async function openThere(address: string): Promise<void> {
    await open();
    await playAGame();
    sessionStorage.setItem("domino-poker-screen", "mp-lobby");
    await open(address);
    await welcome();
    expect(document.querySelector(".mpLobby")).toBeTruthy();
  }
  /** By the server of the games: again for each account. */
  async function welcome(): Promise<void> {
    await act(async () => void StubSocket.all.filter(({ url }) => url.endsWith("/ws")).at(-1)!.up());
    await settle();
  }

  it("a guest is asked too, and their account claims", async () => {
    await openThere(`/#friend=${JOAO}`);
    expect(said()).toContain(TO_BE_FRIENDS);
    expect(said()).toContain(GIFT);
    await signIn(en.register);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    await welcome();
    expect(said()).toContain(NOW_FRIENDS);
  });

  it.each([
    ["a guest", null],
    ["a player with an account", "token of Rita"]
  ])("%s is asked nothing on the way to the table", async (_who, token) => {
    if (token !== null) localStorage.setItem("domino-poker-auth-token", token);
    await openThere(`/#join=ABCD2345&friend=${JOAO}`);
    expect(dialog()).toBeNull();
  });
});

describe("a claim whose answer is lost", () => {
  it("is made again, and that it was heard the first time is as good", async () => {
    server.claims = ["lost", "already"];
    await open(`/#friend=${JOAO}`);
    server.friends = [OWNERS[JOAO!]!];
    await signInFromTheBar(en.register);
    expect(dialog()).toBeNull();
    await settle(1_500);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`, `Rita claims ${JOAO}`]);
    expect(said()).toContain(NOW_FRIENDS);
  });

  it("is made by the next page, by that account alone", async () => {
    server.claims = ["lost"];
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    await settle(200_000);
    server.heard = [];
    server.claims = ["friends"];
    await open();
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(said()).toContain(NOW_FRIENDS);

    localStorage.clear();
    server.claims = ["lost"];
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    await logOut();
    server.heard = [];
    server.name = "Sofia";
    await signInFromTheBar(en.logIn);
    expect(server.heard.filter((said) => said.startsWith("Sofia"))).toEqual([]);
  });
});

describe("a claim that nobody has answered for minutes", () => {
  it("is made again as soon as the connection is back, and not while one is on its way", async () => {
    server.claims = ["lost"];
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    const back = (): Promise<void> => act(async () => void window.dispatchEvent(new Event("online")));
    await back();
    expect(server.heard).toHaveLength(1);
    await settle(200_000);
    server.heard = [];
    server.claims = ["friends"];
    await back();
    await settle();
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(said()).toContain(NOW_FRIENDS);
  });

  it("says nothing when it was heard, and the two are no friends all the same", async () => {
    server.claims = ["lost", "already"];
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    await settle(1_500);
    expect(server.heard).toHaveLength(2);
    expect(dialog()).toBeNull();
  });
});

describe("somebody with an account who opens a friend's link", () => {
  beforeEach(() => localStorage.setItem("domino-poker-auth-token", "token of Rita"));

  it("is asked, and nothing happens before the yes", async () => {
    await open(`/#friend=${JOAO}`);
    expect(said()).toContain(QUESTION);
    expect(server.heard).toEqual([]);
    await bySite(en.cancel);
    expect(dialog()).toBeNull();
    expect(server.heard).toEqual([]);
    await open();
    expect(dialog()).toBeNull();
  });

  it("is asked nothing while it is not known who plays, nor whether the two are friends", async () => {
    await open();
    await playAGame();
    server.account = "silent";
    await open(`/#friend=${JOAO}`);
    expect(dialog()).toBeNull();
    server.account = "known";
    let tell = (): void => undefined;
    server.listsAfter = new Promise((resolve) => (tell = resolve));
    await open();
    expect(dialog()).toBeNull();
    tell();
    await settle();
    expect(said()).toContain(QUESTION);
  });

  it("is asked when the lists cannot be had: the server says what is so to a yes", async () => {
    server.friends = null;
    await open(`/#friend=${JOAO}`);
    expect(said()).toContain(QUESTION);
  });

  it("is asked when the layer over the lobby is closed", async () => {
    let tell = (): void => undefined;
    server.listsAfter = new Promise((resolve) => (tell = resolve));
    await open(`/#friend=${JOAO}`);
    await press(button("Boss Arena"));
    tell();
    await settle();
    expect(document.querySelector(".linkDialog")).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await settle(300);
    expect(said()).toContain(QUESTION);
  });

  it("is not asked while another friend calls them to a table, nor on the way there, but once the call is answered", async () => {
    let tell = (): void => undefined;
    server.listsAfter = new Promise((resolve) => (tell = resolve));
    await open(`/#friend=${JOAO}`);
    await calls("Maria");
    tell();
    await settle();
    expect([dialog(), document.querySelector(".callNotice")?.textContent]).toEqual([null, "Maria calls you to a table"]);
    await press(screen.getByRole("button", { name: "Decline Maria" }));
    expect(said()).toContain(QUESTION);
    await open();
    await calls("Maria");
    await settle();
    await press(screen.getByRole("button", { name: "Accept Maria" }));
    expect([dialog(), document.querySelector(".mpLobby") === null]).toEqual([null, false]);
  });

  it("goes on reading what is open when a call comes: it does not go from under a press", async () => {
    await open(`/#friend=${JOAO}`);
    await calls("Maria");
    expect(said()).toContain(QUESTION);
    expect(document.querySelector(".callNotice")).not.toBeNull();
    await bySite("Add friend");
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
  });

  it("has nothing else offered beside the question, and no question once the account is signed out elsewhere", async () => {
    vi.stubGlobal("__dominoInstallPromptEvent", new Event("beforeinstallprompt"));
    await open(`/#friend=${JOAO}`);
    expect(document.querySelector(".installBanner")).toBeNull();
    await bySite(en.cancel);
    expect(document.querySelector(".installBanner")).toBeTruthy();

    server.name = "JoaoR";
    await open(`/#friend=${JOAO}`);
    expect(said()).toContain("This is your own link");
    server.account = "nobody";
    window.dispatchEvent(new StorageEvent("storage", { key: "domino-poker-reward-taken" }));
    await settle(400);
    expect(dialog()).toBeNull();
  });

  it("asks the friend with a yes: an old account came by nobody's link", async () => {
    server.claims = ["too_late"];
    await open(`/#friend=${JOAO}`);
    await bySite("Add friend");
    expect(server.heard).toEqual([`Rita claims ${JOAO}`, "Rita asks JoaoR"]);
    expect(said()).toContain("JoaoR has been asked");
    await bySite(en.ok);
    await open();
    expect(dialog()).toBeNull();
  });

  it("becomes a friend at once with an account so new that it may still say by whose link it came", async () => {
    await open(`/#friend=${JOAO}`);
    const yes = within(dialog()!).getByRole("button", { name: "Add friend" });
    fireEvent.click(yes);
    await press(yes);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(said()).toContain(NOW_FRIENDS);
    expect(said()).toContain(GIFT);
  });

  it("reads that they are friends, and of no gift, when the other one had asked before", async () => {
    Object.assign(server, { claims: ["already"], ask: "friends" });
    await open(`/#friend=${JOAO}`);
    await bySite("Add friend");
    expect(said()).toContain(NOW_FRIENDS);
    expect(said()).not.toContain("5,000");
  });

  it("can say yes again when there was no connection", async () => {
    Object.assign(server, { claims: ["too_late"], ask: "offline" });
    await open(`/#friend=${JOAO}`);
    await bySite("Add friend");
    expect(said()).toContain("No connection");
    server.ask = "asked";
    await bySite("Add friend");
    expect(said()).toContain("JoaoR has been asked");
  });

  it("learns nothing of a block, for the server answers as with anybody", async () => {
    server.claims = ["not friends"];
    await open(`/#friend=${JOAO}`);
    await bySite("Add friend");
    expect(server.heard).toEqual([`Rita claims ${JOAO}`, "Rita asks JoaoR"]);
    expect(said()).toContain("JoaoR has been asked");
  });

  it("reads what only they know: whom they have blocked, and that their own list is full", async () => {
    server.claims = ["too_late"];
    for (const [answer, words] of [["you_blocked", "You have blocked JoaoR"], ["own_full", "Your list of friends is full"]] as const) {
      server.ask = answer;
      await open(`/#friend=${JOAO}`);
      await bySite("Add friend");
      expect(said()).toContain(words);
      await bySite(en.ok);
      expect(dialog()).toBeNull();
    }
  });

  it("is asked nothing about a friend", async () => {
    server.friends = [OWNERS[JOAO!]!];
    await open(`/#friend=${JOAO}`);
    expect(dialog()).toBeNull();
    server.friends = [];
    await open();
    expect(dialog()).toBeNull();
  });

  it("reads that a link is their own, or nobody's", async () => {
    server.name = "JoaoR";
    await open(`/#friend=${JOAO}`);
    expect(said()).toContain("This is your own link");
    await bySite(en.ok);
    server.gone = [MARIA!];
    await open(`/#friend=${MARIA}`);
    expect(said()).toContain("This link no longer works.");
    await bySite(en.ok);
    await open();
    expect(dialog()).toBeNull();
    expect(server.heard).toEqual([]);
  });

  it("reads that a link is nobody's when that is known sooner than who plays", async () => {
    server.gone = [MARIA!];
    let tell = (): void => undefined;
    server.accountAfter = new Promise((resolve) => (tell = resolve));
    await open(`/#friend=${MARIA}`);
    await settle(3_000);
    expect(dialog()).toBeNull();
    tell();
    await settle();
    expect(said()).toContain("This link no longer works.");
  });
});

describe("somebody who logs in after they came by a link", () => {
  it("is asked as everybody with an account, and claims nothing by it", async () => {
    await open(`/#friend=${JOAO}`);
    await playAGame();
    await signIn(en.logIn);
    expect(server.heard).toEqual([]);
    expect(said()).toContain(QUESTION);
  });
});

describe("without a friend's link", () => {
  it("nobody is asked for an account after a game", async () => {
    await open();
    await playAGame();
    expect(dialog()).toBeNull();
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it("a code that nobody can have is none, and one that is nobody's is told and forgotten", async () => {
    for (const wrong of ["", "K7QM2", "K7QM2XX", "<script>", "%E0%A4%A"]) {
      await open(`/#friend=${wrong}`);
      expect(window.location.hash, wrong).toBe("");
      expect(dialog(), wrong).toBeNull();
    }
    server.gone = [JOAO!];
    await open(`/#friend=${JOAO}`);
    expect(said()).toContain("This link no longer works.");
    await bySite(en.ok);
    await playAGame();
    expect(dialog()).toBeNull();
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual([]);
  });
});

describe("a browser that keeps nothing", () => {
  it("knows the friend for as long as the page is open", async () => {
    const refuse = (): never => {
      throw new DOMException("denied", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    await open(`/#friend=${JOAO}`);
    await signInFromTheBar(en.register);
    expect(server.heard).toEqual([`Rita claims ${JOAO}`]);
    expect(said()).toContain(NOW_FRIENDS);
  });
});
