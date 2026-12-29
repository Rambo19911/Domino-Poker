import { WALLET_LIMIT } from "@domino-poker/shared";

import type { InTeam } from "./parts";
import type { TeamTexts } from "./texts";

/** The largest amount one can be given however many coins there are, and what is wrong with a larger one. */
export interface Limit {
  readonly most: number;
  readonly says: string;
}

/** What goes into one purse. `balance`: so much is in it already. */
export function roomOf(name: string, balance: number, t: TeamTexts): Limit {
  const most = Math.max(0, WALLET_LIMIT - balance);
  return { most, says: t("refusedWalletFull", { name, coins: most }) };
}

/** That of whoever plays. What is in a purse nobody knows of yet the server alone can count. */
export const roomIn = (balance: number | null, { members }: InTeam, t: TeamTexts): Limit => roomOf(members.find(({ isMe }) => isMe)?.player.name ?? "", balance ?? 0, t);
