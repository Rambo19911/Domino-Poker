import { ownedWithRewards } from "@domino-poker/shared";

import type { WalletService } from "../wallet/WalletService.js";

/** Everything a player owns: what they bought, and the rewards that and their boss points earn them. */
export async function ownedBy(wallet: Pick<WalletService, "listOwnedItems" | "bossPoints">, userId: string): Promise<readonly string[]> {
  const [bought, bossPoints] = await Promise.all([wallet.listOwnedItems(userId), wallet.bossPoints(userId)]);
  return ownedWithRewards(bought, { bossPoints });
}
