// @vitest-environment happy-dom
import type { Rules } from "@domino-poker/core/classic";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicRoomsScreen, type ClassicAccount, type ComingToRoom } from "../../../components/classic/rooms/ClassicRoomsScreen";
import { soundEffects } from "../../../lib/audio/soundEffects";
import { getAppStrings } from "../../../lib/i18n";
import { LiveConnectionProvider } from "../../../lib/live/LiveConnection";
import type { InviteLink, Table } from "../../../lib/shell/useInviteLink";
import { UpdateContext } from "../../../lib/update/UpdateContext";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { profileServer } from "../../profile/profileServer";
import { PUBLIC_KEY } from "../../publicKey";
import { fakeConnection, type FakeSocket } from "../../live/fakeServer";
import { bot, bothGamesListFrame, chatFrame, closedFrame, errorFrame, fivesFrame, fivesMatchOver, fivesRoundOver, fivesTable, free, human, leaverBot, listFrame, matchOverTable, playingTable, roomFrame, roundOverTable, stateFrame, summary } from "./frames";

/**
 * The open rooms as a player uses them: the list, a room's seats, the match, its
 * result, the chat, and what the server refuses or closes. The server is played
 * by the test over the app's one connection.
 */

const audio = { play: () => undefined } as unknown as AudioSettings;
const labels = getAppStrings("en");
const anna: ClassicAccount = { identity: "u-anna", guest: false, player: { kind: "guest" }, balance: 500, refresh: () => undefined };
const guest: ClassicAccount = { identity: "guest", guest: true, player: { kind: "guest" }, balance: null, refresh: () => undefined };

/** The screen on a fake server whose clock is this device's: frames come at 10 s. */
function mount(account: ClassicAccount = anna, game: Rules = "classic") {
  const world = fakeConnection();
  const onExit = vi.fn();
  const onSeated = vi.fn();
  render(
    <LiveConnectionProvider connection={world.connection} token="token-1">
      <ClassicRoomsScreen game={game} account={account} labels={labels} locale="en" audio={audio} onExit={onExit} onSeated={onSeated} />
    </LiveConnectionProvider>
  );
  const socket = world.last();
  act(() => {
    socket.up();
  });
  const emit = (frame: object) => act(() => socket.emit(frame));
  /** Whether the shell was last told the player holds a seat. */
  const seated = (): unknown => onSeated.mock.calls.at(-1)?.[0];
  const told = (): unknown => onSeated.mock.calls.at(-1);
  return { socket, emit, onExit, seated, told, sent: () => classicSent(socket) };
}

/** The same for a player on the way to a friend's room. `update`: one comes, and holds every start. */
function mountOnTheWay(account: ClassicAccount = anna, { update = false, game = "classic" as Rules } = {}) {
  const world = fakeConnection();
  const [onPlayBots, onExit] = [vi.fn(), vi.fn()];
  const seen: { invite?: InviteLink } = {};
  function Shell() {
    const [table, setTable] = useState<Table | null>({ game, roomId: "room-1" });
    const [ways] = useState(() => ({ ask: (next: Table) => setTable(next), end: () => setTable(null) }));
    seen.invite = { table, ...ways };
    const coming: ComingToRoom = { invite: seen.invite, onPlayBots };
    return <ClassicRoomsScreen game={game} account={account} labels={labels} locale="en" audio={audio} coming={coming} onExit={onExit} />;
  }
  render(
    <UpdateContext.Provider value={{ stage: { kind: "none" }, startsHeld: update, checkNow: () => undefined, locale: "en" }}>
      <LiveConnectionProvider connection={world.connection} token="token-1">
        <Shell />
      </LiveConnectionProvider>
    </UpdateContext.Provider>
  );
  const socket = world.last();
  act(() => socket.up());
  return {
    emit: (...frames: object[]) => frames.forEach((frame) => act(() => socket.emit(frame))),
    drop: () => {
      act(() => {
        socket.handlers.onClose(1006);
        world.runTimers();
      });
      act(() => world.last().up());
      return world.last();
    },
    /** What was asked of the room itself. */
    asked: () => socket.sent.filter(({ type }) => type === "CLASSIC_VIEW" || type === "CLASSIC_SIT"),
    sent: () => classicSent(socket),
    isOver: () => seen.invite?.table === null,
    onPlayBots,
    onExit
  };
}

function classicSent(socket: FakeSocket) {
  return socket.sent.filter((frame) => frame.type.startsWith("CLASSIC_"));
}

const click = (name: string | RegExp) => act(() => fireEvent.click(screen.getByRole("button", { name })));
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(10_000);
  // A computer's window that asks for less motion: dialogs come and go at once.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("says that it reconnects only when a line that was open is lost", () => {
  const { connection, last, runTimers } = fakeConnection();
  render(
    <LiveConnectionProvider connection={connection} token="token-1">
      <ClassicRoomsScreen game="classic" account={anna} labels={labels} locale="en" audio={audio} onExit={() => undefined} />
    </LiveConnectionProvider>
  );
  const said = () => screen.queryByText("Reconnecting…");
  const create = () => screen.getByRole<HTMLButtonElement>("button", { name: "Create room" });
  expect(connection.link()).toBe("connecting");
  expect(said()).toBeNull();
  expect(create().disabled).toBe(true);
  act(() => void last().up());
  expect(said()).toBeNull();
  expect(create().disabled).toBe(false);

  act(() => last().handlers.onClose(1006));
  expect(said()).not.toBeNull();
  expect(create().disabled).toBe(true);
  act(runTimers);
  act(() => void last().up());
  expect(said()).toBeNull();
});

describe("the player's seat, as the shell is told of it", () => {
  it("is held from the server's word that they sit, until the room is closed", () => {
    const { emit, seated } = mount();
    // Nothing heard yet: nothing is told, so a seat the device remembers is not forgotten on a guess.
    expect(seated()).toBeUndefined();
    emit(listFrame([]));
    expect(seated()).toBe(false);
    emit(roomFrame({}, 0));
    expect(seated()).toBe(true);
    emit(stateFrame());
    expect(seated()).toBe(true);
    emit(closedFrame("owner_left"));
    expect(seated()).toBe(false);
  });

  it("is not held by one who only watches", () => {
    const { emit, seated } = mount(guest);
    emit(listFrame([summary()]));
    click("Watch");
    emit(roomFrame({}, null));
    // The room shows (its list does not), and still no seat is theirs.
    expect(screen.queryByRole("button", { name: "Watch" })).toBeNull();
    expect(seated()).toBe(false);
  });
});

