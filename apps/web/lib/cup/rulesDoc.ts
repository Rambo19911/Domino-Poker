import { cup } from "@domino-poker/shared";

import type { CupFormat } from "./format";
import type { CupTexts } from "./texts";

/**
 * The cup's rules as a document: sections of paragraphs, lists and term
 * pairs. Every number in it comes from the shared configuration or from the
 * cup itself, never from the text.
 *
 * The arena's Rules tab draws the whole document; the public page about the
 * cup draws it without the sentences marked `inArena` (`cupRulesOutsideArena`).
 */
export type CupRuleBlock =
  | {
      readonly kind: "text";
      readonly text: string;
      /**
       * The sentence points at the arena's own screens ("this page", "the
       * Overview"): true where the arena is what the reader looks at, and
       * nowhere else.
       */
      readonly inArena?: true;
    }
  | { readonly kind: "list"; readonly items: readonly string[] }
  | { readonly kind: "terms"; readonly terms: readonly (readonly [term: string, meaning: string])[] };

export interface CupRuleSection {
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly CupRuleBlock[];
}

/** The two numbers of the rules that belong to a cup, not to the configuration. */
export interface CupTerms {
  readonly entryFee: number;
  readonly guarantee: number;
}

const text = (value: string): CupRuleBlock => ({ kind: "text", text: value });
const here = (value: string): CupRuleBlock => ({ kind: "text", text: value, inArena: true });
const list = (...items: string[]): CupRuleBlock => ({ kind: "list", items });

export function cupRules(t: CupTexts, f: CupFormat, terms: CupTerms = cup.CUP_CONFIG): CupRuleSection[] {
  const config = cup.CUP_CONFIG;
  const rounds = config.roundsByStage;
  const window = f.minutes(config.checkInWindowMs);
  const pause = f.seconds(config.gapMs);
  const split = f.list(config.prizeWeights.map((weight) => t("percent", { value: weight })));
  return [
    {
      id: "format",
      title: t("rulesFormatTitle"),
      blocks: [text(t("rulesFormatP1")), text(t("rulesFormatP2", rounds))]
    },
    {
      id: "bracket",
      title: t("rulesBracketTitle"),
      blocks: [
        text(t("rulesBracketP1", { min: config.minField })),
        list(t("rulesBracketHeats"), t("rulesBracketTop2"), t("rulesBracketWin"), t("rulesBracketFinal")),
        here(t("rulesBracketP2"))
      ]
    },
    { id: "race", title: t("rulesRaceTitle"), blocks: [text(t("rulesRaceP1"))] },
    { id: "ties", title: t("rulesTiesTitle"), blocks: [text(t("rulesTiesP1"))] },
    {
      id: "clocks",
      title: t("rulesClocksTitle"),
      blocks: [
        text(t("rulesClocksMove", { clock: f.seconds(config.moveClockMs) })),
        text(t("rulesClocksAutopilot", { count: config.timeoutsToAutopilot })),
        text(t("rulesClocksStart", { pause })),
        text(t("rulesClocksPauses", { deal: f.seconds(config.dealPauseMs), result: f.seconds(config.roundPauseMs) })),
        text(t("rulesClocksNoLimit"))
      ]
    },
    { id: "after", title: t("rulesAfterTitle"), blocks: [here(t("rulesAfterP1", { stay: f.seconds(config.matchResultMs) }))] },
    {
      id: "entry",
      title: t("rulesEntryTitle"),
      blocks: [
        list(
          t("rulesEntryRegister", { fee: terms.entryFee }),
          t("rulesEntryWithdraw"),
          t("rulesEntryCheckIn", { window }),
          t("rulesEntryLate"),
          t("rulesEntryNoShow"),
          t("rulesEntryCancel", { min: config.minField })
        )
      ]
    },
    {
      id: "away",
      title: t("rulesAwayTitle"),
      blocks: [
        text(t("rulesAwayP1")),
        {
          kind: "terms",
          terms: [
            [t("rulesAwayDropTitle"), t("rulesAwayDropText")],
            [t("rulesAwayMissedTitle", { count: config.timeoutsToAutopilot }), t("rulesAwayMissedText")],
            [t("rulesAwayLeaveTitle"), t("rulesAwayLeaveText")],
            [t("rulesAwayBetweenTitle"), t("rulesAwayBetweenText")],
            [t("rulesAwayDevicesTitle"), t("rulesAwayDevicesText")],
            [t("rulesAwayPointsTitle"), t("rulesAwayPointsText")]
          ]
        }
      ]
    },
    {
      id: "bots",
      title: t("rulesBotsTitle"),
      blocks: [text(t("rulesBotsP1", { max: config.tableSize - 1, label: t("botLabel") }))]
    },
    {
      id: "watching",
      title: t("rulesWatchTitle"),
      blocks: [
        text(t("rulesWatchP1")),
        text(t("rulesWatchP2")),
        text(t("rulesWatchChat", { interval: f.seconds(cup.CUP_TABLE_AUDIENCE.chat.authorIntervalMs) }))
      ]
    },
    { id: "fair", title: t("rulesFairTitle"), blocks: [text(t("rulesFairP1"))] },
    {
      id: "prizes",
      title: t("rulesPrizesTitle"),
      blocks: [text(t("rulesPrizesP1", { guarantee: terms.guarantee, split })), text(t("rulesPrizesP2"))]
    },
    { id: "results", title: t("rulesResultsTitle"), blocks: [here(t("rulesResultsP1"))] },
    {
      id: "break",
      title: t("rulesBreakTitle"),
      blocks: [text(t("rulesBreakP1")), text(t("rulesBreakP2", { limit: f.minutes(config.recoveryLimitMs) }))]
    }
  ];
}

/**
 * The rules for a reader who is not in the arena: without the sentences that
 * point at its screens, and without a section that says nothing else.
 */
export function cupRulesOutsideArena(sections: readonly CupRuleSection[]): CupRuleSection[] {
  return sections
    .map((section) => ({ ...section, blocks: section.blocks.filter((block) => !(block.kind === "text" && block.inArena === true)) }))
    .filter((section) => section.blocks.length > 0);
}
