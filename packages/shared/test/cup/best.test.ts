import { describe, expect, it } from "vitest";

import { bestPlay, type JudgedRound, type JudgedSeat } from "../../src/cup/best.js";
import type { SeatNo } from "../../src/cup/draw.js";
import type { EntryState } from "../../src/cup/entry.js";
import { liveTopics, type LiveFacts, type PlayedFacts, type SeatFact, type TableFact } from "../../src/cup/liveTopics.js";
import { newCup } from "../../src/cup/lifecycle.js";
import { keyOf } from "./keys.js";

const person = (userId: string): SeatFact => ({ userId, publicKey: keyOf(userId), points: 0, exactBids: 0, lastRoundPoints: 0, place: null, advanced: null });
const BOT: SeatFact = { userId: null, points: 0, exactBids: 0, lastRoundPoints: 0, place: null, advanced: null };
const table = (stage: number, tableNo: number, seats: TableFact["seats"]): TableFact => ({ stage, tableNo, state: "running", round: 2, seats });

const PEOPLE = ["ann", "ben", "cid", "dan", "eve"];

/** Two tables: ann, ben, cid and dan at the first, eve and three bots at the second. */
const PLAYED: PlayedFacts = {
  cupId: "cup-2026-W51",
  state: "running",
  stages: [{ index: 0, rule: "heats", players: 5, tables: 2, lucky: 2, rounds: 7, state: "running", startsAt: 0 }],
  tables: [table(0, 1, [person("ann"), person("ben"), person("cid"), person("dan")]), table(0, 2, [person("eve"), BOT, BOT, BOT])],
  players: PEOPLE.map((userId) => ({ userId, name: `Name of ${userId}`, avatar: "avatar-02", state: "playing" }))
};

const found = (seat: SeatNo, lost: number, rest: Partial<JudgedSeat> = {}): JudgedSeat => ({ seat, choices: 4, lost, points: 10, ...rest });
const round = (seats: readonly JudgedSeat[], tableNo = 1, stage = 0): JudgedRound => ({ stage, tableNo, seats });
const twice = (...seats: JudgedSeat[]): JudgedRound[] => [round(seats), round(seats)];
const names = (rounds: readonly JudgedRound[], played = PLAYED): string[] => bestPlay(played, rounds).map(({ n }) => n.slice("Name of ".length));

describe("who plays best in the cup", () => {
  it("is who gave away the least for a choice, not who has the most points", () => {
    expect(bestPlay(PLAYED, twice(found(0, 6, { points: 90 }), found(1, 0, { points: -20 })))).toEqual([
      { u: keyOf("ben"), n: "Name of ben", a: "avatar-02", lost: 0 },
      { u: keyOf("ann"), n: "Name of ann", a: "avatar-02", lost: 1.5 }
    ]);
  });

  it("is measured for each choice: who made fewer of them is not better for it", () => {
    expect(names(twice(found(0, 3, { choices: 2 }), found(1, 4, { choices: 7 })))).toEqual(["ben", "ann"]);
  });

  it("is told to a tenth of a point", () => {
    expect(bestPlay(PLAYED, twice(found(0, 1, { choices: 3 })))[0]!.lost).toBe(0.3);
  });

  it("are three at most, over all tables", () => {
    const first = twice(found(0, 4), found(1, 1), found(2, 3), found(3, 5));
    expect(names([...first, round([found(0, 2)], 2), round([found(0, 2)], 2)])).toEqual(["ben", "eve", "cid"]);
  });

  it("is nobody with fewer than two rounds of their own", () => {
    expect(names([round([found(0, 0), found(1, 3)]), round([found(1, 3)])])).toEqual(["ben"]);
    // The autopilot played the second one.
    expect(names([round([found(0, 0)]), round([found(0, 0, { choices: 0 })])])).toEqual([]);
  });

  it("is told by the points of the rounds when two gave away the same, then by the smaller key", () => {
    const [smaller, larger] = ["ann", "ben"].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));
    const seatOf = (userId: string | undefined): SeatNo => (userId === "ann" ? 0 : 1);
    // 1.1 and 0, 0.5 and 0.6: the same, though not to a computer that takes ten times each. The last round alone would say otherwise.
    const [low, high] = [seatOf(smaller), seatOf(larger)];
    const tenths = [round([found(low, 0.5, { points: 0 }), found(high, 1.1, { points: 31 })]), round([found(low, 0.6, { points: 30 }), found(high, 0, { points: 0 })])];
    expect(names(tenths)).toEqual([larger, smaller]);
    expect(names(twice(found(0, 1), found(1, 1)))).toEqual([smaller, larger]);
    expect(names(twice(found(1, 1), found(0, 1)))).toEqual([smaller, larger]);
  });

  it.each<EntryState>(["eliminated", "finalist", "withdrawn"])("is nobody who has left the cup: %s", (state) => {
    const players = PLAYED.players.map((player) => (player.userId === "ann" ? { ...player, state } : player));
    expect(names(twice(found(0, 0), found(1, 2)), { ...PLAYED, players })).toEqual(["ben"]);
  });

  it("goes on from stage to stage, and wears the badge of a patron", () => {
    const next = { ...PLAYED, tables: [...PLAYED.tables, table(1, 1, [person("eve"), person("ann"), BOT, BOT])], players: PLAYED.players.map((player) => ({ ...player, patron: true as const })) };
    expect(bestPlay(next, [round([found(0, 1)]), round([found(1, 7)], 1, 1)])).toEqual([{ u: keyOf("ann"), n: "Name of ann", a: "avatar-02", patron: true, lost: 1 }]);
  });

  it("is no bot, nobody whose account is gone, and nobody at a table the rows do not have", () => {
    const gone = { ...PLAYED, tables: [table(0, 1, [{ gone: true, userId: null }, person("ben"), BOT, person("dan")])] };
    expect(names([...twice(found(0, 0), found(1, 2), found(2, 0)), round([found(0, 0)], 9), round([found(0, 0)], 9)], gone)).toEqual(["ben"]);
  });
});

describe("the summary", () => {
  const facts: LiveFacts = { now: 0, current: { ...newCup(0), state: "running" }, field: { entries: 5, checkedIn: 5 }, last: undefined, played: PLAYED, live: [] };

  it("tells them, and says nothing at all while there is nobody", () => {
    const best = bestPlay(PLAYED, twice(found(0, 1)));
    expect(liveTopics({ ...facts, best }).summary.played?.best).toEqual(best);
    expect(liveTopics({ ...facts, best: [] }).summary.played).not.toHaveProperty("best");
    expect(liveTopics(facts).summary.played).not.toHaveProperty("best");
  });
});
