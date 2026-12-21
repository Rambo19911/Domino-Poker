import { describe, expect, it } from "vitest";

import { EMPTY_ROOMS, reduceRooms, type RoomsAction, type RoomsState } from "../../../lib/classic/rooms/roomsState";
import {
  OTHER,
  ROOM,
  bot,
  chatFrame,
  closedFrame,
  errorFrame,
  eventFrame,
  free,
  human,
  listFrame,
  matchOverTable,
  outResult,
  playingTable,
  roomFrame,
  roundOverTable,
  stateFrame,
  summary
} from "./frames";

type Frame = Extract<RoomsAction, { type: "frame" }>["message"];

const frame = (message: Frame, now = 4_000): RoomsAction => ({ type: "frame", message, now });
const run = (...actions: RoomsAction[]): RoomsState => actions.reduce(reduceRooms, EMPTY_ROOMS);
const from = (state: RoomsState, ...actions: RoomsAction[]): RoomsState => actions.reduce(reduceRooms, state);

describe("the room list", () => {
  it("is nothing until the server sends it, then the rooms as sent with the server's clock against this device's", () => {
    expect(EMPTY_ROOMS.list).toBeNull();
    const state = run(frame(listFrame([summary(), summary({ id: OTHER })], 10_000), 4_000));
    expect(state.list?.rooms.map((room) => room.id)).toEqual([ROOM, OTHER]);
    expect(state.list?.offset).toBe(6_000);
  });

  it("is replaced whole by the next list", () => {
    const state = run(frame(listFrame([summary(), summary({ id: OTHER })])), frame(listFrame([summary({ id: OTHER })])));
    expect(state.list?.rooms.map((room) => room.id)).toEqual([OTHER]);
  });
});

describe("a room on the screen", () => {
  it("opens when the client's own seat is sent: the room it created or sat in, or the one it is seated in after a reconnect", () => {
    const state = run(frame(roomFrame({}, 0, 12_000), 2_000));
    expect(state.room?.view.id).toBe(ROOM);
    expect(state.room?.you).toBe(0);
    expect(state.room?.offset).toBe(10_000);
  });

  it("opens to watch only after the client asked to see that room", () => {
    expect(run(frame(roomFrame({}, null))).room).toBeNull();
    const state = run({ type: "view", roomId: ROOM }, frame(roomFrame({}, null)));
    expect(state.room?.you).toBeNull();
    expect(state.opening).toBeNull();
  });

  it("drops a frame of another room while it shows one and is not seated there", () => {
    const state = run({ type: "view", roomId: ROOM }, frame(roomFrame({}, null)), frame(roomFrame({ id: OTHER }, null)));
    expect(state.room?.view.id).toBe(ROOM);
  });

  it("goes to the room the client is seated in, from one it was watching", () => {
    const state = run({ type: "view", roomId: OTHER }, frame(roomFrame({ id: OTHER }, null)), frame(roomFrame({ id: ROOM }, 2)));
    expect(state.room?.view.id).toBe(ROOM);
    expect(state.room?.you).toBe(2);
  });

  it("keeps a room whose seat the client lost as watched: it still hears it", () => {
    const state = run(frame(roomFrame({}, 1)), frame(roomFrame({ seats: [human("Anna"), free, free, free] }, null)));
    expect(state.room?.you).toBeNull();
  });

  it("takes each new view of its room, with the latest clock", () => {
    const state = run(frame(roomFrame({}, 0, 10_000), 4_000), frame(roomFrame({ state: "COUNTDOWN", startsAt: 20_000 }, 0, 11_000), 4_500));
    expect(state.room?.view.state).toBe("COUNTDOWN");
    expect(state.room?.offset).toBe(6_500);
  });
});

