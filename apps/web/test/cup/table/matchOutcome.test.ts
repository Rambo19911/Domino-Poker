import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { matchOutcome, rankingRows, type OutcomeInput } from "../../../lib/cup/table/matchOutcome";

import { ME, RESULT, seatsOf } from "./messages";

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
    expect(matchOutcome({ ...BASE, viewerId: "u-cids", fate: "race", race: { place: 2, lucky: 1, live: 3 } })).toEqual({
      kind: "race",
      place: 2,
      race: { place: 2, lucky: 1, live: 3 }
    });
  });

  it("is out", () => {
    expect(matchOutcome({ ...BASE, viewerId: "u-aleks", fate: "out" })).toEqual({ kind: "out", place: 3 });
  });

  it("gives the place and the prize in the final", () => {
    expect(matchOutcome({ ...BASE, viewerId: "u-cids", final: true, next: null })).toEqual({ kind: "final", place: 2, prize: 95_000 });
  });

  it("gives only the place while where the player goes is not known yet", () => {
    expect(matchOutcome(BASE)).toEqual({ kind: "done", place: 1 });
  });

  it("names the champion of a final for one who watched it", () => {
    expect(matchOutcome({ ...BASE, viewerId: null, final: true })).toEqual({ kind: "watched", winnerSeat: 0, final: true });
    expect(matchOutcome({ ...BASE, viewerId: "u-stranger" })).toEqual({ kind: "watched", winnerSeat: 0, final: false });
  });
});

describe("the ranking of a finished table", () => {
  it("lists the seats best first with the frozen names, the bot without a place", () => {
    expect(rankingRows(RESULT, seatsOf(), "Bot", ME)).toEqual([
      { seat: 0, place: 1, name: "Marta", points: 140, mine: true },
      { seat: 1, place: null, name: "Bot", points: 120, mine: false },
      { seat: 3, place: 2, name: "Cids", points: 90, mine: false },
      { seat: 2, place: 3, name: "Aleks77", points: 40, mine: false }
    ]);
  });
});
