import type { MultiplayerRng } from "@domino-poker/core/multiplayer";
import { league } from "@domino-poker/shared";

import { pick } from "../random.js";
import { mean, sum, swingOf } from "./numbers.js";

const { LEAGUE_CONFIG, RATING_CONFIG, ratingAfterGame, ratingAfterWeek, ratingInWeek, ratingOf } = league;

export interface RatedStrength {
  /** The points of its online games. */
  readonly games: readonly number[];
  /** The points of its days in the league. */
  readonly days: readonly number[];
}

export interface RatedWorld {
  /** From the weakest. */
  readonly strengths: readonly RatedStrength[];
  /** So many people of each strength. */
  readonly each: number;
  readonly gamesAWeek: number;
  readonly gameFactor: number;
  /** Measured are the weeks after the first `settle` ones. */
  readonly settle: number;
  readonly weeks: number;
}

export interface RatingsTold {
  /** The mean rating of each strength. */
  readonly ratings: readonly number[];
  /** How far a rating lies from the mean of its strength. */
  readonly swing: number;
  /** Of two people of different strength the better one has the higher rating so often. */
  readonly tellsBetter: number;
  /** The part of the weeks that end at the limit. */
  readonly atLimit: number;
  /** The part of the online games after which the player sees the rating as it was. */
  readonly unseen: number;
}

interface Rated {
  readonly strength: number;
  kept: league.RatingWeek;
}

interface WeekTold extends Omit<RatingsTold, "unseen"> {
  readonly unseenGames: number;
}

/**
 * People of these strengths play the league and online games among themselves. Everybody plays as
 * many online games, at tables that are drawn, and the groups of the league are drawn from all.
 */
export function rateWeeks(world: RatedWorld, rng: MultiplayerRng): RatingsTold {
  const people = world.strengths.flatMap((_, strength) =>
    Array.from({ length: world.each }, (_none, nr): Rated => ({ strength, kept: ratingInWeek(`${strength}-${nr}`, nameOf(0), undefined) }))
  );
  const all = Array.from({ length: world.settle + world.weeks }, (_, week) => playWeek(people, week, world, rng));
  const told = all.slice(world.settle);
  return {
    ratings: world.strengths.map((_, strength) => mean(told.map(({ ratings }) => ratings[strength]!))),
    swing: mean(told.map(({ swing }) => swing)),
    tellsBetter: mean(told.map(({ tellsBetter }) => tellsBetter)),
    atLimit: mean(told.map(({ atLimit }) => atLimit)),
    unseen: sum(told.map(({ unseenGames }) => unseenGames)) / (told.length * world.gamesAWeek * people.length)
  };
}

const nameOf = (week: number): string => String(week).padStart(8, "0");

function playWeek(people: readonly Rated[], week: number, world: RatedWorld, rng: MultiplayerRng): WeekTold {
  for (const person of people) person.kept = ratingInWeek(person.kept.userId, nameOf(week), person.kept);
  let unseenGames = 0;
  for (let game = 0; game < world.gamesAWeek; game += 1) {
    for (const table of drawnGroups(people, SEATS, rng)) unseenGames += playGame(table, world, rng);
  }
  for (const group of drawnGroups(people, LEAGUE_CONFIG.groupSize, rng)) playLeague(group, world, rng);

  const ratings = world.strengths.map((_, strength) => people.filter((one) => one.strength === strength).map(({ kept }) => ratingOf(kept)));
  return {
    ratings: ratings.map(mean),
    swing: mean(ratings.map(swingOf)),
    tellsBetter: mean(ratings.flatMap((weaker, strength) => ratings.slice(strength + 1).map((better) => winsOver(better, weaker)))),
    atLimit: mean(people.map(({ kept }) => Number(Math.abs(kept.online + kept.league) >= RATING_CONFIG.weekLimit * 1_000))),
    unseenGames
  };
}

const SEATS = LEAGUE_CONFIG.bots + 1;

/** Gives how many of the four see the rating they had. */
function playGame(table: readonly Rated[], { strengths, gameFactor }: RatedWorld, rng: MultiplayerRng): number {
  const points = table.map(({ strength }) => pick(rng, strengths[strength]!.games));
  const after = ratingAfterGame(table.map(({ kept }, seat) => ({ rating: kept, place: 1 + points.filter((other) => other > points[seat]!).length })));
  let unseen = 0;
  table.forEach((person, seat) => {
    const { kept } = person;
    // What a game moves is its factor times something, so with another factor it is that part of it.
    const moved = Math.trunc(((after[seat]!.online - kept.online) * gameFactor) / RATING_CONFIG.gameFactor);
    person.kept = { ...kept, online: kept.online + moved };
    unseen += Number(ratingOf(person.kept) === ratingOf(kept));
  });
  return unseen;
}

function playLeague(group: readonly Rated[], { strengths }: RatedWorld, rng: MultiplayerRng): void {
  const weekOf = (strength: number): number => sum(Array.from({ length: 7 }, () => pick(rng, strengths[strength]!.days)));
  const after = ratingAfterWeek(group.map(({ kept, strength }) => ({ rating: kept, days: 7, points: weekOf(strength) })));
  group.forEach((person, index) => (person.kept = after[index]!));
}

/** How often one of the first has more than one of the others; the same counts half. */
function winsOver(better: readonly number[], weaker: readonly number[]): number {
  return mean(better.flatMap((high) => weaker.map((low) => (high === low ? 0.5 : Number(high > low)))));
}

function drawnGroups<T>(items: readonly T[], size: number, rng: MultiplayerRng): T[][] {
  const drawn = items
    .map((item) => ({ item, lot: rng() }))
    .sort((one, other) => one.lot - other.lot)
    .map(({ item }) => item);
  return Array.from({ length: Math.ceil(drawn.length / size) }, (_, nr) => drawn.slice(nr * size, (nr + 1) * size));
}
