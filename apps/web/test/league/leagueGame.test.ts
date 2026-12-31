import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ownTurn } from "../../lib/league/gameState";
import { LeagueGame } from "../../lib/league/LeagueGame";
import { roomFrame } from "../classic/rooms/frames";
import { RESULT, seatFrame } from "../cup/table/messages";
import { fakeConnection, type FakeSocket } from "../live/fakeServer";
import { endOf, HALF_A_DAY, refuseLast, tableFrame, TODAY, TOMORROW, view, YESTERDAY } from "./leagueServer";

/** This device's clock, which is not the server's. */
const NOW = 1_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A page whose player has gone to the league's table; `answer`: what the server says of the game. */
function atTable(answer?: object) {
  const world = fakeConnection();
  world.connection.setAuthToken("token-1");
  const game = new LeagueGame(world.connection);
  if (answer !== undefined) world.last().up().emit(answer);
  return { ...world, game };
}
type Page = ReturnType<typeof atTable>;

const asked = (socket: FakeSocket): number => socket.leagueSent().filter(({ type }) => type === "LEAGUE_OPEN").length;
/** The line is lost, and there again. */
function comesBack({ last, runTimers }: Page): FakeSocket {
  last().handlers.onClose(1006);
  runTimers();
  return last().up();
}

describe("the page at the league's table", () => {
  it("comes back to round 3 when it is loaded again there", () => {
    const before = atTable(tableFrame({ currentRound: 3, turnId: "turn-70" }));
    expect(before.game.get().table?.view.currentRound).toBe(3);

    const after = atTable();
    expect(after.game.get().table).toBeNull();
    after.last().up();
    expect(after.last().leagueSent()).toEqual([{ type: "LEAGUE_OPEN", requestId: expect.any(String) }]);
    after.last().emit(tableFrame({ currentRound: 3, turnId: "turn-70" }));

    expect(after.game.get().table).toEqual({ day: TODAY, endsAt: NOW + HALF_A_DAY, view: view({ currentRound: 3, turnId: "turn-70" }) });
  });

  it("asks at once on a line that is open already, and on a line that has come back", () => {
    const world = fakeConnection();
    world.connection.hold("cup");
    world.last().up();
    const game = new LeagueGame(world.connection);
    expect(world.sockets).toHaveLength(1);
    expect(asked(world.last())).toBe(1);

    const again = comesBack({ ...world, game });
    expect(asked(again)).toBe(1);
  });

  it("tells the server that the player has left, lets the line go, and hears nothing more", () => {
    const { connection, game, last } = atTable(tableFrame());
    connection.hold("cup");
    game.leave();
    expect(last().leagueSent().at(-1)).toEqual({ type: "LEAGUE_LEAVE" });
    expect(last().closed).toBe(false);
    last().emit(tableFrame({ currentRound: 2 }));
    expect(game.get().table?.view.currentRound).toBe(1);

    const alone = atTable(tableFrame());
    alone.game.leave();
    expect(alone.last().closed).toBe(true);
  });

  it("does not ask again for who has left meanwhile", () => {
    const { connection, game, last } = atTable();
    connection.hold("cup");
    last().up();
    refuseLast(last(), "counting");
    game.leave();
    vi.advanceTimersByTime(120_000);
    expect(asked(last())).toBe(1);
  });

  it("is taken back from another tab when the player says so", () => {
    const { game, last, sockets } = atTable(tableFrame());
    last().handlers.onClose(4003);
    expect(game.get()).toMatchObject({ link: "stopped", table: { day: TODAY } });
    game.playHere();
    expect(sockets).toHaveLength(2);
    expect(asked(last().up())).toBe(1);
  });

  it("passes over a frame it cannot read", () => {
    const { game, last } = atTable(tableFrame());
    const before = game.get();
    last().emit({ type: "LEAGUE_TABLE", day: TODAY, view: {} });
    last().emit({ type: "LEAGUE_SOMETHING_NEW" });
    expect(game.get()).toBe(before);
  });
});

