import type { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { EMPTY_TABLES, nextTableWaits, reduceTables, unreadLines, type TableAction, type TableState } from "../../../lib/cup/table/tableState";

import {
  KEY,
  NEXT_KEY,
  OTHER_KEY,
  RESULT,
  chatHistory,
  chatLine,
  closedFrame,
  publicFrame,
  reply,
  seatFrame,
  seatsOf,
  watchEndedFrame
} from "./messages";

function run(...actions: TableAction[]): TableState {
  return actions.reduce(reduceTables, EMPTY_TABLES);
}

const frame = (message: cup.TableServerMessage, now = 5_000): TableAction => ({ type: "frame", message, now });

describe("the account's own table", () => {
  it("opens by itself when it comes and is not over, and keeps the server's clock against this device's", () => {
    const state = run(frame(seatFrame({ v: 10, serverNow: 1_000_000 }), 4_000));
    expect(state.shown).toBe("seat");
    expect(state.seat?.message.v).toBe(10);
    expect(state.seat?.offset).toBe(996_000);
    expect(state.seat?.resultAt).toBeNull();
  });

  it("takes only a newer version of the same table", () => {
    const state = run(frame(seatFrame({ v: 10 })), frame(seatFrame({ v: 9, game: { currentRound: 5 } })), frame(seatFrame({ v: 10, game: { currentRound: 6 } })));
    expect(state.seat?.message.view.game.currentRound).toBe(1);
    expect(run(frame(seatFrame({ v: 10 })), frame(seatFrame({ v: 11, game: { currentRound: 2 } }))).seat?.message.view.game.currentRound).toBe(2);
  });

  it("keeps what people wear through the messages about play, which leave it out, and takes it from every other message", () => {
    const STEEL = { frame: "frame.brushed-steel" };
    const turn = { type: "turn", seat: 0 } as const;
    const worn = (state: TableState) => (state.seat ?? state.watch?.table)?.message.view.seats.map((seat) => (seat.kind === "user" ? seat.loadout : "bot"));
    const dressed = run(frame(seatFrame({ v: 10, seats: seatsOf({ 0: { loadout: STEEL } }) })));
    const played = reduceTables(dressed, frame(seatFrame({ v: 11, events: [turn], game: { turnId: "t-9" } })));
    expect(played.seat?.message.view.game.turnId).toBe("t-9");
    expect(worn(played)).toEqual([STEEL, "bot", undefined, undefined]);
    expect(worn(reduceTables(played, frame(seatFrame({ v: 12 }))))).toEqual([undefined, "bot", undefined, undefined]);

    const watched = run(
      { type: "watch", key: OTHER_KEY, requestId: "r1" },
      frame(publicFrame({ v: 10, seats: seatsOf({ 2: { loadout: STEEL } }) })),
      frame(publicFrame({ v: 11, events: [turn] }))
    );
    expect(worn(watched)).toEqual([undefined, "bot", STEEL, undefined]);
  });

  it("does not open by itself when it is already over as it first comes, but remembers when its result was first seen", () => {
    const state = run(frame(seatFrame({ result: RESULT, moment: { kind: "over" } }), 7_000));
    expect(state.shown).toBeNull();
    expect(state.seat?.resultAt).toBe(7_000);
  });

  it("dates the result from the first message that carried it", () => {
    const state = run(
      frame(seatFrame({ v: 10 }), 1_000),
      frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }), 2_000),
      frame(seatFrame({ v: 12, result: RESULT, moment: { kind: "over" } }), 9_000)
    );
    expect(state.seat?.resultAt).toBe(2_000);
    expect(state.shown).toBe("seat");
  });

  it("keeps showing the result when the table closes a moment after it", () => {
    const state = run(
      frame(seatFrame({ v: 10 }), 1_000),
      frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }), 2_000),
      frame(closedFrame(KEY, 12), 2_004)
    );
    expect(state.shown).toBe("seat");
    expect(state.seat?.closedAt).toBe(2_004);
    expect(state.seat?.message.result).toEqual(RESULT);
  });

  it("ignores a close older than the table it holds: the table was opened again after a restart", () => {
    const restored = 2 * 2 ** 32;
    const state = run(frame(seatFrame({ v: restored + 5 })), frame(closedFrame(KEY, 4_294_967_300)));
    expect(state.seat?.closedAt).toBeNull();
  });

  it("is live again when a newer message comes after it closed", () => {
    const state = run(frame(seatFrame({ v: 10 })), frame(closedFrame(KEY, 11), 3_000), frame(seatFrame({ v: 2 ** 33 }), 9_000));
    expect(state.seat?.closedAt).toBeNull();
    expect(state.shown).toBe("seat");
  });

  it("does not open again by itself once left, but the player can go back to it, and the next table opens by itself", () => {
    const left = run(frame(seatFrame({ v: 10 })), { type: "leave" }, frame(seatFrame({ v: 11 })));
    expect(left.shown).toBeNull();
    expect(reduceTables(left, { type: "open" }).shown).toBe("seat");
    const next = reduceTables(left, frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32 })));
    expect(next.shown).toBe("seat");
    expect(next.seat?.message.view.stage).toBe(1);
  });

  it("keeps the result on the screen when the next table comes during it, then shows the next table once the player leaves the result", () => {
    const over = run(frame(seatFrame({ v: 10 }), 1_000), frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }), 2_000));
    const next = reduceTables(over, frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32, moment: { kind: "countdown", startsAt: 1_060_000 } }), 2_010));
    expect(next.shown).toBe("seat");
    expect(next.ended?.message.result).toEqual(RESULT);
    expect(next.seat?.message.view.stage).toBe(1);
    expect(nextTableWaits(over)).toBe(false);
    expect(nextTableWaits(next)).toBe(true);
    const chatted = reduceTables(next, frame(chatLine("g", 40, "gg")));
    expect(chatted.ended?.chat.map((line) => line.text)).toEqual(["gg"]);
    const after = reduceTables(chatted, { type: "leave" });
    expect(after.ended).toBeNull();
    expect(after.shown).toBe("seat");
    expect(after.seat?.message.view.stage).toBe(1);
    expect(nextTableWaits(after)).toBe(false);
  });

  it("goes back to the arena after the result when the next table that came is already over", () => {
    const over = run(frame(seatFrame({ v: 10 }), 1_000), frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }), 2_000));
    const next = reduceTables(over, frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32, result: RESULT, moment: { kind: "over" } }), 2_010));
    expect(nextTableWaits(next)).toBe(false);
    expect(reduceTables(next, { type: "leave" }).shown).toBeNull();
  });

  it("takes the screen with a table that comes over while the player looked at the one before", () => {
    const state = run(frame(seatFrame({ v: 10 })), frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32, result: RESULT, moment: { kind: "over" } })));
    expect(state.shown).toBe("seat");
    expect(state.ended).toBeNull();
    expect(state.seat?.message.view.stage).toBe(1);
  });

  it("ignores a close of the version it holds, and forgets a move in flight when the table closes", () => {
    expect(run(frame(seatFrame({ v: 10 })), frame(closedFrame(KEY, 10))).seat?.closedAt).toBeNull();
    const closed = run(frame(seatFrame({ v: 10, game: { turnId: "t-1" } })), { type: "sent", requestId: "r1", kind: "turn", turnId: "t-1" }, frame(closedFrame(KEY, 11)));
    expect(closed.moving).toBeNull();
  });

  it("opens nothing for a player who has no table", () => {
    expect(run({ type: "open" }).shown).toBeNull();
  });
});

