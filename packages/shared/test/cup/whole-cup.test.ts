import { createSeededRng } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { cup } from "../../src/index.js";
import { keyed, keyOf } from "./keys.js";

/**
 * Whole cups, played through the package's public entry the way the server will:
 * plan, then for every stage draw, score, advance; at the end rank the final and
 * pay. Scores come from the game's seeded generator and are coarse on purpose,
 * so that ties, and with them the tie keys, decide places all the time.
 */

const FIELDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 16, 17, 22, 23, 32, 33, 100, 128, 129, 298, 513, 998, 1000, 2000];
const SCORE_RUNS = [1, 2, 3];

const seedOf = (salt: number): cup.MasterSeed => Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + salt * 101) & 0xff);
const fieldOf = (n: number): string[] => Array.from({ length: n }, (_, i) => `u${i + 1}`);

interface PlayedStage {
  readonly stage: cup.Stage;
  readonly entered: readonly string[];
  readonly tables: readonly cup.Table[];
  readonly results: readonly cup.TableResult[];
  /** Absent for the final. */
  readonly outcome?: cup.StageOutcome;
}

interface PlayedCup {
  readonly stages: readonly PlayedStage[];
  readonly finalRanking: readonly cup.RankedSeat[];
}

function playCup(n: number, seed: cup.MasterSeed, scoreRun: number): PlayedCup {
  const random = createSeededRng(`whole-cup:${n}:${scoreRun}`);
  const pick = (choices: number): number => Math.floor(random() * choices);
  const stages: PlayedStage[] = [];
  let entered = fieldOf(n);
  for (const stage of cup.plan(n)) {
    const tables = cup.draw(seed, stage, keyed(entered));
    const results = tables.map((table) => ({
      tableNo: table.tableNo,
      seats: table.seats.map((seat): cup.SeatResult => {
        const score = { points: 5 * pick(6), exactBids: pick(3), lastRoundPoints: 5 * pick(3) };
        return seat.kind === "user"
          ? { ...seat, ...score, tieKey: cup.tieKey(seed, stage.index, table.tableNo, keyOf(seat.userId)) }
          : { ...seat, ...score };
      })
    }));
    if (stage.rule === "final") {
      stages.push({ stage, entered, tables, results });
      return { stages, finalRanking: cup.rankTable(results[0]!.seats) };
    }
    const outcome = cup.advancers(stage, results);
    stages.push({ stage, entered, tables, results, outcome });
    entered = outcome.advancers.map((advancer) => advancer.userId);
  }
  throw new Error(`plan(${n}) has no final`);
}

const peopleAt = (table: cup.Table): string[] =>
  table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));

/** The rules stated a second time, without the module's comparators: a sort key per person. */
function expectedAdvancers(stage: cup.AdvancingStage, results: readonly cup.TableResult[]): string[] {
  const sortKey = (seat: cup.UserResult): string =>
    [999 - seat.points, 999 - seat.exactBids, 999 - seat.lastRoundPoints]
      .map((value) => String(value).padStart(3, "0"))
      .join("/") + `/${seat.tieKey}`;
  const ordered = (seats: readonly cup.UserResult[]): cup.UserResult[] =>
    [...seats].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  const perTable = results.map((table) => ordered(table.seats.filter((seat) => seat.kind === "user")));
  const direct = perTable.flatMap((people) => people.slice(0, stage.rule === "top2" ? 2 : 1));
  const seconds = stage.rule === "heats" ? ordered(perTable.flatMap((people) => people.slice(1, 2))) : [];
  const lucky = seconds.slice(0, stage.rule === "heats" ? stage.lucky : 0);
  return [...direct, ...lucky].map((seat) => seat.userId).sort();
}

