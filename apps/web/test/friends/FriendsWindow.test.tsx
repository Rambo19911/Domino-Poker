// @vitest-environment happy-dom
import type { FriendLists, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readInvitation } from "../../app/(link)/invitation";
import { FriendsWindow } from "../../components/friends/FriendsWindow";
import { useOwnCode } from "../../components/share/useOwnCode";
import { friendTexts } from "../../lib/friends/texts";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { Table } from "../../lib/shell/useInviteLink";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";

/** The window Friends as a player uses it: who is in it, who is here, where Join leads, and what it does while it is looked at. */

const OWN = "K7QM2X";
const audio = { play: vi.fn() } as unknown as AudioSettings;
const person = (name: string): social.Person => ({ u: keyOf(name), name, avatar: "avatar-01" });
const listsOf = (names: readonly string[], more: Partial<FriendLists> = {}): FriendLists => ({ friends: names.map(person), asked: [], asking: [], blocked: [], code: OWN, ...more });

const here = (name: string, place: social.Place | null = null): social.PersonState => ({ u: keyOf(name), friend: true, online: true, place });
const table = (kind: "poker" | "classic" | "fives" = "poker", taken = 1) => ({ kind, state: "waiting", taken, seats: 4, join: { roomId: `room-of-${kind}`, fee: 0 } }) as const;
const state = (...online: social.PersonState[]) => ({ type: "SOCIAL_STATE", now: 1, online, unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
const presence = (...changes: social.PersonState[]) => ({ type: "SOCIAL_PRESENCE", changes });
const news = (kind: "accepted" | "gone", name: string) => ({ type: "SOCIAL_FRIEND", kind, player: person(name), waiting: 0 });

/** What the server says to `GET /friends` next; null: there is no connection. */
let answer: FriendLists | null;
/** For how long the server thinks about it. */
let delay: number;
let asked: number;
/** Another account for each test: what is kept of the last answer is one account's. */
let token: string;
let tests = 0;

const settle = (): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(20)));
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
const tell = (...frames: object[]): void => act(() => frames.forEach((frame) => StubSocket.last.emit(frame)));

interface Opened {
  readonly onJoin: (table: Table) => void;
  readonly onClose: () => void;
}
async function open({ locale = "en" as Locale, atTable = false, tells = [state()] as readonly object[] } = {}): Promise<Opened> {
  const ways = { onJoin: vi.fn(), onClose: vi.fn() };
  render(
    <SocialLineProvider token={token}>
      <FriendsWindow audio={audio} labels={getAppStrings(locale)} locale={locale} token={token} onJoin={atTable ? undefined : ways.onJoin} onClose={ways.onClose} />
    </SocialLineProvider>
  );
  act(() => void StubSocket.last.up());
  tell(...tells);
  await settle();
  return ways;
}

const list = (): HTMLElement => screen.getByRole("list");
const rows = (): HTMLElement[] => within(list()).getAllByRole("listitem");
const names = (): string[] => rows().map((row) => row.querySelector("b")!.textContent!);
const row = (name: string): HTMLElement => rows().find((each) => each.querySelector("b")!.textContent === name)!;
const line = (name: string): string | undefined => row(name).querySelector("small")?.textContent ?? undefined;
const join = (name: string): HTMLElement | null => within(row(name)).queryByRole("button", { name: `Join ${name}` });
const card = (name: string): HTMLElement => within(row(name)).getByRole("button", { name: `Profile of ${name}` });

