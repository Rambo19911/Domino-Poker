import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { matchRecord, statsOf } from "../../src/classic/classicRecord.js";
import { openTable, tableStep, wakeAt, type Control, type Table } from "../../src/classic/classicTable.js";
import type { MatchRecord } from "../../src/classic/ClassicStore.js";
import type { MatchPlayer } from "../../src/classic/roomEvents.js";

/**
 * A finished match as its results are kept (02, `classic_results`; decisions 6
 * and 7; J21): a place, points and rounds won for every seat, how each
 * person's seat ended, the prize, and whether the match counts for the
 * leaderboard. Played here by the table itself, all seats moved by the server.
 */

const TIMES = { turnMs: CLASSIC_CONFIG.turnMs, passPauseMs: CLASSIC_CONFIG.passPauseMs, roundPauseMs: CLASSIC_CONFIG.roundPauseMs, botMs: 800 };
const MATCH = "room:m1";

const human = (playerId: string, registered = true): MatchPlayer => ({ kind: "human", playerId, registered });
const BOT: MatchPlayer = { kind: "bot" };

/** A match played to its end; `controls` are the seats' hands at the end (a leaver's is a bot, the away are away). */
function finished(controls: readonly [Control, Control, Control, Control]): Table {
  let { table } = openTable({ matchId: MATCH, setup: { seed: "record", target: 50 }, controls: ["bot", "bot", "bot", "bot"] }, 0, TIMES);
  for (let now = 0; table.game.phase.kind !== "matchOver"; ) {
    now = wakeAt(table)!;
    table = tableStep(table, { type: "WAKE" }, now, TIMES).table;
  }
  return { ...table, seats: [0, 1, 2, 3].map((at) => ({ control: controls[at]!, timeouts: 0 })) as unknown as Table["seats"] };
}

describe("a finished match's record", () => {
  it("every seat has its place (R12), its total and the rounds it won; the moves are the table's", () => {
    const table = finished(["player", "player", "player", "player"]);
    const record = matchRecord(table, [human("ann"), human("ben"), human("cid"), human("dan")], []);
    if (table.game.phase.kind !== "matchOver") throw new Error("over");
    const { standings } = table.game.phase;
    expect(record.moves).toBe(table.moves);
    expect(record.seats.map((seat) => seat.seat)).toEqual([0, 1, 2, 3]);
    for (const seat of record.seats) {
      expect(seat.place, `seat ${seat.seat}`).toBe(standings.indexOf(seat.seat) + 1);
      expect(seat.points).toBe(table.game.totals[seat.seat]);
      expect(seat.roundsWon).toBe(table.game.gains.filter((gain) => gain.seat === seat.seat).length);
    }
    expect(record.seats.reduce((sum, seat) => sum + seat.roundsWon, 0)).toBe(table.game.gains.filter((gain) => gain.seat !== null).length);
    expect(record.rated).toBe(true);
  });

  it("a person who sat to the end finished, one who left left, one away at the end is absent; a prize goes to its seat", () => {
    const table = finished(["player", "bot", "away", "bot"]);
    const record = matchRecord(table, [human("ann"), human("ben"), human("cid"), BOT], [{ ref: `${MATCH}:0`, userId: "ann", amount: 280 }]);
    expect(record.seats.map((seat) => ("outcome" in seat ? seat.outcome : "bot"))).toEqual(["finished", "left", "absent", "bot"]);
    expect(record.seats[0]).toMatchObject({ player: "human", userId: "ann", payout: 280 });
    expect(record.seats[1]).toMatchObject({ player: "human", userId: "ben", payout: 0 });
    expect(record.seats[3]).toEqual({ seat: 3, player: "bot", place: expect.any(Number), points: expect.any(Number), roundsWon: expect.any(Number) });
    expect(record.rated).toBe(false);
  });

  it("a guest has no account and no prize; a match with a guest or a bot is not rated (J21)", () => {
    const table = finished(["player", "player", "player", "player"]);
    const record = matchRecord(table, [human("ann"), human("guest:x", false), human("cid"), human("dan")], []);
    expect(record.seats[1]).toEqual({ seat: 1, player: "guest", outcome: "finished", place: expect.any(Number), points: expect.any(Number), roundsWon: expect.any(Number) });
    expect(record.rated).toBe(false);
  });

  it("is only made of a match that is over", () => {
    const { table } = openTable({ matchId: MATCH, setup: { seed: "record", target: 50 }, controls: ["bot", "bot", "bot", "bot"] }, 0, TIMES);
    expect(() => matchRecord(table, [BOT, BOT, BOT, BOT], [])).toThrow(/not over/);
  });
});

describe("what a finished match adds to its people's statistics (decisions 6, 7; J21)", () => {
  const record = (rated: boolean): MatchRecord => ({
    moves: [],
    rated,
    seats: [
      { seat: 0, player: "human", userId: "ann", place: 1, points: 57, roundsWon: 3, outcome: "finished", payout: 280 },
      { seat: 1, player: "human", userId: "ben", place: 3, points: 12, roundsWon: 1, outcome: "absent", payout: 0 },
      { seat: 2, player: "human", userId: "cid", place: 2, points: 30, roundsWon: 2, outcome: "left", payout: 0 },
      { seat: 3, player: "guest", place: 4, points: 0, roundsWon: 0, outcome: "finished" }
    ]
  });

  it("an account's game, its place, its points and rounds; a leaver's game is a game left, with no place and nothing won", () => {
    expect(statsOf(record(false), 77)).toEqual([
      { userId: "ann", places: [1, 0, 0, 0], left: 0, points: 57, roundsWon: 3, ratedGames: 0, ratedWins: 0, ratedWinAt: null },
      { userId: "ben", places: [0, 0, 1, 0], left: 0, points: 12, roundsWon: 1, ratedGames: 0, ratedWins: 0, ratedWinAt: null },
      { userId: "cid", places: [0, 0, 0, 0], left: 1, points: 0, roundsWon: 0, ratedGames: 0, ratedWins: 0, ratedWinAt: null }
    ]);
  });

  it("a rated match counts for the leaderboard: a game for each, a win and its time for the one in 1st place", () => {
    const [ann, ben, cid] = statsOf(record(true), 77);
    expect(ann).toMatchObject({ ratedGames: 1, ratedWins: 1, ratedWinAt: 77 });
    expect(ben).toMatchObject({ ratedGames: 1, ratedWins: 0, ratedWinAt: null });
    expect(cid).toMatchObject({ ratedGames: 1, ratedWins: 0, ratedWinAt: null });
  });

  it("a leaver whose bot came 1st did not win", () => {
    const left = { ...record(true), seats: [{ seat: 0, player: "human", userId: "ann", place: 1, points: 57, roundsWon: 3, outcome: "left", payout: 0 }] } as MatchRecord;
    expect(statsOf(left, 77)).toEqual([{ userId: "ann", places: [0, 0, 0, 0], left: 1, points: 0, roundsWon: 0, ratedGames: 1, ratedWins: 0, ratedWinAt: null }]);
  });
});