describe("a turn", () => {
  const myTurn = seatFrame({ v: 10, game: { turnId: "t-1", deadlineAt: 1_030_000 } });

  it("sends one bid or move for a turn: the turn stays taken until the table moves on", () => {
    const sent = run(frame(myTurn), { type: "sent", requestId: "r1", kind: "turn", turnId: "t-1" });
    expect(sent.moving).toBe("t-1");
    expect(reduceTables(sent, frame(seatFrame({ v: 11, game: { turnId: "t-1" } }))).moving).toBe("t-1");
    expect(reduceTables(sent, frame(seatFrame({ v: 11, game: { turnId: "t-2" } }))).moving).toBeNull();
  });

  it("gives the turn back with the reason when the move is refused", () => {
    const state = run(frame(myTurn), { type: "sent", requestId: "r1", kind: "turn", turnId: "t-1" }, frame(reply("r1", "CUP_TABLE_MOVE_REJECTED"), 6_000));
    expect(state.moving).toBeNull();
    expect(state.turnProblem).toEqual({ code: "CUP_TABLE_MOVE_REJECTED", at: 6_000 });
  });

  it("says a move could not go when the socket is down, and gives the turn back", () => {
    const state = run(frame(myTurn), { type: "sent", requestId: "r1", kind: "turn", turnId: "t-1" }, { type: "unsent", kind: "turn", now: 6_500 });
    expect(state.moving).toBeNull();
    expect(state.turnProblem).toEqual({ code: "offline", at: 6_500 });
  });
});

