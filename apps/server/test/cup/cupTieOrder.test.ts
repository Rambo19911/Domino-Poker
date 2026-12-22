import { createHmac } from "node:crypto";

import { cup } from "@domino-poker/shared";
import { expect, it } from "vitest";

import { openTable, playOut, playWith, restoreTable, SEED } from "./tableWorld.js";

/**
 * The tie key is worked out twice: at the table, for the places its players are
 * shown, and at the end of the stage, for who goes on and who is paid. A table
 * rebuilt after a crash must still say what the stage will.
 */

const STAGE: cup.StageRow = { index: 1, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 2 };

const levelWith = (a: cup.Score, b: cup.Score): boolean => a.points === b.points && a.exactBids === b.exactBids && a.lastRoundPoints === b.lastRoundPoints;

it("tables rebuilt from a checkpoint and the end of their stage put level players in the same order: that of the public recipe", () => {
  let ties = 0;
  for (let tableNo = 1; tableNo <= 150; tableNo += 1) {
    const options = { stage: STAGE.index, tableNo, rounds: STAGE.rounds };
    const first = openTable({ ...options, holdCheckpoints: true });
    playWith(first, [], () => first.checkpoints.length === 1);
    const rebuilt = restoreTable(JSON.stringify(first.checkpoints[0]), { ...options, dealAttempt: 1 });
    const { publicKeys } = rebuilt.input;

    const { ranking } = playOut(rebuilt);

    const people = ranking.filter((ranked) => ranked.kind === "user");
    // What the store reads at the end of the stage: the seats' scores as they were written, and the accounts' keys.
    const seats = cup.seatScores(ranking).map((score): cup.SeatRow => {
      const { userId } = people.find((ranked) => ranked.seat === score.seat)!;
      return { tableNo, ...score, userId, publicKey: publicKeys[userId]! };
    });
    const ended = cup.decideStageEnd({ seed: SEED, stage: STAGE, next: undefined, seats, now: 0 });
    expect(ended.kind === "finish" && ended.places).toEqual(people.map(({ userId, place }) => ({ userId, place })));

    const lot = (userId: string): string => createHmac("sha256", SEED).update(`tie|${STAGE.index}|${tableNo}|${publicKeys[userId]}`).digest("hex");
    people.slice(1).forEach((lower, index) => {
      const upper = people[index]!;
      if (levelWith(upper, lower)) {
        ties += 1;
        expect(lot(upper.userId) < lot(lower.userId), `table ${tableNo}`).toBe(true);
      }
    });
  }
  // Without a few level pairs the test would prove nothing.
  expect(ties).toBeGreaterThan(3);
});
