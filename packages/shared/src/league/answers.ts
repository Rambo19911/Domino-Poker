/**
 * What the league tells a page over HTTP, all with a bearer token but for a player's card, which a guest may ask for too. The day's game itself goes over the games' socket
 * (`protocol.ts`); after each `LEAGUE_OVER` the page reads the first two again.
 *
 *   GET  /league/me             `myLeagueSchema`       the own level, week and day
 *   GET  /league/group          `leagueGroupSchema`    the own group of this week, from the first game of the week on
 *   GET  /league/player/<key>   `leaguePlayerSchema`   what the asker may know of a player
 *   GET  /league/rating?match=  `gameRatingSchema`     how a game in a room of Domino Poker has moved the own rating
 *   POST /league/seen           `sawWeekSchema`        `sawAnswerSchema`: the page has shown `closed` of `/league/me`
 *
 * What is refused comes as `{ error }`: 400 `invalid_input`, 401 `unauthorized`, 404 `not_found`, 429 `rate_limited`.
 * All of it is answered while the league is switched off too: a game that has begun is finished then, and its day is read.
 *
 * The server sends its answers through these, so a field that is not named here never leaves it. What the others and the
 * bots have had today is told once the own game of today is over, and is in no sum, place or order before.
 */
import { z } from "zod";

import { listLookSchema } from "../loadout.js";
import { personSchema } from "../social/people.js";
import { moment } from "../social/reading.js";
import { MARKED_BOTS } from "./groups.js";

/** `yyyymmdd` in UTC, as `dayOf` and `weekOf` name them. */
const day = z.string().regex(/^\d{8}$/u);
const week = day;
const level = z.int().min(1);
/** Points of days, which are never below 0. Those of a game alone may be. */
const points = z.int().nonnegative();
const place = z.int().min(1);

/** One of the seven days of the week, for the player. */
export const leagueDaySchema = z.discriminatedUnion("state", [
  /** It has not begun. */
  z.object({ day, state: z.literal("ahead") }),
  /** Today: the game can be begun. */
  z.object({ day, state: z.literal("open") }),
  /** Today: the league is switched off, and the game was not begun before. */
  z.object({ day, state: z.literal("off") }),
  /** Today: the game waits in this round. */
  z.object({ day, state: z.literal("playing"), round: z.int().min(1) }),
  /** Finished with `mine` points; the club bot has yet to play. `LEAGUE_OVER` comes once more when it has. */
  z.object({ day, state: z.literal("counting"), mine: z.int() }),
  /** `points` are `base + mine - club`, but never below 0. `sum` is `null` when the server's own bot stood in for the club bot: then only the points are shown. */
  z.object({
    day,
    state: z.literal("counted"),
    points,
    sum: z.object({ base: z.int(), mine: z.int(), bot: z.enum(MARKED_BOTS), club: z.int() }).nullable()
  }),
  /** Over, and no game of it was finished. */
  z.object({ day, state: z.literal("missed") })
]);
export type LeagueDayState = z.infer<typeof leagueDaySchema>;

/** `earned` coins for `done` days; `whole` coins for `days` of them. More days than that bring no more. */
const prize = z.object({ done: z.int().nonnegative(), days: z.int().min(1), earned: z.int().nonnegative(), whole: z.int().nonnegative() });

/** One of the two numbers of a level that count: so many points are needed, and so many of them the player still lacks. */
const goal = z.object({ at: points, missing: points });

/** The rating after something, and by how much that has moved it: what a player sees, in whole points and within the limit of the week. */
const ratingMove = z.object({ now: z.int(), change: z.int() });
export type RatingMove = z.infer<typeof ratingMove>;

/** What a week that is over was for the player. */
const weekResultSchema = z.object({
  week,
  /** The level of that week, and the one after it. */
  level,
  newLevel: level,
  /** `heldBack`: enough points to go up, but in a large group only the best `LEAGUE_CONFIG.bestUp` do. */
  outcome: z.enum(["up", "stayed", "heldBack", "down"]),
  place,
  people: z.int().min(1),
  /** The first of the group, with a game finished and with somebody else in it. */
  hasWon: z.boolean(),
  points,
  /** No earlier week had as many, and there was one. */
  isBest: z.boolean(),
  prize,
  /** The weeks that the player has ended on the highest level, with this one: 1 is the first time in their life. 0: this one was not such a week. */
  topWeeks: z.int().nonnegative(),
  /** After that week, and what the week has changed. `null`: nothing could. */
  rating: ratingMove.nullable()
});
export type LeagueWeekResult = z.infer<typeof weekResultSchema>;