describe("a bid and a move", () => {
  it("name the turn that is seen, and only one goes for a turn", () => {
    const { game, last } = atTable(tableFrame());
    game.bid(2);
    game.bid(3);
    expect(last().leagueSent().slice(1)).toEqual([{ type: "LEAGUE_BID", requestId: expect.any(String), turnId: "turn-1", bid: 2 }]);
    expect(game.get().moving?.turnId).toBe("turn-1");

    last().emit(tableFrame({ phase: "playing", turnId: "turn-5" }));
    expect(game.get().moving).toBeNull();
    game.move({ tile: { side1: 1, side2: 6 }, declaredNumber: 6 });
    expect(last().leagueSent().at(-1)).toEqual({ type: "LEAGUE_MOVE", requestId: expect.any(String), turnId: "turn-5", move: { tile: { side1: 1, side2: 6 }, declaredNumber: 6 } });
  });

  it("do not go in a bot's turn, before the table is there, or without a line", () => {
    const { game, last } = atTable();
    game.bid(1);
    last().up().emit(tableFrame({ currentPlayerIndex: 2 }));
    game.bid(1);
    last().emit(tableFrame());
    last().handlers.onClose(1006);
    game.bid(1);
    expect(ownTurn(game.get()), "nothing is offered either").toBeNull();
    expect(last().leagueSent().map(({ type }) => type)).toEqual(["LEAGUE_OPEN"]);
    expect(game.get().moving).toBeNull();
  });

  it("stays on its way while the same turn is told again, and is free to go again after the line was lost", () => {
    const page = atTable(tableFrame());
    page.game.bid(2);
    page.last().emit(tableFrame());
    expect(page.game.get().moving).not.toBeNull();

    comesBack(page).emit(tableFrame());
    page.game.bid(2);
    expect(page.last().leagueSent().map(({ type }) => type)).toEqual(["LEAGUE_OPEN", "LEAGUE_BID"]);
  });

  it("can be made anew after a refusal, which is told until the next turn", () => {
    const { game, last } = atTable(tableFrame());
    game.bid(2);
    refuseLast(last(), "refused");
    expect(game.get()).toMatchObject({ moving: null, refusal: { code: "refused" }, problem: null });
    expect(asked(last())).toBe(1);
    last().emit(tableFrame());
    expect(game.get().refusal).not.toBeNull();
    game.bid(1);
    expect(game.get().refusal).toBeNull();
    refuseLast(last(), "refused");
    last().emit(tableFrame({ turnId: "turn-2" }));
    expect(game.get().refusal).toBeNull();
  });

  it("is not told as refused when the game has gone on meanwhile from another device", () => {
    const { game, last } = atTable(tableFrame());
    game.bid(2);
    const { requestId } = last().leagueSent().at(-1)!;
    last().emit(tableFrame({ turnId: "turn-2" }));
    const before = game.get();
    last().emit({ type: "LEAGUE_ERROR", requestId, code: "closed" });
    last().emit({ type: "LEAGUE_ERROR", code: "bad_request" });
    expect(game.get()).toBe(before);
    expect(asked(last())).toBe(1);
  });

  it("asks for the table at once when it was closed under the move, which may have counted", () => {
    const { game, last } = atTable(tableFrame());
    game.bid(2);
    refuseLast(last(), "closed");
    expect(asked(last())).toBe(2);
    expect(game.get().refusal).toBeNull();
  });
});

describe("a server that cannot open the game yet", () => {
  it.each(["counting", "unavailable", "rate_limited"] as const)("is asked again after a wait that grows: %s", (code) => {
    const { game, last } = atTable();
    last().up();
    // By chance each wait is cut to its half here.
    [1_500, 3_000, 6_000, 15_000, 15_000].forEach((wait, nth) => {
      refuseLast(last(), code);
      expect(game.get()).toMatchObject({ table: null, asking: null, problem: code });
      vi.advanceTimersByTime(wait - 1);
      expect(asked(last())).toBe(nth + 1);
      vi.advanceTimersByTime(1);
      expect(asked(last())).toBe(nth + 2);
    });
    last().emit(tableFrame());
    expect(game.get().problem).toBeNull();

    // Two bids in a row are refused so, and one question is enough.
    game.bid(1);
    refuseLast(last(), code);
    game.bid(1);
    refuseLast(last(), code);
    vi.advanceTimersByTime(3_000);
    expect(asked(last())).toBe(7);
  });

  it("is not asked again once another device has brought the table", () => {
    const { game, last } = atTable();
    const { requestId } = last().up().leagueSent()[0]!;
    last().emit(tableFrame());
    last().emit({ type: "LEAGUE_ERROR", requestId, code: "unavailable" });
    vi.advanceTimersByTime(120_000);
    expect(game.get().problem).toBeNull();
    expect(asked(last())).toBe(1);
  });

  it("is not asked for an account that is not there", () => {
    const { game, last } = atTable();
    last().up();
    refuseLast(last(), "sign_in");
    vi.advanceTimersByTime(120_000);
    expect(game.get().problem).toBe("sign_in");
    expect(asked(last())).toBe(1);
  });

  it("is asked once by a line that has come back during the wait", () => {
    const page = atTable();
    page.last().up();
    refuseLast(page.last(), "counting");
    vi.advanceTimersByTime(1_500);
    refuseLast(page.last(), "counting");
    const socket = comesBack(page);
    vi.advanceTimersByTime(120_000);
    expect(asked(socket)).toBe(1);
    refuseLast(socket, "counting");
    vi.advanceTimersByTime(1_500);
    expect(asked(socket), "the waits begin anew").toBe(2);
  });
});