describe("a press on a back with Crystal Eye", () => {
  const myTurn = seatFrame({ v: 10, game: { turnId: "t-1", deadlineAt: 1_030_000 } });
  const pressed = run(frame(myTurn), { type: "sent", requestId: "e1", kind: "eye" });

  it("leaves the turn the player's: the bid is still asked for, and a tile may still be played", () => {
    expect([pressed.moving, reduceTables(pressed, frame(reply("e1"))).moving]).toEqual([null, null]);
    const moved = reduceTables(pressed, { type: "sent", requestId: "r1", kind: "turn", turnId: "t-1" });
    expect(reduceTables(moved, frame(reply("e1", "eye_used"))).moving).toBe("t-1");
  });

  it("is told why it opened nothing, once for each answer, and nothing of it is a problem of the turn", () => {
    expect([pressed, reduceTables(pressed, frame(reply("e1")))].map(({ eyeRefusal }) => eyeRefusal)).toEqual([null, null]);
    for (const code of ["eye_used", "eye_no_such_back", "CUP_TABLE_NOT_YOUR_TURN", "CUP_TABLE_TURN_PASSED"]) {
      const refused = reduceTables(pressed, frame(reply("e1", code)));
      expect([refused.eyeRefusal, refused.turnProblem]).toEqual([{ code }, null]);
      expect(reduceTables(refused, frame(reply("e1", code)))).toBe(refused);
    }
  });
});

describe("watching", () => {
  const ask: TableAction = { type: "watch", key: OTHER_KEY, requestId: "w1" };

  it("shows the table asked for once it comes, and nothing of another table", () => {
    const asked = run(ask);
    expect(asked.shown).toBe("watch");
    expect(asked.watch?.table).toBeNull();
    const elsewhere = reduceTables(asked, frame(publicFrame({ key: NEXT_KEY })));
    expect(elsewhere.watch?.table).toBeNull();
    const shown = reduceTables(asked, frame(publicFrame({ v: 4 })));
    expect(shown.watch?.table?.message.v).toBe(4);
    expect(reduceTables(shown, frame(publicFrame({ v: 3 }))).watch?.table?.message.v).toBe(4);
    expect(reduceTables(shown, frame(publicFrame({ v: 4, game: { currentRound: 3 } }))).watch?.table?.message.view.game.currentRound).toBe(1);
  });

  it("moves to another table when asked to watch it", () => {
    const first = run(ask, frame(publicFrame({ v: 4 })));
    const other = reduceTables(first, { type: "watch", key: NEXT_KEY, requestId: "w2" });
    expect(other.watch?.key).toEqual(NEXT_KEY);
    expect(other.watch?.table).toBeNull();
  });

  it("does not end for the end of another table's watch, nor close for another table or an old version", () => {
    const watching = run(ask, frame(publicFrame({ v: 4 })));
    expect(reduceTables(watching, frame(watchEndedFrame(NEXT_KEY))).watch?.table?.message.v).toBe(4);
    expect(reduceTables(watching, frame(closedFrame(OTHER_KEY, 4))).watch?.table?.closedAt).toBeNull();
  });

  it("goes back with the reason when watching is refused", () => {
    const state = run(ask, frame(reply("w1", "CUP_TABLE_WATCH_FULL"), 8_000));
    expect(state.shown).toBeNull();
    expect(state.watch).toBeNull();
    expect(state.notice).toEqual({ notice: { kind: "watchRefused", code: "CUP_TABLE_WATCH_FULL" }, at: 8_000 });
  });

  it("ends when the server seats the account: the arena is told, and its own table then opens by itself", () => {
    const ended = run(ask, frame(publicFrame({ v: 4 })), frame(watchEndedFrame(), 9_000));
    expect(ended.shown).toBeNull();
    expect(ended.watch).toBeNull();
    expect(ended.notice).toEqual({ notice: { kind: "watchEnded" }, at: 9_000 });
    expect(reduceTables(ended, frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32, moment: { kind: "countdown", startsAt: 1_060_000 } }))).shown).toBe("seat");
  });

  it("goes back when the watched table closes before it has a result, and keeps the result if it has one", () => {
    const closed = run(ask, frame(publicFrame({ v: 4 })), frame(closedFrame(OTHER_KEY, 5), 9_000));
    expect(closed.shown).toBeNull();
    expect(closed.notice).toEqual({ notice: { kind: "watchClosed" }, at: 9_000 });
    const over = run(ask, frame(publicFrame({ v: 4, result: RESULT, moment: { kind: "over" } }), 8_000), frame(closedFrame(OTHER_KEY, 5), 8_003));
    expect(over.shown).toBe("watch");
    expect(over.watch?.table?.closedAt).toBe(8_003);
    expect(over.watch?.table?.resultAt).toBe(8_000);
  });

  it("stops when the player leaves", () => {
    const state = run(ask, frame(publicFrame({ v: 4 })), { type: "leave" });
    expect(state.shown).toBeNull();
    expect(state.watch).toBeNull();
  });

  it("is asked again after the socket comes back, keeping what it showed", () => {
    const back = run(ask, frame(publicFrame({ v: 4 })), { type: "link", link: "lost", now: 9_000 }, { type: "link", link: "open", now: 9_500 }, { type: "watch", key: OTHER_KEY, requestId: "w2" });
    expect(back.watch?.table?.message.v).toBe(4);
    expect(back.requests).toEqual({ w2: "watch" });
  });
});

