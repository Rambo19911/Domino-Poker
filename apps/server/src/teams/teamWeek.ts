import { league, TEAM_CONFIG } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { rowsOf, type Script } from "../storage/script.js";
import { DAY_MS, dayStartOf, utcDayKey } from "../time/utcDay.js";
import { AWAY_MS } from "./nextLeader.js";

/**
 * The table of the teams (migration 0051): each counts with the members it had on Monday 00:00 UTC, so nobody moves it by
 * who is let in or removed. Its rating is the average of theirs as they are now; its rank is the place it had on Monday.
 */

/** Whether a week has begun since the books of a team were last closed. */
export const hasWeekBegun = (closedThrough: string, now: number): boolean => closedThrough < utcDayKey(dayStartOf(league.weekOf(now)) - DAY_MS);

/**
 * Writes down a team as it is for the week of `now`. To be done when its books are closed for the first time in the week, and
 * so before anybody comes or goes. The team is held, and its members.
 */
export const keepTeam = (teamId: string, now: number): Script<void> => keepTeams("t.id = @3", [teamId], now);

/**
 * If the week of `now` has no team at all, it gets those of this moment. So it is after a release that did not write them down
 * was there on Monday. All of them are held, and nobody comes or goes meanwhile.
 */
export function* keepTeamsOfNow(now: number): Script<void> {
  const kept = yield* rowsOf(teamRow, { sql: `SELECT team_id FROM team_weeks WHERE week = @1 LIMIT 1`, values: [league.weekOf(now)] });
  if (kept.length > 0) return;
  yield { sql: `SELECT id FROM teams WHERE closed_at IS NULL ORDER BY id`, values: [], lock: "FOR KEY SHARE" };
  yield { sql: `SELECT id FROM users WHERE id IN (SELECT user_id FROM team_members) ORDER BY id`, values: [], lock: "FOR KEY SHARE" };
  yield* keepTeams("t.closed_at IS NULL", [], now);
}

const teamRow = z.object({ team_id: z.string() });

/** A team the week has already stays as it is there. */
function* keepTeams(which: string, values: readonly string[], now: number): Script<void> {
  const week = league.weekOf(now);
  const kept = yield* rowsOf(teamRow, {
    sql: `INSERT INTO team_weeks (team_id, week, level, is_awake)
          SELECT t.id, @1, t.level, CASE WHEN EXISTS (SELECT 1 FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = t.id AND u.last_seen_at > @2) THEN 1 ELSE 0 END
            FROM teams t WHERE ${which} ORDER BY t.id
          ON CONFLICT DO NOTHING RETURNING team_id`,
    values: [week, now - AWAY_MS, ...values]
  });
  for (const { team_id } of kept) {
    yield {
      sql: `INSERT INTO team_week_members (user_id, week, team_id) SELECT user_id, @1, team_id FROM team_members WHERE team_id = @2 ORDER BY user_id ON CONFLICT DO NOTHING`,
      values: [week, team_id]
    };
  }
}

/** So long the week before still stands: the last days are closed then, and the league has counted its week. */
const SETTLES_MS = 10 * 60_000;
/** The week whose table is shown now. */
export const weekShown = (now: number): string => league.weekOf(now - SETTLES_MS);

const ratedRow = z.object({
  team_id: z.string(),
  level: integer,
  is_awake: integer,
  created_at: integer,
  user_id: z.string(),
  week: z.string().nullable(),
  before: integer.nullable(),
  online: integer.nullable(),
  league: integer.nullable()
});
type RatedRow = z.output<typeof ratedRow>;

/** A team in the table of a week. `level`, `isAwake`: as it was when the week began. */
interface Standing {
  readonly teamId: string;
  readonly level: number;
  readonly isAwake: boolean;
  readonly createdAt: number;
  readonly members: number;
  readonly rating: number;
}

/** After every week. */
const EVER = "99999999";

/** The teams that had enough members when `week` began, in no particular order, with what these had as rating before the week `until`. */
function* standings(week: string, until: string): Script<readonly Standing[]> {
  const rows = yield* rowsOf(ratedRow, {
    sql: `SELECT w.team_id, w.level, w.is_awake, t.created_at, m.user_id, r.week, r.before, r.online, r.league
            FROM team_weeks w JOIN teams t ON t.id = w.team_id JOIN team_week_members m ON m.week = w.week AND m.team_id = w.team_id
            LEFT JOIN rating_weeks r ON r.user_id = m.user_id AND r.week = (SELECT MAX(week) FROM rating_weeks WHERE user_id = m.user_id AND week < @2)
           WHERE w.week = @1`,
    values: [week, until]
  });
  const teams = new Map<string, RatedRow[]>();
  for (const row of rows) teams.set(row.team_id, [...(teams.get(row.team_id) ?? []), row]);
  return [...teams.values()].filter(({ length }) => length >= TEAM_CONFIG.rankedMembers).map(standingOf);
}

function standingOf(members: readonly RatedRow[]): Standing {
  const { team_id, level, is_awake, created_at } = members[0]!;
  const sum = members.reduce((all, member) => all + league.ratingOf(keptOf(member)), 0);
  return { teamId: team_id, level, isAwake: is_awake === 1, createdAt: created_at, members: members.length, rating: Math.round(sum / members.length) };
}

const keptOf = ({ user_id, week, before, online, league: moved }: RatedRow): league.RatingWeek | undefined =>
  week === null ? undefined : { userId: user_id, week, before: before!, online: online!, league: moved! };

/** The ratings of now. */
export function* ratingsNow(now: number): Script<ReadonlyMap<string, number>> {
  return new Map((yield* standings(weekShown(now), EVER)).map(({ teamId, rating }) => [teamId, rating]));
}

/** The places of Monday, from 1. They last for the week, also when a team closes. */
export function* ranksOnMonday(now: number): Script<ReadonlyMap<string, number>> {
  const week = weekShown(now);
  const teams = (yield* standings(week, week)).filter(({ isAwake }) => isAwake).sort(byRank);
  return new Map(teams.map(({ teamId }, index) => [teamId, index + 1]));
}

/** After the rating the order is that of every list of teams (`listedSql` in `TeamStore`). */
const byRank = (one: Standing, other: Standing): number =>
  other.rating - one.rating || other.level - one.level || other.members - one.members || one.createdAt - other.createdAt || (one.teamId < other.teamId ? -1 : 1);
