import type { CountedGame, VisitReport } from "@domino-poker/shared";

import type { Platform } from "../admin/platform.js";

/** One report as it is counted. Nothing in it says who sent it. */
export interface VisitCount {
  /** `yyyymmdd`, UTC. */
  readonly day: string;
  /** ISO code, or `UNKNOWN_COUNTRY`. */
  readonly country: string;
  /** The browser's first language: one of the game's, or `other`. */
  readonly language: string;
  readonly platform: Platform;
  readonly report: VisitReport;
}

/** What the visits can be told apart by: columns of `visit_counts`, and the only names that reach the SQL. */
export const VISIT_DIMENSIONS = ["day", "source", "landing", "country", "language", "platform"] as const;
export type VisitDimension = (typeof VISIT_DIMENSIONS)[number];

/** How many visits came this far. A visit counts once in each. */
export interface VisitSteps {
  readonly visits: number;
  /** The game's own page was opened. */
  readonly opened: number;
  readonly started: number;
  readonly finished: number;
}

export type VisitGroup = VisitSteps & { readonly key: string };

/** All the games of the visits, not only the first of each. */
export interface GameCount {
  readonly key: CountedGame;
  readonly started: number;
  readonly finished: number;
}

export interface VisitWindow {
  /** The first day counted, `yyyymmdd`. */
  readonly sinceDay: string;
  /** A country left out; `""`: none. */
  readonly without: string;
}

/** Visits as numbers per day (migration 0037). */
export interface VisitStore {
  countVisit(count: VisitCount): Promise<void>;
  /** The most visits first. */
  visitsBy(dimension: VisitDimension, window: VisitWindow): Promise<readonly VisitGroup[]>;
  /** The most started first. */
  visitGames(window: VisitWindow): Promise<readonly GameCount[]>;
}

export function isVisitStore(value: unknown): value is VisitStore {
  return typeof value === "object" && value !== null && typeof (value as VisitStore).countVisit === "function";
}

const KEY_COLUMNS = ["day", "country", "language", "platform", "source", "landing", "step", "game", "first"] as const;

/** Adds one. Parameters: `visitColumns`. */
export function countVisitSql(parameter: "$" | "?"): string {
  const values = KEY_COLUMNS.map((_, index) => `${parameter}${index + 1}`).join(", ");
  const key = KEY_COLUMNS.join(", ");
  return `INSERT INTO visit_counts (${key}, total) VALUES (${values}, 1)
    ON CONFLICT (${key}) DO UPDATE SET total = visit_counts.total + 1`;
}

export function visitColumns({ day, country, language, platform, report }: VisitCount): (string | number)[] {
  const played = report.step === "start" || report.step === "finish";
  return [day, country, language, platform, report.source, report.landing, report.step, played ? report.game : "", played && !report.first ? 0 : 1];
}

const sumOf = (step: VisitReport["step"], isFirst: boolean): string => `SUM(CASE WHEN step = '${step}'${isFirst ? " AND first = 1" : ""} THEN total ELSE 0 END)`;

/** Parameters: the first day, the country left out. */
export function visitsBySql(dimension: VisitDimension, parameter: "$" | "?"): string {
  return `SELECT ${dimension} AS key, ${sumOf("visit", true)} AS visits, ${sumOf("open", true)} AS opened,
      ${sumOf("start", true)} AS started, ${sumOf("finish", true)} AS finished
    FROM visit_counts WHERE day >= ${parameter}1 AND country <> ${parameter}2
    GROUP BY ${dimension} ORDER BY 2 DESC, 1 ASC`;
}

/** Parameters: the first day, the country left out. */
export function visitGamesSql(parameter: "$" | "?"): string {
  return `SELECT game AS key, ${sumOf("start", false)} AS started, ${sumOf("finish", false)} AS finished
    FROM visit_counts WHERE game <> '' AND day >= ${parameter}1 AND country <> ${parameter}2
    GROUP BY game ORDER BY 2 DESC, 1 ASC`;
}

/** A row as either database gives it. PostgreSQL gives a sum as text. */
type Raw<Row> = { readonly [Name in keyof Row]: Row[Name] extends number ? number | string : Row[Name] };
export type VisitGroupRow = Raw<VisitGroup>;
export type GameCountRow = Raw<GameCount>;

export function rowToVisitGroup({ key, visits, opened, started, finished }: VisitGroupRow): VisitGroup {
  return { key, visits: Number(visits), opened: Number(opened), started: Number(started), finished: Number(finished) };
}

export function rowToGameCount({ key, started, finished }: GameCountRow): GameCount {
  return { key, started: Number(started), finished: Number(finished) };
}
