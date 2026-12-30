import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { ClientView } from "../../lib/mp/clientView";
import { MultiplayerClient } from "../../lib/mp/MultiplayerClient";
import { FakeSocket } from "../live/fakeServer";

type Frame = { readonly type: string; readonly [key: string]: unknown };
/** A room waiting, its game, and the game's table: as a real server sent them to its host. */
const [waiting, inGame, table] = JSON.parse(readFileSync(new URL("./live/table.json", import.meta.url), "utf8")) as [Frame, Frame, Frame];
const roomId = (inGame.room as { id: string }).id;
const HOST = "#83892";
const NOT_FOUND: Frame = { type: "ERROR", code: "ROOM_NOT_FOUND", message: "This room no longer exists." };
/** How a server from before the update service says it. */
const FORBIDDEN: Frame = { type: "ERROR", code: "FORBIDDEN", message: `Player is not a member of room ${roomId}.` };
const paid = (frame: Frame): Frame => ({ ...frame, room: { ...(frame.room as object), entryFee: 500 } });

function connect(random = 0) {
  const sockets: FakeSocket[] = [];
  const delays: number[] = [];
  let reconnect = (): void => undefined;
  const onServerRestart = vi.fn();
  let view!: ClientView;
  const client = new MultiplayerClient({
    url: "ws://test/ws",
    clientId: "A",
    clientBuild: "test",
    socketFactory: (_url, handlers) => {
      const socket = new FakeSocket(handlers);
      sockets.push(socket);
      return socket;
    },
    onView: (next) => {
      view = next;
    },
    onServerRestart,
    random: () => random,
    setTimeoutFn: (run, ms) => {
      delays.push(ms);
      reconnect = run;
      return delays.length as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeoutFn: () => undefined
  });
  client.connect();
  const last = (): FakeSocket => sockets.at(-1)!;
  const welcome = (displayId = HOST): void => {
    last().open();
    last().emit({ type: "WELCOME", sessionId: "s", playerId: "A", displayId, reconnectToken: "t", serverNow: 1 });
  };
  welcome();
  return {
    client,
    sockets,
    last,
    onServerRestart,
    view: () => view,
    play: (...frames: Frame[]) => frames.forEach((frame) => last().emit(frame)),
    /** The server closes the socket with this code and is back; a new server gives the player another number. */
    restart: (code: number, attempts = 1, displayId = "#99999") => {
      last().handlers.onClose(code);
      const delay = delays.at(-1)!;
      for (let failed = 1; failed < attempts; failed += 1) {
        reconnect();
        last().handlers.onClose(1006);
      }
      reconnect();
      welcome(displayId);
      return delay;
    }
  };
}

describe("a socket closed because the server restarts (1012)", () => {
  it("is told, and tried again after 1 to 10 seconds", () => {
    const soonest = connect(0);
    expect(soonest.restart(1012)).toBe(1_000);
    expect(soonest.onServerRestart).toHaveBeenCalledTimes(1);
    expect(connect(0.5).restart(1012)).toBe(5_500);
    expect(connect(0.999_999).restart(1012)).toBeLessThan(10_000);
  });

  it("is not what any other close is", () => {
    const other = connect(0);
    expect(other.restart(1006)).toBe(250);
    expect(other.onServerRestart).not.toHaveBeenCalled();
  });
});

describe("a room the server no longer has", () => {
  it("sends its player to the lobby, the game cancelled for the update", () => {
    const player = connect();
    player.play(inGame, table);
    player.restart(1012);
    expect(player.last().sent.at(-1)).toMatchObject({ type: "REQUEST_SNAPSHOT", roomId });
    player.play(FORBIDDEN);
    expect(player.view().room).toBeUndefined();
    expect(player.view().game.snapshot).toBeUndefined();
    expect(player.view().lastError).toBeUndefined();
    expect(player.view().roomLost).toEqual({ cause: "update", paid: false });
  });

  it("is told so also while a gift given before is asked for again", () => {
    const player = connect();
    player.play(inGame, table);
    player.restart(1012);
    player.client.sendGift({ toSeat: 1, giftId: "gift.rose", uuid: "0b0f5a52-5d0e-4c7e-9d0c-2f6a4b7c1d11" });
    player.play(FORBIDDEN);
    expect(player.view().room).toBeUndefined();
    expect(player.view().roomLost).toEqual({ cause: "update", paid: false });
  });

  it("remembers the restart through attempts that failed meanwhile, and the fee", () => {
    const player = connect();
    player.play(paid(inGame), table);
    player.restart(1012, 3);
    player.play(FORBIDDEN);
    expect(player.view().roomLost).toEqual({ cause: "update", paid: true });
  });

  it("is told so by its own code, and by the refusal a server from before that code gives", () => {
    for (const word of [NOT_FOUND, FORBIDDEN]) {
      const player = connect();
      player.play(inGame, table);
      player.restart(1012);
      player.play(word);
      expect(player.view().roomLost).toEqual({ cause: "update", paid: false });
    }
  });

  it("is gone for its player whatever they asked it, but not once the game is over or for one who has no room", () => {
    const player = connect();
    player.play(inGame, table, NOT_FOUND);
    expect(player.view().room).toBeUndefined();
    expect(player.view().roomLost).toEqual({ cause: "gone", paid: false });

    const done = connect();
    done.play(inGame, { ...table, snapshot: { ...(table.snapshot as object), phase: "gameEnd" } }, NOT_FOUND);
    expect(done.view().room?.id).toBe(roomId);

    const looking = connect();
    looking.play(NOT_FOUND);
    expect(looking.view().roomLost).toBeUndefined();
    expect(looking.view().lastError?.code).toBe("ROOM_NOT_FOUND");
  });

  it("is only gone when no update is known of", () => {
    const player = connect();
    player.play(waiting);
    player.restart(1006);
    player.play(FORBIDDEN);
    expect(player.view().room).toBeUndefined();
    expect(player.view().roomLost).toEqual({ cause: "gone", paid: false });
  });

  it("forgets a restart the room survived", () => {
    const player = connect();
    player.play(inGame, table);
    player.restart(1012, 1, HOST);
    player.play(table);
    player.restart(1006);
    player.play(FORBIDDEN);
    expect(player.view().roomLost).toEqual({ cause: "gone", paid: false });
  });

  it("tells nothing to one who only looked at it", () => {
    const watcher = connect();
    watcher.play({ ...waiting, type: "ROOM_VIEW", room: { ...(waiting.room as object), seats: [] } });
    watcher.restart(1012);
    watcher.play(FORBIDDEN);
    expect(watcher.view().room).toBeUndefined();
    expect(watcher.view().roomLost).toBeUndefined();
  });

  it("leaves a finished game's result on the screen and asks nothing about it", () => {
    const player = connect();
    player.play(inGame, { ...table, snapshot: { ...(table.snapshot as object), phase: "gameEnd" } });
    player.restart(1012);
    expect(player.last().sent.map((frame) => frame.type)).toEqual(["HELLO"]);
    expect(player.view().room?.id).toBe(roomId);
  });

  it("is not told by a refusal of anything else", () => {
    const player = connect();
    player.play(inGame, table, FORBIDDEN);
    expect(player.view().room?.id).toBe(roomId);
    expect(player.view().lastError?.code).toBe("FORBIDDEN");
    player.restart(1012);
    player.play({ type: "ERROR", code: "INVALID_MESSAGE", message: "x" }, FORBIDDEN);
    expect(player.view().room?.id).toBe(roomId);
  });

  it("is told by the server's own word before it goes down", () => {
    const player = connect();
    player.play(paid(inGame), table, { type: "WALLET_UPDATED", balance: 9_000 }, { type: "ROOM_LEFT", roomId, reason: "update" });
    expect(player.view().wallet?.balance).toBe(9_000);
    expect(player.view().roomLost).toEqual({ cause: "update", paid: true });
    player.restart(1012);
    expect(player.view().roomLost).toEqual({ cause: "update", paid: true });
    player.client.dismissRoomLost();
    expect(player.view().roomLost).toBeUndefined();
  });

  it("is gone by the server's own word when it ended while everybody waited", () => {
    const player = connect();
    player.play(paid(waiting), { type: "ROOM_LEFT", roomId, reason: "gone" });
    expect(player.view().room).toBeUndefined();
    expect(player.view().roomLost).toEqual({ cause: "gone", paid: true });
  });

  it("is not told when the player left by themselves, and is forgotten in the next room", () => {
    const player = connect();
    player.play(inGame, table, { type: "ROOM_LEFT", roomId });
    expect(player.view().roomLost).toBeUndefined();
    player.play(inGame, { type: "ROOM_LEFT", roomId, reason: "update" }, waiting);
    expect(player.view().roomLost).toBeUndefined();
  });
});