describe("the lobby", () => {
  it("shows the game's rules from their button and puts them away again", () => {
    const { emit } = mount();
    emit(listFrame([]));
    click("Classic Domino rules");
    const dialog = screen.getByRole("dialog", { name: "Classic Domino rules" });
    expect(within(dialog).getByText(/Tiles in the set: 28\. Each of the four players is dealt 7\./)).toBeTruthy();
    act(() => fireEvent.click(within(dialog).getByRole("button", { name: labels.close })));
    expect(screen.queryByRole("dialog")).toBeNull();
    // One thing at a time over the lobby: the form of a new room comes alone.
    act(() => fireEvent.click(screen.getAllByRole("button", { name: "Create room" })[0]!));
    expect(screen.getAllByRole("dialog").map((open) => within(open).getByRole("heading", { level: 2 }).textContent)).toEqual(["New room"]);
  });

  it("follows the rooms and shows each with its owner, points, fee and seats", () => {
    const { emit, sent } = mount();
    expect(sent()).toContainEqual({ type: "CLASSIC_LIST_SUBSCRIBE" });
    emit(listFrame([]));
    expect(screen.getByText("No rooms yet")).toBeTruthy();
    emit(listFrame([summary(), summary({ id: "room-2", owner: { name: "Ben", avatar: null, publicKey: null }, entryFee: 50, seats: [human("Ben"), bot, free, free] })]));
    const row = screen.getByRole("listitem", { name: "Ben's room" });
    expect(within(row).getByText("50 coins")).toBeTruthy();
    expect(within(row).getByText("AI 2")).toBeTruthy();
    expect(within(row).getAllByRole("button", { name: /Sit at seat/ })).toHaveLength(2);
    act(() => fireEvent.click(screen.getByRole("tab", { name: "Free · 1" })));
    expect(screen.queryByRole("listitem", { name: "Ben's room" })).toBeNull();
  });

  it("sits at the seat tapped, and watches a room", () => {
    const { emit, sent } = mount();
    emit(listFrame([summary()]));
    click("Sit at seat 3");
    expect(sent()).toContainEqual({ type: "CLASSIC_SIT", roomId: "room-1", seat: 2 });
    click("Watch");
    expect(sent()).toContainEqual({ type: "CLASSIC_VIEW", roomId: "room-1" });
  });

  it("tells a guest why it cannot create a room or sit for coins", () => {
    const { emit } = mount(guest);
    emit(listFrame([summary({ entryFee: 50 })]));
    expect(screen.getByText(/Playing as a guest: free rooms only/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create room" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Sit at seat/ })).toBeNull();
    // The seat's own line is short enough for a phone; what it needs is its name and its tooltip.
    const closed = screen.getAllByRole("img", { name: "Sign in to play for coins" });
    expect(closed).toHaveLength(3);
    expect(closed[0]!.textContent).toContain("Free seat");
    expect(closed[0]!.getAttribute("title")).toBe("Sign in to play for coins");
  });

  it("creates a room with the points and fee chosen, never a fee above the coins the player has", () => {
    const { sent } = mount();
    click("Create room");
    click("150");
    const fee = screen.getByLabelText("Entry fee");
    act(() => fireEvent.change(fee, { target: { value: "900" } }));
    expect(screen.getByRole("alert").textContent).toBe("You do not have that many coins.");
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(true);
    act(() => fireEvent.change(fee, { target: { value: "40" } }));
    click("Create");
    expect(sent()).toContainEqual({ type: "CLASSIC_CREATE", rules: "classic", target: 150, entryFee: 40 });
  });

  it("goes back to the main lobby from the wheel", () => {
    const { onExit } = mount();
    click("Back to lobby");
    expect(onExit).toHaveBeenCalled();
  });
});

describe("the lobby of All Fives", () => {
  const createButtons = () => screen.getAllByRole("button", { name: "Create room" }) as HTMLButtonElement[];

  it("lists its own rooms under its own name, and Classic's lobby none of them", () => {
    const rooms = [summary(), summary({ id: "room-2", rules: "fives", owner: { name: "Ben", avatar: null, publicKey: null }, target: 150 })];
    const fives = mount(anna, "fives");
    fives.emit(bothGamesListFrame(rooms));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("All Fives");
    expect(screen.getByRole("tab", { name: "All · 1" })).toBeTruthy();
    expect(within(screen.getByRole("listitem", { name: "Ben's room" })).getByText("To 150")).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Anna's room" })).toBeNull();
    cleanup();
    mount().emit(bothGamesListFrame(rooms));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Classic Domino");
    expect(screen.getByRole("listitem", { name: "Anna's room" })).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Ben's room" })).toBeNull();
  });

  it("creates a room of All Fives, to 150 points unless others are chosen", () => {
    const { emit, sent } = mount(anna, "fives");
    emit(bothGamesListFrame([]));
    expect(screen.getByText("No rooms yet")).toBeTruthy();
    act(() => fireEvent.click(createButtons()[0]!));
    expect(screen.getByRole("button", { name: "150", pressed: true })).toBeTruthy();
    click("Create");
    expect(sent()).toContainEqual({ type: "CLASSIC_CREATE", rules: "fives", target: 150, entryFee: 0 });
  });

  it("at a server without the game has no room to join and none to create, and says so", () => {
    const { emit } = mount(anna, "fives");
    // Until the server's list comes nobody knows whether it has the game.
    expect(createButtons().map((button) => button.disabled)).toEqual([true]);
    emit(listFrame([summary()]));
    expect(screen.getByText("No rooms of this kind right now.")).toBeTruthy();
    expect(createButtons().map((button) => button.disabled)).toEqual([true]);
  });

  it("puts the form of a new room away when the server comes back without the game", () => {
    const { emit } = mount(anna, "fives");
    emit(bothGamesListFrame([]));
    act(() => fireEvent.click(createButtons()[0]!));
    expect(screen.getByRole("dialog")).toBeTruthy();
    emit(listFrame([]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tells how its own match ends, and opens its own rules, not Classic's", () => {
    mount(anna, "fives");
    expect(screen.getByText(/It stops the moment someone reaches them/)).toBeTruthy();
    expect(screen.queryByText(/Going out scores the pips/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Classic Domino rules" })).toBeNull();
    click("All Fives rules");
    expect(screen.getByRole("dialog", { name: "All Fives rules" })).toBeTruthy();
  });

  it("names the game whose room was closed", () => {
    const { emit } = mount(anna, "fives");
    emit(roomFrame({ rules: "fives", target: 150 }, 1));
    emit(closedFrame("owner_left"));
    expect(screen.getByRole("dialog", { name: "All Fives" })).toBeTruthy();
  });
});

describe("a room of All Fives", () => {
  const seats = [human("Anna"), human("Ben"), bot, bot] as const;
  /** Its match on the screen, as Anna, its owner, sees it. */
  function playing(table = fivesTable()) {
    const world = mount(anna, "fives");
    world.emit(roomFrame({ rules: "fives", target: 150, state: "PLAYING", seats: [...seats] }, 0));
    world.emit(fivesFrame(table));
    return world;
  }
  const ends = () => [...document.querySelectorAll<HTMLElement>(".fivesEnd")].map((end) => [end.dataset.arm, end.textContent]);

  it("draws the four open ends, and sends the upper one when it is chosen for the tile", () => {
    const { sent } = playing();
    expect(ends()).toEqual([["left", "1"], ["right", "4"], ["up", ""], ["down", ""]]);
    click("Play 1-5");
    expect(screen.getByText("Choose an end")).toBeTruthy();
    act(() => fireEvent.click(document.querySelector('button[data-arm="up"]')!));
    expect(sent().filter((frame) => frame.type === "CLASSIC_PLAY")).toEqual([
      { type: "CLASSIC_PLAY", roomId: "room-1", turnId: 5, tile: { side1: 1, side2: 5 }, end: "up" }
    ]);
    expect(screen.queryByText("Your turn")).toBeNull();
  });

  it("sends a tile that leaves the same ends wherever it goes at once", () => {
    const { sent } = playing(fivesTable({}, { hand: [{ side1: 3, side2: 5 }, { side1: 2, side2: 3 }] }));
    click("Play 3-5");
    expect(sent().filter((frame) => frame.type === "CLASSIC_PLAY")).toHaveLength(1);
  });

  it("adds up the open ends, and tells what a tile of the hand can score", () => {
    playing(fivesTable({}, { hand: [{ side1: 4, side2: 4 }, { side1: 2, side2: 3 }] }));
    expect(document.querySelector(".fivesSum")!.textContent).toBe("1 + 4= 5");
    expect(document.querySelector(".fivesHandPoints")).toBeNull();
    cleanup();
    playing(fivesTable({}, { hand: [{ side1: 1, side2: 6 }, { side1: 2, side2: 3 }] }));
    expect(document.querySelector(".fivesHandPoints")!.textContent).toBe("+10");
  });

  it("tells nothing of a play's points while its slam is in the air, and shows and sounds them once it strikes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.spyOn(soundEffects, "openTable").mockReturnValue(() => undefined);
    vi.spyOn(soundEffects, "loadPlace").mockReturnValue(undefined);
    const heard = vi.spyOn(audio, "play");
    const words = (selector: string) => [...document.querySelectorAll(selector)].map((one) => one.textContent);
    const told = () => [words(".fivesScore"), words(".fivesSum b"), words(".fivesScored li:first-child > :last-child")];
    const laid = [{ arm: null, near: 5, far: 5, seat: 3 }, { arm: "left", near: 5, far: 1, seat: 0 }, { arm: "right", near: 5, far: 2, seat: 3 }] as const;
    const { emit } = mount(anna, "fives");
    emit(roomFrame({ rules: "fives", target: 150, state: "PLAYING", seats: [human("Anna"), human("Ben", { loadout: { slam: "slam.emerald-wave" } }), bot, bot] }, 0));
    emit(fivesFrame(fivesTable({}, { laid })));
    pass(2_000);
    const before = told();
    heard.mockClear();
    // Ben's 2-2 makes 1 + 4.
    emit(fivesFrame(fivesTable({ totals: [0, 5, 0, 10] }, { laid: [...laid, { arm: "right", near: 2, far: 2, seat: 1 }] }), 0, 12_000));
    expect(document.querySelectorAll(".classicLineTile")).toHaveLength(4);
    pass(490);
    expect(told()).toEqual(before);
    pass(25);
    expect(told()).toEqual([["+5"], ["= 5"], ["+5"]]);
    pass(120);
    expect(heard).toHaveBeenLastCalledWith("fivesScore1");
  });

  it("is told apart from a Classic table before its match and in it: by its name and the mark under the tiles", () => {
    const table = () => [screen.getByRole("main").getAttribute("aria-label"), document.querySelector(".classicEmblem")!.getAttribute("src")];
    const { emit } = mount(anna, "fives");
    emit(roomFrame({ rules: "fives", target: 150 }, 0));
    expect(table()).toEqual(["All Fives table", "/assets/images/all-fives-table.webp"]);
    emit(roomFrame({ rules: "fives", target: 150, state: "PLAYING", seats: [...seats] }, 0));
    emit(fivesFrame());
    expect(table()).toEqual(["All Fives table", "/assets/images/all-fives-table.webp"]);
    cleanup();
    mount().emit(roomFrame({}, 0));
    expect(table()).toEqual(["Classic Domino table", "/assets/images/classic-domino.webp"]);
  });

  it("has the places of its own game: a higher pill on a computer, and on a phone the player's own reaction where the sum of the ends is not", () => {
    playing();
    expect(screen.getByText("Your turn").style.top).toBe("763px");
    cleanup();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    playing().emit({ type: "CLASSIC_REACTION", roomId: "room-1", seat: 0, reactionId: "😂" });
    expect(document.querySelector<HTMLElement>('.reactionBubble[data-at="0"]')!.style.left).toBe("243px");
  });

  it("closes a player's window when a round of it ends", () => {
    const { emit } = playing();
    click("Profile of Ben");
    expect(screen.getByRole("dialog")).toBeTruthy();
    emit(fivesFrame(fivesRoundOver()));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("has the hints of the first match of its own game", () => {
    window.localStorage.clear();
    playing();
    expect(window.localStorage.getItem("domino-poker-fives-tutorial")).not.toBeNull();
    expect(window.localStorage.getItem("domino-poker-classic-tutorial")).toBeNull();
  });

  it("tells the shell which game the player's seat is in", () => {
    const { told } = playing();
    expect(told()).toEqual([true, "fives"]);
  });

  it("shows how a round ended and what each seat got in it", () => {
    const { emit } = playing();
    emit(fivesFrame(fivesRoundOver()));
    expect(screen.getByText("3 + 9 + 7 = 19, rounded to 20", { exact: false })).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "Rounds so far" })).getAllByRole("cell").map((cell) => cell.textContent).slice(-4)).toEqual(["0", "20", "0", "10"]);
    expect(screen.getByRole("timer").textContent).toBe("Next round in 10");
  });

  it("shows who reached the points and what each was paid, and plays again on the owner's word", () => {
    const { emit, sent } = playing();
    emit(fivesFrame(fivesMatchOver()));
    emit(roomFrame({ rules: "fives", target: 150, entryFee: 50, state: "RESULT", decideBy: 40_000, seats: [...seats], payout: { shares: [60, 140, 0, 0], burned: 0 } }, 0));
    click("See the result");
    click("Skip");
    const result = within(screen.getByRole("dialog", { name: "Match over" }));
    expect(result.getByText("Ben wins")).toBeTruthy();
    expect(result.getByText("Ben reached 150")).toBeTruthy();
    expect(result.getAllByRole("definition").map((points) => points.textContent)).toEqual(expect.arrayContaining(["150", "40", "30", "10"]));
    expect(result.getByText("You won 60 coins.")).toBeTruthy();
    click("Play again");
    expect(sent()).toContainEqual({ type: "CLASSIC_PLAY_AGAIN", roomId: "room-1" });

    emit(roomFrame({ rules: "fives", target: 150, entryFee: 50, state: "REMATCH", startsAt: 15_000, seats: [...seats] }, 0));
    expect(screen.getByRole("timer").textContent).toBe("Next match in 5");
    emit(roomFrame({ rules: "fives", target: 150, entryFee: 50, state: "PLAYING", seats: [...seats] }, 0));
    emit(fivesFrame(fivesTable({ matchId: "room-1:m2" }, { laid: [] })));
    expect(document.querySelector(".fivesSum")!.textContent).toBe("Any tile starts");
    expect(screen.getByText("Your turn")).toBeTruthy();
  });
});

describe("a room before its match", () => {
  it("lets the owner add a bot to a free seat and take one away", () => {
    const { emit, sent } = mount();
    emit(roomFrame({ seats: [human("Anna"), bot, free, free] }, 0));
    expect(screen.getByText("Waiting for 2 more players")).toBeTruthy();
    click("Add a bot at seat 3");
    click("Remove AI 2");
    expect(sent()).toEqual(expect.arrayContaining([
      { type: "CLASSIC_ADD_BOT", roomId: "room-1", seat: 2 },
      { type: "CLASSIC_REMOVE_BOT", roomId: "room-1", seat: 1 }
    ]));
  });

  it("shows a seated player the free seats it cannot take, and a guest the seat it must sign in for", () => {
    const player = mount();
    player.emit(roomFrame({ seats: [human("Ben"), human("Anna"), free, free] }, 1));
    const seatsFree = screen.getAllByRole("button", { name: "Free seat" });
    expect(seatsFree).toHaveLength(2);
    expect(seatsFree.every((seat) => (seat as HTMLButtonElement).disabled)).toBe(true);
    cleanup();
    const watcher = mount(guest);
    watcher.emit(listFrame([summary({ entryFee: 50 })]));
    click("Watch");
    watcher.emit(roomFrame({ entryFee: 50 }, null));
    const signIn = screen.getAllByRole("button", { name: "Sign in to play for coins" });
    expect(signIn).toHaveLength(3);
    expect((signIn[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it("counts down to the start on the server's clock", () => {
    const { emit } = mount();
    emit(roomFrame({ state: "COUNTDOWN", startsAt: 17_000, seats: [human("Anna"), bot, bot, bot] }, 0, 9_000));
    expect(screen.getByRole("timer").textContent).toBe("Starts in 8");
    pass(3_000);
    expect(screen.getByRole("timer").textContent).toBe("Starts in 5");
  });

  it("asks the owner before closing the room, and goes back to the list", () => {
    const { emit, sent } = mount();
    emit(roomFrame({}, 0));
    click("Close room");
    expect(screen.getByText("The room closes for everyone.")).toBeTruthy();
    click("Stay");
    expect(sent().some((frame) => frame.type === "CLASSIC_LEAVE")).toBe(false);
    click("Close room");
    act(() => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close room" })));
    expect(sent()).toContainEqual({ type: "CLASSIC_LEAVE", roomId: "room-1" });
    expect(screen.getByRole("button", { name: "Create room" })).toBeTruthy();
  });

  it("tells a player leaving a room with a fee that the fee comes back", () => {
    const { emit } = mount();
    emit(roomFrame({ entryFee: 50, seats: [human("Ben"), human("Anna"), free, free] }, 1));
    click("Leave room");
    expect(screen.getByText("Your seat becomes free and your entry fee is returned.")).toBeTruthy();
  });

  it("says in plain words why the room was closed", () => {
    const { emit } = mount();
    emit(roomFrame({ seats: [human("Ben"), human("Anna"), free, free] }, 1));
    emit(closedFrame("owner_left"));
    expect(screen.getByText("The room was closed by its owner.")).toBeTruthy();
    click("OK");
    expect(screen.queryByText("The room was closed by its owner.")).toBeNull();
    expect(screen.getByRole("button", { name: "Create room" })).toBeTruthy();
  });

  it("asks for the coins again when the player's room did not live through a restart: its fee is back", () => {
    const refresh = vi.fn();
    const { emit } = mount({ ...anna, refresh });
    emit(roomFrame({ entryFee: 100 }, 0));
    refresh.mockClear();
    emit(errorFrame("seat_taken", "room-1"));
    expect(refresh).not.toHaveBeenCalled();
    emit(errorFrame("room_not_found", "room-1"));
    expect(screen.getByText("That room is gone.")).toBeTruthy();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("says in plain words why the server said no", () => {
    const { emit } = mount();
    emit(errorFrame("seat_taken", "room-1"));
    expect(screen.getByText("Someone took that seat first.")).toBeTruthy();
  });
});

describe("the match", () => {
  const seats = [human("Anna"), human("Ben"), bot, bot] as const;

  it("plays the tile tapped on the turn shown, and only once", () => {
    const { emit, sent } = mount();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable()));
    expect(screen.getByText("Your turn")).toBeTruthy();
    expect(screen.getByText("20s")).toBeTruthy();
    click("Play 6-3");
    expect(sent().filter((frame) => frame.type === "CLASSIC_PLAY")).toEqual([
      { type: "CLASSIC_PLAY", roomId: "room-1", turnId: 5, tile: { side1: 6, side2: 3 }, end: "left" }
    ]);
    expect(screen.queryByText("Your turn")).toBeNull();
  });

  it("asks for the end when a tile fits two different ends", () => {
    const { emit, sent } = mount();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable({}, { line: { tiles: [{ left: 6, right: 3 }], first: 0 }, hand: [{ side1: 6, side2: 3 }, { side1: 0, side2: 0 }] })));
    click("Play 6-3");
    expect(screen.getByText("Choose an end")).toBeTruthy();
    click("Place at the left end");
    expect(sent()).toContainEqual({ type: "CLASSIC_PLAY", roomId: "room-1", turnId: 5, tile: { side1: 6, side2: 3 }, end: "left" });
  });

  it("shows a watcher the table without any hand of its own", () => {
    const { emit, sent } = mount(guest);
    emit(listFrame([summary({ state: "PLAYING", seats: [...seats] })]));
    click("Watch");
    expect(sent()).toContainEqual({ type: "CLASSIC_VIEW", roomId: "room-1" });
    const { hand: _hand, ...noHand } = playingTable().phase as Extract<ReturnType<typeof playingTable>["phase"], { kind: "playing" }>;
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, null));
    emit(stateFrame(playingTable({}, { ...noHand }), null));
    expect(screen.getByText("You are watching")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Play / })).toBeNull();
    expect(screen.getByText("Guests can read the chat. Sign in to write.")).toBeTruthy();
    click("Back to rooms");
    expect(sent()).toContainEqual({ type: "CLASSIC_UNVIEW" });
  });

  it("lets the owner play again after the result, and tells the others they wait for the owner", () => {
    const owner = mount();
    owner.emit(roomFrame({ state: "RESULT", decideBy: 40_000, seats: [...seats] }, 0));
    owner.emit(stateFrame(matchOverTable()));
    click("See the result");
    click("Skip");
    expect(screen.getByText("Ben wins")).toBeTruthy();
    expect(screen.getByText("Decide within 30 s, or the room closes.")).toBeTruthy();
    click("Play again");
    expect(owner.sent()).toContainEqual({ type: "CLASSIC_PLAY_AGAIN", roomId: "room-1" });
    cleanup();
    const player = mount();
    player.emit(roomFrame({ state: "RESULT", decideBy: 40_000, seats: [...seats] }, 1));
    player.emit(stateFrame(matchOverTable(), 1));
    pass(9_000);
    click("Skip");
    expect(screen.getByText("Waiting for the owner: 21 s")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
  });
});

describe("the buttons in the corner of a room's table", () => {
  const corner = () => within(document.querySelector<HTMLElement>(".safeControls")!).getAllByRole("button").map((one) => one.getAttribute("aria-label"));

  it.each([
    ["who sits at Classic Domino", "classic", 0, "Close room", "Classic Domino rules"],
    ["who only watches it", "classic", null, "Back to rooms", "Classic Domino rules"],
    ["who sits at All Fives", "fives", 0, "Close room", "All Fives rules"],
    ["who only watches it", "fives", null, "Back to rooms", "All Fives rules"]
  ] as const)("for one %s are the sound, the rules of the game and the way out, before the match and in it", (_, rules, you, exit, title) => {
    const { emit } = mount(anna, rules);
    // A watcher has asked for the room from its lobby.
    if (you === null) {
      emit(bothGamesListFrame([summary({ rules, seats: [human("Ben"), bot, free, free] })]));
      click("Watch");
    }
    const room = { rules, target: 150, seats: [human("Ben"), bot, bot, bot] } as const;
    emit(roomFrame(room, you));
    expect(corner()).toEqual(["Sound settings", "Game rules", exit]);
    emit(roomFrame({ ...room, state: "PLAYING" }, you));
    emit(rules === "fives" ? fivesFrame(fivesTable(), you) : stateFrame(playingTable(), you));
    expect(corner()).toEqual(["Sound settings", "Game rules", exit]);
    click("Game rules");
    const dialog = screen.getByRole("dialog", { name: title });
    act(() => fireEvent.click(within(dialog).getByRole("button", { name: labels.close })));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the players' windows", () => {
  const ben = { avatar: "avatar-02", publicKey: PUBLIC_KEY } as const;
  const profileButtons = () => screen.queryAllByRole("button", { name: /^Profile of / }).map((button) => button.getAttribute("aria-label"));
  beforeEach(() => void profileServer());

  it("open from every seat of the table and from the chat, play no tile, and give way to the turn", async () => {
    const { emit, sent } = mount();
    emit(roomFrame({ state: "PLAYING", seats: [human("Anna"), human("Ben", ben), bot, bot] }, 0));
    emit(stateFrame(playingTable({ turnId: 4 }, { turn: 1 })));
    emit(chatFrame([{ id: "c1", at: 1, text: "hi", name: "Cody", publicKey: PUBLIC_KEY }, { id: "c2", at: 2, text: "yo", name: "Gus" }]));
    expect(profileButtons().sort()).toEqual(["Profile of AI 3", "Profile of AI 4", "Profile of Anna", "Profile of Ben", "Profile of Cody"]);

    click("Profile of Anna");
    expect(within(screen.getByRole("dialog")).getByText("Guest")).toBeTruthy();
    click(labels.close);
    click("Profile of Ben");
    await act(async () => {});
    expect(within(screen.getByRole("dialog")).getByText("1,128")).toBeTruthy();
    expect(sent().filter((frame) => frame.type === "CLASSIC_PLAY")).toEqual([]);

    emit(stateFrame(playingTable()));
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Profile of Ben");
    emit(stateFrame(roundOverTable()));
    expect(document.querySelector(".playerCardDialog")).toBeNull();
  });

  it("open in the lobby for an account that a room's row names, not for a guest or a bot", () => {
    const { emit } = mount();
    emit(listFrame([summary(), summary({ id: "room-2", owner: { name: "Ben", ...ben }, seats: [human("Ben", ben), bot, human("Gus"), free] })]));
    // The owner's picture and their seat.
    expect(profileButtons()).toEqual(["Profile of Ben", "Profile of Ben"]);
  });
});

describe("the score panel beside the chat", () => {
  const seats = [human("Anna"), human("Ben"), bot, bot] as const;
  const rounds = (count: number) => Array.from({ length: count }, (_, i) => ({ round: i + 1, kind: "out", seat: 1, gain: 9 }) as const);
  const px = (value: string) => Number.parseFloat(value);
  const listed = () => within(screen.getByRole("group", { name: "Rounds so far" })).getAllByRole("listitem").map((row) => row.firstElementChild!.textContent);

  it("ends above the chat on a computer and lists every round, the oldest first", () => {
    const { emit } = mount();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable({ round: 31, gains: rounds(30) })));
    const panel = screen.getByRole("complementary", { name: "Points so far" });
    const chat = document.querySelector<HTMLElement>(".classicChatDock")!;
    expect(px(panel.style.top) + px(panel.style.maxHeight)).toBeLessThan(px(chat.style.top));
    expect(listed()).toEqual(Array.from({ length: 30 }, (_, i) => String(i + 1)));
  });

  it("ends lower at All Fives, which lists the plays that scored over the rounds, with the chat still under it", () => {
    /** Where the panel may end at the latest, and where the chat begins. */
    const split = () => {
      const { top, maxHeight } = screen.getByRole("complementary", { name: "Points so far" }).style;
      return { panel: px(top) + px(maxHeight), chat: px(document.querySelector<HTMLElement>(".classicChatDock")!.style.top) };
    };
    const classic = mount();
    classic.emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    classic.emit(stateFrame());
    expect(split()).toEqual({ panel: 620, chat: 640 });
    cleanup();
    const fives = mount(anna, "fives");
    fives.emit(roomFrame({ rules: "fives", target: 150, state: "PLAYING", seats: [...seats] }, 0));
    fives.emit(fivesFrame());
    // Five plays that scored and two rounds take the panel down to 778.
    expect(split()).toEqual({ panel: 780, chat: 800 });
  });

  it("comes back to the newest round when a round ends, wherever the list was scrolled to", () => {
    const { emit } = mount();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable({ round: 13, gains: rounds(12) })));
    // The list scrolls from its newest end: the player has gone back to older rounds.
    const list = screen.getByRole("group", { name: "Rounds so far" });
    list.scrollTop = -140;
    emit(stateFrame(playingTable({ round: 13, gains: rounds(12), turnId: 6 })));
    expect(list.scrollTop).toBe(-140);
    emit(stateFrame(playingTable({ round: 14, gains: rounds(13), turnId: 7 })));
    expect(listed().at(-1)).toBe("13");
    expect(list.scrollTop).toBe(0);
  });
});

describe("the result of a match its owner left (J14)", () => {
  /** Anna, the owner, left the match; her bot came 2nd behind Ben; Cleo and a bot played on. */
  const lastResult = { state: "RESULT", ownerSeat: null, decideBy: 40_000, entryFee: 50, seats: [leaverBot, human("Ben"), bot, human("Cleo")], payout: { shares: [0, 140, 0, 0], burned: 60 } } as const;
  const row = (name: string) => screen.getAllByRole("term").find((term) => term.textContent === name)!.parentElement!;
  const result = () => within(screen.getByRole("dialog", { name: "Match over" }));

  it("shows one who played to the end the places and the payout, and when the room closes, in place of the wait for an owner", () => {
    const { emit } = mount();
    emit(roomFrame({ state: "PLAYING", pot: 200, entryFee: 50, ownerSeat: null, seats: [...lastResult.seats] }, 1));
    emit(stateFrame(matchOverTable(), 1));
    emit(roomFrame(lastResult, 1));
    pass(9_000);
    click("Skip");

    expect(result().getByText("You win!")).toBeTruthy();
    expect(result().getAllByRole("term").map((term) => term.textContent)).toEqual(["Ben", "AI 1", "Cleo", "AI 3"]);
    expect(within(row("Ben")).getByText("140 coins")).toBeTruthy();
    expect(within(row("AI 1")).queryByText(/coin/)).toBeNull();
    expect(result().getByText("You won 140 coins.")).toBeTruthy();
    expect(result().getByText(/^Paid to no one: 60 coins\./)).toBeTruthy();
    expect(result().getByRole("timer").textContent).toBe("The owner has left. The room closes in 21 s.");
    expect(result().queryByText(/^Waiting for the owner/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close room" })).toBeNull();
    pass(6_000);
    expect(result().getByRole("timer").textContent).toBe("The owner has left. The room closes in 15 s.");
  });

  it("lets them leave at once, with nothing to confirm", () => {
    const { emit, sent } = mount();
    emit(roomFrame(lastResult, 3));
    emit(stateFrame(matchOverTable(), 3));
    pass(9_000);
    click("Skip");
    act(() => fireEvent.click(result().getByRole("button", { name: "Leave room" })));
    expect(sent()).toContainEqual({ type: "CLASSIC_LEAVE", roomId: "room-1" });
    expect(screen.queryByText("Leave the room?")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Match over" })).toBeNull();
  });

  it("takes those still looking at it to the list when the room closes, saying why", () => {
    const { emit } = mount();
    emit(roomFrame(lastResult, 1));
    emit(stateFrame(matchOverTable(), 1));
    pass(9_000);
    emit(closedFrame("owner_left"));
    expect(screen.queryByRole("dialog", { name: "Match over" })).toBeNull();
    expect(screen.getByText("The room was closed by its owner.")).toBeTruthy();
  });

  it("shows a watcher the same, with the way back to the rooms", () => {
    const { emit, sent } = mount();
    emit(listFrame([summary({ state: "RESULT", entryFee: 50, seats: [...lastResult.seats] })]));
    click("Watch");
    emit(roomFrame(lastResult, null));
    emit(stateFrame(matchOverTable(), null));
    pass(9_000);
    click("Skip");
    expect(result().getByText("Ben wins")).toBeTruthy();
    expect(result().getByRole("timer").textContent).toBe("The owner has left. The room closes in 21 s.");
    expect(result().queryByText(/^You won/)).toBeNull();
    act(() => fireEvent.click(result().getByRole("button", { name: "Back to rooms" })));
    expect(sent()).toContainEqual({ type: "CLASSIC_UNVIEW" });
  });
});

describe("a bot's circle at the room's table", () => {
  /** Each circle on the table by the name under it: whether it holds the robot the rooms' list draws for a bot, whether it holds a picture, and whether (A) is on its edge. */
  const circles = () =>
    Object.fromEntries(
      [...document.querySelectorAll(".classicProfile")].map((seat) => [
        seat.querySelector(".profileName")!.textContent,
        {
          robot: seat.querySelector(".playerProfile .cupSeatBot svg") !== null,
          picture: seat.querySelector(".playerProfile img") !== null,
          auto: seat.querySelector(".autoPlayMark") !== null
        }
      ])
    );
  const robot = { robot: true, picture: false, auto: false };
  const person = { robot: false, picture: true, auto: false };

  it("holds the robot before the match; a person's and a guest's circles stay as they were", () => {
    const { emit } = mount();
    emit(roomFrame({ seats: [human("Anna", { avatar: "avatar-03" }), bot, human("Guest 7"), free] }, 0));
    expect(circles()).toEqual({ Anna: person, "AI 2": robot, "Guest 7": person });
  });

  it("holds the robot during the match, for a room's bot and for the bot of one who left; never for a person the server plays for, who keeps their picture and gets (A)", () => {
    const { emit } = mount();
    emit(roomFrame({ state: "PLAYING", seats: [human("Anna"), human("Ben", { away: true }), bot, leaverBot] }, 0));
    emit(stateFrame(playingTable({ autopilot: [false, true, false, false] })));
    expect(circles()).toEqual({ Anna: person, Ben: { ...person, auto: true }, "AI 3": robot, "AI 4": robot });
  });

  it("holds the robot at the bottom of a watcher's table too, where a bot's seat is shown in place of their own", () => {
    const { emit } = mount(guest);
    emit(listFrame([summary({ state: "PLAYING" })]));
    click("Watch");
    const { hand: _hand, ...noHand } = playingTable().phase as Extract<ReturnType<typeof playingTable>["phase"], { kind: "playing" }>;
    emit(roomFrame({ state: "PLAYING", ownerSeat: null, seats: [leaverBot, human("Ben"), bot, human("Cleo")] }, null));
    emit(stateFrame(playingTable({}, { ...noHand }), null));
    expect(circles()).toEqual({ "AI 1": robot, Ben: person, "AI 3": robot, Cleo: person });
  });
});

describe("the frames the players wear", () => {
  const GOLD = { frame: "frame.gold-casino" };

  it("are around their pictures at the table, before the match and in it", () => {
    const { emit } = mount();
    const seats = [human("Anna"), human("Ben", { loadout: GOLD, away: true }), bot, bot] as const;
    const framed = () => [...document.querySelectorAll(".frameImg")].map((frame) => frame.closest(".classicProfile")!.querySelector(".profileName")!.textContent);
    emit(roomFrame({ seats }, 0));
    expect(framed()).toEqual(["Ben"]);
    emit(roomFrame({ state: "PLAYING", seats }, 0));
    emit(stateFrame(playingTable({ autopilot: [false, true, false, false] })));
    expect(framed()).toEqual(["Ben"]);
    expect(document.querySelector(".frameImg")!.parentElement!.querySelector(".autoPlayMark")).not.toBeNull();
  });

  it("are rings of their colour in the rooms' list, on the owner and on the seat, which keeps its (A)", () => {
    const { emit } = mount();
    emit(listFrame([summary({ owner: { name: "Ben", avatar: "avatar-02", publicKey: null, loadout: GOLD }, state: "PLAYING", seats: [human("Ben", { avatar: "avatar-02", loadout: GOLD, away: true }), human("Anna"), bot, bot] })]));
    const row = screen.getByRole("listitem", { name: "Ben's room" });
    expect([...row.querySelectorAll<HTMLElement>(".classicRoomOwnerPic, .classicLobbySeatCircle")].map((circle) => circle.style.borderColor)).toEqual(["#e5b949", "#e5b949", "", "", ""]);
    expect(within(row).getByLabelText(/Ben/u).textContent).toBe("A");
  });
});

describe("what was at stake", () => {
  const seats = [human("Anna"), human("Ben"), bot, bot] as const;
  /** The result's row of the seat named so. */
  const row = (name: string) => screen.getAllByRole("term").find((term) => term.textContent === name)!.parentElement!;
  /** The match's result on the screen (Ben 1st with 119, Anna 2nd with 40, AI 4 3rd, AI 3 4th), as the room's seat `you` or a watcher sees it. */
  function result(room: Parameters<typeof roomFrame>[0], you: 0 | 1 | 2 | 3 | null) {
    const { emit } = mount();
    if (you === null) {
      emit(listFrame([summary({ state: "PLAYING", seats: [...seats] })]));
      click("Watch");
    }
    emit(roomFrame({ state: "RESULT", decideBy: 40_000, seats: [...seats], ...room }, you));
    emit(stateFrame(matchOverTable(), you));
    pass(9_000);
    // The winner is shown before the result.
    click("Skip");
  }

  it("tells a player the pot's rule and its coins as the server has them, after a match with a fee", () => {
    result({ entryFee: 50, payout: { shares: [60, 140, 0, 0], burned: 0 } }, 1);
    expect(screen.getByText(/^Entry fee: 50 coins each\./)).toBeTruthy();
    expect(screen.getByText("Your coins now: 500")).toBeTruthy();
  });

  it("shows in each paid seat's row the coins the server says it was paid, and tells the player their own", () => {
    result({ entryFee: 50, payout: { shares: [60, 140, 0, 0], burned: 0 } }, 1);
    expect(within(row("Ben")).getByText("140 coins")).toBeTruthy();
    expect(within(row("Ben")).getByText("+140")).toBeTruthy();
    expect(within(row("Anna")).getByText("60 coins")).toBeTruthy();
    expect(within(row("AI 3")).queryByText(/coin/)).toBeNull();
    expect(within(row("AI 4")).queryByText(/\+/)).toBeNull();
    expect(screen.getByText("You won 140 coins.")).toBeTruthy();
    expect(screen.queryByText(/^Paid to no one/)).toBeNull();
    cleanup();
    result({ entryFee: 50, payout: { shares: [60, 140, 0, 0], burned: 0 } }, 0);
    expect(screen.getByText("You won 60 coins.")).toBeTruthy();
  });

  it("tells a player who was paid nothing so, in plain words", () => {
    result({ entryFee: 50, seats: [human("Anna"), human("Ben"), human("Cleo"), human("Dan")], payout: { shares: [60, 140, 0, 0], burned: 0 } }, 3);
    expect(screen.getByText("You won no coins this time.")).toBeTruthy();
    expect(screen.queryByText(/^You won \d/)).toBeNull();
    expect(within(row("Dan")).queryByText(/coin/)).toBeNull();
  });

  it("says what nobody was paid when a share burned, in place of the 70/30 rule that did not hold", () => {
    // A bot is ahead of the only person at the table: they get the 2nd share, the bot's is paid to nobody (J17).
    result({ entryFee: 50, seats: [human("Anna"), bot, bot, bot], payout: { shares: [15, 0, 0, 0], burned: 35 } }, 0);
    expect(within(row("Anna")).getByText("15 coins")).toBeTruthy();
    expect(within(row("AI 2")).queryByText(/coin/)).toBeNull();
    expect(screen.getByText("Paid to no one: 35 coins. Bots and players no longer at the table get no share.")).toBeTruthy();
    expect(screen.getByText("You won 15 coins.")).toBeTruthy();
    expect(screen.queryByText(/^Entry fee/)).toBeNull();
  });

  it("counts a single coin as coins won, and as coins nobody was paid", () => {
    result({ entryFee: 1, seats: [human("Anna"), human("Ben"), bot, bot], payout: { shares: [1, 0, 0, 0], burned: 1 } }, 0);
    expect(screen.getByText("You won 1 coin.")).toBeTruthy();
    expect(screen.getByText(/^Paid to no one: 1 coin\./)).toBeTruthy();
    expect(within(row("Anna")).getByText("+1")).toBeTruthy();
  });

  it("shows a watcher what each seat was paid, and nothing about coins of their own", () => {
    result({ entryFee: 50, payout: { shares: [60, 140, 0, 0], burned: 0 } }, null);
    expect(within(row("Ben")).getByText("140 coins")).toBeTruthy();
    expect(within(row("Anna")).getByText("60 coins")).toBeTruthy();
    expect(screen.queryByText(/^You won/)).toBeNull();
    expect(screen.queryByText(/^Your coins now/)).toBeNull();
  });

  it("writes large payouts the way the app's language writes numbers", () => {
    result({ entryFee: 5_000, payout: { shares: [3_000, 7_000, 0, 0], burned: 0 } }, 1);
    expect(within(row("Ben")).getByText("+7,000")).toBeTruthy();
    expect(screen.getByText("You won 7,000 coins.")).toBeTruthy();
  });

  it("tells that a free room's match had no coins at stake", () => {
    const { emit } = mount();
    emit(roomFrame({ state: "RESULT", decideBy: 40_000, seats: [...seats] }, 1));
    emit(stateFrame(matchOverTable(), 1));
    pass(9_000);
    click("Skip");
    expect(screen.getByText("A free room: no coins were at stake.")).toBeTruthy();
    expect(screen.queryByText(/^Your coins now/)).toBeNull();
    expect(screen.queryByText(/^You won/)).toBeNull();
    expect(row("Ben").textContent).toBe("Ben119");
  });
});

describe("the table's chat", () => {
  it("sends a line and shows the room's lines with who wrote them", () => {
    const { emit, sent } = mount();
    emit(roomFrame({}, 0));
    emit(chatFrame([{ id: "c1", at: 1, text: "hello", name: "Ben", seat: null }]));
    expect(screen.getByText("hello")).toBeTruthy();
    expect(screen.getByText("· watching")).toBeTruthy();
    act(() => fireEvent.change(screen.getByRole("textbox", { name: "Table chat" }), { target: { value: " hi all " } }));
    click("Send");
    expect(sent()).toContainEqual({ type: "CLASSIC_CHAT", roomId: "room-1", text: "hi all" });
    emit(errorFrame("chat_rate_limited", "room-1"));
    expect(screen.getByRole("alert").textContent).toBe("Too many messages. Wait a moment.");
  });

  it("closes on a phone when the player's turn comes and when the match ends, and keeps what was being written", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    const { emit } = mount();
    const seats = [human("Anna"), human("Ben"), bot, bot] as const;
    const sheet = () => screen.queryByRole("dialog", { name: "Table chat" });
    const line = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Table chat" });
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable({ turnId: 4 }, { turn: 1 })));
    click("Open the table chat");
    act(() => fireEvent.change(line(), { target: { value: "well pl" } }));
    emit(stateFrame(playingTable({ turnId: 5 }, { turn: 2 })));
    expect(sheet()).not.toBeNull();
    emit(stateFrame(playingTable({ turnId: 6 })));
    expect(sheet()).toBeNull();
    // Opened again in that same turn it stays, with the words that were there.
    click("Open the table chat");
    expect(line().value).toBe("well pl");
    emit(stateFrame(playingTable({ turnId: 7 }, { turn: 1 })));
    expect(sheet()).not.toBeNull();
    emit(roomFrame({ state: "RESULT", seats: [...seats] }, 0));
    emit(stateFrame(matchOverTable()));
    pass(10_000);
    expect(sheet()).toBeNull();
  });
});

describe("on the way to a friend's room", () => {
  const LOOK = { type: "CLASSIC_VIEW", roomId: "room-1" };
  const sitAt = (seat: number) => ({ type: "CLASSIC_SIT", roomId: "room-1", seat });
  const windowText = async () => (await screen.findByRole("dialog")).textContent;
  const noWindow = () => expect(screen.queryByRole("dialog")).toBeNull();

  it("looks at it, sits at the first free seat, and that is all there is to do", () => {
    const way = mountOnTheWay();
    expect(way.asked()).toEqual([]);
    way.emit(listFrame([]));
    expect(way.asked()).toEqual([LOOK]);
    way.emit(roomFrame({}, null));
    expect(way.asked()).toEqual([LOOK, sitAt(1)]);
    way.emit(roomFrame({ seats: [human("Anna"), human("Me"), free, free] }, 1));
    expect(way.isOver()).toBe(true);
    expect(way.asked()).toHaveLength(2);
    noWindow();
  });

  it("sits in a room of All Fives the same way", () => {
    const way = mountOnTheWay(anna, { game: "fives" });
    way.emit(bothGamesListFrame([]), roomFrame({ rules: "fives", target: 150 }, null));
    expect(way.asked()).toEqual([LOOK, sitAt(1)]);
  });

  it("is led from All Fives to a match of All Fives against bots", async () => {
    const way = mountOnTheWay(anna, { game: "fives" });
    way.emit(bothGamesListFrame([]), errorFrame("room_not_found", "room-1"));
    expect(await windowText()).toMatch(/All Fives.*This table no longer exists/u);
    click("Play against bots");
    expect(way.onPlayBots).toHaveBeenCalledWith("fives");
  });

  it("takes the next seat when somebody was faster, without a word", () => {
    const way = mountOnTheWay();
    way.emit(listFrame([]), roomFrame({}, null), errorFrame("seat_taken", "room-1"));
    noWindow();
    expect(way.asked()).toHaveLength(2);
    way.emit(roomFrame({ seats: [human("Anna"), human("Ben"), free, free] }, null));
    expect(way.asked()).toEqual([LOOK, sitAt(1), sitAt(2)]);
  });

  it("says that the last seat is gone, and leads on", async () => {
    const way = mountOnTheWay();
    way.emit(listFrame([]), roomFrame({}, null), errorFrame("seat_taken", "room-1"), roomFrame({ state: "COUNTDOWN", startsAt: 15_000, seats: [human("Anna"), human("Ben"), human("Carl"), human("Dora")] }, null));
    expect(await windowText()).toContain("This table is full.");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    click("Open rooms");
    noWindow();
    expect(way.isOver()).toBe(true);
    expect(way.sent()).toContainEqual({ type: "CLASSIC_UNVIEW" });
    expect(screen.getByText("No rooms yet")).toBeTruthy();
  });

  it("says that the room is gone, in the invitation's words alone, and leads to a match against bots", async () => {
    const way = mountOnTheWay();
    way.emit(listFrame([]), errorFrame("room_not_found", "room-1"));
    expect(await windowText()).toMatch(/Classic Domino.*This table no longer exists/u);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    click("Play against bots");
    expect(way.onPlayBots).toHaveBeenCalledWith("classic");
    noWindow();
  });

  it("says that an update holds every seat", async () => {
    const way = mountOnTheWay(anna, { update: true });
    way.emit(listFrame([]), roomFrame({}, null), errorFrame("wrong_state", "room-1"));
    expect(await windowText()).toContain("New games start after the update.");
  });

  it("only shows a room with a fee: the player pays by pressing a seat", () => {
    const way = mountOnTheWay();
    way.emit(listFrame([]), roomFrame({ entryFee: 200 }, null));
    expect(way.asked()).toEqual([LOOK]);
    expect(way.isOver()).toBe(true);
    noWindow();
    act(() => fireEvent.click(screen.getAllByRole("button", { name: "Sit at seat 2" })[0]!));
    expect(way.asked()).toEqual([LOOK, sitAt(1)]);
    // From here on the room speaks for itself.
    way.emit(errorFrame("seat_taken", "room-1"));
    expect(screen.getByRole("alert").textContent).toBe("Someone took that seat first.");
  });

  it("says that a room is too dear, and that a gift waits in the lobby", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (address: string, { headers }: RequestInit = {}) => {
      asked.push(`${new URL(address).pathname} ${new Headers(headers).get("authorization")}`);
      return Response.json({ parcels: [{ ref: "gift", kind: "small", coins: 5_000, item: null, why: { of: "fiveGames" } }] });
    });
    const way = mountOnTheWay({ ...anna, balance: 199 });
    way.emit(listFrame([]), roomFrame({ entryFee: 200 }, null));
    expect(await windowText()).toContain("This table costs 200 coins, and you have 199.");
    expect(await windowText()).toContain("A gift of 5,000 coins waits for you in the lobby");
    expect(asked).toEqual(["/parcels Bearer u-anna"]);
    click("To the lobby");
    expect(way.onExit).toHaveBeenCalledOnce();
  });

  it("shows the room where the player sits already, and says so", async () => {
    const way = mountOnTheWay();
    way.emit(roomFrame({ id: "room-2" }, 0), listFrame([]));
    expect(await windowText()).toContain("You are already at another table.");
    expect(way.asked()).toEqual([]);
    click("OK");
    noWindow();
    expect(way.isOver()).toBe(true);
    expect(screen.getByRole("button", { name: "Close room" })).toBeTruthy();
  });

  it("goes on after the connection was lost", () => {
    const way = mountOnTheWay();
    way.emit(listFrame([]));
    const next = way.drop();
    expect(classicSent(next)).toContainEqual(LOOK);
    act(() => next.emit(roomFrame({}, null)));
    expect(classicSent(next)).toContainEqual(sitAt(1));
  });
});
