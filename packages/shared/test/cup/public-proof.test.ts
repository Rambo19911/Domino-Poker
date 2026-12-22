/// <reference types="node" />
import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { cup } from "../../src/index.js";
import { keyed, keyOf } from "./keys.js";

/**
 * What a stranger can check after a cup. They hold what is public: the seed, the
 * stage, the table's number and the players' public keys. The recipe is done here
 * with `node:crypto` from those alone, and never with the cup's own key functions.
 */

const SEED: cup.MasterSeed = Uint8Array.from({ length: 32 }, (_unused, index) => (index * 37 + 9) & 0xff);
const NOW = Date.parse("2026-12-19T08:00:00Z");

/** Public keys, the one with the smallest HMAC of `<prefix>|<key>` first. */
function inPublicOrder(publicKeys: readonly string[], prefix: string): string[] {
  const lot = (publicKey: string): string => createHmac("sha256", SEED).update(`${prefix}|${publicKey}`).digest("hex");
  return [...publicKeys].sort((a, b) => (lot(a) < lot(b) ? -1 : 1));
}

const names = (count: number): string[] => Array.from({ length: count }, (_unused, index) => `account-${index + 1}`);
const peopleAt = (table: cup.Table): string[] => table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));
const keysAt = (table: cup.Table): string[] => peopleAt(table).map(keyOf);

/** The table's seats as its match starts. */
function seated(table: cup.Table): cup.Four<cup.SeatAtTable> {
  const [a, b, c, d] = table.seats.map(
    (seat): cup.SeatAtTable =>
      seat.kind === "user"
        ? { ...seat, publicKey: keyOf(seat.userId), displayName: seat.userId, avatar: "avatar-01", control: cup.PLAYER_IN_CONTROL, presence: "online" }
        : seat
  );
  return [a!, b!, c!, d!];
}

/** A match in which every seat did the same: only the tie key is left to decide. */
const LEVEL: readonly cup.RoundRecord[] = [1, 2].map((round) => {
  const seat = { bid: 1, tricksWon: 1, points: 10 };
  return { round, dealAttempt: 0, seats: [seat, seat, seat, seat] };
});
const levelRows = (tables: readonly cup.Table[]): cup.SeatRow[] =>
  tables.flatMap(({ tableNo, seats }) =>
    seats.map((seat): cup.SeatRow => {
      const score = { tableNo, seat: seat.seat, points: 20, exactBids: 2, lastRoundPoints: 10 };
      return seat.kind === "user" ? { ...score, userId: seat.userId, publicKey: keyOf(seat.userId) } : { ...score, userId: null };
    })
  );
const placesAtTheTable = (table: cup.Table): string[] =>
  cup
    .matchResult({ key: { cupId: "cup-2026-W51", stage: table.stage, tableNo: table.tableNo }, seats: seated(table), masterSeed: SEED, rounds: LEVEL })
    .ranking.flatMap((ranked) => (ranked.kind === "user" ? [keyOf(ranked.userId)] : []));

function start(count: number): Extract<cup.StartDecision, { kind: "run" }> {
  const entries = keyed(names(count)).map((player): cup.StartEntry => ({ ...player, state: "checked_in", name: player.userId }));
  const decision = cup.decideStart({ seed: SEED, entries, now: NOW });
  if (decision.kind !== "run") throw new Error("The cup was cancelled.");
  return decision;
}

describe("a cup's draw and its ties, redone from public data alone", () => {
  it("the draw of the heats is the order of the public keys of everyone who came, cut into tables", () => {
    const { tables } = start(22).draw;

    expect(tables.flatMap(keysAt)).toEqual(inPublicOrder(names(22).map(keyOf), "draw|0"));
    expect(tables.map((table) => keysAt(table).length)).toEqual([4, 4, 4, 4, 3, 3]);
  });

  it("a table level on everything has the same order at the table and at the end of the stage: that of its public keys", () => {
    const { stages, draw } = start(9);
    const decision = cup.decideStageEnd({ seed: SEED, stage: stages[0]!, next: stages[1], seats: levelRows(draw.tables), now: NOW });
    if (decision.kind !== "advance") throw new Error("not an advance");

    const standings = [...decision.advancers, ...decision.eliminated].sort((a, b) => a.place - b.place);
    for (const table of draw.tables) {
      const expected = inPublicOrder(keysAt(table), `tie|0|${table.tableNo}`);
      expect(placesAtTheTable(table)).toEqual(expected);
      expect(standings.filter((standing) => standing.tableNo === table.tableNo).map((standing) => keyOf(standing.userId))).toEqual(expected);
    }
  });

  it("the last lucky place of a level stage, and the draw of the stage after it", () => {
    const { stages, draw } = start(9);
    const decision = cup.decideStageEnd({ seed: SEED, stage: stages[0]!, next: stages[1], seats: levelRows(draw.tables), now: NOW });
    if (decision.kind !== "advance") throw new Error("not an advance");

    const lot = (tableNo: number, publicKey: string): string => createHmac("sha256", SEED).update(`tie|0|${tableNo}|${publicKey}`).digest("hex");
    const ranked = draw.tables.map((table) => inPublicOrder(keysAt(table), `tie|0|${table.tableNo}`));
    const second = ranked.map((keys, index) => ({ publicKey: keys[1]!, lot: lot(index + 1, keys[1]!) })).sort((a, b) => (a.lot < b.lot ? -1 : 1))[0]!;
    const through = [...ranked.map((keys) => keys[0]!), second.publicKey];
    expect(decision.advancers.map((standing) => keyOf(standing.userId)).sort()).toEqual([...through].sort());
    expect(decision.draw.tables.flatMap(keysAt)).toEqual(inPublicOrder(through, "draw|1"));
  });

  it("a final level on everything pays its places in the order of the public keys, as its table showed them", () => {
    const { stages } = start(9);
    const [table] = cup.draw(SEED, stages[1]!, keyed(names(4)));
    const decision = cup.decideStageEnd({ seed: SEED, stage: stages[1]!, next: undefined, seats: levelRows([table!]), now: NOW });

    const expected = inPublicOrder(names(4).map(keyOf), "tie|1|1");
    expect(decision.kind === "finish" && decision.places.map((entry) => keyOf(entry.userId))).toEqual(expected);
    expect(placesAtTheTable(table!)).toEqual(expected);
  });
});
