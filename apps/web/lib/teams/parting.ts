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

/** Nobody has the crystal after the team, if there is anything in it: also what those have put in who are in the team no more. */
export const crystalGoes = ({ crystal }: Pick<InTeam, "crystal">, t: TeamTexts): readonly Term[] => ((crystal?.invested ?? 0) > 0 ? [loss(t("disbandCrystal"))] : []);

export interface Parting {
  /** What becomes of the coins, said first and largest. `coins`: so many are lost, or stay in the crystal; null: none that were theirs. */
  readonly first: { readonly says: "leaveNoShare" | "leaveBurned" | "leaveInvested"; readonly coins: number } | { readonly says: "leaveLast" | "depositStays"; readonly coins: null };
  readonly terms: readonly Term[];
}

/** What it comes to when the player leaves now. No share is paid to who leaves, not even on the last day before the team closes, nor after it while nothing is paid out. */
export function partingOf(state: InTeam, t: TeamTexts): Parting {
  const isLast = state.members.length === 1;
  const invested = state.members.find(({ isMe }) => isMe)?.invested ?? 0;
  const first = firstOf(state, isLast, invested);
  const wait = loss(t("leaveWait", { count: TEAM_CONFIG.rejoinDays }));
  if (isLast) return { first, terms: [...(first.says === "leaveLast" ? [] : [loss(t("leaveLast"))]), ...crystalGoes(state, t), wait] };
  return { first, terms: [...staying(first, invested, t), ...nextLeader(state, t), wait, ...comingBack(state, invested, t)] };
}

/** What of theirs stays with the team besides what was said first. */
function staying({ says }: Parting["first"], invested: number, t: TeamTexts): readonly Term[] {
  if (says === "leaveInvested") return [fine(t("depositStays"))];
  return invested > 0 ? [fine(t("leaveInvested", { coins: invested }))] : [];
}

const nextLeader = (state: InTeam, t: TeamTexts): readonly Term[] => (state.role === "leader" && state.nextLeader !== null ? [fine(t("leaveNextLeader", { name: state.nextLeader.name }))] : []);

/** A team that is being closed is none to come back to. */
function comingBack({ closes }: InTeam, invested: number, t: TeamTexts): readonly Term[] {
  if (closes !== null) return [];
  return [fine(t("leaveBack")), ...(invested > 0 ? [loss(t("leaveAgain"))] : [])];
}

function firstOf(state: InTeam, isLast: boolean, invested: number): Parting["first"] {
  const share = state.closes === null ? 0 : shareOfEach(state);
  if (share > 0) return { says: "leaveNoShare", coins: share };
  if (isLast) return state.bank > 0 ? { says: "leaveBurned", coins: state.bank } : { says: "leaveLast", coins: null };
  return invested > 0 ? { says: "leaveInvested", coins: invested } : { says: "depositStays", coins: null };
}
