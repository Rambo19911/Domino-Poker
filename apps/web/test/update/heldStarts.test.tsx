// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicRoomsScreen } from "../../components/classic/rooms/ClassicRoomsScreen";
import { MultiplayerLobby } from "../../components/MultiplayerLobby";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { NOWHERE } from "../../lib/shell/useInviteLink";
import { UpdateContext } from "../../lib/update/UpdateContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { bot, errorFrame, human, matchOverTable, roomFrame, stateFrame } from "../classic/rooms/frames";
import { fakeConnection } from "../live/fakeServer";
import recorded from "../mp/live/table.json";

/** Starting a game while the server holds starts for an update, and losing a room to one, as a player meets them. */

type Frame = { readonly type: string; readonly [key: string]: unknown };
const [waiting, inGame, table] = recorded as unknown as [Frame, Frame, Frame];
const HOST = "#83892";
const LATER = "New games start after the update.";
const audio = { play: () => undefined, isMuted: true, toggleMute: () => undefined } as unknown as AudioSettings;
const labels = getAppStrings("en");

function mount(screenOf: "mp" | "classic", startsHeld: boolean) {
  const world = fakeConnection();
  const checkNow = vi.fn();
  const at = (held: boolean) => (
    <UpdateContext.Provider value={{ stage: { kind: "none" }, startsHeld: held, checkNow, locale: "en" }}>
      <LiveConnectionProvider connection={world.connection} token="token-1">
        {screenOf === "mp" ? (
          <MultiplayerLobby audio={audio} labels={labels} invite={NOWHERE} hasPlayed signIn={() => null} onPlayBots={() => undefined} onExit={() => undefined} />
        ) : (
          <ClassicRoomsScreen
            account={{ identity: "u", guest: false, player: { kind: "guest" }, balance: 500, refresh: () => undefined }}
            labels={labels}
            locale="en"
            audio={audio}
            onExit={() => undefined}
          />
        )}
      </LiveConnectionProvider>
    </UpdateContext.Provider>
  );
  const view = render(at(startsHeld));
  const welcome = (displayId = HOST): void =>
    act(() => {
      world.last().open();
      world.last().emit({ type: "WELCOME", sessionId: "s", playerId: "c", displayId, reconnectToken: "t", serverNow: 1 });
    });
  welcome();
  return {
    checkNow,
    welcome,
    hold: (held: boolean) => view.rerender(at(held)),
    emit: (...frames: object[]) => act(() => frames.forEach((frame) => world.last().emit(frame))),
    drop: (code: number) =>
      act(() => {
        world.last().handlers.onClose(code);
        world.runTimers();
      }),
    sent: (type: string) => world.last().sent.filter((frame) => frame.type === type)
  };
}

const button = (name: string) => screen.getByRole("button", { name });
const listed = (room: Frame): Frame => ({ type: "LOBBY_STATE", rooms: [{ ...(room.room as object), seatsFilled: 4, seatsTotal: 4 }], onlineCount: 1 });

