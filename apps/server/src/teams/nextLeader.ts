import { TEAM_CONFIG } from "@domino-poker/shared";

import { DAY_MS } from "../time/utcDay.js";

/** What of a member decides who leads their team. */
export interface TeamMate {
  readonly userId: string;
  readonly joinedAt: number;
  /** Since when they have been here without a break; `undefined`: they are not here. */
  readonly onlineSince: number | undefined;
  readonly lastSeenAt: number;
  readonly isBanned: boolean;
}

/**
 * Who leads a team from now on: its leader, unless they are away, banned or gone; then the freshest of the others. Nobody
 * who is away gets it while somebody else is not. Where all are away the team sleeps, and keeps the leader it has. Nobody
 * leads only where nobody is. What was before is not remembered: each time it is looked anew who is fresh.
 *
 * Away is who is not here and was last seen at `absentSince` or before. `leaderId` may be of an account that is no member.
 */
export function nextLeader<Mate extends TeamMate>(members: readonly Mate[], leaderId: string, absentSince: number): Mate | undefined {
  const ranked = [...members].sort(byFreshness);
  const allowed = ranked.filter(({ isBanned }) => !isBanned);
  const isLeader = ({ userId }: Mate): boolean => userId === leaderId;
  const isAwake = (mate: Mate): boolean => isHere(mate) || mate.lastSeenAt > absentSince;

  const leader = allowed.find(isLeader);
  if (leader !== undefined && isAwake(leader)) return leader;
  return allowed.find(isAwake) ?? leader ?? allowed[0] ?? ranked.find(isLeader) ?? ranked[0];
}

/** Whether a member would keep the team if it were given to them: else `nextLeader` would take it back at once. */
export const canLead = (members: readonly TeamMate[], userId: string, absentSince: number): boolean => nextLeader(members, userId, absentSince)?.userId === userId;

const isHere = ({ onlineSince }: TeamMate): boolean => onlineSince !== undefined;

/** Who is here first, and of them who came last; the others by when they were seen; equal ones by who joined first. */
const byFreshness = (a: TeamMate, b: TeamMate): number =>
  Number(isHere(b)) - Number(isHere(a)) ||
  (b.onlineSince ?? b.lastSeenAt) - (a.onlineSince ?? a.lastSeenAt) ||
  a.joinedAt - b.joinedAt ||
  (a.userId < b.userId ? -1 : 1);

/** What a server knows when it starts. */
export interface ServerStart {
  readonly at: number;
  /** When anybody was last seen before; `null`: nobody ever was. */
  readonly lastSightBefore: number | null;
}

export const AWAY_MS = TEAM_CONFIG.awayDays * DAY_MS;
const COMING_BACK_MS = 2 * 60_000;

/**
 * Who was last seen then or before is away. `-Infinity`: nobody is, for it can not be told yet. Just after the start
 * everybody is still coming back. And if nobody was seen for a day or more before it, no server ran that writes down who
 * is here: whoever played meanwhile, on an older release, has a day to be seen again.
 */
export function absentSince(now: number, { at, lastSightBefore }: ServerStart): number {
  const pause = at - (lastSightBefore ?? 0) < DAY_MS ? COMING_BACK_MS : DAY_MS;
  return now - at < pause ? -Infinity : now - AWAY_MS;
}
