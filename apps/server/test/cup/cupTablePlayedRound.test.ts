import { playedRoundSchema, type PlayedRound } from "@domino-poker/analyst/playedRound";
import { describe, expect, it } from "vitest";

import { act, expectedDeal, openTable, playOut, playWith, restoreTable, TIMED_OUT, turnOf, userAt, type World } from "./tableWorld.js";

/** What a table hands out of each round to be judged: it comes with the round's end, and says who chose what themselves. */

const over = (world: World, rounds: number) => (): boolean => world.played.length === rounds;
/** "seat: choices" of each person of the round, the bid as 0. */
const own = (round: PlayedRound | undefined): string[] => (round?.people ?? []).map((person) => `${person.seat}: ${person.own.join("")}`).sort();
/** The clock runs until the turn of `userId` is open, and everybody else acts. */
const untilTurnOf = (world: World, userId: string, others: readonly string[]): void =>
  playWith(world, others, () => {
    const turn = turnOf(world);
    return turn !== undefined && userAt(world, turn.seat) === userId;
  });

describe("a round of a cup table, handed out to be judged", () => {
  it("comes with the end of each round, the last one too, and nothing of a round that plays comes before", () => {
    const world = openTable();
    let ends = 0;
    playWith(world, ["ann", "ben", "cid", "dan"], () => {
      ends = world.checkpoints.length + world.results.length;
      expect(world.played).toHaveLength(ends);
      return world.table.state() === "complete";
    });
    expect(ends).toBe(3);
    for (const [index, round] of world.played.entries()) {
      expect(playedRoundSchema.parse(round)).toEqual(round);
      expect(own(round)).toEqual(["0: 01234567", "1: 01234567", "2: 01234567", "3: 01234567"]);
      const deal = expectedDeal(world.input, index + 1);
      for (const { seat, hand } of round!.people) {
        const dealt = deal.slice(seat * 7, seat * 7 + 7).map(({ side1, side2 }) => `${side1}${side2}`);
        expect(hand.match(/../gu)!.sort()).toEqual(dealt.sort());
      }
    }
  });

  it("says nothing of a bot, of the clock's moves and of a seat the autopilot plays", () => {
    const world = openTable({ people: ["ann", "ben", null, "dan"] });
    playWith(world, ["ann", "ben"], over(world, 2));
    expect(world.played.map(own)).toEqual([["0: 01234567", "1: 01234567"], ["0: 01234567", "1: 01234567"]]);
  });

  it("a turn that ran out is not the person's, the next one is", () => {
    const world = openTable();
    const others = ["ben", "cid", "dan"];
    untilTurnOf(world, "ann", others);
    act(world, "ann");
    untilTurnOf(world, "ann", others);
    world.clock.advance(TIMED_OUT);
    playWith(world, ["ann", ...others], over(world, 1));
    expect(own(world.played[0])).toContain("0: 0234567");
  });

  it("whoever takes the seat back from the autopilot is there from their own next choice on", () => {
    const world = openTable();
    const others = ["ben", "cid", "dan"];
    playWith(world, others, () => world.table.publicView().game.completedTricks.length === 4);
    world.table.resumeControl("ann");
    playWith(world, ["ann", ...others], over(world, 1));
    const ann = world.played[0]!.people.find(({ seat }) => seat === 0)!;
    expect(ann.own.length).toBeGreaterThan(0);
    expect(Math.min(...ann.own)).toBeGreaterThanOrEqual(5);
    playWith(world, ["ann", ...others], over(world, 2));
    expect(own(world.played[1])).toContain("0: 01234567");
  });

  it("is nothing where nobody chose anything", () => {
    const world = openTable();
    playOut(world);
    expect(world.played).toEqual([undefined, undefined, undefined]);
  });

  it("a round that is dealt anew after a restart holds only what was chosen in it", () => {
    const first = openTable();
    playWith(first, ["ann"], over(first, 1));
    playWith(first, ["ann"], () => first.table.publicView().game.completedTricks.length === 3 && first.table.publicView().game.currentRound === 2);

    const again = restoreTable(JSON.stringify(first.checkpoints[0]), { dealAttempt: 1 });
    playWith(again, ["ben"], over(again, 1));
    expect(own(again.played[0])).toEqual(["1: 01234567"]);
  });

  it("a refused choice and a press with Crystal Eye are none; what the press opened is told with the choices after it", () => {
    const world = openTable({ eyeTeams: [1, null, null, null], lightningSeats: [] });
    untilTurnOf(world, "ann", ["ben", "cid", "dan"]);
    const { turnId } = turnOf(world)!;
    expect(world.table.command("ann", { type: "bid", requestId: "wrong", turnId, bid: 9 }).ok).toBe(false);
    expect(world.table.command("ann", { type: "eye", requestId: "press", turnId, seat: 1, back: 0 }).ok).toBe(true);
    playWith(world, ["ann", "ben", "cid", "dan"], over(world, 1));
    const people = world.played[0]!.people;
    expect(own(world.played[0])).toContain("0: 01234567");
    expect(people.find(({ seat }) => seat === 0)!.eyeTiles).toMatch(/^bid:1\d\d$/u);
    expect(people.filter(({ eyeTiles }) => eyeTiles !== undefined)).toHaveLength(1);
  });
});
