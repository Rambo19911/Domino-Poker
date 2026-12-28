import type { AppStrings } from "../../lib/i18n";
import type { TeamTexts } from "../../lib/teams/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { RulesFrame } from "../RulesDialog";

/** How Teams works. */
export function TeamRulesDialog({ audio, labels, t, onClose }: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly t: TeamTexts; readonly onClose: () => void }) {
  return (
    <RulesFrame audio={audio} labels={labels} title={t("rules")} onClose={onClose}>
      {null}
    </RulesFrame>
  );
}
