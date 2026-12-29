import { crystalLevel } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { FINISHED_GAMES } from "../storage/finishedGames.js";
import { rowsOf, type Script } from "../storage/script.js";
import { DAY_MS, dayStartOf, utcDayKey, utcDayStart } from "../time/utcDay.js";

/** What a team's own row says of its days. */
export const bookRow = z.object({ closed_through: z.string(), invested: integer, played_days: integer, level: integer });
export type TeamBook = z.output<typeof bookRow>;

/**
 * Closes the books of a team that is held for every day that is over, the oldest first: how many of its members finished a
 * game on that day, and which level the crystal had until then. A day on which nobody did is not written down. What the
 * crystal brings for a day is not worked out here: `income` stays NULL, which says that it is still to be paid.
 *
 * To be done before a member comes or goes, or coins go into the crystal: each day counts the members the team had when it
 * ended. Done again, or by two servers at once, it finds the days closed. Answers what the row says of the crystal then.
 */
export function* closeDays(teamId: string, { closed_through, invested, played_days, level }: TeamBook, now: number): Script<Pick<TeamBook, "played_days" | "level">> {
  const today = utcDayStart(now);
  const firstOpen = dayStartOf(closed_through) + DAY_MS;
  if (firstOpen >= today) return { played_days, level };
  let [playedDays, reached] = [played_days, level];
  for (let day = firstOpen; day < today; day += DAY_MS) {
    const { size: active } = yield* playersOn(teamId, day);
    if (active === 0) continue;
    yield { sql: `INSERT INTO team_days (team_id, day, active, level) VALUES (@1, @2, @3, @4)`, values: [teamId, utcDayKey(day), active, reached] };
    playedDays += 1;
    // A level that waited for this day is there from the next one on.
    reached = crystalLevel(invested, playedDays);
  }
  yield {
    sql: `UPDATE teams SET closed_through = @2, played_days = @3, level = @4 WHERE id = @1`,
    values: [teamId, utcDayKey(today - DAY_MS), playedDays, reached]
  };
  return { played_days: playedDays, level: reached };
}

/** Everything a member of the row `mate` has finished, whatever kind of game it was. */
const GAMES_OF_MATE = FINISHED_GAMES.map(({ sql }) => sql("mate.user_id")).join("\n  UNION ALL");

/** Who of the members that were in the team by the end of the day finished a game on it. Also one before they joined: nobody is counted in two teams. */
export function* playersOn(teamId: string, day: number): Script<ReadonlySet<string>> {
  const rows = yield* rowsOf(z.object({ user_id: z.string() }), {
    sql: `SELECT mate.user_id FROM team_members mate
           WHERE mate.team_id = @1 AND mate.joined_at < @3
             AND EXISTS (SELECT 1 FROM (${GAMES_OF_MATE}) AS game WHERE game.at >= @2 AND game.at < @3)`,
    values: [teamId, day, day + DAY_MS]
  });
  return new Set(rows.map(({ user_id }) => user_id));
}
