import { ownedWithRewards, type RewardFacts } from "@domino-poker/shared";

import type { LeagueStore } from "../league/LeagueStore.js";
import type { PatronStore } from "../storage/PatronStore.js";
import type { PuzzleStore } from "../storage/PuzzleStore.js";
import type { ReferralStore } from "../storage/ReferralStore.js";
import type { TeamFacts } from "../teams/TeamFacts.js";
import type { WalletService } from "../wallet/WalletService.js";

/** Where it is asked what a player has done. Of a part that is missing nobody has done anything. */
export interface DeedSources {
  readonly wallet: Pick<WalletService, "bossPoints">;
  /** Who gave to a cup. */
  readonly patrons?: PatronStore | undefined;
  /** Who invited whom. */
  readonly referrals?: Pick<ReferralStore, "friendsPlayed"> | undefined;
  /** What the team they are in now gives. */
  readonly teams?: Pick<TeamFacts, "factsOf"> | undefined;
  /** How high they have been in the league. */
  readonly league?: Pick<LeagueStore, "bestLevelOf"> | undefined;
  /** What they have answered of the puzzles of the days. */
  readonly puzzles?: Pick<PuzzleStore, "totals"> | undefined;
}

const levelOf = async (teams: DeedSources["teams"], userId: string): Promise<number> => (await teams?.factsOf(userId))?.level ?? 0;
const rightOf = async (puzzles: DeedSources["puzzles"], userId: string): Promise<number> => (await puzzles?.totals(userId))?.right ?? 0;

/** What a player has done, or is in, that earns rewards and trophies: one question for each deed, however many of them follow from it. */
export async function deedsOf({ wallet, patrons, referrals, teams, league, puzzles }: DeedSources, userId: string): Promise<RewardFacts> {
  const [bossPoints, clubPatron, friendsPlayed, teamLevel, leagueBest, puzzlesRight] = await Promise.all([
    wallet.bossPoints(userId),
    patrons?.isClubPatron(userId) ?? false,
    referrals?.friendsPlayed(userId) ?? 0,
    levelOf(teams, userId),
    league?.bestLevelOf(userId) ?? 0,
    rightOf(puzzles, userId)
  ]);
  return { bossPoints, clubPatron, friendsPlayed, teamLevel, leagueBest, puzzlesRight };
}

/** Everything a player owns: what they bought, and the rewards that this and what they have done earn them. */
export async function ownedBy(sources: DeedSources & { readonly wallet: Pick<WalletService, "listOwnedItems"> }, userId: string): Promise<readonly string[]> {
  const [bought, deeds] = await Promise.all([sources.wallet.listOwnedItems(userId), deedsOf(sources, userId)]);
  return ownedWithRewards(bought, deeds);
}
