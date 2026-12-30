import type { Seat } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { ClassicLive } from "../../../lib/classic/rooms/classicLive";
import type { ReactionNews } from "../../../lib/reactions/news";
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
    live.create("fives", 100, 0);
    live.sit("room-1", 2);
    expect(live.getSnapshot().state.asked).toEqual({ kind: "sit", roomId: "room-1", seat: 2 });
    live.addBot("room-1", 3);
    live.removeBot("room-1", 3);
    live.playAgain("room-1");
    live.chat("room-1", "hi");
    expect(sent(socket)).toEqual([
      { type: "CLASSIC_CREATE", rules: "fives", target: 100, entryFee: 0 },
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

  describe("a room left while the socket is lost", () => {
    /** Seated in room-1, in its match unless told otherwise; the socket drops, the player leaves, and a new socket comes. */
    function leftOffline(inMatch = true) {
      const { fake, live, sent } = world();
      const first = fake.last().up();
      first.emit(roomFrame(inMatch ? { state: "PLAYING" } : {}, 1));
      if (inMatch) first.emit(stateFrame(playingTable(), 1));
      first.handlers.onClose(1006);
      live.leave("room-1");
      expect(sent(first)).toEqual([]);
      fake.runTimers();
      const second = fake.last().up();
      const state = () => live.getSnapshot().state;
      return { fake, sent, second, state };
    }

    it("is left on the next socket, once, and never comes back to the screen", () => {
      const { fake, sent, second, state } = leftOffline();
      expect(sent(second)).toEqual([{ type: "CLASSIC_LEAVE", roomId: "room-1", pressedIn: "room-1:m1" }]);
      // The server shows a seated person their room before it hears of the leave.
      second.emit(roomFrame({ state: "PLAYING" }, 1));
      expect(state().room).toBeNull();
      second.emit(roomFrame({ state: "PLAYING" }, null));
      expect(state()).toMatchObject({ room: null, left: null, notice: null });
      second.handlers.onClose(1006);
      fake.runTimers();
      expect(sent(fake.last().up())).toEqual([]);
    });

    it("says that no match was on when it was left before one", () => {
      const { sent, second } = leftOffline(false);
      expect(sent(second)).toEqual([{ type: "CLASSIC_LEAVE", roomId: "room-1", pressedIn: null }]);
    });

    it.each(["not_seated", "room_not_found", "wrong_state"] as const)("tells the player nothing when there was no seat to leave any more (%s)", (code) => {
      const { second, state } = leftOffline();
      second.emit(errorFrame(code, "room-1"));
      expect(state()).toMatchObject({ room: null, left: null, notice: null });
    });

    it("is shown again when the server keeps the seat: the player can play on or leave", () => {
      const { sent, second, state } = leftOffline();
      second.emit(roomFrame({ state: "PLAYING" }, 1));
      second.emit(errorFrame("wrong_state", "room-1"));
      second.emit(roomFrame({ state: "PLAYING" }, 1));
      second.emit(stateFrame(playingTable(), 1));
      expect(state()).toMatchObject({ room: { you: 1, table: { you: 1 } }, notice: null });
      expect(sent(second)).toHaveLength(1);
    });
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

  describe("reactions", () => {
    function atTable(you: Seat | null = 0) {
      const { fake, live, sent } = world();
      const socket = fake.last().up();
      socket.emit(roomFrame({ state: "PLAYING" }, you));
      socket.emit(stateFrame(playingTable(), you));
      const line = live.reactions("room-1");
      const heard: ReactionNews[] = [];
      const stop = line.subscribe((news) => heard.push(news));
      return { socket, live, sent, line, heard, stop };
    }

    it("of its room are told apart from what the screen draws, and the player's go to it", () => {
      const { socket, live, sent, line, heard, stop } = atTable();
      const before = live.getSnapshot();
      expect(line.send("sticker.bravo")).toBe(true);
      expect(sent(socket)).toEqual([{ type: "CLASSIC_REACTION_SEND", roomId: "room-1", reactionId: "sticker.bravo" }]);
      socket.emit({ type: "CLASSIC_REACTION", roomId: "room-1", seat: 3, reactionId: "😂" });
      socket.emit({ type: "CLASSIC_REACTION", roomId: "room-2", seat: 3, reactionId: "😂" });
      socket.emit(errorFrame("reaction_not_owned", "room-1"));
      expect(heard).toEqual([{ kind: "shown", seat: 3, reactionId: "😂" }, { kind: "refused", reason: "reaction_not_owned" }]);
      expect(live.getSnapshot()).toBe(before);
      stop();
      socket.emit({ type: "CLASSIC_REACTION", roomId: "room-1", seat: 3, reactionId: "😂" });
      expect(heard).toHaveLength(2);
    });

    it("sent as the match ends are refused beside the table, and not in the window of a move's refusal", () => {
      const { socket, live, line, heard } = atTable();
      line.send("🙂");
      socket.emit(errorFrame("not_playing", "room-1"));
      expect(heard).toEqual([{ kind: "refused", reason: "not_playing" }]);
      expect(live.getSnapshot().state.notice).toBeNull();
      // The next one like it has no reaction to be the answer to.
      socket.emit(errorFrame("not_playing", "room-1"));
      expect(live.getSnapshot().state.notice).toMatchObject({ kind: "refused", code: "not_playing" });
    });

    it("that were taken leave a move's refusal as it was", () => {
      const { socket, live, line, heard } = atTable(2);
      line.send("🙂");
      socket.emit({ type: "CLASSIC_REACTION", roomId: "room-1", seat: 1, reactionId: "😂" });
      socket.emit({ type: "CLASSIC_REACTION", roomId: "room-1", seat: 2, reactionId: "🙂" });
      socket.emit(errorFrame("not_playing", "room-1"));
      expect(heard.map(({ kind }) => kind)).toEqual(["shown", "shown"]);
      expect(live.getSnapshot().state.notice).not.toBeNull();
    });

    it("do not go while the socket is lost", () => {
      const { socket, line } = atTable();
      socket.handlers.onClose();
      expect(line.send("🙂")).toBe(false);
    });
  });

  describe("gifts", () => {
    const ROSE = { toSeat: 1, giftId: "gift.rose", uuid: "0b0f5a52-5d0e-4c7e-9d0c-2f6a4b7c1d11" } as const;

    function atTable() {
      const { fake, live, sent } = world();
      const socket = fake.last().up();
      socket.emit(roomFrame({ state: "PLAYING" }, 0));
      socket.emit(stateFrame(playingTable(), 0));
      const line = live.reactions("room-1");
      const heard: ReactionNews[] = [];
      line.subscribe((news) => heard.push(news));
      return { socket, live, sent, line, heard };
    }

    it("go to the room, and those of its players are told", () => {
      const { socket, live, sent, line, heard } = atTable();
      const before = live.getSnapshot();
      expect(line.give(ROSE)).toBe(true);
      expect(sent(socket)).toEqual([{ type: "CLASSIC_GIFT_SEND", roomId: "room-1", ...ROSE }]);
      socket.emit({ type: "CLASSIC_GIFT", roomId: "room-1", fromSeat: 0, toSeat: 1, giftId: "gift.rose" });
      expect(heard).toEqual([{ kind: "given", gift: { fromSeat: 0, toSeat: 1, giftId: "gift.rose" } }]);
      expect(live.getSnapshot()).toBe(before);
      socket.handlers.onClose();
      expect(line.give(ROSE)).toBe(false);
    });

    it("that are refused are not told in the words of the entry fee or of a move, which has the same codes", () => {
      const { socket, live, line, heard } = atTable();
      const codes = [["gift_rate_limited", "again"], ["insufficient_coins", "short"], ["guests_free_only", "guest"], ["invalid", "other"], ["gift_mismatch", "other"], ["not_playing", "notPlaying"]] as const;
      for (const [code] of codes) {
        line.give(ROSE);
        socket.emit(errorFrame(code, "room-1"));
      }
      expect(heard).toEqual(codes.map(([, reason]) => ({ kind: "giftRefused", reason })));
      expect(live.getSnapshot().state.notice).toBeNull();
      // No gift waits for an answer now.
      socket.emit(errorFrame("insufficient_coins", "room-1"));
      expect(live.getSnapshot().state.notice).toMatchObject({ kind: "refused", code: "insufficient_coins" });
      expect(heard).toHaveLength(codes.length);
    });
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
