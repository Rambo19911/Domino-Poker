import { CRYSTAL_LEVELS, type MyTeam } from "@domino-poker/shared";

import { asMember, person } from "./answers";

type AsMember = Extract<MyTeam, { readonly role: "member" }>;

/** What a crystal has taken by the time it has this level. */
export const costOf = (level: number): number => CRYSTAL_LEVELS.slice(0, level).reduce((sum, { price }) => sum + price, 0);

export interface Grown extends Partial<AsMember> {
  readonly playedDays?: number;
  readonly isOpen?: boolean;
  /** The last level the player has seen it grow to. Without it the server is one that does not know. */
  readonly knownLevel?: number;
}

/** A team whose crystal has this level, `ahead` coins for the next ones, and days enough. */
export const grown = (level: number, ahead = 0, { playedDays = 90, isOpen = true, knownLevel, ...more }: Grown = {}): AsMember =>
  asMember({ level, crystal: { invested: costOf(level) + ahead, playedDays, isOpen, ...(knownLevel === undefined ? {} : { knownLevel }) }, ...more });

/** So many members, all here: the first leads, the second is Ben, and as many of them have played today. */
export const matesOf = (members: number, played: number): AsMember["members"] =>
  Array.from({ length: members }, (_, nth) => ({ player: person(nth === 1 ? "Ben" : `Mate ${nth}`), isLeader: nth === 0, presence: { online: true }, playedToday: nth < played }));
