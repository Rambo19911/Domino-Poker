import type { AppStrings } from "../../lib/i18n";
import { teamRules } from "../../lib/teams/rulesDoc";
import type { TeamTexts } from "../../lib/teams/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { RulesFrame, RuleSections } from "../RulesDialog";

/** How Teams works. */
export function TeamRulesDialog({ audio, labels, t, onClose }: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly t: TeamTexts; readonly onClose: () => void }) {
  return (
    <RulesFrame audio={audio} labels={labels} title={t("rules")} onClose={onClose}>
      <RuleSections sections={teamRules(t)} />
    </RulesFrame>
  );
}
