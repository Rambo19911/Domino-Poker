import { ownedWithRewards } from "@domino-poker/shared";

import type { PatronStore } from "../storage/PatronStore.js";
import type { WalletService } from "../wallet/WalletService.js";

/** Everything a player owns: what they bought, and the rewards that, their boss points and their gifts to cups earn them. Without `patrons` nobody gave. */
export async function ownedBy(
  wallet: Pick<WalletService, "listOwnedItems" | "bossPoints">,
  patrons: PatronStore | undefined,
  userId: string
): Promise<readonly string[]> {
  const [bought, bossPoints, clubPatron] = await Promise.all([wallet.listOwnedItems(userId), wallet.bossPoints(userId), patrons?.isClubPatron(userId) ?? false]);
  return ownedWithRewards(bought, { bossPoints, clubPatron });
}
