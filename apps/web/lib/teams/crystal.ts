import { CRYSTAL_LEVELS, CRYSTAL_PRICE, crystalIncome } from "@domino-poker/shared";

import type { InTeam } from "./parts";

/** All that is told of the crystal of a team, worked out from what the server says. */
export interface CrystalNow {
  readonly level: number;
  /** Coins in it for the levels that are still to come. They may be there before the days are. */
  readonly ahead: number;
  /** `null`: this is the highest. */
  readonly next: NextLevel | null;
  /** Days on which the team has played, and how many it takes. `null`: enough, or there is nothing to say of them. */
  readonly days: { readonly done: number; readonly needed: number } | null;
  /** So many coins it still takes in all. */
  readonly takes: number;
  /** `paused`: nobody can invest for now. `full`: it has the coins for all its levels. */
  readonly door: "open" | "paused" | "full";
  /** The members: first those who have played today, whose lamps are lit. */
  readonly lamps: readonly { readonly name: string; readonly isLit: boolean }[];
  readonly played: number;
  /** What it pays the bank for today, if nobody else plays. */
  readonly income: number;
}

export interface NextLevel {
  readonly level: number;
  readonly price: number;
  /** The coins for it are there: only days are missing. */
  readonly isPaid: boolean;
  /** So much it pays the bank a day at most. `null`: that is no more than now. */
  readonly pays: number | null;
}

/** What of a team decides which pictures of its crystal are loaded ahead (`lib/preload/`). */
export interface TeamAhead {
  readonly level: number;
  /** The one the player has seen it at. Where that is lower, its growth is still to be shown to them. */
  readonly known: number;
  /** The next level can come at any moment. */
  readonly isNextNear: boolean;
}

/** The level the player has seen on whatever device. A server that does not say has no growth to show. */
export const knownLevel = ({ crystal, level }: Pick<InTeam, "crystal" | "level">): number => Math.min(level, crystal?.knownLevel ?? level);

/** So many coins one member may put in at once. */
const AT_ONCE = 10_000_000;

/** No more is missing for the next level than one investment brings, and no more days than this night does. */
export function isNextNear({ crystal, level }: Pick<InTeam, "crystal" | "level">): boolean {
  const next = CRYSTAL_LEVELS[level];
  if (crystal === undefined || next === undefined) return false;
  return next.price - aheadOf(crystal.invested, level) <= AT_ONCE && next.days - crystal.playedDays <= 1;
}

/** Of all coins that were ever put in, those that this level did not take. */
const aheadOf = (invested: number, level: number): number => invested - CRYSTAL_LEVELS.slice(0, level).reduce((sum, { price }) => sum + price, 0);

/** So many days no level goes beyond. */
const MOST_DAYS = Math.max(...CRYSTAL_LEVELS.map(({ days }) => days));

/**
 * `null`: the server is one that knows of no crystal. `level`: the one that is seen, which may be lower than the one it has
 * reached: until the growth is shown, all that the next one takes is in it.
 */
export function crystalNow({ crystal, level: reached, members }: Pick<InTeam, "crystal" | "level" | "members">, level = reached): CrystalNow | null {
  if (crystal === undefined) return null;
  const { invested, playedDays, isOpen } = crystal;
  const isGrowing = level < reached;
  const ahead = isGrowing ? CRYSTAL_LEVELS[level]!.price : aheadOf(invested, level);
  const takes = CRYSTAL_PRICE - invested;
  const lamps = lampsOf(members);
  const played = lamps.filter(({ isLit }) => isLit).length;
  return {
    level,
    ahead,
    next: nextLevel(level, isGrowing ? 0 : ahead),
    days: daysOf(level, playedDays),
    takes,
    door: takes === 0 ? "full" : isOpen ? "open" : "paused",
    lamps,
    played,
    income: crystalIncome(level, played)
  };
}

/** `ahead`: the coins that lie there for it. */
function nextLevel(level: number, ahead: number): NextLevel | null {
  const next = CRYSTAL_LEVELS[level];
  if (next === undefined) return null;
  const now = CRYSTAL_LEVELS[level - 1]?.income ?? 0;
  return { level: level + 1, price: next.price, isPaid: ahead >= next.price, pays: next.income > now ? next.income : null };
}

/** The first level needs none. Until it is reached a team hears how far it is with all that will ever be needed: it has gathered them from its first day on. */
function daysOf(level: number, done: number): CrystalNow["days"] {
  if (level === 0 && done === 0) return null;
  const needed = level === 0 ? MOST_DAYS : (CRYSTAL_LEVELS[level]?.days ?? 0);
  return done < needed ? { done, needed } : null;
}

/** In an order that stays the same whoever comes and goes: no lamp goes out because somebody has left the page. */
const lampsOf = (members: InTeam["members"]): CrystalNow["lamps"] =>
  members
    .map(({ player, playedToday = false }) => ({ u: player.u ?? "", name: player.name, isLit: playedToday }))
    .sort((a, b) => Number(b.isLit) - Number(a.isLit) || (a.u < b.u ? -1 : 1))
    .map(({ name, isLit }) => ({ name, isLit }));
