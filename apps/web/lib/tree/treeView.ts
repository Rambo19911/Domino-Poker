import { paybackDays, TREE_FRUITS_KEPT, TREE_STEPS, type TreeView } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import { formatNumber } from "../text/format";
import { treeTexts } from "./texts";

/** `asked`: the player is asked before a step is bought. `failed`: the server did not do what was pressed. */
export type TreePhase = "still" | "asked" | "failed";

/** A step the tree can have. */
export type StepNumber = Exclude<TreeView["step"], 0>;

const STEP_NUMBERS: readonly StepNumber[] = [1, 2, 3, 4, 5];

export function stepName(step: StepNumber, locale: Locale): string {
  return treeTexts(locale)(`treeStep${step}`);
}

export function headWords({ step }: TreeView, phase: TreePhase, locale: Locale): string {
  if (phase === "failed") return treeTexts(locale)("treeError");
  return step === 0 ? treeTexts(locale)("treePlantTitle") : stepName(step, locale);
}

/** How the tree works; once it is planted, with the days played so far. */
export function ruleWords({ step, playedDays }: TreeView, locale: Locale): string {
  const t = treeTexts(locale);
  return step === 0 ? t("treePlantText") : t("treeText", { count: playedDays, keep: TREE_FRUITS_KEPT });
}

/** The button that collects all the fruit, or why there is none; `null`: nothing is planted. */
export function fruitLine({ step, waiting, playedToday }: TreeView, locale: Locale): { readonly words: string; readonly collects: boolean } | null {
  const t = treeTexts(locale);
  if (step === 0) return null;
  if (waiting.length > 0) return { words: t("treeCollect", { coins: waiting.reduce((sum, { coins }) => sum + coins, 0) }), collects: true };
  return { words: t(playedToday ? "treeCollected" : "treeNoFruit"), collects: false };
}

/** The button for the next step, or what is still missing for it: played days first, then coins. `null`: the tree is fully grown. */
export function growButton({ step, playedDays }: TreeView, balance: number, locale: Locale): { readonly label: string; readonly ready: boolean } | null {
  const t = treeTexts(locale);
  const next = TREE_STEPS[step];
  if (next === undefined) return null;
  if (playedDays < next.days) return { label: t("treeDaysShort", { count: next.days - playedDays }), ready: false };
  if (balance < next.price) return { label: t("treeCoinsShort", { have: balance, price: next.price }), ready: false };
  return { label: t(step === 0 ? "treePlant" : "treeGrow", { coins: next.price }), ready: true };
}

/** The question before the next step is bought; `null`: there is no next one. */
export function askWords({ step }: TreeView, locale: Locale): string | null {
  const next = STEP_NUMBERS[step];
  if (next === undefined) return null;
  const { price, fruit } = TREE_STEPS[step]!;
  return treeTexts(locale)(step === 0 ? "treeAskPlant" : "treeAskGrow", {
    name: stepName(next, locale),
    price,
    coins: fruit - (TREE_STEPS[step - 1]?.fruit ?? 0),
    count: paybackDays(next)
  });
}

export interface StepRow {
  readonly step: StepNumber;
  readonly state: "grown" | "now" | "next" | "later";
  readonly name: string;
  /** The played days it asks for, while there are not so many. */
  readonly needs: string | null;
  readonly perDay: string;
  /** The price, or that the tree has the step. */
  readonly mark: string;
  readonly payback: string | null;
}

/** All the steps, from the first to the last. */
export function stepRows({ step: now, playedDays }: TreeView, locale: Locale): readonly StepRow[] {
  const t = treeTexts(locale);
  return STEP_NUMBERS.map((step) => {
    const { price, fruit, days } = TREE_STEPS[step - 1]!;
    const shared = { step, name: stepName(step, locale), perDay: t("treePerDay", { coins: fruit }) };
    if (step <= now) {
      const stands = step === now;
      return { ...shared, state: stands ? "now" : "grown", needs: null, mark: t(stands ? "treeNow" : "treeGrown"), payback: null };
    }
    return {
      ...shared,
      state: step === now + 1 ? "next" : "later",
      needs: playedDays < days ? t("treeNeedsDays", { count: days }) : null,
      mark: formatNumber(locale, price),
      payback: t("treePayback", { count: paybackDays(step) })
    };
  });
}
