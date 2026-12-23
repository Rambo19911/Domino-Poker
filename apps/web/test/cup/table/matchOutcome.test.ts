import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { fateAt, matchOutcome, rankingRows, type OutcomeInput } from "../../../lib/cup/table/matchOutcome";

import { ME, RESULT, seatsOf } from "./messages";
import { keyOf } from "../../publicKey";

const FINAL_STAGE: cup.Stage = cup.plan(9)[1]!;
const BASE: OutcomeInput = {
  result: RESULT,
  viewerId: ME,
  final: false,
  fate: null,
  race: null,
  next: FINAL_STAGE,
  minutes: 12,
  prizes: [190_000, 95_000, 57_000, 38_000]
};

describe("what a finished match means to the one who looks", () => {
  it("goes on to the next stage, with about how long until it", () => {
    expect(matchOutcome({ ...BASE, fate: "through" })).toEqual({ kind: "through", place: 1, next: FINAL_STAGE, minutes: 12 });
  });

  it("waits in the runners-up race, with the place in it when known", () => {
    expect(matchOutcome({ ...BASE, viewerId: keyOf("u-cids"), fate: "race", race: { place: 2, lucky: 1, live: 3 } })).toEqual({
      kind: "race",
      place: 2,
      race: { place: 2, lucky: 1, live: 3 }
    });
  });

  it("is out", () => {
    expect(matchOutcome({ ...BASE, viewerId: keyOf("u-aleks"), fate: "out" })).toEqual({ kind: "out", place: 3 });
  });

  it("gives the place and the prize in the final", () => {
    expect(matchOutcome({ ...BASE, viewerId: keyOf("u-cids"), final: true, next: null })).toEqual({ kind: "final", place: 2, prize: 95_000 });
  });

  it("gives only the place while where the player goes is not known yet", () => {
    expect(matchOutcome(BASE)).toEqual({ kind: "done", place: 1 });
  });

  it("names the champion of a final for one who watched it", () => {
    expect(matchOutcome({ ...BASE, viewerId: null, final: true })).toEqual({ kind: "watched", winnerSeat: 0, final: true });
    expect(matchOutcome({ ...BASE, viewerId: keyOf("u-stranger") })).toEqual({ kind: "watched", winnerSeat: 0, final: false });
    const botFirst: cup.TableResultView = { ranking: [RESULT.ranking[1]!, RESULT.ranking[0]!, RESULT.ranking[2]!, RESULT.ranking[3]!] };
    expect(matchOutcome({ ...BASE, result: botFirst, viewerId: null, final: true })).toEqual({ kind: "watched", winnerSeat: 0, final: true });
  });
});

describe("the ranking of a finished table", () => {
  it("lists the seats best first with the frozen names, the bot without a place", () => {
    expect(rankingRows(RESULT, seatsOf(), "Bot", ME, null)).toEqual([
      { seat: 0, place: 1, name: "Marta", points: 140, mine: true, prize: null },
      { seat: 1, place: null, name: "Bot", points: 120, mine: false, prize: null },
      { seat: 3, place: 2, name: "Cids", points: 90, mine: false, prize: null },
      { seat: 2, place: 3, name: "Aleks77", points: 40, mine: false, prize: null }
    ]);
  });

  it("gives each place its prize in the final, and a bot none", () => {
    const rows = rankingRows(RESULT, seatsOf(), "Bot", ME, [190_000, 95_000, 57_000, 38_000]);
    expect(rows.map((row) => row.prize)).toEqual([190_000, null, 95_000, 57_000]);
  });
});

describe("where the viewer goes from the table on the screen", () => {
  const topic = (cupId: string, f?: cup.Fate) =>
    ({
      cupId,
      stage: 0,
      tables: [
        { no: 1, st: "play", r: 3, w: 0, s: [{ p: 4, pts: 0 }] },
        { no: 2, st: "done", r: 7, w: 0, s: [{ p: 0, pts: 130 }, { p: 1, pts: 105, pl: 1, ...(f === undefined ? {} : { f }) }] }
      ]
    }) as unknown as cup.StageTopic;

  it("is the fate the stage gives that table's seat, also after the account was seated at the next stage", () => {
    expect(fateAt(topic("cup-2026-W53", "through"), "cup-2026-W53", 2, 1)).toBe("through");
  });

  it("is not known before the stage says, for another cup, or for a table it does not list", () => {
    expect(fateAt(topic("cup-2026-W53"), "cup-2026-W53", 2, 1)).toBeNull();
    expect(fateAt(topic("cup-2026-W52", "through"), "cup-2026-W53", 2, 1)).toBeNull();
    expect(fateAt(topic("cup-2026-W53", "through"), "cup-2026-W53", 3, 1)).toBeNull();
    expect(fateAt(null, "cup-2026-W53", 2, 1)).toBeNull();
  });
});
