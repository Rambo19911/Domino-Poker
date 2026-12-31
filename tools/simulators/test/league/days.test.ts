import { autoChooser, playToEnd, sha256, type Chooser } from "@domino-poker/core/multiplayer";
import { league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { playDay, playTable } from "../../src/league/days";
import { collector, thinker, withSlips } from "../../src/league/people";
import { createSimulationRng } from "../../src/random";

const SERVER = ["server", "server", "server", "server"] as const;

describe("a day of the league", () => {
  it("is played on tiles of its own, by the rounds and dealers of the league", async () => {
    const days = [0, 1, 2, 3, 4, 5];
    const points = await Promise.all(days.map((nth) => playDay("server", nth)));
    expect(new Set(points).size).toBeGreaterThan(3);

    const seed = sha256(new TextEncoder().encode("league-weeks|0"));
    const asInTheLeague = await playToEnd(
      { gameId: "g", seed: league.daySeed(seed, "20270106"), numberOfRounds: 7, dealers: league.dayDealers(seed, "20270106") },
      [autoChooser, autoChooser, autoChooser, autoChooser]
    );
    expect(points[2]).toBe(asInTheLeague.coreState.players[0]!.totalScore);
  });

  it("gives the same points when it is played again, slips included", async () => {
    expect(await playDay("newcomer", 5)).toBe(await playDay("newcomer", 5));
  });

  it("seats four people one further each day, and gives their points in the order they were named", async () => {
    // The first seat is the one a person of the league has: of these four another one sits there each day.
    for (const [nth, first] of [[0, 0], [1, 3], [2, 2], [3, 1], [4, 0]] as const) {
      expect((await playTable(SERVER, nth))[first]).toBe(await playDay("server", nth));
    }
  });
});

/** The bids and tiles of the player in the first seat. */
async function roundOf(player: Chooser): Promise<string> {
  const { coreState } = await playToEnd({ gameId: "g", seed: "people", numberOfRounds: 1 }, [player, autoChooser, autoChooser, autoChooser]);
  const tiles = coreState.completedTricks.flat().filter(({ playerIndex }) => playerIndex === 0);
  return `${coreState.players[0]!.bid}: ${tiles.map(({ tile }) => `${tile.side1}${tile.side2}`).join(" ")}`;
}

describe("a person", () => {
  it("without slips is the bot itself, and one who always slips bids one off", async () => {
    const rng = () => createSimulationRng("slips");
    const bot = await roundOf(autoChooser);
    expect(await roundOf(withSlips(autoChooser, 0, rng()))).toBe(bot);
    const slipped = await roundOf(withSlips(autoChooser, 1, rng()));
    expect(Math.abs(Number.parseInt(slipped, 10) - Number.parseInt(bot, 10))).toBe(1);
  });

  it("who slips plays any tile that the rules allow, without thinking", async () => {
    const thinksNever: Chooser = { ...autoChooser, move: () => { throw new Error("was asked"); } };
    const slipped = await roundOf(withSlips(thinksNever, 1, createSimulationRng("slips")));
    expect(slipped.split(" ")).toHaveLength(8);
  });

  it.each([
    ["who thinks by chance of their own", thinker],
    ["who is after points", collector]
  ])("%s plays by the rules, and the same way with the same chance", async (_, make) => {
    const round = () => roundOf(make(20, 100, createSimulationRng("person")));
    const played = await round();
    expect(played.split(" ")).toHaveLength(8);
    expect(await round()).toBe(played);
  });
});
