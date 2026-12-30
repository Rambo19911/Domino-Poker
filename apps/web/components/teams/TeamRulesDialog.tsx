import { useId } from "react";

import { defaultLocale, isLocale, type AppStrings } from "../../lib/i18n";
import { isBonusList, isLevelTable, teamRules, type BonusList, type LevelTable, type TeamRuleSection } from "../../lib/teams/rulesDoc";
import type { TeamTexts } from "../../lib/teams/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { CoinIcon } from "../CoinIcon";
import { RulesFrame, RuleSections } from "../RulesDialog";

/** How Teams works. */
export function TeamRulesDialog({ audio, labels, t, onClose }: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly t: TeamTexts; readonly onClose: () => void }) {
  const locale = isLocale(labels.localeCode) ? labels.localeCode : defaultLocale;
  return (
    <RulesFrame audio={audio} labels={labels} title={t("rules")} onClose={onClose}>
      {teamRules(t, locale).map((section) => (
        <Section key={section.id} section={section} />
      ))}
    </RulesFrame>
  );
}

function Section({ section }: { readonly section: TeamRuleSection }) {
  if (isLevelTable(section)) return <Levels {...section} />;
  if (isBonusList(section)) return <Bonuses {...section} />;
  return <RuleSections sections={[section]} />;
}

/** What the levels of the crystal open, each beside its picture. */
function Bonuses({ title, intro, bonuses }: BonusList) {
  return (
    <section className="rulesSection">
      <h3>{title}</h3>
      <p>{intro}</p>
      <ul className="tmOpens">
        {bonuses.map((bonus) => (
          <li key={bonus.title}>
            <img src={bonus.picture} alt="" width={96} height={96} loading="lazy" draggable={false} />
            <b>{bonus.title}</b>
            <p>{bonus.says}</p>
          </li>
        ))}
      </ul>
    </section>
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