describe("a question to the Sage", () => {
  const hints = ({ last }: Page) => last().leagueSent().filter(({ type }) => type === "LEAGUE_HINT");
  const toPlay = { phase: "playing", turnId: "turn-9" } as const;

  it("goes once until it is answered, and leaves the turn to the player", () => {
    const page = atTable(tableFrame(toPlay));
    page.game.hint();
    page.game.hint();
    expect(hints(page)).toEqual([{ type: "LEAGUE_HINT", requestId: expect.any(String), turnId: "turn-9" }]);
    // A table that says nothing of the hint is no answer.
    page.last().emit(tableFrame(toPlay));
    expect(page.game.get().hinting).not.toBeNull();
    page.last().emit(tableFrame({ ...toPlay, isHinted: true, hintsUsed: 1 }));
    expect(page.game.get()).toMatchObject({ hinting: null, refusal: null });
    page.game.move({ tile: { side1: 6, side2: 6 } });
    expect(page.last().leagueSent().at(-1)).toMatchObject({ type: "LEAGUE_MOVE", turnId: "turn-9" });
  });

  it("is over with its turn and with the line, and says when it was refused", () => {
    const page = atTable(tableFrame(toPlay));
    page.game.hint();
    page.last().emit(tableFrame({ ...toPlay, turnId: "turn-13" }));
    expect(page.game.get().hinting).toBeNull();
    page.game.hint();
    refuseLast(page.last(), "refused");
    expect(page.game.get()).toMatchObject({ hinting: null, refusal: { code: "refused" } });
    page.game.hint();
    expect(page.game.get().refusal).toBeNull();
    comesBack(page);
    expect(page.game.get().hinting).toBeNull();
    page.game.hint();
    expect(hints(page)).toHaveLength(1);
  });

  it("is not asked when it is not the player's turn", () => {
    const page = atTable(tableFrame({ ...toPlay, currentPlayerIndex: 2 }));
    page.game.hint();
    expect(hints(page)).toEqual([]);
  });
});

describe("a press with Crystal Eye", () => {
  it("names the back and the turn, which goes on, and is told apart from a move when it is refused", () => {
    const { game, last } = atTable(tableFrame());
    expect(game.openEye({ seat: 2, back: 4 })).toBe(true);
    expect(last().leagueSent().at(-1)).toEqual({ type: "LEAGUE_OPEN_EYE", requestId: expect.any(String), turnId: "turn-1", seat: 2, back: 4 });
    // Another table of the same turn may come before the answer.
    last().emit(tableFrame());
    refuseLast(last(), "stale_turn");
    expect(game.get()).toMatchObject({ pressing: null, eyeRefusal: { code: "NOT_YOUR_TURN" }, refusal: null });
    game.openEye({ seat: 2, back: 4 });
    expect(game.get().eyeRefusal).toBeNull();
    // As a room says it, so the table has words for it.
    refuseLast(last(), "eye_used");
    expect(game.get().eyeRefusal).toEqual({ code: "eye_used" });
    game.bid(2);
    expect(last().leagueSent().at(-1)).toMatchObject({ type: "LEAGUE_BID", turnId: "turn-1" });
    expect(game.openEye({ seat: 1, back: 0 })).toBe(false);
  });

  it("leaves nothing behind in the next turn, and opens the table again when that was closed under it", () => {
    const { game, last } = atTable(tableFrame());
    game.openEye({ seat: 2, back: 4 });
    refuseLast(last(), "refused");
    last().emit(tableFrame({ turnId: "turn-5" }));
    expect(game.get()).toMatchObject({ pressing: null, eyeRefusal: null });
    game.openEye({ seat: 2, back: 4 });
    refuseLast(last(), "closed");
    expect(game.get().eyeRefusal).toBeNull();
    expect(last().leagueSent().at(-1)?.type).toBe("LEAGUE_OPEN");
  });
});

