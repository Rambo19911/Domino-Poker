import { useId } from "react";

import { defaultLocale, isLocale, type AppStrings } from "../../lib/i18n";
import { isLevelTable, teamRules, type LevelTable } from "../../lib/teams/rulesDoc";
import type { TeamTexts } from "../../lib/teams/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { CoinIcon } from "../CoinIcon";
import { RulesFrame, RuleSections } from "../RulesDialog";

/** How Teams works. */
export function TeamRulesDialog({ audio, labels, t, onClose }: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly t: TeamTexts; readonly onClose: () => void }) {
  const locale = isLocale(labels.localeCode) ? labels.localeCode : defaultLocale;
  return (
    <RulesFrame audio={audio} labels={labels} title={t("rules")} onClose={onClose}>
      {teamRules(t, locale).map((section) => (isLevelTable(section) ? <Levels key={section.id} {...section} /> : <RuleSections key={section.id} sections={[section]} />))}
    </RulesFrame>
  );
}

/** What each level of the crystal costs, asks and pays. */
function Levels({ title, heads, rows }: LevelTable) {
  const titleId = useId();
  return (
    <section className="rulesSection">
      <h3 id={titleId}>{title}</h3>
      <table className="tmLevels" aria-labelledby={titleId}>
        <thead>
          <tr>
            <th scope="col">{heads.level}</th>
            <th scope="col">
              <CoinIcon />
              {heads.costs}
            </th>
            <th scope="col">{heads.days}</th>
            <th scope="col">
              <CoinIcon />
              {heads.pays}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ level, costs, days, pays }) => (
            <tr key={level}>
              <th scope="row">{level}</th>
              <td>{costs}</td>
              <td>{days}</td>
              <td>{pays}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
