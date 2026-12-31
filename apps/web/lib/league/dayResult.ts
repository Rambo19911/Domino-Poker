import type { league } from "@domino-poker/shared";

import type { LeagueDay } from "./ownWeek";

/** What the end of the day's game is told from. */

export type CountedDay = Extract<LeagueDay, { readonly state: "counted" }>;

/** The day as far as it is known. "counting": its points, or what the server says of them, have not come. "closing": its week is over and is being counted. Null: it was in a week that is closed. */
export function resultOf(me: league.MyLeague | null, day: string): CountedDay | "counting" | "closing" | null {
  if (me === null) return "counting";
  if (me.status === "counting") return "closing";
  const own = me.days.find((one) => one.day === day);
  if (own === undefined) return null;
  return own.state === "counted" ? own : "counting";
}

/** A row of the group on its way to its new place. */
export interface MovingRow {
  readonly row: league.LeagueRow;
  /** So many rows further down it stood without the points of today; below 0: further up. */
  readonly from: number;
}

/** So many rows are shown, with the own one in the middle where that can be. */
const SHOWN = 5;
const ABOVE = 2;

/** Where the row `own` stood when it had so many points; who had as many as it stays where they are to each other. */
const placeOf = (own: number, before: number, rows: readonly league.LeagueRow[]): number =>
  rows.filter(({ points }, nth) => nth !== own && (points > before || (points === before && nth < own))).length;

/** The rows round the own one as they stand now, each with where it comes from. Null: today is not in the group's points yet. */
export function wayInGroup(rows: readonly league.LeagueRow[]): { readonly rows: readonly MovingRow[]; readonly gained: number } | null {
  const own = rows.findIndex((row) => row.kind === "person" && row.isMe);
  const mine = rows[own];
  if (mine?.today.state !== "counted") return null;
  const stoodAt = placeOf(own, mine.points - mine.today.points, rows);
  const first = Math.max(0, Math.min(own - ABOVE, rows.length - SHOWN));
  // From further away it comes from the last of what is shown.
  const from = Math.min(stoodAt, first + SHOWN - 1) - own;
  return {
    gained: mine.today.points,
    rows: rows.slice(first, first + SHOWN).map((row, place) => {
      const nth = first + place;
      if (nth === own) return { row, from };
      return { row, from: nth > own && nth <= stoodAt ? -1 : 0 };
    })
  };
}
