/** One level of the league. */
export interface LeagueLevel {
  /** The domino tile it is named after. */
  readonly tile: string;
  /** From so many points in a week on one goes up; `null`: this is the top. */
  readonly up: number | null;
  /** Below so many points in a week one goes down; `null`: nobody falls from here. */
  readonly down: number | null;
}

/** From the lowest to the highest: two doubles, then the trumps from the weakest to the strongest. */
export const LEAGUE_LEVELS: readonly LeagueLevel[] = [
  { tile: "2-2", up: 150, down: null },
  { tile: "6-6", up: 300, down: null },
  { tile: "1-0", up: 450, down: 150 },
  { tile: "1-2", up: 600, down: 300 },
  { tile: "1-3", up: 700, down: 450 },
  { tile: "1-4", up: 800, down: 550 },
  { tile: "1-5", up: 900, down: 650 },
  { tile: "1-6", up: 1_000, down: 750 },
  { tile: "1-1", up: 1_050, down: 800 },
  { tile: "0-0", up: null, down: 850 }
];

/** The other numbers of the weekly league. The coins of a level are `leagueReward`. */
export const LEAGUE_CONFIG = {
  /** A day's game: its rounds, and the server's bots at the table. */
  rounds: 7,
  bots: 3,
  /**
   * What a day's points start from: own points are added, those of the club bot are taken off. With
   * this one a newcomer comes to some 88 a day against Medium and a strong player to some 135, as
   * from `serverBotBase` against the server's own bot. It is measured: `npm run simulate:league`.
   */
  base: 135,
  /** The same for a day on which the server's own, weaker bot had to stand in for the club bot. */
  serverBotBase: 100,
  /** The club bot is Medium below this level, and Epic from it on. */
  epicFrom: 6,
  groupSize: 25,
  /** A level with fewer players shares its groups with a neighbour. */
  joinBelow: 10,
  /** Levels with different club bots share a group only when one side would have fewer players than this. */
  joinAcrossBelow: 4,
  /** In a group of so many players only the best `bestUp` of those with enough points go up. */
  limitedFrom: 20,
  bestUp: 5,
  /** So many levels at the most does one absence cost, however many weeks it lasts. */
  absenceFalls: 2,
  /** Each finished day of a week brings an equal part of the prize, and so many days the whole of it. */
  prizeDays: 5
} as const;

/** The personal rating, which moves after a week of the league and after online games. */
export const RATING_CONFIG = {
  start: 1_000,
  /** It moves by so much in a week at the most, both ways. */
  weekLimit: 40,
  /** What the difference between the result and the expected one is multiplied by: a week of the league, and an online game against each of the others. */
  leagueFactor: 40,
  /** Measured by `npm run simulate:league`: with 8 who plays 20 games a week stood at `weekLimit` in four weeks of ten, and what they played after it was not seen. */
  gameFactor: 4,
  /** Who is so far ahead of somebody is expected to win ten times as often. */
  scale: 400
} as const;
