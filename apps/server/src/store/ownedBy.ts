import { ownedWithRewards, type RewardFacts } from "@domino-poker/shared";

import type { PatronStore } from "../storage/PatronStore.js";
import type { ReferralStore } from "../storage/ReferralStore.js";
import type { WalletService } from "../wallet/WalletService.js";

/** Where it is asked what a player has done. Of a part that is missing nobody has done anything. */
export interface DeedSources {
  readonly wallet: Pick<WalletService, "bossPoints">;
  /** Who gave to a cup. */
  readonly patrons?: PatronStore | undefined;
  /** Who invited whom. */
  readonly referrals?: Pick<ReferralStore, "friendsPlayed"> | undefined;
}

/** What a player has done that earns rewards and trophies: one question for each deed, however many of them follow from it. */
export async function deedsOf({ wallet, patrons, referrals }: DeedSources, userId: string): Promise<RewardFacts> {
  const [bossPoints, clubPatron, friendsPlayed] = await Promise.all([
    wallet.bossPoints(userId),
    patrons?.isClubPatron(userId) ?? false,
    referrals?.friendsPlayed(userId) ?? 0
  ]);
  return { bossPoints, clubPatron, friendsPlayed };
}

/** Everything a player owns: what they bought, and the rewards that this and what they have done earn them. */
export async function ownedBy(sources: DeedSources & { readonly wallet: Pick<WalletService, "listOwnedItems"> }, userId: string): Promise<readonly string[]> {
  const [bought, deeds] = await Promise.all([sources.wallet.listOwnedItems(userId), deedsOf(sources, userId)]);
  return ownedWithRewards(bought, deeds);
}
