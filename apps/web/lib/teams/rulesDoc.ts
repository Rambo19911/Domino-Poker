import { TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";

import type { ClassicRuleSection } from "../classic/rulesDoc";
import { ruleSection } from "../ruleSection";
import type { TeamTexts } from "./texts";

/** The numbers the rules speak of. */
export type TeamRuleNumbers = Readonly<Record<"price" | "maxMembers" | "requestDays" | "trustDays" | "trustGames" | "awayDays" | "rejoinDays" | "disbandDays", number>>;

export const TEAM_NUMBERS: TeamRuleNumbers = { ...TEAM_CONFIG, price: TEAM_PRICE };

/**
 * The rules of Teams as a document. The numbers are the configuration's, never the text's. Players give coins away by what
 * stands here: whoever changes what the server does about a team changes the sentence with it.
 */
export function teamRules(t: TeamTexts, numbers: TeamRuleNumbers = TEAM_NUMBERS): ClassicRuleSection[] {
  const { price, maxMembers, requestDays, trustDays, trustGames, awayDays, rejoinDays, disbandDays } = numbers;
  return [
    ruleSection("team", t("rulesTeamTitle"), t("rulesTeam", { members: maxMembers, price })),
    ruleSection("join", t("rulesJoinTitle"), t("rulesJoin", { days: requestDays })),
    ruleSection("bank", t("bank"), t("rulesBank")),
    ruleSection("requests", t("requests"), t("rulesRequests", { days: requestDays })),
    ruleSection("who", t("rulesWhoTitleFirst"), t("rulesWhoFirst", { days: trustDays, games: trustGames })),
    ruleSection("leader", t("leader"), t("rulesLeader", { days: awayDays })),
    ruleSection("leave", t("rulesLeaveTitle"), t("rulesLeaveFirst"), t("rulesLeaveWait", { days: rejoinDays }), t("rulesLeaveNoWait"), t("rulesLeaveRemoved"), t("rulesLeaveLast")),
    ruleSection("disband", t("rulesDisbandTitle"), t("rulesDisbandFirst", { days: disbandDays }), t("rulesDisbandUntil"), t("rulesDisbandSave"))
  ];
}
