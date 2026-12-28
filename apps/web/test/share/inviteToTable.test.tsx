// @vitest-environment happy-dom
import type { RoomView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MultiplayerLobby } from "../../components/MultiplayerLobby";
import { friendTexts } from "../../lib/friends/texts";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { NOWHERE } from "../../lib/shell/useInviteLink";
import { UpdateContext } from "../../lib/update/UpdateContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { fakeConnection } from "../live/fakeServer";
import { StubSocket, stubSockets } from "../live/stubSocket";

/** The room that waits, for who sits in it: where Invite stands, and what one press on it gives to a friend. */

const ME = "#83892";
const ROOM = "ABCD2345";
const TABLE = `https://domino-poker.com/j/${ROOM}`;
const OWN = "K7QM2X";
const audio = { play: vi.fn(), isMuted: true, toggleMute: () => undefined } as unknown as AudioSettings;

/** Who sits in the room's four seats: a name, "bot", or "" for nobody. */
const roomOf = (seats: readonly string[], more: Partial<RoomView> = {}): RoomView => ({
  id: "room-1",
  code: ROOM,
  visibility: "private",
  isPrivate: true,
  status: "WAITING",
  seatsFilled: seats.filter((who) => who !== "").length,
  seatsTotal: 4,
  hostDisplayId: seats[0],
  createdAt: 0,
  expiresAt: Date.now() + 3_600_000,
  numberOfRounds: 7,
  entryFee: 0,
  pot: 0,
  seats: seats.map((who, index) => ({
    index,
    kind: who === "" ? "empty" : who === "bot" ? "bot" : "human",
    displayId: who === "" ? undefined : who === "bot" ? `Bot ${index}` : who,
    isHost: index === 0,
    isAI: who === "bot"
  })),
  ...more
});
const joined = (seats: readonly string[], more?: Partial<RoomView>) => ({ type: "ROOM_JOINED", room: roomOf(seats, more) });

/** What the server says to `GET /friends`: each answer waits until the test gives it. */
const friends: { readonly token: string | null; readonly answer: (status: number, body: unknown) => Promise<void> }[] = [];
function stubFriends(): void {
  friends.length = 0;
  vi.stubGlobal("fetch", (address: string, { headers }: { headers: Record<string, string> }) =>
    new Promise<Response>((resolve) => {
      if (new URL(address).pathname !== "/friends") return resolve(new Response("{}", { status: 404 }));
      friends.push({
        token: headers.authorization?.replace("Bearer ", "") ?? null,
        answer: async (status, body) => act(async () => resolve(new Response(JSON.stringify(body), { status })))
      });
    })
  );
}
const lists = (code: string) => ({ friends: [], asked: [], asking: [], blocked: [], code });

async function mount(room: object, { locale = "en" as Locale, token = null as string | null } = {}) {
  const world = fakeConnection();
  const labels = getAppStrings(locale);
  const App = ({ account }: { readonly account: string | null }) => (
    <UpdateContext.Provider value={{ stage: { kind: "none" }, startsHeld: false, checkNow: () => undefined, locale }}>
      <SocialLineProvider token={account}>
        <LiveConnectionProvider connection={world.connection} token={null}>
          <MultiplayerLobby
            audio={audio}
            labels={labels}
            invite={NOWHERE}
            hasPlayed
            signIn={() => null}
            onPlayBots={() => undefined}
            onExit={() => undefined}
            authToken={account}
          />
        </LiveConnectionProvider>
      </SocialLineProvider>
    </UpdateContext.Provider>
  );
  const { rerender } = render(<App account={token} />);
  act(() => {
    world.last().open();
    world.last().emit({ type: "WELCOME", sessionId: "s", playerId: "c", displayId: ME, reconnectToken: "t", serverNow: 1 });
    world.last().emit(room);
  });
  // The words of friends come after the page.
  await act(async () => void (await import("../../lib/friends/texts")));
  return { signIn: (account: string | null) => rerender(<App account={account} />), emit: (frame: object) => act(() => world.last().emit(frame)) };
}

const words = friendTexts("en");
const invites = () => screen.queryAllByRole("button", { name: "Invite" });
const seat = (number: number) => screen.getByText(String(number), { selector: ".mpSeatIndex" }).closest("article")!;
const dialog = () => screen.queryByRole("dialog");
const link = () => within(dialog()!).getByRole<HTMLInputElement>("textbox", { name: "Link to this table" });
const way = (name: string) => new URL(within(dialog()!).getByRole<HTMLAnchorElement>("link", { name }).href);
/** Lets what a press began come to its end. */
const press = (button: HTMLElement) => act(async () => void fireEvent.click(button));

