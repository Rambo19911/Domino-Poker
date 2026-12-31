import { readFileSync, renameSync, writeFileSync } from "node:fs";

import type { PlayerName } from "./days.js";
import { mean } from "./numbers.js";
import type { Against, LeaguePerson } from "./weeks.js";

/** The points of games that were really played. `null`: is still to be played. */
export interface Measured {
  /** By day: the same day has the same tiles and dealers for everybody. A list may be shorter than another. */
  readonly days: Readonly<Partial<Record<PlayerName, readonly (number | null)[]>>>;
  /** Games of `FOUR` at one table, the points in that order. */
  readonly tables: readonly (readonly number[] | null)[];
}

/** One of each strength at a table. */
export const FOUR = ["newcomer", "average", "good", "strong"] as const satisfies readonly PlayerName[];

const FILE = new URL("../../data/league-days.json", import.meta.url);

export const readMeasured = (): Measured => JSON.parse(readFileSync(FILE, "utf8")) as Measured;

export function writeMeasured({ days, tables }: Measured): void {
  const lines = Object.entries(days).map(([who, points]) => `    ${JSON.stringify(who)}: ${JSON.stringify(points)}`);
  const text = `{\n  "days": {\n${lines.join(",\n")}\n  },\n  "tables": ${JSON.stringify(tables)}\n}\n`;
  const beside = new URL(`${FILE.href}.new`);
  writeFileSync(beside, text);
  renameSync(beside, FILE);
}

/** A game to play: a day of one player, or a table of `FOUR`. */
export interface Game {
  readonly who: PlayerName | "tables";
  readonly nth: number;
}

/** The games that are not there yet, of so many for each, in the order they are asked for. */
export function missingGames(measured: Measured, wanted: readonly (readonly [Game["who"], number])[]): Game[] {
  return wanted.flatMap(([who, count]) => {
    const played = listOf(measured, who);
    return Array.from({ length: count }, (_, nth) => ({ who, nth })).filter(({ nth }) => (played[nth] ?? null) === null);
  });
}

/** With the points of this game too. Games may come in any order. */
export function withGame(measured: Measured, { who, nth }: Game, points: number | readonly number[]): Measured {
  const played = listOf(measured, who);
  const list = Array.from({ length: Math.max(played.length, nth + 1) }, (_, index) => (index === nth ? points : (played[index] ?? null)));
  return who === "tables" ? { ...measured, tables: list as Measured["tables"] } : { ...measured, days: { ...measured.days, [who]: list } };
}

const listOf = ({ days, tables }: Measured, who: Game["who"]): readonly (number | readonly number[] | null)[] => (who === "tables" ? tables : (days[who] ?? []));

/** What one has more than the other on the days that both have played. */
export function aheadOf({ days }: Measured, who: PlayerName, other: PlayerName): number[] {
  const others = days[other] ?? [];
  return (days[who] ?? []).flatMap((points, nth) => {
    const against = others[nth] ?? null;
    return points === null || against === null ? [] : [points - against];
  });
}

/** Somebody who is so many points a day ahead of Medium, and whose days swing like those of `who`. */
export function personOf(measured: Measured, who: PlayerName, overMedium: number, days: number): LeaguePerson {
  const against = (club: PlayerName, ahead: number): Against => {
    const played = aheadOf(measured, who, club);
    return { ahead, swings: played.map((points) => points - mean(played)) };
  };
  return { days, against: { medium: against("medium", overMedium), epic: against("epic", overMedium - mean(aheadOf(measured, "epic", "medium"))) } };
}
