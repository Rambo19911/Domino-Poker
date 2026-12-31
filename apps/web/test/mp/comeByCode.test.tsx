// @vitest-environment happy-dom
import type { RoomView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MultiplayerLobby } from "../../components/MultiplayerLobby";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { friendTexts } from "../../lib/friends/texts";
import { NO_LINK, type FriendLink } from "../../lib/friends/useFriendLink";
import type { Table } from "../../lib/shell/useInviteLink";
import { UpdateContext } from "../../lib/update/UpdateContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fakeConnection } from "../live/fakeServer";
import { keyOf } from "../publicKey";
import recorded from "./live/table.json";

/** The multiplayer lobby for a player who has the code of a table: what goes to the server, and what they see. */

type Frame = { readonly type: string; readonly [key: string]: unknown };
const [, , table] = recorded as unknown as [Frame, Frame, Frame];
const ME = "#83892";
const CODE = "ABCD2345";
const FEE = 200;
const audio = { play: () => undefined, isMuted: true, toggleMute: () => undefined } as unknown as AudioSettings;

/** Who sits in the room's four seats: a name, "bot", or "" for nobody. */
const roomOf = (seats: readonly string[], more: Partial<RoomView> = {}): RoomView => ({
  id: "room-1",
  code: CODE,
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
const joined = (room: RoomView) => ({ type: "ROOM_JOINED", room });
const looked = (seats: readonly string[], more: Partial<RoomView> = {}) => ({ type: "ROOM_VIEW", room: roomOf(seats, { entryFee: FEE, pot: FEE, ...more }) });
const error = (code: string) => ({ type: "ERROR", code, message: `The server's own words for ${code}` });
const AT_TABLE = joined(roomOf(["Host", ME, "", ""]));

/** What waits for the account in the lobby: coins, each a gift of its own; null: the server does not say. */
let gifts: readonly number[] | null;
const parcel = (coins: number) => ({ ref: `gift-${coins}`, kind: "small", coins, item: null, why: { of: "fiveGames" } });
const EGG = { ref: "egg", kind: "egg", coins: 0, item: "trophy.club-host", why: { of: "newThing" } };

function mount({ link = CODE as string | Table | null, locale = "en" as Locale, hasPlayed = false, friendLink = NO_LINK, token = null as string | null } = {}) {
  const world = fakeConnection();
  const labels = getAppStrings(locale);
  const [onPlayBots, onExit] = [vi.fn(), vi.fn()];
  const shell: { heard: () => void } = { heard: () => undefined };
  const first: Table | null = typeof link === "string" ? { game: "poker", code: link } : link;
  const invited: { table: Table | null } = { table: first };
  function Shell() {
    const [table, setTable] = useState(first);
    invited.table = table;
    const [come, setCome] = useState(friendLink);
    shell.heard = () => setCome({ ...friendLink, isClaiming: false });
    const [invite] = useState({ ask: setTable as (next: Table) => void, end: () => setTable(null) });
    return (
      <UpdateContext.Provider value={{ stage: { kind: "none" }, startsHeld: false, checkNow: () => undefined, locale }}>
        <LiveConnectionProvider connection={world.connection} token={null}>
          <MultiplayerLobby
            audio={audio}
            labels={labels}
            invite={{ table, ...invite }}
            hasPlayed={hasPlayed}
            friendLink={come}
            signIn={(onClose, tab) => <button type="button" onClick={onClose}>{`the window to ${tab === "register" ? "register" : "log in"}`}</button>}
            onPlayBots={onPlayBots}
            onExit={onExit}
            authToken={token}
          />
        </LiveConnectionProvider>
      </UpdateContext.Provider>
    );
  }
  render(<Shell />);
  const welcome = (goldBalance?: number): void =>
    act(() => {
      world.last().open();
      world.last().emit({ type: "WELCOME", sessionId: "s", playerId: "c", displayId: ME, reconnectToken: "t", serverNow: 1, goldBalance });
    });
  return {
    onPlayBots,
    onExit,
    /** The server has heard by whose link the account came. */
    claimIsHeard: () => act(() => shell.heard()),
    invited,
    welcome,
    words: friendTexts(locale),
    emit: (...frames: object[]) => act(() => frames.forEach((frame) => world.last().emit(frame))),
    drop: () =>
      act(() => {
        world.last().handlers.onClose(1006);
        world.runTimers();
      }),
    asked: () => world.last().sent.filter(({ type }) => type === "JOIN_ROOM" || type === "VIEW_ROOM")
  };
}

const COME = { type: "JOIN_ROOM", code: CODE };
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const windowText = async () => (await screen.findByRole("dialog")).textContent;
/** The buttons of the window; "!" is the main one. */
const ways = () => [...document.querySelectorAll('[role="dialog"] .dialogActions button')].map((way) => `${way.textContent}${way.getAttribute("data-variant") === "primary" ? "!" : ""}`);
/** The rules' window, by its title. */
const rules = () => screen.queryByRole("dialog", { name: "Game rules" });

beforeEach(() => {
  window.localStorage.clear();
  gifts = [];
  vi.stubGlobal("fetch", async (address: string) => {
    if (new URL(address).pathname !== "/parcels" || gifts === null) return Response.json({ error: "unavailable" }, { status: 503 });
    return Response.json({ parcels: [EGG, ...gifts.map(parcel)] });
  });
  // A window goes at once, without its way out.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a free table", () => {
  it("is asked for once the server has welcomed the player, without a press, and is all there is to do", () => {
    const game = mount({ hasPlayed: true });
    expect(game.asked()).toEqual([]);
    game.welcome();
    expect(game.asked()).toEqual([COME]);
    game.emit(AT_TABLE);
    expect(screen.getByText(CODE)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(game.invited.table).toBeNull();
    expect(game.asked()).toEqual([COME]);
  });

  it("is asked for again when the connection broke before the answer", () => {
    const game = mount({ hasPlayed: true });
    game.welcome();
    game.drop();
    expect(game.invited.table).toEqual({ game: "poker", code: CODE });
    game.welcome();
    expect(game.asked()).toEqual([COME]);
    game.emit(error("ALREADY_IN_ROOM"), AT_TABLE);
    expect(game.invited.table).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is asked for once more after a while when too many codes were tried", () => {
    vi.useFakeTimers();
    const game = mount();
    game.welcome();
    game.emit(error("RATE_LIMITED"));
    act(() => vi.advanceTimersByTime(5_900));
    expect(game.asked()).toEqual([COME]);
    act(() => vi.advanceTimersByTime(200));
    expect(game.asked()).toEqual([COME, COME]);
    // The chat has the same refusal, with words of its own: nobody has written anything here.
    expect(document.body.textContent).not.toContain("Too fast");
  });

  it("is given up for the one whose code is typed meanwhile", () => {
    const game = mount();
    game.welcome();
    game.emit(error("RATE_LIMITED"));
    press("With code");
    fireEvent.change(screen.getByRole("textbox", { name: "Room code" }), { target: { value: "WXYZ2345" } });
    press("Join");
    expect(game.asked()).toEqual([COME, { type: "JOIN_ROOM", code: "WXYZ2345" }]);
  });

  it("is come to by a typed code the same way", () => {
    const game = mount({ link: null, hasPlayed: true });
    game.welcome();
    press("With code");
    fireEvent.change(screen.getByRole("textbox", { name: "Room code" }), { target: { value: CODE.toLowerCase() } });
    press("Join");
    expect(game.asked()).toEqual([COME]);
  });
});

describe("a table nobody can sit at", () => {
  const why = { ROOM_FULL: "tableFull", GAME_ALREADY_STARTED: "tableBegun", ROOM_NOT_FOUND: "tableGone" } as const;
  for (const [code, said] of Object.entries(why)) {
    it(`is told of in the player's language, and leads on (${code})`, async () => {
      const game = mount({ locale: "lv" });
      game.welcome();
      game.emit(error(code));
      expect(await windowText()).toContain(game.words(said));
      expect(document.body.textContent).not.toContain("server's own words");
      press(game.words("openRooms"));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(game.invited.table).toBeNull();
    });
  }

  it("leads to a table with bots in one press", async () => {
    const game = mount();
    game.welcome();
    game.emit(error("ROOM_NOT_FOUND"));
    await windowText();
    press("Play against bots");
    expect(game.onPlayBots).toHaveBeenCalledTimes(1);
  });

  it("can be asked for by the same code later", async () => {
    const game = mount();
    game.welcome();
    game.emit(error("ROOM_FULL"));
    await windowText();
    press("Open rooms");
    press("With code");
    fireEvent.change(screen.getByRole("textbox", { name: "Room code" }), { target: { value: CODE } });
    press("Join");
    expect(game.asked()).toEqual([COME, COME]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a table with an entry fee", () => {
  const came: FriendLink = { ...NO_LINK, guestOf: { person: { u: keyOf("Hugo"), name: "Hugo", avatar: "avatar-03" }, coins: 5_000 } };
  /** Somebody has had an account in this browser, and has logged out. */
  const hadAccount = () => window.localStorage.setItem("domino-poker-auth-token", "");

  it("tells a guest what it costs, and lets them create an account and come again", async () => {
    const game = mount();
    game.welcome();
    game.emit(looked(["Host", "", "", ""]));
    expect(await windowText()).toContain("This table costs 200 coins. Create an account or log in to play.");
    expect(ways()).toEqual(["Open rooms", "Play against bots", "Register!"]);
    press("Register");
    expect(screen.queryByRole("dialog")).toBeNull();
    press("the window to register");
    expect(await windowText()).toContain("200 coins");
    expect(game.asked()).toEqual([COME]);
    // Signed in: the connection starts anew for the account.
    game.drop();
    game.welcome(5_000);
    expect(game.asked()).toEqual([COME]);
    game.emit(looked(["Host", "", "", ""]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Entry fee (gold): 200")).toBeTruthy();
  });

  it("leads a guest who has had an account here to log in, but not one who came by a friend's link", async () => {
    hadAccount();
    const game = mount();
    game.welcome();
    game.emit(looked(["Host", "", "", ""]));
    await windowText();
    press("Log in");
    expect(button("the window to log in")).toBeTruthy();
    cleanup();
    const invited = mount({ friendLink: came });
    invited.welcome();
    invited.emit(looked(["Host", "", "", ""]));
    await windowText();
    press("Register");
    expect(button("the window to register")).toBeTruthy();
  });

  it("is paid only by the press on a seat, a bot's too when no other is left", () => {
    const game = mount({ hasPlayed: true });
    game.welcome(FEE);
    game.emit(looked(["Host", "bot", "bot", "bot"]));
    expect(game.asked()).toEqual([COME]);
    fireEvent.click(screen.getAllByRole("button", { name: "Choose seat" })[1]!);
    expect(game.asked()).toEqual([COME, { type: "JOIN_ROOM", code: CODE, seatIndex: 2 }]);
    game.emit(joined(roomOf(["Host", "bot", ME, "bot"], { entryFee: FEE, pot: 2 * FEE })));
    expect(game.invited.table).toBeNull();
  });

  it("is looked at again when somebody else was faster, and then may be full", async () => {
    const game = mount();
    game.welcome(FEE);
    game.emit(looked(["Host", "", "", ""]));
    game.emit(error("ROOM_FULL"));
    expect(game.asked()).toEqual([COME, { type: "VIEW_ROOM", code: CODE }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("Someone took that seat first.");
    game.emit(looked(["Host", "Ann", "Ben", "Eve"]));
    expect(await windowText()).toContain("This table is full.");
    // Told once: the window has the last word.
    expect(document.body.textContent).not.toContain("Someone took that seat first.");
  });

  it("that is closed while the player looks at it is told of by the invitation alone", async () => {
    const game = mount();
    game.welcome(FEE);
    game.emit(looked(["Host", "", "", ""]), { type: "LOBBY_STATE", rooms: [], onlineCount: 2 });
    expect(game.asked()).toEqual([COME, { type: "VIEW_ROOM", code: CODE }]);
    game.emit(error("ROOM_NOT_FOUND"));
    expect(await windowText()).toContain(game.words("tableGone"));
    expect([...document.querySelectorAll('[role="alert"]')]).toHaveLength(1);
    expect(document.querySelector(".mpWaitingRoom")).toBeNull();
  });

  it("whose game begins while the player looks at it is told of by the invitation alone", async () => {
    const game = mount();
    game.welcome(FEE);
    game.emit(looked(["Host", "", "", ""]), looked(["Host", "bot", "bot", "bot"], { status: "IN_GAME" }));
    expect(await windowText()).toContain(game.words("tableBegun"));
    expect([...document.querySelectorAll('[role="alert"]')]).toHaveLength(1);
  });

  it("is too dear for who has fewer coins: they read both numbers, and there are free tables among the open rooms", async () => {
    const game = mount({ token: "token of Rita" });
    game.welcome(FEE - 1);
    game.emit(looked(["Host", "", "", ""]));
    expect(await windowText()).toContain("This table costs 200 coins, and you have 199.");
    expect(await windowText()).not.toContain("gift");
    expect(ways()).toEqual(["Play against bots", "Open rooms!"]);
    press("Open rooms");
    expect(screen.queryByText(CODE)).toBeNull();
  });

  it("says so as well when nobody knows whether a gift waits", async () => {
    gifts = null;
    const game = mount({ token: "token of Rita" });
    game.welcome(FEE - 1);
    game.emit(looked(["Host", "", "", ""]));
    expect(await windowText()).toContain("This table costs 200 coins, and you have 199.");
    expect(ways()).toEqual(["Play against bots", "Open rooms!"]);
  });

  it("tells who has too few coins of the largest gift that waits, and leads to it", async () => {
    gifts = [5_000, 10_000];
    const game = mount({ token: "token of Rita" });
    game.welcome(FEE - 1);
    game.emit(looked(["Host", "", "", ""]));
    expect(await windowText()).toContain("This table costs 200 coins, and you have 199.");
    expect(await windowText()).toContain("A gift of 10,000 coins waits for you in the lobby");
    expect(ways()).toEqual(["Open rooms", "Play against bots", "To the lobby!"]);
    press("To the lobby");
    expect(game.onExit).toHaveBeenCalledOnce();
  });

  it("waits with the window until the server has laid the gift of a new account", async () => {
    const game = mount({ token: "token of Rita", friendLink: { ...NO_LINK, isClaiming: true } });
    game.welcome(FEE - 1);
    game.emit(looked(["Host", "", "", ""]));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(screen.queryByRole("dialog")).toBeNull();
    gifts = [5_000];
    game.claimIsHeard();
    expect(await windowText()).toContain("A gift of 5,000 coins waits for you in the lobby");
  });

  it("is left for the open rooms, and another room of the list opens after it", () => {
    const game = mount();
    game.welcome(FEE);
    const other = roomOf(["Zoe", "", "", ""], { id: "room-2", code: "WXYZ2345", visibility: "public", isPrivate: false });
    game.emit({ type: "LOBBY_STATE", rooms: [other], onlineCount: 2 }, looked(["Host", "", "", ""]));
    press("Back to lobby");
    expect(game.invited.table).toBeNull();
    press("Join");
    game.emit({ type: "ROOM_VIEW", room: other });
    expect(screen.getByText("WXYZ2345")).toBeTruthy();
  });

  describe("opened from the list", () => {
    const TABLE = { type: "JOIN_ROOM", roomId: "room-1" };
    const listed = { visibility: "public", isPrivate: false } as const;
    const pressSeat = () => fireEvent.click(screen.getAllByRole("button", { name: "Choose seat" })[0]!);

    it("tells a guest who presses a seat what it costs, and is there again once they have logged in", async () => {
      const game = mount({ link: null });
      game.welcome();
      game.emit(looked(["Host", "", "", ""], listed));
      expect(screen.queryByRole("dialog")).toBeNull();
      pressSeat();
      expect(await windowText()).toContain("This table costs 200 coins. Create an account or log in to play.");
      expect(game.asked()).toEqual([TABLE]);
      press("Register");
      press("the window to register");
      game.drop();
      game.welcome(5_000);
      expect(game.asked()).toEqual([TABLE]);
      game.emit(looked(["Host", "", "", ""], listed));
      expect(screen.queryByRole("dialog")).toBeNull();
      pressSeat();
      expect(game.asked()).toEqual([TABLE, { ...TABLE, seatIndex: 1 }]);
    });

    it("says so to who has fewer coins, and leads back to the list", async () => {
      const game = mount({ link: null, token: "token of Rita" });
      game.welcome(FEE - 1);
      game.emit(looked(["Host", "", "", ""], listed));
      pressSeat();
      expect(await windowText()).toContain("This table costs 200 coins, and you have 199.");
      press("Open rooms");
      expect(screen.queryByText(CODE)).toBeNull();
      expect(game.invited.table).toBeNull();
    });
  });

  it("offers a stranger from the list no bot's seat", () => {
    const game = mount({ link: null });
    game.welcome(FEE);
    game.emit(looked(["Host", "bot", "bot", "bot"], { visibility: "public", isPrivate: false }));
    expect(screen.queryByRole("button", { name: "Choose seat" })).toBeNull();
  });
});

describe("a friend's table, which is known by its id", () => {
  const FRIENDS: Table = { game: "poker", roomId: "room-1" };
  const open = { visibility: "public", isPrivate: false } as const;

  it("is asked for once, and the player sits there", () => {
    const game = mount({ link: FRIENDS, hasPlayed: true });
    game.welcome(0);
    expect(game.asked()).toEqual([{ type: "JOIN_ROOM", roomId: "room-1" }]);
    game.emit(joined(roomOf(["Host", ME, "", ""], open)));
    expect(game.invited.table).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("costs nothing before the player presses a seat, a bot's too", () => {
    const game = mount({ link: FRIENDS, hasPlayed: true });
    game.welcome(FEE);
    game.emit(looked(["Host", "bot", "bot", "bot"], open));
    expect(screen.getByText("Entry fee (gold): 200")).toBeTruthy();
    expect(game.asked()).toHaveLength(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Choose seat" })[0]!);
    expect(game.asked()[1]).toEqual({ type: "JOIN_ROOM", roomId: "room-1", seatIndex: 1 });
  });
});

describe("a room looked at from the list", () => {
  it("is left behind, and the next one opens", () => {
    const game = mount({ link: null });
    game.welcome();
    const [first, second] = ["AAAA2345", "BBBB2345"].map((code, nth) => roomOf(["Zoe", "", "", ""], { id: code, code, visibility: "public", isPrivate: false, createdAt: nth }));
    game.emit({ type: "LOBBY_STATE", rooms: [first, second], onlineCount: 3 });
    for (const room of [first!, second!]) {
      fireEvent.click(screen.getAllByRole("button", { name: "Join" })[0]!);
      game.emit({ type: "ROOM_VIEW", room });
      expect(screen.getByText(room.code)).toBeTruthy();
      press("Back to lobby");
      expect(screen.queryByText(room.code)).toBeNull();
    }
  });
});

describe("a player who sits at another table", () => {
  it("is shown that one, and told so", async () => {
    const game = mount();
    game.welcome();
    game.emit(error("ALREADY_IN_ROOM"), joined(roomOf([ME, "", "", ""], { code: "WXYZ2345" })));
    expect(await windowText()).toContain("You are already at another table.");
    press("OK");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("WXYZ2345")).toBeTruthy();
    expect(game.invited.table).toBeNull();
    expect(document.body.textContent).not.toContain("server's own words");
  });

  it("is told so over the game there as well", async () => {
    const game = mount();
    game.welcome();
    game.emit(error("ALREADY_IN_ROOM"), joined(roomOf([ME, "bot", "bot", "bot"], { code: "WXYZ2345", status: "IN_GAME" })), table);
    expect(await windowText()).toContain("You are already at another table.");
    expect(screen.getByLabelText("Domino Poker game table")).toBeTruthy();
  });
});

describe("the rules, for who has never seen the game", () => {
  const begun = joined(roomOf(["Host", ME, "bot", "bot"], { status: "IN_GAME" }));

  it("open once at the table, and give way to the match for good", () => {
    const game = mount();
    game.welcome();
    game.emit(AT_TABLE);
    expect(rules()).toBeTruthy();
    game.emit(begun);
    expect(rules()).toBeNull();
    game.emit(table);
    game.emit({ type: "ROOM_LEFT", roomId: "room-1" });
    expect(rules()).toBeNull();
  });

  it("do not open a second time", async () => {
    const first = mount();
    first.welcome();
    first.emit(AT_TABLE);
    expect(rules()).toBeTruthy();
    cleanup();
    const second = mount();
    second.welcome();
    second.emit(AT_TABLE);
    await waitFor(() => expect(second.invited.table).toBeNull());
    expect(rules()).toBeNull();
  });

  it("do not open for who has finished a game here", () => {
    const first = mount({ link: null });
    first.welcome();
    first.emit(begun, { ...table, snapshot: { ...(table.snapshot as object), phase: "gameEnd" } });
    cleanup();
    const second = mount();
    second.welcome();
    second.emit(AT_TABLE);
    expect(rules()).toBeNull();
  });

  it("never open for an account that has played, nor in a game that is on", () => {
    const played = mount({ hasPlayed: true });
    played.welcome();
    played.emit(AT_TABLE);
    expect(rules()).toBeNull();
    cleanup();
    const back = mount();
    back.welcome();
    back.emit(begun, { type: "ROOM_LEFT", roomId: "room-1" });
    expect(rules()).toBeNull();
  });
});
