"use client";

import { ANALYST_CONFIG } from "@domino-poker/shared";

import type { AnalystTexts } from "../../lib/analyst/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import { formatInstant } from "../../lib/text/format";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { RulesFrame } from "../RulesDialog";

/** Weeks begin and end at this hour of UTC. */
const MIDNIGHT = 0;

/** How the Analyst's ranking works. */
export function AnalystRulesDialog({ audio, labels, locale, t, onClose }: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly t: AnalystTexts;
  readonly onClose: () => void;
}) {
  return (
    <RulesFrame audio={audio} labels={labels} title={t("rules")} onClose={onClose}>
      <section className="rulesSection">
        <p>{t("rulesRanking")}</p>
        <p>{t("rulesPlace", { need: ANALYST_CONFIG.leastRounds })}</p>
        <p>{t("rulesWeek", { clock: formatInstant(locale, MIDNIGHT, "time", "UTC") })}</p>
      </section>
    </RulesFrame>
  );
}