describe("the table's chat", () => {
  it("keeps one list per table, in the order written, each line once", () => {
    const state = run(
      frame(seatFrame()),
      frame(chatHistory([{ id: "a", at: 10, text: "hi" }, { id: "b", at: 20, text: "gl" }])),
      frame(chatLine("c", 30, "nice")),
      frame(chatLine("b", 20, "gl")),
      frame(chatLine("x", 25, "elsewhere", OTHER_KEY))
    );
    expect(state.seat?.chat.map((line) => line.id)).toEqual(["a", "b", "c"]);
  });

  it("files the lines of a watched table with it", () => {
    const state = run({ type: "watch", key: OTHER_KEY, requestId: "w1" }, frame(publicFrame()), frame(chatLine("c", 30, "go", OTHER_KEY)));
    expect(state.watch?.table?.chat.map((line) => line.text)).toEqual(["go"]);
  });

  it("keeps the draft until the line is taken, and keeps it with the reason when it is not", () => {
    const sent = run(frame(seatFrame()), { type: "draft", text: "gg" }, { type: "chatSent", requestId: "c1", text: "gg" });
    expect(sent.draft).toBe("gg");
    expect(reduceTables(sent, frame(reply("c1"))).draft).toBe("");
    const refused = reduceTables(sent, frame(reply("c1", "CUP_TABLE_CHAT_RATE_LIMITED"), 7_000));
    expect(refused.draft).toBe("gg");
    expect(refused.chatProblem).toEqual({ code: "CUP_TABLE_CHAT_RATE_LIMITED", at: 7_000 });
    expect(refused.sending).toBeNull();
    expect(refused.requests).toEqual({});
    const again = reduceTables(refused, { type: "chatSent", requestId: "c2", text: "gg" });
    expect(again.chatProblem).toBeNull();
  });

  it("says a line could not go when the socket is down", () => {
    const state = run(frame(seatFrame()), { type: "chatSent", requestId: "c1", text: "gg" }, { type: "unsent", kind: "chat", now: 7_500 });
    expect(state.sending).toBeNull();
    expect(state.chatProblem).toEqual({ code: "offline", at: 7_500 });
  });

  it("puts older lines that come later in their place, and keeps the last 60", () => {
    const late = run(frame(seatFrame()), frame(chatLine("c", 30, "nice")), frame(chatHistory([{ id: "a", at: 10, text: "hi" }, { id: "b", at: 20, text: "gl" }])));
    expect(late.seat?.chat.map((line) => line.id)).toEqual(["a", "b", "c"]);
    const many = Array.from({ length: 61 }, (_, i) => ({ id: `m${i}`, at: i, text: "x" }));
    const kept = run(frame(seatFrame()), frame(chatHistory(many))).seat?.chat ?? [];
    expect(kept).toHaveLength(60);
    expect(kept[0]?.id).toBe("m1");
  });

  it("counts as unread the lines that came after the player last looked, all of them before the first look", () => {
    const chat = run(frame(seatFrame()), frame(chatHistory([{ id: "a", at: 10, text: "hi" }, { id: "b", at: 20, text: "gl" }, { id: "c", at: 30, text: "go" }]))).seat?.chat ?? [];
    expect(unreadLines(chat, null)).toBe(3);
    expect(unreadLines(chat, 20)).toBe(1);
    expect(unreadLines(chat, 30)).toBe(0);
  });

  it("ignores an answer to a request it does not wait for", () => {
    const state = run(frame(seatFrame()));
    expect(reduceTables(state, frame(reply("nobody", "CUP_TABLE_CHAT_BUSY")))).toBe(state);
    expect(reduceTables(state, frame(reply("nobody")))).toBe(state);
  });

  it("does not clear what the player typed after sending", () => {
    const state = run(frame(seatFrame()), { type: "chatSent", requestId: "c1", text: "gg" }, { type: "draft", text: "gg wp" }, frame(reply("c1")));
    expect(state.draft).toBe("gg wp");
  });
});

