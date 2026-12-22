import { describe, expect, it } from "vitest";

import { ClassicLive } from "../../../lib/classic/rooms/classicLive";
import { fakeConnection, type FakeSocket } from "../../live/fakeServer";
import { errorFrame, listFrame, playingTable, roomFrame, stateFrame, summary } from "./frames";

function world() {
  const fake = fakeConnection();
  let now = 1_000;
  const live = new ClassicLive(fake.connection, { now: () => now });
  const release = fake.connection.hold("classic");
  const sent = (socket: FakeSocket = fake.last()) => socket.sent.filter((frame) => frame.type.startsWith("CLASSIC_"));
  return { fake, live, release, sent, setNow: (value: number) => (now = value) };
}

describe("the Classic side of the app's connection", () => {
  it("holds what checked frames say, and ignores what does not parse", () => {
    const { fake, live } = world();
    const socket = fake.last().up();
    socket.emit(listFrame([summary()], 5_000));
    expect(live.getSnapshot().state.list?.rooms).toHaveLength(1);
    expect(live.getSnapshot().state.list?.offset).toBe(4_000);
    const before = live.getSnapshot();
    socket.emit({ type: "CLASSIC_ROOMS", serverNow: "soon", rooms: [] });
    expect(live.getSnapshot()).toBe(before);
  });

  it("follows the list from the moment it is asked, and again on every new socket", () => {
    const { fake, live, sent } = world();
    live.followList(true);
    const first = fake.last().up();
    expect(sent(first)).toEqual([{ type: "CLASSIC_LIST_SUBSCRIBE" }]);
    first.handlers.onClose();
    fake.runTimers();
    const second = fake.last().up();
    expect(sent(second)).toEqual([{ type: "CLASSIC_LIST_SUBSCRIBE" }]);
    live.followList(false);
    live.followList(false);
    expect(sent(second)).toEqual([{ type: "CLASSIC_LIST_SUBSCRIBE" }, { type: "CLASSIC_LIST_UNSUBSCRIBE" }]);
  });

  it("views a room, and views it again after the socket comes back", () => {
    const { fake, live, sent } = world();
    const first = fake.last().up();
    live.view("room-1");
    expect(sent(first)).toEqual([{ type: "CLASSIC_VIEW", roomId: "room-1" }]);
    first.emit(roomFrame({}, null));
    first.handlers.onClose();
    fake.runTimers();
    const second = fake.last().up();
    expect(sent(second)).toEqual([{ type: "CLASSIC_VIEW", roomId: "room-1" }]);
  });

  it("asks for the room it sits in when the socket comes back, and goes to the lobby when a crash took the room", () => {
    const { fake, live, sent } = world();
    const first = fake.last().up();
    first.emit(roomFrame({ state: "PLAYING" }, 0));
    first.emit(stateFrame(playingTable()));
    first.handlers.onClose(1006);
    fake.runTimers();
    const second = fake.last().up();
    expect(sent(second)).toEqual([{ type: "CLASSIC_VIEW", roomId: "room-1" }]);
    second.emit(errorFrame("room_not_found", "room-1"));
    expect(live.getSnapshot().state.room).toBeNull();
    expect(live.getSnapshot().state.notice).toEqual({ kind: "refused", code: "room_not_found", at: 1_000 });
  });

  it("keeps the room it sits in through a lost socket", () => {
    const { fake, live } = world();
    fake.last().up().emit(roomFrame({}, 0));
    fake.last().handlers.onClose(1006);
    fake.runTimers();
    fake.last().up().emit(errorFrame("room_not_found", "room-2"));
    fake.last().emit(roomFrame({}, 0));
    expect(live.getSnapshot().state.room?.you).toBe(0);
  });

  it("sends what the player does and remembers what was asked", () => {
    const { fake, live, sent } = world();
    const socket = fake.last().up();
    live.create(100, 0);
    live.sit("room-1", 2);
    expect(live.getSnapshot().state.asked).toEqual({ kind: "sit", roomId: "room-1", seat: 2 });
    live.addBot("room-1", 3);
    live.removeBot("room-1", 3);
    live.playAgain("room-1");
    live.chat("room-1", "hi");
    expect(sent(socket)).toEqual([
      { type: "CLASSIC_CREATE", target: 100, entryFee: 0 },
      { type: "CLASSIC_SIT", roomId: "room-1", seat: 2 },
      { type: "CLASSIC_ADD_BOT", roomId: "room-1", seat: 3 },
      { type: "CLASSIC_REMOVE_BOT", roomId: "room-1", seat: 3 },
      { type: "CLASSIC_PLAY_AGAIN", roomId: "room-1" },
      { type: "CLASSIC_CHAT", roomId: "room-1", text: "hi" }
    ]);
  });

  it("leaves the room shown at once and stops viewing it", () => {
    const { fake, live, sent } = world();
    const socket = fake.last().up();
    socket.emit(roomFrame({}, 1));
    live.leave("room-1");
    expect(live.getSnapshot().state.room).toBeNull();
    expect(sent(socket)).toEqual([{ type: "CLASSIC_LEAVE", roomId: "room-1" }]);
  });

  it("stops watching a room: the lobby shows again", () => {
    const { fake, live, sent } = world();
    const socket = fake.last().up();
    live.view("room-1");
    socket.emit(roomFrame({}, null));
    live.unview();
    expect(live.getSnapshot().state.room).toBeNull();
    expect(sent(socket).at(-1)).toEqual({ type: "CLASSIC_UNVIEW" });
  });

  it("sends a play with the turn shown, once: a second tap waits for the table", () => {
    const { fake, live, sent } = world();
    const socket = fake.last().up();
    socket.emit(roomFrame({ state: "PLAYING" }, 0));
    socket.emit(stateFrame(playingTable()));
    live.play("room-1", { side1: 6, side2: 3 }, "right");
    live.play("room-1", { side1: 6, side2: 3 }, "right");
    expect(sent(socket)).toEqual([{ type: "CLASSIC_PLAY", roomId: "room-1", turnId: 5, tile: { side1: 6, side2: 3 }, end: "right" }]);
    expect(live.getSnapshot().state.room?.moving).toBe(5);
  });

  it("does not say a play is on its way when the socket could not send it", () => {
    const { fake, live } = world();
    const socket = fake.last().up();
    socket.emit(roomFrame({ state: "PLAYING" }, 0));
    socket.emit(stateFrame(playingTable()));
    socket.handlers.onClose();
    live.play("room-1", { side1: 6, side2: 3 }, "right");
    expect(live.getSnapshot().state.room?.moving).toBeNull();
    expect(live.getSnapshot().link).toBe("lost");
  });

  it("sends no play while there is no table to play on: no room shown, or a room still waiting", () => {
    const { fake, live, sent } = world();
    const socket = fake.last().up();
    live.play("room-1", { side1: 6, side2: 3 }, "right");
    socket.emit(roomFrame({}, 0));
    live.play("room-1", { side1: 6, side2: 3 }, "right");
    expect(sent(socket)).toEqual([]);
  });

  it("forgets a move on its way when the socket drops, so the turn can be played again", () => {
    const { fake, live } = world();
    const socket = fake.last().up();
    socket.emit(roomFrame({ state: "PLAYING" }, 0));
    socket.emit(stateFrame(playingTable()));
    live.play("room-1", { side1: 6, side2: 3 }, "right");
    expect(live.getSnapshot().state.room?.moving).toBe(5);
    socket.handlers.onClose();
    expect(live.getSnapshot().state.room?.moving).toBeNull();
  });

  it("asks again for a room it asked to see but was not shown before the socket dropped", () => {
    const { fake, live, sent } = world();
    const first = fake.last().up();
    live.view("room-1");
    first.handlers.onClose();
    fake.runTimers();
    const second = fake.last().up();
    expect(sent(second)).toEqual([{ type: "CLASSIC_VIEW", roomId: "room-1" }]);
  });

  it("forgets everything when the account changes, and nothing when it is the same", () => {
    const { fake, live } = world();
    live.identify("u1");
    fake.last().up().emit(roomFrame({}, 0));
    live.identify("u1");
    expect(live.getSnapshot().state.room).not.toBeNull();
    live.identify("u2");
    expect(live.getSnapshot().state.room).toBeNull();
  });
});
