import { league } from "@domino-poker/shared";

/** A place on the drawing, from 0 to 1: from the left, and from the foot up. */
export interface LinePoint {
  readonly x: number;
  readonly y: number;
}

export interface RatingLine {
  /** Weeks that follow each other; one on its own is a run of one point. */
  readonly runs: readonly (readonly LinePoint[])[];
  /** From the last week before a pause to the first one after it. */
  readonly holes: readonly (readonly [LinePoint, LinePoint])[];
}

type Weeks = NonNullable<league.LeaguePlayerCard["rating"]>["weeks"];

const WEEK_MS = 7 * 86_400_000;
const STEPS = league.RATING_LINE_WEEKS - 1;
/** The whole height stands for so many points at least: a change of three is no mountain. */
const LEAST_HEIGHT = league.RATING_CONFIG.weekLimit;

/** The weeks of a rating as a line that ends with the last of them. Every week has the same width, one not played too. */
export function ratingLine(weeks: Weeks): RatingLine {
  const ratings = weeks.map(({ rating }) => rating);
  const [low, high] = [Math.min(...ratings), Math.max(...ratings)];
  const height = Math.max(high - low, LEAST_HEIGHT);
  const foot = (low + high - height) / 2;
  const nrs = weeks.map(({ week }) => mondayOf(week) / WEEK_MS);
  const points = weeks.map(({ rating }, at): LinePoint => ({ x: 1 - (nrs.at(-1)! - nrs[at]!) / STEPS, y: (rating - foot) / height }));

  const runs: LinePoint[][] = [];
  const holes: [LinePoint, LinePoint][] = [];
  points.forEach((point, at) => {
    if (at > 0 && nrs[at]! - nrs[at - 1]! === 1) return void runs.at(-1)!.push(point);
    if (at > 0) holes.push([points[at - 1]!, point]);
    runs.push([point]);
  });
  return { runs, holes };
}

/** A week is named after its Monday, `yyyymmdd` in UTC. */
const mondayOf = (week: string): number => Date.UTC(Number(week.slice(0, 4)), Number(week.slice(4, 6)) - 1, Number(week.slice(6)));
