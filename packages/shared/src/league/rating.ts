/**
 * The personal rating, by the Elo method: a win brings the more the less it was expected.
 *
 * Everybody counts with the rating they began the week with. So what a game moves does not depend
 * on the others of the week: neither their order nor two that end at the same moment change what
 * comes out, and a closing that broke off and begins again gives the same.
 */
import type { LeagueEntry } from "./closing.js";
import { RATING_CONFIG } from "./config.js";

/** The parts of a point that are kept: in whole points a win over three much weaker people would often be none. */
const PARTS = 1_000;

/**
 * What is kept of a person for each week in which something could move the rating.
 *
 * The two sums stand here as they came, beyond the limit of the week too. Only `ratingOf` applies
 * it, so nothing that is added can pass it.
 */
export interface RatingWeek {
  readonly userId: string;
  /** As `weekOf` names it. */
  readonly week: string;
  /** The rating the week began with, in whole points. The week does not change it. */
  readonly before: number;
  /** What the online games have moved, each of them once, in thousandths of a point. */
  readonly online: number;
  /** What the group of the league has moved, in thousandths of a point; 0 until the week is closed. */
  readonly league: number;
}

/** Somebody who sat at an online game as it began. */
export interface RatedSeat {
  readonly rating: RatingWeek;
  /** From 1, equal ones share it; `null`: has left the game, and stands below everybody who stayed. */
  readonly place: number | null;
}

/** Somebody's week in a group of the league. The marked bots are not among them. */
export interface RatedMate extends Pick<LeagueEntry, "days" | "points"> {
  readonly rating: RatingWeek;
}

/** The rating a player sees, always a whole number. `kept` is the row of the latest week. */
export function ratingOf(kept: RatingWeek | undefined): number {
  if (kept === undefined) return RATING_CONFIG.start;
  const moved = (kept.online + kept.league) / PARTS;
  return kept.before + Math.round(Math.max(-RATING_CONFIG.weekLimit, Math.min(moved, RATING_CONFIG.weekLimit)));
}

/**
 * The row that something of `week` goes into. `last` is the latest one of this person. A new one
 * may only be begun when the week of `last` is closed, for it begins with what that one ended with.
 *
 * What comes late, when the person is already in a later week, counts there.
 */
export function ratingInWeek(userId: string, week: string, last: RatingWeek | undefined): RatingWeek {
  if (last !== undefined && last.week >= week) return last;
  return { userId, week, before: ratingOf(last), online: 0, league: 0 };
}

/**
 * The rows after an online game, in the order of the seats. The game is added to what is given: so
 * the rows are held from reading to writing, and that the match has counted is written with them.
 */
export function ratingAfterGame(seats: readonly RatedSeat[]): RatingWeek[] {
  const moves = movesOf(
    seats.map(({ rating, place }) => ({ rating: rating.before, score: place === null ? -Infinity : -place })),
    RATING_CONFIG.gameFactor
  );
  return seats.map(({ rating }, index) => ({ ...rating, online: rating.online + moves[index]! }));
}

/**
 * The rows after the week of one group. Who has finished no game was not there: their rating stays,
 * nobody has beaten them, and they are left out here.
 */
export function ratingAfterWeek(group: readonly RatedMate[]): RatingWeek[] {
  const played = group.filter(({ days }) => days > 0);
  const moves = movesOf(
    played.map(({ rating, points }) => ({ rating: rating.before, score: points })),
    // Somebody alone has nobody to be compared with, and nothing moves.
    RATING_CONFIG.leagueFactor / (played.length - 1)
  );
  return played.map(({ rating }, index) => ({ ...rating, league: moves[index]! }));
}

/** Somebody among those who are compared: the higher score has won. */
interface Side {
  readonly rating: number;
  readonly score: number;
}

/** What each moves against all the others together, when so many points are at stake with each of them. */
function movesOf(sides: readonly Side[], stake: number): number[] {
  return sides.map((own) => sides.reduce((sum, other) => (other === own ? sum : sum + wonFrom(own, other, stake)), 0));
}

/** Cut off towards 0 from both sides alike: so one wins to the last part what the other loses. */
function wonFrom(own: Side, other: Side, stake: number): number {
  const result = own.score === other.score ? 0.5 : Number(own.score > other.score);
  const expected = 1 / (1 + 10 ** ((other.rating - own.rating) / RATING_CONFIG.scale));
  return Math.trunc(stake * PARTS * (result - expected));
}