const closedSchema = z.object({
  /** For `/league/seen`. */
  week,
  /** The last week the player had begun. `null`: it was seen already. */
  result: weekResultSchema.nullable(),
  /** The weeks since then in which they did not come, as far as they have not seen it, and what that has cost. `null`: nothing. */
  away: z.object({ weeks: z.int().min(1), from: level, to: level }).nullable()
});

export const myLeagueSchema = z.discriminatedUnion("status", [
  /** The week before is not closed yet, so nobody's level is known. The page asks again after a while. */
  z.object({ status: z.literal("counting") }),
  z.object({
    status: z.literal("open"),
    serverNow: moment,
    week,
    weekEndsAt: moment,
    today: day,
    dayEndsAt: moment,
    /** Of this week. Who has never played is on the first one. */
    level,
    bestLevel: level,
    /** Of all days that are counted by now. */
    points,
    /** The most points of a week that is over. `null`: there is none. */
    bestWeek: points.nullable(),
    /** `null` until the first game of the week is begun: the group is drawn then. */
    standing: z.object({ place, people: z.int().min(1) }).nullable(),
    /** `isLimited`: in a group as large as this one only the best `LEAGUE_CONFIG.bestUp` of those with enough points go up. `null` on the highest level. */
    up: goal.extend({ isLimited: z.boolean() }).nullable(),
    /** `null` where nobody goes down. */
    stay: goal.nullable(),
    /** Monday to Sunday. */
    days: z.array(leagueDaySchema).length(7),
    prize,
    /** What the player has not seen yet of the weeks that are over, on whatever device. */
    closed: closedSchema.nullable()
  })
]);
export type MyLeague = z.infer<typeof myLeagueSchema>;

/** What a row says of today. */
const todaySchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("notPlayed") }),
  /** Played, and that is all the player may know before their own game of today is over. */
  z.object({ state: z.literal("hidden") }),
  /** Finished; the club bot has yet to play. */
  z.object({ state: z.literal("counting") }),
  z.object({ state: z.literal("counted"), points })
]);
/** `points`: those of the week, with today's only where `today` tells them. */
const row = { today: todaySchema, points };

export const leagueRowSchema = z.discriminatedUnion("kind", [
  z.object({
    ...row,
    kind: z.literal("person"),
    player: personSchema,
    /** What they wear, as far as they have chosen something. Missing: that could not be read. */
    loadout: listLookSchema.optional().catch(undefined),
    level,
    /** Equal points share a place; the bots take none. */
    place,
    isMe: z.boolean(),
    /** They would go up if the week ended with what the player knows. In a group of several levels these are not always the first rows. */
    goesUp: z.boolean()
  }),
  /** One of the marked bots, measured as the player is: the one that is their club bot has the same points every day. */
  z.object({ ...row, kind: z.literal("bot"), bot: z.enum(MARKED_BOTS) })
]);
export type LeagueRow = z.infer<typeof leagueRowSchema>;

export const leagueGroupSchema = z.object({
  week,
  today: day,
  /** The most points first. Empty until the player has begun the first game of the week. */
  rows: z.array(leagueRowSchema)
});
export type LeagueGroupTable = z.infer<typeof leagueGroupSchema>;

/** So many weeks back goes the line of somebody's rating. */
export const RATING_LINE_WEEKS = 12;

export const leaguePlayerSchema = z.object({
  /** `null`: they have never played in the league. */
  league: z.object({ level, bestLevel: level }).nullable(),
  /** `weeks`: the rating after each of the last `RATING_LINE_WEEKS` in which something could move it, the earliest first. `null`: nothing ever has, or they keep their statistics to themselves and somebody else asks. */
  rating: z.object({ now: z.int(), weeks: z.array(z.object({ week, rating: z.int() })) }).nullable()
});
export type LeaguePlayerCard = z.infer<typeof leaguePlayerSchema>;

/**
 * `null`: the match has not moved the rating of who asks. It did not count, they did not play in it, there is none, or it ended on a
 * Monday before the week was closed and counts a little later. Which of these it is, is not said.
 */
export const gameRatingSchema = z.object({ rating: ratingMove.nullable() });
export type GameRating = z.infer<typeof gameRatingSchema>;

/** `week`: that of `closed`. What was closed since then stays to be seen. */
export const sawWeekSchema = z.strictObject({ week });
/** Also when there was nothing to see. */
export const sawAnswerSchema = z.object({ read: z.literal(true) });