describe("leaving a room", () => {
  it("goes back to the lobby at once and drops what the server still says about the room with the client seated", () => {
    const leaving = run(frame(roomFrame({}, 1)), { type: "leave" });
    expect(leaving.room).toBeNull();
    expect(leaving.left).toBe(ROOM);
    const late = from(leaving, frame(roomFrame({ state: "COUNTDOWN" }, 1)));
    expect(late.room).toBeNull();
    expect(late.left).toBe(ROOM);
  });

  it("forgets the room it left once the server shows it without the client, or closed", () => {
    const left = run(frame(roomFrame({}, 1)), { type: "leave" });
    expect(from(left, frame(roomFrame({}, null))).left).toBeNull();
    expect(from(left, frame(roomFrame({}, null))).room).toBeNull();
    const closed = from(left, frame(closedFrame("owner_left")));
    expect(closed.left).toBeNull();
    expect(closed.notice).toBeNull();
  });

  it("from a room it only watched, simply goes back to the lobby", () => {
    const state = run({ type: "view", roomId: ROOM }, frame(roomFrame({}, null)), { type: "leave" });
    expect(state.room).toBeNull();
    expect(state.left).toBeNull();
    expect(from(state, frame(roomFrame({}, null))).room).toBeNull();
  });
});

describe("a closed room", () => {
  it("takes the screen back to the lobby and says why", () => {
    const state = run(frame(roomFrame({}, 1)), frame(closedFrame("owner_left"), 9_000));
    expect(state.room).toBeNull();
    expect(state.notice).toEqual({ kind: "closed", reason: "owner_left", at: 9_000 });
  });

  it("closes a room the client was about to see", () => {
    const state = run({ type: "view", roomId: ROOM }, frame(closedFrame("expired"), 9_000));
    expect(state.opening).toBeNull();
    expect(state.notice).toEqual({ kind: "closed", reason: "expired", at: 9_000 });
  });

  it("says nothing of another room's close", () => {
    const state = run(frame(roomFrame({}, 1)), frame(closedFrame("expired", OTHER)));
    expect(state.room?.view.id).toBe(ROOM);
    expect(state.notice).toBeNull();
  });
});

describe("requests and refusals", () => {
  it("waits for the answer to creating a room, sitting and watching, and stops waiting when it comes", () => {
    expect(run({ type: "create" }).asked).toEqual({ kind: "create" });
    expect(run({ type: "create" }, frame(roomFrame({}, 0))).asked).toBeNull();
    const sitting = run({ type: "sit", roomId: ROOM, seat: 2 });
    expect(sitting.asked).toEqual({ kind: "sit", roomId: ROOM, seat: 2 });
    expect(sitting.opening).toBe(ROOM);
    expect(from(sitting, frame(roomFrame({}, 2))).asked).toBeNull();
  });

  it("keeps waiting to sit while the room is sent without the client: the seat may still be on its way", () => {
    const state = run({ type: "sit", roomId: ROOM, seat: 2 }, frame(roomFrame({}, null)));
    expect(state.asked).toEqual({ kind: "sit", roomId: ROOM, seat: 2 });
    expect(state.room?.you).toBeNull();
  });

  it("tells a refusal, and stops waiting", () => {
    const state = run({ type: "create" }, frame(errorFrame("insufficient_coins"), 7_000));
    expect(state.asked).toBeNull();
    expect(state.notice).toEqual({ kind: "refused", code: "insufficient_coins", at: 7_000 });
  });

  it("forgets the room it was about to see when the room is not found", () => {
    const state = run({ type: "view", roomId: ROOM }, frame(errorFrame("room_not_found", ROOM)));
    expect(state.opening).toBeNull();
    expect(state.notice?.kind).toBe("refused");
  });

  it("drops what it waited for when the link goes, and a notice once dismissed", () => {
    const state = run({ type: "create" }, { type: "link", open: false });
    expect(state.asked).toBeNull();
    expect(run(frame(errorFrame("rate_limited")), { type: "dismiss" }).notice).toBeNull();
  });

  it("forgets the room it left when the leave is refused, as the server holds no seat to leave", () => {
    const state = run(frame(roomFrame({}, 1)), { type: "leave" }, frame(errorFrame("not_seated", ROOM)));
    expect(state.left).toBeNull();
  });

  it("keeps what it waits for when a refusal is about another room", () => {
    const leaving = run(frame(roomFrame({}, 1)), { type: "leave" }, frame(errorFrame("room_not_found", OTHER)));
    expect(from(leaving, frame(roomFrame({}, 1))).room).toBeNull();
    const opening = run({ type: "view", roomId: ROOM }, frame(errorFrame("room_not_found", OTHER)));
    expect(from(opening, frame(roomFrame({}, null))).room?.view.id).toBe(ROOM);
  });

  it("keeps the room it is about to see when a refusal names no room, even while it shows another", () => {
    const watching = run({ type: "view", roomId: OTHER }, frame(roomFrame({ id: OTHER }, null)), { type: "view", roomId: ROOM }, frame(errorFrame("rate_limited")));
    expect(from(watching, frame(roomFrame({}, null))).room?.view.id).toBe(ROOM);
  });

  it("shows no room for a refusal in the lobby, and keeps a picked tile through a refusal that is not about a move", () => {
    expect(run(frame(errorFrame("insufficient_coins"))).room).toBeNull();
    const picked = run(frame(roomFrame({ state: "PLAYING" }, 0)), frame(stateFrame(playingTable())), { type: "pick", tile: { side1: 6, side2: 3 } });
    expect(from(picked, frame(errorFrame("chat_bad_text", ROOM))).room?.picked).toEqual({ side1: 6, side2: 3 });
  });

  it("starts afresh for another account", () => {
    expect(run(frame(roomFrame({}, 1)), frame(listFrame([summary()])), { type: "reset" })).toEqual(EMPTY_ROOMS);
  });
});

