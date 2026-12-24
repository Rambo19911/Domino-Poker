import { classic } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { leaderboardView, STANDINGS_GAMES, standingsWords, statsView } from "../../lib/classic/standingsView";
import { classicTexts } from "../../lib/classic/texts";
import { fivesTexts } from "../../lib/fives/texts";
import { getAppStrings } from "../../lib/i18n";

/** What Classic Domino's leaderboard and a person's statistics say, in the screen's words. */

const t = getAppStrings("en");
const ct = classicTexts("en");
const MIN = classic.CLASSIC_LEADERBOARD_MIN_GAMES;

const entry = (rank: number, displayName: string, wins: number, games: number): classic.ClassicLeaderboardEntry => ({
  rank,
  publicKey: null,
  displayName,
  avatar: "avatar-01",
  games,
  wins,
  winRate: wins / games
});
const statsOf = (over: Partial<classic.ClassicStats> = {}): classic.ClassicStats => ({
  games: 14,
  wins: 5,
  winRate: 5 / 14,
  points: 2310,
  roundsWon: 41,
  places: [5, 4, 2, 1],
  rated: { games: 6, wins: 3 },
  ...over
});

describe("the game the numbers are of", () => {
  it("is Classic Domino or All Fives, each by the name it has in every language", () => {
    expect(STANDINGS_GAMES.map(({ id, label }) => `${id}: ${label}`)).toEqual(["classic: Classic Domino", "fives: All Fives"]);
  });

  it.each(["en", "lv", "de"] as const)("has its own name, title and lead sentence (%s)", (locale) => {
    const classicWords = classicTexts(locale);
    const fivesWords = fivesTexts(locale);
    expect(standingsWords("classic", locale)).toEqual({ name: "Classic Domino", title: classicWords("lbTitle"), lead: classicWords("statsLead") });
    expect(standingsWords("fives", locale)).toEqual({ name: "All Fives", title: fivesWords("lbTitle"), lead: fivesWords("statsLead") });
  });
});

describe("the leaderboard", () => {
  it("always says how the rating is counted and how many rated games it takes", () => {
    for (const rows of [[], [entry(1, "Anna", 9, 12)]]) {
      expect(leaderboardView(rows, null, ct).rule).toBe(ct("lbRule", { min: MIN }));
    }
    expect(ct("lbRule", { min: MIN })).toContain(String(MIN));
  });

  it("says plainly why an empty table is empty", () => {
    const view = leaderboardView([], null, ct);
    expect(view.rows).toEqual([]);
    expect(view.empty).toBe(ct("lbEmpty"));
  });

  it("shows each row's place, name, rated wins and games, and the rating as a whole percent", () => {
    const view = leaderboardView([entry(1, "Anna", 9, 12), entry(2, "Ben", 2, 11)], null, ct);
    expect(view.empty).toBeNull();
    expect(view.rows.map((row) => [row.rank, row.name, row.wins, row.games, row.rating, row.own])).toEqual([
      [1, "Anna", 9, 12, "75%", false],
      [2, "Ben", 2, 11, "18%", false]
    ]);
  });

  it("marks the signed-in player's own row", () => {
    const view = leaderboardView([entry(1, "Anna", 9, 12), entry(2, "Ben", 2, 11)], { name: "Ben", stats: statsOf({ rated: { games: 11, wins: 2 } }) }, ct);
    expect(view.rows.map((row) => row.own)).toEqual([false, true]);
    expect(view.yours).toBeNull();
  });

  it("tells a signed-in player who is not on it yet how many rated games they have and need", () => {
    const view = leaderboardView([entry(1, "Anna", 9, 12)], { name: "Ben", stats: statsOf({ rated: { games: 6, wins: 3 } }) }, ct);
    expect(view.yours).toBe(ct("lbYours", { count: 6, min: MIN }));
    expect(leaderboardView([], { name: "Ben", stats: statsOf({ games: 0, wins: 0, winRate: 0, places: [0, 0, 0, 0], rated: { games: 0, wins: 0 } }) }, ct).yours).toBe(
      ct("lbYours", { count: 0, min: MIN })
    );
  });

  it("says nothing of their games to a guest, to one whose numbers did not come, or to one with enough games", () => {
    expect(leaderboardView([], null, ct).yours).toBeNull();
    expect(leaderboardView([], { name: "Ben", stats: null }, ct).yours).toBeNull();
    expect(leaderboardView([], { name: "Ben", stats: statsOf({ rated: { games: MIN, wins: 1 } }) }, ct).yours).toBeNull();
  });
});

describe("a person's statistics", () => {
  it("show the games, the wins, the win rate, the points and the rounds", () => {
    expect(statsView(statsOf(), t, ct).totals).toEqual([
      [t.statsGames, "14"],
      [t.statsWins, "5"],
      [t.statsWinRate, "36%"],
      [ct("statPoints"), "2310"],
      [ct("statRounds"), "41"]
    ]);
  });

  it("show the four places and the games left early, which have no place", () => {
    expect(statsView(statsOf(), t, ct).places).toEqual([
      [t.statsPlace1, "5"],
      [t.statsPlace2, "4"],
      [t.statsPlace3, "2"],
      [t.statsPlace4, "1"],
      [ct("statLeft"), "2"]
    ]);
    expect(statsView(statsOf({ games: 12 }), t, ct).places.at(-1)).toEqual([ct("statLeft"), "0"]);
  });

  it("show the rated games apart, with their own win rate", () => {
    expect(statsView(statsOf(), t, ct).rated).toEqual([
      [t.statsGames, "6"],
      [t.statsWins, "3"],
      [t.statsWinRate, "50%"]
    ]);
    expect(statsView(statsOf({ rated: { games: 0, wins: 0 } }), t, ct).rated.at(-1)).toEqual([t.statsWinRate, "0%"]);
  });

  it("say how many rated games are still needed for the leaderboard, or that there are enough", () => {
    expect(statsView(statsOf(), t, ct).ratedNote).toBe(ct("statRatedNeed", { count: MIN - 6 }));
    expect(statsView(statsOf({ rated: { games: MIN - 1, wins: 0 } }), t, ct).ratedNote).toBe(ct("statRatedNeed", { count: 1 }));
    expect(statsView(statsOf({ rated: { games: MIN, wins: 4 } }), t, ct).ratedNote).toBe(ct("statRatedOn"));
    expect(statsView(statsOf({ games: 40, rated: { games: 31, wins: 4 } }), t, ct).ratedNote).toBe(ct("statRatedOn"));
  });
});