/** What the browser is: a computer's mouse or a phone's finger, and how its own list of apps answers. */
function browser({ held = false, share, writeText }: { held?: boolean; share?: () => Promise<void>; writeText?: (text: string) => Promise<void> } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") || (held && query.includes("coarse")), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const shared = share === undefined ? undefined : vi.fn(share);
  const written = writeText === undefined ? undefined : vi.fn(writeText);
  Object.defineProperty(navigator, "share", { configurable: true, value: shared });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: written && { writeText: written } });
  return { shared, written };
}
const refused = (name: string) => () => Promise.reject(new DOMException("No", name));

/** Two accounts of each test's own: what the server has said of one is kept for the page. */
let tokens: { readonly first: string; readonly second: string };
let tests = 0;

beforeEach(() => {
  tests += 1;
  tokens = { first: `token-${tests}-1`, second: `token-${tests}-2` };
  window.localStorage.clear();
  vi.mocked(audio.play).mockClear();
  stubSockets();
  stubFriends();
  browser();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("where Invite stands", () => {
  const inSeats = () => [1, 2, 3, 4].filter((number) => within(seat(number)).queryByRole("button", { name: "Invite" }) !== null);

  it("beside the code, on every empty seat and on every bot's, for all who sit at the table", async () => {
    await mount(joined([ME, "", "bot", ""]));
    expect(inSeats()).toEqual([2, 3, 4]);
    expect(invites()).toHaveLength(4);
    cleanup();
    await mount(joined(["Host", ME, "bot", ""]));
    expect(inSeats()).toEqual([3, 4]);
    expect(invites()).toHaveLength(3);
  });

  it("nowhere for who has no seat yet: an empty seat is theirs to choose", async () => {
    await mount({ type: "ROOM_VIEW", room: roomOf(["Host", "", "", "bot"], { entryFee: 200 }) });
    expect(invites()).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: "Choose seat" })).toHaveLength(2);
  });

  it("nowhere at a table of four people, where a friend finds no place, or once the game begins", async () => {
    const table = await mount(joined([ME, "Ann", "Ben", "Eve"]));
    expect(invites()).toHaveLength(0);
    table.emit(joined([ME, "Ann", "Ben", "bot"]));
    expect(invites()).toHaveLength(2);
    table.emit(joined([ME, "Ann", "Ben", "bot"], { status: "STARTING" }));
    expect(invites()).toHaveLength(0);
  });
});