describe("the table of the room", () => {
  const seated = () => run(frame(roomFrame({ state: "PLAYING", seats: [human("Anna"), bot, bot, bot] }, 0)));

  it("holds the table of its room with the server's clock, and drops another room's", () => {
    const state = from(seated(), frame(stateFrame(playingTable(), 0, 15_000), 5_000), frame(stateFrame(playingTable({ turnId: 9 }), 0, 15_000, OTHER)));
    expect(state.room?.table?.view.turnId).toBe(5);
    expect(state.room?.table?.offset).toBe(10_000);
    expect(run(frame(stateFrame())).room).toBeNull();
  });

  it("shows each pass of a move in turn, from when the server sent it", () => {
    const events = [
      { type: "PLAYED", seat: 3, tile: { side1: 6, side2: 1 }, end: "right", source: "player" },
      { type: "PASSED", seat: 0 },
      { type: "PASSED", seat: 1 }
    ] as const;
    const state = from(seated(), frame(eventFrame(events, playingTable({}, { turn: 2 }), 0, 30_000)));
    expect(state.room?.table?.passes).toEqual({ seats: [0, 1], from: 30_000 });
    const next = from(state, frame(stateFrame(playingTable({}, { turn: 2 }))));
    expect(next.room?.table?.passes).toEqual({ seats: [0, 1], from: 30_000 });
    expect(from(next, frame(eventFrame([{ type: "PLAYED", seat: 2, tile: { side1: 1, side2: 1 }, end: "right", source: "player" }]))).room?.table?.passes.seats).toEqual([]);
  });

  it("follows where the round's first tile lies as tiles go to the left end", () => {
    const opening = from(
      seated(),
      frame(
        eventFrame(
          [
            { type: "ROUND_STARTED", round: 1, lead: 1 },
            { type: "PLAYED", seat: 1, tile: { side1: 6, side2: 6 }, end: "left", source: "opening" }
          ],
          playingTable()
        )
      )
    );
    expect(opening.room?.table?.line).toEqual({ round: 1, first: 0, count: 1, lastEnd: "left" });
    const twoLeft = from(
      opening,
      frame(eventFrame([{ type: "PLAYED", seat: 2, tile: { side1: 6, side2: 3 }, end: "left", source: "player" }], playingTable({}, { line: { tiles: [{ left: 3, right: 6 }, { left: 6, right: 6 }] } }))),
      frame(
        eventFrame(
          [{ type: "PLAYED", seat: 3, tile: { side1: 6, side2: 2 }, end: "right", source: "player" }],
          playingTable({}, { line: { tiles: [{ left: 3, right: 6 }, { left: 6, right: 6 }, { left: 6, right: 2 }] } })
        )
      )
    );
    expect(twoLeft.room?.table?.line).toEqual({ round: 1, first: 1, count: 3, lastEnd: "right" });
  });

  it("puts the first tile in the middle of a line it joined halfway, and keeps it there", () => {
    const tiles = [{ left: 1, right: 3 }, { left: 3, right: 6 }, { left: 6, right: 6 }, { left: 6, right: 2 }, { left: 2, right: 2 }] as const;
    const joined = from(seated(), frame(stateFrame(playingTable({ round: 2 }, { line: { tiles } }))));
    expect(joined.room?.table?.line).toEqual({ round: 2, first: 2, count: 5, lastEnd: null });
    const grown = from(
      joined,
      frame(eventFrame([{ type: "PLAYED", seat: 0, tile: { side1: 1, side2: 4 }, end: "left", source: "player" }], playingTable({ round: 2 }, { line: { tiles: [{ left: 4, right: 1 }, ...tiles] } })))
    );
    expect(grown.room?.table?.line).toEqual({ round: 2, first: 3, count: 6, lastEnd: "left" });
  });

  it("follows the first tile through a frame that starts the round and plays several tiles to the left", () => {
    const tiles = [{ left: 1, right: 3 }, { left: 3, right: 6 }, { left: 6, right: 6 }] as const;
    const state = from(
      seated(),
      frame(
        eventFrame(
          [
            { type: "ROUND_STARTED", round: 1, lead: 1 },
            { type: "PLAYED", seat: 1, tile: { side1: 6, side2: 6 }, end: "left", source: "opening" },
            { type: "PLAYED", seat: 2, tile: { side1: 6, side2: 3 }, end: "left", source: "player" },
            { type: "PLAYED", seat: 3, tile: { side1: 3, side2: 1 }, end: "left", source: "player" }
          ],
          playingTable({}, { line: { tiles } })
        )
      )
    );
    expect(state.room?.table?.line).toEqual({ round: 1, first: 2, count: 3, lastEnd: "left" });
  });

  it("joined halfway, puts the first tile left of the middle of an even line, and lights the last tile played", () => {
    const tiles = [{ left: 1, right: 3 }, { left: 3, right: 6 }, { left: 6, right: 6 }, { left: 6, right: 2 }] as const;
    const joined = from(
      seated(),
      frame(
        eventFrame(
          [
            { type: "PLAYED", seat: 2, tile: { side1: 6, side2: 2 }, end: "right", source: "player" },
            { type: "PLAYED", seat: 3, tile: { side1: 3, side2: 1 }, end: "left", source: "player" }
          ],
          playingTable({ round: 2 }, { line: { tiles } })
        )
      )
    );
    expect(joined.room?.table?.line).toEqual({ round: 2, first: 1, count: 4, lastEnd: "left" });
  });

  it("keeps the line of a finished round as it lay", () => {
    const played = from(
      seated(),
      frame(eventFrame([{ type: "ROUND_STARTED", round: 1, lead: 1 }, { type: "PLAYED", seat: 1, tile: { side1: 6, side2: 6 }, end: "left", source: "opening" }]))
    );
    const over = from(
      played,
      frame(
        eventFrame(
          [
            { type: "PLAYED", seat: 1, tile: { side1: 6, side2: 3 }, end: "right", source: "player" },
            { type: "ROUND_ENDED", round: 1, result: outResult, totals: [0, 19, 0, 0] }
          ],
          roundOverTable()
        )
      )
    );
    expect(over.room?.table?.line).toEqual({ round: 1, first: 0, count: 2, lastEnd: "right" });
  });

  it("remembers how each round it saw ended", () => {
    const state = from(seated(), frame(stateFrame(roundOverTable())));
    expect(state.room?.table?.endings).toEqual({ 1: "out" });
  });

  it("knows when the match ended, on the server's clock", () => {
    const state = from(seated(), frame(eventFrame([{ type: "MATCH_ENDED", standings: [1, 0, 3, 2], totals: [40, 119, 10, 30] }], matchOverTable(), 0, 50_000)));
    expect(state.room?.table?.endedAt).toBe(50_000);
    expect(from(state, frame(stateFrame(matchOverTable(), 0, 60_000))).room?.table?.endedAt).toBe(50_000);
  });

  it("dates a match it saw only over from the frame that showed it", () => {
    expect(from(seated(), frame(stateFrame(matchOverTable(), 0, 60_000))).room?.table?.endedAt).toBe(60_000);
  });

  it("starts afresh with a new match, and lets go of the last one once the room waits again", () => {
    const state = from(seated(), frame(stateFrame(matchOverTable())), frame(stateFrame(playingTable({ matchId: `${ROOM}:m2` }))));
    expect(state.room?.table?.view.matchId).toBe(`${ROOM}:m2`);
    expect(state.room?.table?.endedAt).toBeNull();
    expect(from(state, frame(roomFrame({ state: "WAITING" }, 0))).room?.table).toBeNull();
  });
});

