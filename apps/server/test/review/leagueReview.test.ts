import { roundsOf } from "@domino-poker/analyst/rounds";
import { standingBefore } from "@domino-poker/analyst/standing";
import type { MatchReview } from "@domino-poker/shared";
import { beforeAll, describe, expect, it } from "vitest";

import { LeagueReviews, reviewOfRun } from "../../src/league/LeagueReviews.js";
import type { LeagueDay, PastGame } from "../../src/league/LeagueStore.js";
import type { LeagueTableView } from "../../src/league/LeagueTable.js";
import { DAY, HELPED_RUN, NEW_RUN, RunInMemory } from "../league/tableWorld.js";
import { playLeagueGame, type PlayedLeagueGame } from "./leagueGame.js";

type Play = LeagueTableView["currentTrick"][number];
const moveOf = ({ tile, declaredNumber }: Pick<Play, "tile" | "declaredNumber">) => ({ tile, ...(declaredNumber === undefined ? {} : { declaredNumber }) });
const playsIn = ({ completedTricks, currentTrick }: LeagueTableView) => [...completedTricks.flat(), ...currentTrick].map((play) => ({ seat: play.playerIndex, ...moveOf(play) }));

/** What the person had before their eyes as they chose a tile, in the words of a review. */
const seenIn = (view: LeagueTableView): Omit<MatchReview["decisions"][number], "legal" | "played"> => ({
  round: view.currentRound,
  trick: view.completedTricks.length + 1,
  hand: [...view.hand],
  table: playsIn(view),
  bids: view.players.map(({ bid }) => bid) as [number, number, number, number],
  tricksWon: view.players.map(({ tricksWon }) => tricksWon) as [number, number, number, number],
  revealed: [...(view.revealed ?? []), ...(view.eyeTiles ?? [])].map(({ seat, tile }) => ({ seat, tile }))
});

/** Other tiles and other dealers for each; in the last two the person has neither Lightning nor the Eye. */
const GAMES = [0, 1, 2, 3].map((nr) => {
  const game: LeagueDay = { ...DAY, seed: nr.toString(16).padStart(64, "abcd"), dealers: Array.from({ length: 7 }, (_, round) => (nr + 3 * round) % 4) };
  return { game, start: nr < 2 ? HELPED_RUN : NEW_RUN };
});

describe("the review of a league game", () => {
  let played: readonly (PlayedLeagueGame & { readonly game: LeagueDay })[];
  beforeAll(async () => {
    played = await Promise.all(GAMES.map(async ({ game, start }) => ({ game, ...(await playLeagueGame(new RunInMemory(start), game)) })));
  }, 60_000);

  it("is the game as it was played: each tile with what the person saw, each round to its end, and the same points", () => {
    for (const { run, game, turns, ends } of played) {
      const review = reviewOfRun({ run, game }, "Marta");
      expect(review).toMatchObject({ rounds: 7, seat: 0, names: ["Marta", null, null, null] });

      const chosen = turns.filter(({ phase }) => phase === "playing");
      expect(chosen).toHaveLength(49);
      expect(review.decisions.map(({ legal: _legal, played: _played, ...seen }) => seen)).toEqual(chosen.map(seenIn));
      expect(review.playedRounds!.map(({ round, ownBid, plays }) => ({ round, ownBid, plays }))).toEqual(ends.map((view) => ({ round: view.currentRound, ownBid: true, plays: playsIn(view) })));

      const rounds = roundsOf(review);
      expect(rounds.map(({ lead }) => lead)).toEqual(game.dealers);
      expect(rounds.reduce((sum, { end }) => sum + end!.points, 0)).toBe(run.points);
    }
  });

  it("is judged by its points to the end: the Analyst knows it for a game of the league, and asks for no place", () => {
    for (const { run, game, ends } of played) {
      const review = reviewOfRun({ run, game }, "Marta");
      expect([6, 7].map((round) => standingBefore(review, round))).toEqual([undefined, undefined]);
      // The very same rounds in a room.
      const inRoom = standingBefore({ ...review, matchId: "room-1" }, 7);
      expect(inRoom).toEqual({ totals: ends[5]!.players.map(({ totalScore }) => totalScore), roundsLeft: 0 });
    }
  });

  it("tells what the person opened with Crystal Eye, and when", () => {
    for (const { run, game, turns } of played) {
      const opened = reviewOfRun({ run, game }, "Marta").playedRounds!.flatMap(({ round, eyeTiles = [] }) => eyeTiles.map((one) => ({ round, ...one })));
      const pressed = turns.flatMap((view) => {
        const before = turns.find((one) => one.currentRound === view.currentRound && one.eyeTiles !== undefined);
        const after = view.phase === "bidding" ? null : playsIn(view).length;
        return before === view ? view.eyeTiles!.map(({ seat, tile }) => ({ round: view.currentRound, seat, tile, after })) : [];
      });
      expect(opened).toEqual(pressed);
      expect(opened.length).toBe(run.eye ? 7 : 0);
    }
  });

  it("is refused where the run does not end as it is kept, and the log says no more than its day", async () => {
    const { run, game, ends } = played[0]!;
    const afterSixRounds = ends[5]!.players[0]!.totalScore;
    const spoiled: Readonly<Record<string, PastGame>> = {
      points: { run: { ...run, points: run.points + 1 }, game },
      dealers: { run, game: { ...game, dealers: [...game.dealers.slice(1), game.dealers[0]!] } },
      cut: { run: { ...run, actions: run.actions.slice(0, -8) }, game },
      unfinished: { run: { ...run, actions: run.actions.slice(0, -8), points: afterSixRounds }, game },
      word: { run: { ...run, actions: [...run.actions.slice(0, -1), "secret-word"] }, game }
    };
    const logs: string[] = [];
    const reviews = new LeagueReviews({ store: { finishedRuns: async () => [], pastGame: async (userId) => spoiled[userId] ?? { run, game } }, clock: () => 0, log: (line) => logs.push(line) });
    for (const fault of Object.keys(spoiled)) expect(await reviews.review(DAY.day, fault, "Marta"), fault).toBeUndefined();
    expect(logs).toEqual(Object.keys(spoiled).map(() => `[review] a league game of ${DAY.day} cannot be read (Error)`));
    expect((await reviews.review(DAY.day, "whole", "Marta"))?.matchId).toBe(`league:${DAY.day}`);
  });

  it("can be asked for from the first moment of the day after", async () => {
    const midnight = Date.UTC(2027, 0, 12);
    const runs = [{ day: "20270111", points: -5, finishedAt: midnight - 1 }];
    const at = async (now: number) => {
      const store = { finishedRuns: async (_userId: string, limit: number) => runs.slice(0, limit), pastGame: async () => undefined };
      return (await new LeagueReviews({ store, clock: () => now }).recent("ann", 5)).map(({ isDayOver }) => isDayOver);
    };
    expect([await at(midnight - 1), await at(midnight)]).toEqual([[false], [true]]);
  });
});