/** The host of a full room looks at the list of rooms, where their own has Start as well. */
function lookAtTheList(game: ReturnType<typeof mount>): void {
  game.emit(waiting, listed(waiting));
  fireEvent.click(button(labels.mpBackToLobby));
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a multiplayer room while starts are held", () => {
  it("keeps Start back and says why beside it, and gives it back after the update", () => {
    const game = mount("mp", true);
    game.emit(waiting);
    expect(button("Start")).toHaveProperty("disabled", true);
    expect(document.getElementById(button("Start").getAttribute("aria-describedby")!)?.textContent).toBe(LATER);
    game.hold(false);
    expect(button("Start")).toHaveProperty("disabled", false);
    expect(screen.queryByText(LATER)).toBeNull();
    fireEvent.click(button("Start"));
    expect(game.sent("START_GAME")).toHaveLength(1);
  });

  it("explains a start from the list instead of sending it", () => {
    const game = mount("mp", true);
    lookAtTheList(game);
    fireEvent.click(button("Start"));
    expect(screen.getByRole("alert").textContent).toBe(LATER);
    expect(game.sent("START_GAME")).toHaveLength(0);
  });

  it("takes the explanation away after a while", () => {
    vi.useFakeTimers();
    try {
      const game = mount("mp", true);
      lookAtTheList(game);
      fireEvent.click(button("Start"));
      act(() => vi.advanceTimersByTime(5_000));
      expect(screen.queryByRole("alert")).not.toBeNull();
      act(() => vi.advanceTimersByTime(1_500));
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks the server about an update when a start is refused, and then explains it in the player's language", () => {
    const game = mount("mp", false);
    lookAtTheList(game);
    fireEvent.click(button("Start"));
    expect(game.checkNow).not.toHaveBeenCalled();
    game.emit({ type: "ERROR", code: "FORBIDDEN", message: "An update is coming. New games start after it." });
    expect(game.checkNow).toHaveBeenCalledTimes(1);
    game.hold(true);
    expect(screen.getByRole("alert").textContent).toBe(LATER);
  });

  it("explains a start refused in the open room once, beside the button", () => {
    const game = mount("mp", false);
    game.emit(waiting);
    fireEvent.click(button("Start"));
    game.emit({ type: "ERROR", code: "FORBIDDEN", message: "An update is coming. New games start after it." });
    game.hold(true);
    expect(screen.getAllByText(LATER)).toHaveLength(1);
  });

  it("explains a room refused in the moment the server stops", () => {
    const game = mount("mp", true);
    game.emit({ type: "ERROR", code: "FORBIDDEN", message: "The server is restarting." });
    expect(screen.getByRole("alert").textContent).toBe(LATER);
  });

  it("leaves a refusal of anything else as it is", () => {
    const game = mount("mp", true);
    game.emit({ type: "ERROR", code: "ROOM_FULL", message: "Room is full." });
    expect(game.checkNow).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Someone took that seat first.");
  });
});

describe("a multiplayer game the update ended", () => {
  it("tells its player so in the lobby, until they have read it", () => {
    const game = mount("mp", false);
    game.emit({ ...inGame, room: { ...(inGame.room as object), entryFee: 500 } }, table);
    expect(screen.getByLabelText("Domino Poker game table")).toBeTruthy();
    game.drop(1012);
    game.welcome("#1");
    game.emit({ type: "ERROR", code: "ROOM_NOT_FOUND", message: "This room no longer exists." });
    expect(screen.queryByLabelText("Domino Poker game table")).toBeNull();
    expect(screen.getByRole("dialog").textContent).toContain("The game was cancelled for an update. The entry fee was returned.");
    fireEvent.click(button("OK"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says a lost room is gone when no update is known of", () => {
    const game = mount("mp", false);
    game.emit(waiting);
    game.drop(1006);
    game.welcome("#1");
    game.emit({ type: "ERROR", code: "ROOM_NOT_FOUND", message: "This room no longer exists." });
    expect(screen.getByRole("dialog").textContent).toContain("That room is gone. You are back in the lobby.");
  });
});

describe("a Classic room while starts are held", () => {
  const seats = [human("Anna"), bot, bot, bot] as const;

  it("says in a full room why the match does not start", () => {
    const game = mount("classic", true);
    game.emit(roomFrame({ seats }));
    expect(screen.getByText(LATER)).toBeTruthy();
    expect(screen.queryByText(/Waiting for 0/u)).toBeNull();
    game.hold(false);
    expect(screen.queryByText(LATER)).toBeNull();
  });

  it("keeps the owner's next match back and says why", async () => {
    const game = mount("classic", true);
    game.emit(roomFrame({ state: "RESULT", seats, decideBy: Date.now() + 60_000 }), stateFrame(matchOverTable()));
    fireEvent.click(button("See the result"));
    // The winner is shown before the result.
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }, { timeout: 3000 }));
    expect(button("Play again")).toHaveProperty("disabled", true);
    expect(screen.getByText(LATER)).toBeTruthy();
  });

  it("words a room refused in the list, which has no room to name", () => {
    const game = mount("classic", true);
    game.emit({ type: "CLASSIC_ERROR", code: "wrong_state" });
    expect(screen.getByRole("dialog").textContent).toContain(LATER);
  });

  it("asks about an update after a refusal, and words a refused start by it", () => {
    const game = mount("classic", false);
    game.emit(roomFrame({ seats }), errorFrame("wrong_state", "room-1"));
    expect(game.checkNow).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog").textContent).toContain("That cannot be done in the room right now.");
    game.hold(true);
    expect(screen.getByRole("dialog").textContent).toContain(LATER);
  });
});