describe("the player's move", () => {
  const myTurn = () => run(frame(roomFrame({ state: "PLAYING", seats: [human("Anna"), bot, bot, bot] }, 0)), frame(stateFrame(playingTable())));

  it("holds a tile picked to choose its end, and lets go of it when picked again or when the turn moves on", () => {
    const tile = { side1: 6, side2: 3 } as const;
    const picked = from(myTurn(), { type: "pick", tile });
    expect(picked.room?.picked).toEqual(tile);
    expect(from(picked, { type: "pick", tile }).room?.picked).toBeNull();
    expect(from(picked, frame(stateFrame(playingTable({ turnId: 6 }, { turn: 1 })))).room?.picked).toBeNull();
  });

  it("keeps a picked tile while the table is sent again on the same turn", () => {
    const picked = from(myTurn(), { type: "pick", tile: { side1: 6, side2: 3 } }, frame(stateFrame(playingTable({ autopilot: [false, true, false, false] }))));
    expect(picked.room?.picked).toEqual({ side1: 6, side2: 3 });
  });

  it("sends one move a turn: none until the table moves on or the move is refused", () => {
    const sent = from(myTurn(), { type: "pick", tile: { side1: 6, side2: 3 } }, { type: "moved", turnId: 5 });
    expect(sent.room?.moving).toBe(5);
    expect(sent.room?.picked).toBeNull();
    expect(from(sent, frame(stateFrame(playingTable()))).room?.moving).toBe(5);
    expect(from(sent, frame(stateFrame(playingTable({ turnId: 6 })))).room?.moving).toBeNull();
    expect(from(sent, frame(errorFrame("stale_turn", ROOM))).room?.moving).toBeNull();
  });

  it("opens the result early when the player asks, for this match only", () => {
    const state = from(myTurn(), frame(stateFrame(matchOverTable())), { type: "seeResult" });
    expect(state.room?.seenResult).toBe(true);
    expect(from(state, frame(stateFrame(playingTable({ matchId: `${ROOM}:m2` })))).room?.seenResult).toBe(false);
  });

  it("does nothing with a move or a pick while no room is shown", () => {
    expect(run({ type: "pick", tile: { side1: 1, side2: 2 } })).toEqual(EMPTY_ROOMS);
    expect(run({ type: "moved", turnId: 1 })).toEqual(EMPTY_ROOMS);
    expect(run({ type: "seeResult" })).toEqual(EMPTY_ROOMS);
  });
});