describe("the end of the day", () => {
  it("keeps the last table under its result, and takes no more moves", () => {
    const { game, last } = atTable(tableFrame());
    game.bid(1);
    last().emit({ type: "LEAGUE_OVER", day: TODAY, points: 88 });
    expect(game.get()).toMatchObject({ table: { day: TODAY }, over: { day: TODAY, points: 88 }, moving: null });
    game.bid(1);
    expect(last().leagueSent()).toHaveLength(2);
  });

  it("shows the result of a game that was over before the page came", () => {
    const page = atTable({ type: "LEAGUE_OVER", day: TODAY, points: 88 });
    const result = { table: null, over: { day: TODAY, points: 88 } };
    expect(page.game.get()).toMatchObject(result);
    // After midnight the question would begin another game.
    expect(asked(comesBack(page))).toBe(0);
    expect(page.game.get()).toMatchObject(result);
  });

  it("does not take yesterday's end for that of today's game", () => {
    const { game, last } = atTable(tableFrame());
    last().emit({ type: "LEAGUE_OVER", day: YESTERDAY });
    expect(game.get().over).toBeNull();
    last().emit(tableFrame({ currentRound: 5 }, YESTERDAY));
    expect(game.get().table).toMatchObject({ day: TODAY, view: { currentRound: 1 } });
  });

  it("goes on to the next day's game when another device has begun it, and to its end", () => {
    const { game, last } = atTable(tableFrame());
    last().emit({ type: "LEAGUE_OVER", day: TODAY });
    last().emit(tableFrame({}, TODAY));
    expect(game.get().over).toEqual({ day: TODAY });
    last().emit(tableFrame({}, TOMORROW));
    expect(game.get()).toMatchObject({ table: { day: TOMORROW }, over: null });

    const behind = atTable(tableFrame());
    behind.last().emit({ type: "LEAGUE_OVER", day: TOMORROW, points: 5 });
    expect(behind.game.get()).toMatchObject({ table: null, over: { day: TOMORROW, points: 5 } });
  });

  it("begins no new game by itself when the line comes back after midnight: the old one is over", () => {
    const unfinished = atTable(tableFrame());
    unfinished.game.bid(2);
    refuseLast(unfinished.last(), "refused");
    vi.setSystemTime(NOW + HALF_A_DAY);
    expect(asked(comesBack(unfinished))).toBe(0);
    expect(unfinished.game.get()).toMatchObject({ over: { day: TODAY }, refusal: null });
    expect(unfinished.game.get().over?.points).toBeUndefined();

    const finished = atTable({ ...tableFrame(), view: endOf(61) });
    vi.setSystemTime(NOW + HALF_A_DAY * 2);
    comesBack(finished);
    expect(finished.game.get().over).toEqual({ day: TODAY, points: 61 });
    expect(asked(comesBack(finished))).toBe(0);
  });

  it("waits for the server's word when midnight has closed the table under a move", () => {
    const { game, last } = atTable(tableFrame());
    vi.setSystemTime(NOW + HALF_A_DAY - 500);
    game.bid(1);
    refuseLast(last(), "closed");
    expect(asked(last())).toBe(1);
    expect(game.get().over).toBeNull();
    last().emit({ type: "LEAGUE_OVER", day: TODAY });
    expect(game.get().over).toEqual({ day: TODAY });
  });
});

describe("another table of the player's", () => {
  const pokerRoom = (kind: "human" | "empty", more: object = {}) => ({
    type: "ROOM_JOINED",
    room: {
      id: "r1", code: "ABCD2345", visibility: "public", isPrivate: false, status: "WAITING", seatsFilled: 1, seatsTotal: 4, hostDisplayId: "#1",
      createdAt: 0, expiresAt: 0, numberOfRounds: 7, entryFee: 0, pot: 0,
      seats: [0, 1, 2, 3].map((seatIndex) => (seatIndex === 0 && kind === "human" ? { seatIndex, kind, displayId: "#1" } : { seatIndex, kind: "empty" })),
      ...more
    }
  });

  it("is told of: a room of Domino Poker, of Classic Domino, of All Fives", () => {
    const poker = atTable(tableFrame());
    expect(poker.game.get().otherTable).toBeNull();
    poker.last().emit(pokerRoom("human"));
    expect(poker.game.get().otherTable).toBe("poker");

    const classic = atTable(tableFrame());
    classic.last().emit(roomFrame());
    expect(classic.game.get().otherTable).toBe("classic");
    const fives = atTable(tableFrame());
    fives.last().emit(roomFrame({ rules: "fives" }));
    expect(fives.game.get().otherTable).toBe("fives");
  });

  it("is told of: one of the Weekly Cup, until its match has a result", () => {
    const { game, last } = atTable(tableFrame());
    last().emit(seatFrame({ result: RESULT }));
    expect(game.get().otherTable).toBeNull();
    last().emit(seatFrame());
    expect(game.get().otherTable).toBe("cup");
  });

  it("is seen on a line that was open before", () => {
    const world = fakeConnection();
    world.connection.hold("cup");
    world.last().up().emit(pokerRoom("human"));
    expect(new LeagueGame(world.connection).get().otherTable).toBe("poker");
  });

  it("is none that the player only looks at", () => {
    const { game, last } = atTable(tableFrame());
    last().emit(pokerRoom("empty"));
    last().emit(roomFrame({}, null));
    last().emit({ type: "CLASSIC_ROOMS", serverNow: 1, rooms: [] });
    expect(game.get().otherTable).toBeNull();
  });
});
