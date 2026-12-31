/**
 * What a week of the league leaves behind: places, prizes, the levels after it and the bands of the next.
 *
 * Nothing is drawn here and no clock is asked. A closing that broke off and begins again with the
 * same rows gives the same.
 */
import { leagueReward } from "../economy.js";
import { LEAGUE_CONFIG, LEAGUE_LEVELS } from "./config.js";
import { bandsOf, type Band } from "./groups.js";

/** Where an account stands in the league. */
export interface LeagueStanding {
  readonly userId: string;
  readonly level: number;
  /** Weeks in a row without a finished game, up to now. Weeks that could not be played are left out. */
  readonly away: number;
}

/** Somebody's week in a group. */
export interface LeagueEntry {
  readonly group: string;
  /** Days with a finished game. */
  readonly days: number;
  /** The points of all days. */
  readonly points: number;
}

/** An account as the week ends. `entry`: `null` when it has not begun the week. */
export interface LeaguePlayer extends LeagueStanding {
  readonly entry: LeagueEntry | null;
}

export interface LeagueWeek {
  /** Everybody who has a level, once. The marked bots are not among them. */
  readonly players: readonly LeaguePlayer[];
  /** Whether a game could be played in all of the week: the league was on and the server there. */
  readonly playable: boolean;
  /** The bands of this week. */
  readonly bands: readonly Band[];
}

/** What the week was for somebody who had begun it. */
export interface LeagueResult {
  readonly userId: string;
  /** In the own group; equal points share a place. */
  readonly place: number;
  readonly newLevel: number;
  readonly reward: number;
}

export interface ClosedWeek {
  /** One for each player with an entry. */
  readonly entries: readonly LeagueResult[];
  /** One for each player: where they stand now. */
  readonly players: readonly LeagueStanding[];
  /** The bands of the next week. */
  readonly bands: readonly Band[];
}

type Entrant = LeagueStanding & { readonly entry: LeagueEntry };

export function closeWeek(week: LeagueWeek): ClosedWeek {
  const entrants = week.players.filter(hasEntry);
  const groups = groupsOf(entrants);
  const rising = new Set([...groups.values()].flatMap(risingOf));
  // A week in which nobody finished a game counts as one that could not be played.
  const playable = week.playable && entrants.some(hasPlayed);
  const players = week.players.map((player) => standingAfter(player, rising.has(player.userId), playable));
  const levels = new Map(players.map(({ userId, level }) => [userId, level]));
  return {
    entries: entrants.map(({ userId, level, entry }) => ({
      userId,
      place: placeOf(entry.points, groups.get(entry.group)!),
      newLevel: levels.get(userId)!,
      reward: rewardOf(level, entry.days)
    })),
    players,
    bands: nextBands(week.bands, entrants.filter(hasPlayed).map(({ userId }) => levels.get(userId)!), playable)
  };
}

function hasEntry(player: LeaguePlayer): player is Entrant {
  return player.entry !== null;
}

function hasPlayed({ entry }: LeaguePlayer): boolean {
  return entry !== null && entry.days > 0;
}

function groupsOf(entrants: readonly Entrant[]): ReadonlyMap<string, readonly Entrant[]> {
  const groups = new Map<string, Entrant[]>();
  for (const entrant of entrants) {
    const group = groups.get(entrant.entry.group);
    if (group === undefined) groups.set(entrant.entry.group, [entrant]);
    else group.push(entrant);
  }
  return groups;
}

/** Somebody among the people of a group. */
type Ranked = Pick<Entrant, "userId" | "level"> & { readonly entry: Pick<LeagueEntry, "points"> };

/** Who of a group goes up with these points. In a large one only the best of those with enough points for their own level. */
export function risingOf(group: readonly Ranked[]): string[] {
  const enough = group.filter(({ level, entry }) => hasEnough(level, entry.points));
  const best = isLimited(group.length) ? LEAGUE_CONFIG.bestUp : Infinity;
  return enough.filter(({ entry }) => placeOf(entry.points, enough) <= best).map(({ userId }) => userId);
}

export function hasEnough(level: number, points: number): boolean {
  return points >= (LEAGUE_LEVELS[level - 1]!.up ?? Infinity);
}

/** Whether only the best of a group with so many people go up. */
export function isLimited(people: number): boolean {
  return people >= LEAGUE_CONFIG.limitedFrom;
}

/** Equal points share a place. */
export function placeOf(points: number, among: readonly Pick<Ranked, "entry">[]): number {
  return 1 + among.filter(({ entry }) => entry.points > points).length;
}

function standingAfter(player: LeaguePlayer, rises: boolean, playable: boolean): LeagueStanding {
  const { userId, level, away, entry } = player;
  // The week of the return is still part of the absence: it costs nothing more to who has paid for it already.
  const falls = playable && away < LEAGUE_CONFIG.absenceFalls && (entry?.points ?? 0) < (LEAGUE_LEVELS[level - 1]!.down ?? 0);
  return {
    userId,
    level: level + Number(rises) - Number(falls),
    away: hasPlayed(player) ? 0 : away + Number(playable)
  };
}

/** Where somebody stands after so many weeks in a row without a game. Those that could not be played are not among them: they change nothing. */
export function afterAbsence(standing: LeagueStanding, weeks: number): LeagueStanding {
  let now = standing;
  for (let week = 0; week < weeks; week += 1) now = standingAfter({ ...now, entry: null }, false, true);
  return now;
}

/** The part of the prize of a level for so many finished days. */
export function rewardOf(level: number, days: number): number {
  return (leagueReward(level) * Math.min(days, LEAGUE_CONFIG.prizeDays)) / LEAGUE_CONFIG.prizeDays;
}

/**
 * By the levels of those who played. A week that could not be played does not tell how many there are:
 * when fewer came than were expected, its own bands stay.
 */
function nextBands(bands: readonly Band[], levels: readonly number[], playable: boolean): readonly Band[] {
  const expected = bands.reduce((sum, band) => sum + band.expected, 0);
  if (!playable && levels.length < expected) return bands;
  return bandsOf(LEAGUE_LEVELS.map((_, index) => levels.filter((level) => level === index + 1).length));
}
