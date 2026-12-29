import { TEAM_CONFIG } from "@domino-poker/shared";

import type { InTeam } from "./parts";
import type { TeamTexts } from "./texts";

/** One line of what a deed comes to. */
export interface Term {
  readonly words: string;
  /** Something is lost by it, or can not be done for a while. */
  readonly isLoss: boolean;
}

export const fine = (words: string): Term => ({ words, isLoss: false });
export const loss = (words: string): Term => ({ words, isLoss: true });

/** So much each member gets on the day the team closes, by what is in the bank now; the few coins left over burn. */
export const shareOfEach = ({ bank, members }: Pick<InTeam, "bank" | "members">): number => Math.floor(bank / members.length);

export interface Parting {
  /** What becomes of the coins, said first and largest. `coins`: so many are lost; null: none that were theirs. */
  readonly first: { readonly says: "leaveNoShare" | "leaveBurned"; readonly coins: number } | { readonly says: "leaveLast" | "depositStays"; readonly coins: null };
  readonly terms: readonly Term[];
}

/** What it comes to when the player leaves now. No share is paid to who leaves, not even on the last day before the team closes, nor after it while nothing is paid out. */
export function partingOf(state: InTeam, t: TeamTexts): Parting {
  const isLast = state.members.length === 1;
  const first = firstOf(state, isLast);
  const terms: Term[] = [];
  if (isLast && first.says !== "leaveLast") terms.push(loss(t("leaveLast")));
  if (state.role === "leader" && state.nextLeader !== null) terms.push(fine(t("leaveNextLeader", { name: state.nextLeader.name })));
  terms.push(loss(t("leaveWait", { count: TEAM_CONFIG.rejoinDays })));
  if (!isLast && state.closes === null) terms.push(fine(t("leaveBack")));
  return { first, terms };
}

function firstOf(state: InTeam, isLast: boolean): Parting["first"] {
  const share = state.closes === null ? 0 : shareOfEach(state);
  if (share > 0) return { says: "leaveNoShare", coins: share };
  if (isLast) return state.bank > 0 ? { says: "leaveBurned", coins: state.bank } : { says: "leaveLast", coins: null };
  return { says: "depositStays", coins: null };
}
