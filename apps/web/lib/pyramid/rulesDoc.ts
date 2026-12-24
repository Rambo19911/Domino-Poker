import { COVERS, LEVELS } from "@domino-poker/core/pyramid";
import { PYRAMID_CLEAR_COINS, type PyramidDay } from "@domino-poker/shared";

import type { ClassicRuleSection } from "../classic/rulesDoc";

import { PAIR_SUM } from "./hint";
import type { PyramidTexts } from "./texts";

/** The numbers the rules speak of. */
export interface PyramidRuleNumbers {
  readonly tiles: number;
  readonly rows: number;
  /** What two tiles make together. */
  readonly make: number;
  /** In the day's pyramid. */
  readonly pockets: number;
  readonly coins: number;
}

/** The day's pyramid is played as the middle level of practice is; the type is the server's word for it. */
const DAY_POCKETS: PyramidDay["pockets"] = LEVELS.normal;

export const PYRAMID_NUMBERS: PyramidRuleNumbers = {
  tiles: COVERS.length,
  // The bottom row, the one nothing lies on, has as many tiles as there are rows.
  rows: COVERS.filter((above) => above.length === 0).length,
  make: PAIR_SUM,
  pockets: DAY_POCKETS,
  coins: PYRAMID_CLEAR_COINS
};

/** One sentence is a paragraph, more are a list. */
function section(id: string, title: string, first: string, ...more: string[]): ClassicRuleSection {
  return { id, title, blocks: [more.length === 0 ? { kind: "text", text: first } : { kind: "list", items: [first, ...more] }] };
}

/**
 * The Daily Pyramid's rules as a document, for the game's window and the public page.
 * The numbers are the game's own, never the text's.
 */
export function pyramidRules(t: PyramidTexts, { tiles, rows, make, pockets, coins }: PyramidRuleNumbers = PYRAMID_NUMBERS): ClassicRuleSection[] {
  return [
    section("goal", t("ruleGoalTitle"), t("ruleGoal", { tiles, rows })),
    section("take", t("ruleTakeTitle"), t("ruleTakeFree"), t("ruleTakePair", { make }), t("ruleTakeAlone")),
    section("pockets", t("rulePocketsTitle"), t("rulePocketsPark"), t("rulePocketsBack"), t("rulePocketsDaily", { pockets })),
    section("minimum", t("ruleParTitle"), t("rulePar"), t("ruleParUndo")),
    section("daily", t("ruleDayTitle"), t("ruleDaySame"), t("ruleDayList"), t("ruleDayResult", { coins })),
    section("practice", t("rulePracticeTitle"), t("rulePractice"))
  ];
}
