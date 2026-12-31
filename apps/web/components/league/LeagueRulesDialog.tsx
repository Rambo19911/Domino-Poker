import type { AppStrings, Locale } from "../../lib/i18n";
import { leagueRules } from "../../lib/league/rulesDoc";
import type { LeagueTexts } from "../../lib/league/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { RulesFrame, RuleSections } from "../RulesDialog";

export interface LeagueRulesDialogProps {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly t: LeagueTexts;
  readonly onClose: () => void;
}

/** How the league works. */
export function LeagueRulesDialog({ audio, labels, locale, t, onClose }: LeagueRulesDialogProps) {
  return (
    <RulesFrame audio={audio} labels={labels} title={t("rules")} onClose={onClose}>
      <RuleSections sections={leagueRules(t, locale)} />
    </RulesFrame>
  );
}
