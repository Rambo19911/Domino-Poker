import type { cup } from "@domino-poker/shared";

import { formatNumber } from "../text/format";

import type { CupFormat } from "./format";
import type { CupTexts } from "./texts";

/** A stage's name: the shared code, in words. */
export function stageName(stage: cup.Stage, t: CupTexts): string {
  switch (stage.name) {
    case "heats":
      return t("stageHeats");
    case "roundOf":
      return t("stageRoundOf", { players: stage.players });
    case "semifinals":
      return t("stageSemifinals");
    case "final":
      return t("stageFinal");
  }
}

/** How far a stage has come; the tables and players it will have, while it is only planned. */
export function stageProgress(stage: cup.Stage | cup.SummaryStage, t: CupTexts, f: CupFormat): string {
  const state = "state" in stage ? stage.state : "pending";
  if (state === "complete") return t("tbStageDone");
  if (state === "running" && "tablesDone" in stage) return t("tbStagePlaying", { playing: stage.tables - stage.tablesDone, tables: stage.tables });
  return t("tbStagePlan", { count: stage.tables, players: formatNumber(f.locale, stage.players) });
}

/** Who goes on from a stage, and how many bots fill its empty seats. */
export function stageRule(stage: cup.Stage, t: CupTexts): string {
  switch (stage.rule) {
    case "heats": {
      const advance = stage.lucky === 0 ? t("stageHeatsWinners") : t("stageHeatsLucky", { count: stage.lucky });
      return stage.bots === 0 ? advance : `${advance} ${t("stageBots", { count: stage.bots })}`;
    }
    case "top2":
      return t("stageTop2");
    case "win":
      return t("stageWin");
    case "final":
      return t("stageFinal4");
  }
}
