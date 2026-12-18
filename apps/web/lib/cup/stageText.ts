import type { cup } from "@domino-poker/shared";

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