describe("the socket", () => {
  it("forgets every answer it waited for when the socket drops", () => {
    const state = run(
      frame(seatFrame({ game: { turnId: "t-1" } })),
      { type: "sent", requestId: "r1", kind: "turn", turnId: "t-1" },
      { type: "chatSent", requestId: "c1", text: "hi" },
      { type: "link", link: "lost", now: 9_000 }
    );
    expect(state.moving).toBeNull();
    expect(state.sending).toBeNull();
    expect(state.requests).toEqual({});
  });

  it("marks its own table as not yet sent again when the socket comes back, until a message comes", () => {
    const back = run(frame(seatFrame({ v: 10 })), { type: "link", link: "lost", now: 9_000 }, { type: "link", link: "open", now: 9_500 });
    expect(back.seat?.relinkedAt).toBe(9_500);
    expect(reduceTables(back, frame(seatFrame({ v: 12 }), 9_520)).seat?.relinkedAt).toBeNull();
  });

  it("counts its own table as here when it comes again unchanged after the socket is back", () => {
    // Nothing happened while the socket was down (the player's own turn, a countdown): the server sends the same version.
    const back = run(frame(seatFrame({ v: 10, serverNow: 1_000_000 }), 4_000), { type: "link", link: "lost", now: 9_000 }, { type: "link", link: "open", now: 9_500 });
    const again = reduceTables(back, frame(seatFrame({ v: 10, serverNow: 1_006_000 }), 9_520));
    expect(again.seat?.relinkedAt).toBeNull();
    expect(again.seat?.offset).toBe(1_006_000 - 9_520);
  });

  it("takes the gifts with it then: they are given and gone without a new version", () => {
    const rose = { giftId: "gift.rose", count: 1 } as const;
    const given = seatsOf({ 1: { gift: rose } });
    const giftsOf = (state: TableState) => state.seat?.message.view.seats.map(({ gift }) => gift);
    const back = run(frame(seatFrame({ v: 10 }), 4_000), { type: "link", link: "lost", now: 9_000 }, { type: "link", link: "open", now: 9_500 });
    const again = reduceTables(back, frame(seatFrame({ v: 10, seats: given }), 9_520));
    expect(giftsOf(again)).toEqual([undefined, rose, undefined, undefined]);
    expect(giftsOf(reduceTables(again, frame(seatFrame({ v: 11 }), 9_600)))).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("counts a watched table as here when it comes again unchanged after the socket is back", () => {
    const back = run(
      { type: "watch", key: OTHER_KEY, requestId: "w1" },
      frame(publicFrame({ v: 7 })),
      { type: "link", link: "lost", now: 9_000 },
      { type: "link", link: "open", now: 9_500 }
    );
    expect(back.watch?.table?.relinkedAt).toBe(9_500);
    expect(reduceTables(back, frame(publicFrame({ v: 7 }), 9_520)).watch?.table?.relinkedAt).toBeNull();
  });
});

describe("another account", () => {
  it("holds nothing of the one before", () => {
    const state = run(frame(seatFrame()), { type: "draft", text: "hi" }, { type: "reset" });
    expect(state).toEqual(EMPTY_TABLES);
  });
});