beforeEach(() => {
  vi.useFakeTimers();
  stubSockets();
  answer = listsOf(["Ben", "Anna", "Carl"]);
  delay = 0;
  asked = 0;
  token = `token-${(tests += 1)}`;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", (address: string) => {
    if (new URL(address).pathname !== "/friends") return new Promise(() => undefined);
    asked += 1;
    if (answer === null) return Promise.reject(new Error("offline"));
    const said = Response.json(answer);
    return delay === 0 ? Promise.resolve(said) : new Promise((arrive) => setTimeout(() => arrive(said), delay));
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("who is in it", () => {
  it("are all friends, those online first and then by name, each with where they are", async () => {
    await open({ tells: [state(here("Carl", table("poker", 2)))] });
    expect(screen.getByRole("dialog", { name: "Friends" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "3 of 100 friends" })).toBeTruthy();
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
    expect(["Carl", "Anna"].map(line)).toEqual(["Domino Poker, 2 of 4", "Offline"]);
  });

  it("a friend in a private room has the words and no Join", async () => {
    await open({ tells: [state(here("Anna", { kind: "private" }), here("Ben", table()))] });
    expect(line("Anna")).toBe("In a private room");
    expect(within(row("Anna")).getAllByRole("button")).toEqual([card("Anna")]);
    expect(join("Ben")).toBeTruthy();
  });

  it("is nobody yet, or it says that it could not be loaded, and asks again", async () => {
    answer = null;
    await open();
    expect(screen.getByRole("alert").textContent).toBe("Your friends could not be loaded.");
    answer = listsOf([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("No friends here yet")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("changes with the news: who was added, who has gone, and what was missed while the line was lost", async () => {
    await open();
    answer = listsOf(["Ben", "Anna", "Carl", "Dora"]);
    tell(news("accepted", "Dora"));
    await settle();
    expect(names()).toEqual(["Anna", "Ben", "Carl", "Dora"]);
    answer = listsOf(["Dora"]);
    tell(state());
    await settle();
    expect(names()).toEqual(["Dora"]);
  });

  it("does not go back to an answer that was on its way for longer than the next one", async () => {
    await open();
    delay = 200;
    tell(news("accepted", "Dora"));
    await settle();
    delay = 0;
    answer = listsOf(["Eve"]);
    tell(news("gone", "Dora"));
    await settle();
    expect(names()).toEqual(["Eve"]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
    cleanup();
    answer = null;
    await open();
    expect(names()).toEqual(["Eve"]);
  });

  it("is there at once the second time, and stays when the server does not answer", async () => {
    await open();
    cleanup();
    answer = null;
    await open();
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is a plain list by name while it is not known who is online", async () => {
    await open({ tells: [] });
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    expect(names().map(line)).toEqual([undefined, undefined, undefined]);
    expect(document.querySelector("[data-online]")).toBeNull();
    tell(state(here("Ben")));
    expect(names()).toEqual(["Ben", "Anna", "Carl"]);
    expect(line("Ben")).toBe("Online");
  });
});

describe("Join", () => {
  it("leads to the friend's table", async () => {
    const { onJoin } = await open({ tells: [state(here("Anna", table()))] });
    fireEvent.click(join("Anna")!);
    expect(onJoin).toHaveBeenCalledExactlyOnceWith({ game: "poker", roomId: "room-of-poker" });
  });

  it("comes and goes with the free seat", async () => {
    await open({ tells: [state(here("Anna"))] });
    expect(join("Anna")).toBeNull();
    tell(presence(here("Anna", table())));
    expect(join("Anna")).toBeTruthy();
    tell(presence(here("Anna", { kind: "poker", state: "playing" })));
    expect(join("Anna")).toBeNull();
    expect(line("Anna")).toBe("Domino Poker, playing");
  });

  it("is not there for who has a table to be at", async () => {
    await open({ atTable: true, tells: [state(here("Anna", table()))] });
    expect(line("Anna")).toBe("Domino Poker, 1 of 4");
    expect(join("Anna")).toBeNull();
  });

  it("gives the keyboard back to its row as it goes", async () => {
    await open({ tells: [state(here("Anna", table()))] });
    join("Anna")!.focus();
    tell(presence(here("Anna", { kind: "poker", state: "playing" })));
    expect(document.activeElement).toBe(card("Anna"));
  });
});

describe("a list that changes while it is looked at", () => {
  it("moves no row under the hand, and is in order again a moment after it", async () => {
    await open();
    fireEvent.pointerDown(list());
    tell(presence(here("Carl")));
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    // What is said of a friend does not wait.
    expect(line("Carl")).toBe("Online");
    pass(5_000);
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    fireEvent.pointerUp(list());
    pass(900);
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    pass(200);
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
  });

  it("does not wait for a hand that lies still", async () => {
    await open();
    fireEvent.pointerMove(list());
    pass(1_100);
    tell(presence(here("Carl")));
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
  });

  it("shows whoever comes and goes meanwhile, at the end and without a gap", async () => {
    await open();
    fireEvent.pointerDown(list());
    answer = listsOf(["Anna", "Carl", "Aaron"]);
    tell(news("accepted", "Aaron"));
    await settle();
    expect(names()).toEqual(["Anna", "Carl", "Aaron"]);
  });

  it("keeps the keyboard on the same friend", async () => {
    await open();
    card("Ben").focus();
    tell(presence(here("Carl"), here("Ben")));
    expect(names()).toEqual(["Ben", "Carl", "Anna"]);
    expect(document.activeElement).toBe(card("Ben"));
  });
});

describe("the windows it leads to", () => {
  it("are a friend's card, which takes its place and gives it back", async () => {
    await open();
    fireEvent.click(card("Ben"));
    await settle();
    expect(screen.queryByRole("dialog", { name: "Friends" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await settle();
    expect(screen.getByRole("dialog", { name: "Friends" })).toBeTruthy();
    expect(document.activeElement).toBe(card("Ben"));
  });

  it("are the rules, with the numbers of the game", async () => {
    const { onClose } = await open();
    fireEvent.click(screen.getByRole("button", { name: "How friends work" }));
    const rules = screen.getByRole("dialog", { name: "How friends work" });
    for (const said of ["within 30 days", "5,000 coins", "5 games on 3 different days", "10,000 coins", "25,000 coins", "10 friends in 30 days", "a trophy for 25"]) expect(rules.textContent).toContain(said);
    expect(rules.textContent).not.toMatch(/league|letter|\{/iu);
    fireEvent.click(within(rules).getByRole("button", { name: "Close" }));
    await settle();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the own link", () => {
  it("is the one friends are led by, with what it brings to both", async () => {
    await open();
    const written = vi.fn(async (_: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: written } });
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    const [address] = written.mock.lastCall!;
    expect(address).toBe(`https://domino-poker.com/i/${OWN}`);
    expect((screen.getByRole("textbox", { name: "Your link" }) as HTMLInputElement).value).toBe(`domino-poker.com/i/${OWN}`);
    const [, kind, ...codes] = new URL(address).pathname.split("/");
    expect([kind, readInvitation("i", codes).goesTo]).toEqual(["i", `/#friend=${OWN}`]);
    expect(screen.getByText("25,000")).toBeTruthy();
    expect(screen.getByText("15,000")).toBeTruthy();
    expect(screen.getAllByRole("link").map((way) => way.textContent)).toEqual(["WhatsApp", "Telegram", "Facebook", "X"]);
  });

  it("cannot be sent before it is known", async () => {
    answer = null;
    await open();
    expect(screen.queryByRole("button", { name: "Copy" })?.closest("[inert]")).toBeTruthy();
    answer = listsOf([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByRole("button", { name: "Copy" }).closest("[inert]")).toBeNull();
  });

  it("has one button on a phone, which opens the ways to give it on", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: /portrait|reduced-motion/u.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await open();
    expect(screen.queryAllByRole("link")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(within(screen.getByRole("dialog", { name: "Share your link" })).getAllByRole("link")).toHaveLength(4);
  });

  it("is known to a table afterwards without another question", async () => {
    await open();
    cleanup();
    const before = asked;
    const OwnCode = () => <p>{useOwnCode(token)}</p>;
    render(<OwnCode />);
    expect(screen.getByText(OWN)).toBeTruthy();
    await settle();
    expect(asked).toBe(before);
  });
});

describe("in another language", () => {
  it("says everything in it", async () => {
    await open({ locale: "lv", tells: [state(here("Anna", { kind: "private" }))] });
    const words = friendTexts("lv");
    expect(screen.getByRole("dialog", { name: words("titleFirst") })).toBeTruthy();
    expect(line("Anna")).toBe(words("inPrivateRoom"));
    expect(screen.getByRole("heading", { name: words("inviteFriend") })).toBeTruthy();
  });
});