describe("the room's chat", () => {
  it("keeps the room's lines in the order they were said, each once", () => {
    const state = run(
      frame(roomFrame({}, 0)),
      frame(chatFrame([{ id: "b", at: 2, text: "two" }, { id: "a", at: 1, text: "one" }])),
      frame(chatFrame([{ id: "b", at: 2, text: "two" }])),
      frame(chatFrame([{ id: "c", at: 3, text: "three", seat: null, name: "Guest" }])),
      frame(chatFrame([{ id: "x", at: 4, text: "elsewhere" }], OTHER))
    );
    expect(state.room?.chat.map((line) => line.text)).toEqual(["one", "two", "three"]);
  });

  it("keeps the latest lines only", () => {
    const lines = Array.from({ length: 45 }, (_, i) => ({ id: `l${i}`, at: i, text: String(i) }));
    const state = run(frame(roomFrame({}, 0)), frame(chatFrame(lines)));
    expect(state.room?.chat).toHaveLength(30);
    expect(state.room?.chat[0]?.text).toBe("15");
  });

  it("keeps the chat as the room is sent again", () => {
    const state = run(frame(roomFrame({}, 0)), frame(chatFrame([{ id: "a", at: 1, text: "hi" }])), frame(roomFrame({ seats: [human("Anna"), human("Ben"), free, free] }, 0)));
    expect(state.room?.chat).toHaveLength(1);
  });
});