describe.each(FIELDS)("a whole cup with %i players", (n) => {
  const cups = SCORE_RUNS.map((run) => ({ run, played: playCup(n, seedOf(n), run) }));

  it("seats every player who entered a stage at exactly one table of four", () => {
    for (const { run, played } of cups) {
      for (const { stage, entered, tables } of played.stages) {
        const label = `run ${run} stage ${stage.index}`;
        const seated = tables.flatMap(peopleAt);
        expect(entered.length, label).toBe(stage.players);
        expect(tables.length, label).toBe(stage.tables);
        expect(seated.length, label).toBe(entered.length);
        expect([...new Set(seated)].sort(), label).toEqual([...entered].sort());
        expect(tables.every((table) => table.seats.map((seat) => seat.seat).join() === "0,1,2,3"), label).toBe(true);
      }
    }
  });

  it("spreads people evenly in the first stage and seats bots nowhere else", () => {
    for (const { run, played } of cups) {
      for (const { stage, tables } of played.stages) {
        const label = `run ${run} stage ${stage.index}`;
        const people = tables.map((table) => peopleAt(table).length);
        const bots = people.reduce((sum, count) => sum + 4 - count, 0);
        expect(Math.max(...people) - Math.min(...people), label).toBeLessThanOrEqual(1);
        expect(bots, label).toBe("bots" in stage ? stage.bots : 0);
        expect(bots, label).toBeLessThanOrEqual(3);
        if (stage.index > 0) expect(bots, label).toBe(0);
        // From the minimum field up: never two bots at one table.
        if (n >= cup.CUP_CONFIG.minField) expect(Math.min(...people), label).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("sends forward exactly the players the rules name, as many as the next stage seats", () => {
    for (const { run, played } of cups) {
      played.stages.forEach(({ stage, entered, results, outcome }, i) => {
        const label = `run ${run} stage ${stage.index}`;
        if (stage.rule === "final") {
          expect(outcome, label).toBeUndefined();
          return;
        }
        const through = outcome!.advancers.map((advancer) => advancer.userId);
        const out = outcome!.eliminated.map((eliminated) => eliminated.userId);
        expect(through.length, label).toBe(played.stages[i + 1]!.stage.players);
        expect([...through].sort(), label).toEqual(expectedAdvancers(stage, results));
        expect([...through, ...out].sort(), label).toEqual([...entered].sort());
        expect(new Set([...through, ...out]).size, label).toBe(entered.length);
      });
    }
  });

  it("tells every player who is out the stage, table and place they finished at", () => {
    for (const { run, played } of cups) {
      for (const { stage, tables, outcome } of played.stages) {
        const label = `run ${run} stage ${stage.index}`;
        for (const standing of [...(outcome?.advancers ?? []), ...(outcome?.eliminated ?? [])]) {
          const table = tables.find((candidate) => candidate.tableNo === standing.tableNo)!;
          expect(standing.stage, label).toBe(stage.index);
          expect(peopleAt(table), label).toContain(standing.userId);
          expect(standing.place, label).toBeGreaterThanOrEqual(1);
          expect(standing.place, label).toBeLessThanOrEqual(peopleAt(table).length);
        }
        const directPlaces = stage.rule === "top2" ? 2 : 1;
        expect(outcome?.eliminated.every((out) => out.place > (stage.rule === "heats" ? 1 : directPlaces)) ?? true, label).toBe(true);
        expect(outcome?.advancers.every((through) => through.place <= (stage.rule === "win" ? 1 : 2)) ?? true, label).toBe(true);
      }
    }
  });

  it("ends every player's cup exactly once: out in one stage, or a finalist", () => {
    for (const { run, played } of cups) {
      const out = played.stages.flatMap(({ outcome }) => outcome?.eliminated.map((e) => e.userId) ?? []);
      const finalists = played.finalRanking.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));
      expect([...out, ...finalists].sort(), `run ${run}`).toEqual(fieldOf(n).sort());
      expect(finalists.length, `run ${run}`).toBe(Math.min(n, 4));
    }
  });

  it("pays the finalists by place, and the prizes of a full final add up to the pool", () => {
    for (const { run, played } of cups) {
      const pool = cup.prizePool(n);
      const prizes = cup.splitPool(pool, cup.CUP_CONFIG.prizeWeights);
      const places = played.finalRanking.flatMap((seat) => (seat.kind === "user" ? [seat.place] : []));
      const paid = places.reduce((sum, place) => sum + prizes[place - 1]!, 0);

      expect(places, `run ${run}`).toEqual(Array.from({ length: Math.min(n, 4) }, (_, i) => i + 1));
      expect(prizes.reduce((sum, prize) => sum + prize, 0), `run ${run}`).toBe(pool);
      if (n >= 4) {
        expect(paid, `run ${run}`).toBe(pool);
      } else {
        // A bot in the final: the last places stay unpaid.
        expect(paid, `run ${run}`).toBe(prizes.slice(0, n).reduce((sum, prize) => sum + prize, 0));
      }
    }
  });

  it("is the same cup for the same seed and scores", () => {
    expect(playCup(n, seedOf(n), 1)).toEqual(cups[0]!.played);
  });
});

describe("whole cups and the seed", () => {
  it.each(FIELDS.filter((n) => n >= 9))("another seed seats %i players differently", (n) => {
    const seating = (seed: cup.MasterSeed) => playCup(n, seed, 1).stages[0]!.tables.map(peopleAt);

    expect(seating(seedOf(n + 5000))).not.toEqual(seating(seedOf(n)));
    expect(seating(seedOf(n + 5000)).flat().sort()).toEqual(seating(seedOf(n)).flat().sort());
  });

  it("the line of the runners-up race is drawn by the tie key when the scores on both sides are equal", () => {
    const sameScore = (a: cup.Score, b: cup.Score): boolean =>
      a.points === b.points && a.exactBids === b.exactBids && a.lastRoundPoints === b.lastRoundPoints;
    let decidedByKey = 0;
    for (const n of [22, 100, 298, 513, 998]) {
      for (const run of SCORE_RUNS) {
        const heats = playCup(n, seedOf(n), run).stages[0]!;
        const lucky = (heats.stage as cup.HeatsStage).lucky;
        const race = cup.runnersUpRace(heats.results);
        const lastThrough = race[lucky - 1]!;
        const firstOut = race[lucky]!;
        const through = heats.outcome!.advancers.map((advancer) => advancer.userId);

        expect(through, `n=${n} run ${run}`).toContain(lastThrough.userId);
        expect(through, `n=${n} run ${run}`).not.toContain(firstOut.userId);
        if (sameScore(lastThrough, firstOut)) {
          decidedByKey += 1;
          expect(lastThrough.tieKey < firstOut.tieKey, `n=${n} run ${run}`).toBe(true);
        }
      }
    }
    // The coarse scores make this common; if it never happened the test would prove nothing.
    expect(decidedByKey).toBeGreaterThan(0);
  });
});