describe("on a computer", () => {
  it.each(["en", "be"] as const)("a press opens five ways to give the link on, each with all of it, in the player's language (%s)", async (locale) => {
    // Chrome on Windows has a list of apps of its own too: it is a phone's way here.
    const { shared } = browser({ share: () => Promise.resolve() });
    const said = friendTexts(locale);
    await mount(joined([ME, "", "", ""]), { locale });
    await press(screen.getAllByRole("button", { name: said("invite") })[0]!);
    expect(shared).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledWith("uiClick");
    expect(screen.getByRole("dialog", { name: said("inviteTitle") })).toBeTruthy();
    const both = `${said("previewTable")} ${TABLE}`;
    expect(within(dialog()!).getByRole("button", { name: getAppStrings(locale).mpCopyCode })).toBeTruthy();
    expect(Object.fromEntries(way("WhatsApp").searchParams)).toEqual({ text: both });
    expect(Object.fromEntries(way("Telegram").searchParams)).toEqual({ url: TABLE, text: said("previewTable") });
    expect(Object.fromEntries(way("Facebook").searchParams)).toEqual({ u: TABLE });
    expect(Object.fromEntries(way("X").searchParams)).toEqual({ text: said("previewTable"), url: TABLE });
    const links = within(dialog()!).getAllByRole<HTMLAnchorElement>("link");
    expect(links).toHaveLength(4);
    for (const { href, rel, target } of links) {
      expect(href).toContain(encodeURIComponent(TABLE));
      // Some apps show a "+" as it is, where a space was meant.
      expect(href).not.toContain("+");
      expect([rel, target]).toEqual(["noopener noreferrer", "_blank"]);
    }
  });

  it.each([[0, "Domino Poker: free, in the browser, no account needed"], [200, "Domino Poker. Entry fee (gold): 200"]])("the window shows what the friend will be told of the table (entry fee %i)", async (entryFee, note) => {
    await mount(joined([ME, "", "", ""], { entryFee }));
    await press(invites()[0]!);
    expect(within(dialog()!).getByRole("figure").textContent).toBe(`A seat is kept for you${note}`);
  });

  it("every Invite opens the same window, which stays when the seat it was pressed on is taken", async () => {
    const table = await mount(joined([ME, "", "", ""]));
    await press(within(seat(2)).getByRole("button", { name: "Invite" }));
    expect(link().value).toBe(TABLE);
    table.emit(joined([ME, "Ann", "", ""]));
    expect(link().value).toBe(TABLE);
    await press(within(dialog()!).getByRole("button", { name: "Close" }));
    expect(dialog()).toBeNull();
  });

  it("Copy says when it has copied, and a while later is Copy again", async () => {
    vi.useFakeTimers();
    const { written } = browser({ writeText: () => Promise.resolve() });
    await mount(joined([ME, "", "", ""]));
    await press(invites()[0]!);
    await press(within(dialog()!).getByRole("button", { name: "Copy" }));
    expect(written).toHaveBeenCalledExactlyOnceWith(TABLE);
    expect(within(dialog()!).getByRole("button", { name: "Copied" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(3_000));
    expect(within(dialog()!).getByRole("button", { name: "Copy" })).toBeTruthy();
  });

  it.each([["may not copy", refused("NotAllowedError")], ["cannot copy at all", undefined]])("a browser that %s leaves the link marked, to be copied by hand", async (_, writeText) => {
    browser(writeText === undefined ? {} : { writeText });
    await mount(joined([ME, "", "", ""]));
    await press(invites()[0]!);
    await press(within(dialog()!).getByRole("button", { name: "Copy" }));
    expect(within(dialog()!).queryByRole("button", { name: "Copied" })).toBeNull();
    expect(document.activeElement).toBe(link());
    expect(link().value.slice(link().selectionStart!, link().selectionEnd!)).toBe(TABLE);
  });
});

describe("on a phone", () => {
  it("a press opens the phone's own list of apps with the sentence and the link, and nothing else", async () => {
    const { shared } = browser({ held: true, share: () => Promise.resolve() });
    await mount(joined([ME, "", "", ""]));
    await press(within(seat(3)).getByRole("button", { name: "Invite" }));
    expect(shared).toHaveBeenCalledExactlyOnceWith({ text: words("previewTable"), url: TABLE });
    expect(dialog()).toBeNull();
  });

  it("says nothing when the player thinks better of it", async () => {
    browser({ held: true, share: refused("AbortError") });
    await mount(joined([ME, "", "", ""]));
    await press(invites()[0]!);
    expect(dialog()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([["refuses", refused("NotAllowedError")], ["has no such list", undefined]])("has the window instead when the browser %s", async (_, share) => {
    browser({ held: true, ...(share === undefined ? {} : { share }) });
    await mount(joined([ME, "", "", ""]));
    await press(invites()[0]!);
    expect(link().value).toBe(TABLE);
  });
});

describe("the player's own code in the link", () => {
  const open = () => press(invites()[0]!);

  it("is never there for a guest, and nobody is asked for it", async () => {
    await mount(joined([ME, "", "", ""]));
    await open();
    expect(link().value).toBe(TABLE);
    expect(friends).toHaveLength(0);
  });

  it("is there for an account once the server has said it; until then the link is good without it", async () => {
    await mount(joined([ME, "", "", ""]), { token: tokens.first });
    await open();
    expect(link().value).toBe(TABLE);
    expect(friends.map(({ token }) => token)).toEqual([tokens.first]);
    await friends[0]!.answer(200, lists(OWN));
    expect(link().value).toBe(`${TABLE}/${OWN}`);
    expect(way("Facebook").searchParams.get("u")).toBe(`${TABLE}/${OWN}`);
  });

  it("is that of the account that is signed in now", async () => {
    const table = await mount(joined([ME, "", "", ""]), { token: tokens.first });
    await friends[0]!.answer(200, lists(OWN));
    table.signIn(tokens.second);
    await open();
    expect(link().value).toBe(TABLE);
    await friends.at(-1)!.answer(200, lists("WXYZ23"));
    expect(link().value).toBe(`${TABLE}/WXYZ23`);
    table.signIn(null);
    expect(link().value).toBe(TABLE);
  });

  it("stays when the answer for the account before comes after its own", async () => {
    const table = await mount(joined([ME, "", "", ""]), { token: tokens.first });
    table.signIn(tokens.second);
    await open();
    await friends.find(({ token }) => token === tokens.second)!.answer(200, lists("WXYZ23"));
    await friends.find(({ token }) => token === tokens.first)!.answer(200, lists(OWN));
    expect(link().value).toBe(`${TABLE}/WXYZ23`);
  });

  it.each([["no answer", 500, {}], ["a code of another form", 200, lists("k7qm2x/../x")]])("is left out after %s, and asked for again when the server is back", async (_, status, body) => {
    await mount(joined([ME, "", "", ""]), { token: tokens.first });
    await open();
    await friends[0]!.answer(status, body);
    expect(link().value).toBe(TABLE);
    act(() => {
      StubSocket.last.up();
      StubSocket.last.emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
    });
    expect(friends).toHaveLength(2);
    await friends[1]!.answer(200, lists(OWN));
    expect(link().value).toBe(`${TABLE}/${OWN}`);
    act(() => StubSocket.last.emit({ type: "SOCIAL_STATE", now: 2, online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } }));
    expect(friends).toHaveLength(2);
  });
});
