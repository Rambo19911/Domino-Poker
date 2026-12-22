import { VAULT_ITEMS, vaultLevels, vaultSets, type VaultSet } from "@domino-poker/shared";

import type { Locale } from "../../lib/i18n";
import { artPath } from "../../lib/store/shopArt";
import { shopTexts } from "../../lib/store/texts";
import { VAULT_SETS } from "../../lib/store/vaultSets";

/** The trophy for the whole vault. Its name is English in every language, as those of the items are. */
const TROPHY = { id: "trophy.vault-master", name: "Vault Master" } as const;

/** How much of the vault is done, the trophy once it all is, and a button for each set, which shows its tiles until it is pressed again. */
export function VaultProgress({ locale, owned, highlighted, onHighlight }: {
  readonly locale: Locale;
  readonly owned: readonly string[];
  readonly highlighted: VaultSet | null;
  readonly onHighlight: (set: VaultSet | null) => void;
}) {
  const text = shopTexts(locale);
  const sets = vaultSets(owned);
  const done = vaultLevels(owned).reduce<number>((sum, level) => sum + level, 0);
  const whole = VAULT_ITEMS.length;
  return (
    <div className="vaultTop">
      <div className="vaultProgress" role="progressbar" aria-label={text("sectionVault")} aria-valuemin={0} aria-valuemax={whole} aria-valuenow={done} aria-valuetext={`${done} / ${whole}`}>
        <span>{`${done} / ${whole}`}</span>
        {done < whole ? (
          <span className="vaultBar">
            <span style={{ width: `${(done / whole) * 100}%` }} />
          </span>
        ) : null}
      </div>
      {done < whole ? null : (
        <span className="vaultTrophy">
          <img src={artPath(TROPHY.id)} alt="" draggable={false} />
          {TROPHY.name}
        </span>
      )}
      <div className="vaultSets">
        {VAULT_SETS.map(({ set, label, reward }) => {
          const { have, need } = sets[set];
          return (
            <button key={set} type="button" className="vaultSet" data-done={have === need || undefined} title={text(reward)} aria-pressed={set === highlighted} onClick={() => onHighlight(set === highlighted ? null : set)}>
              <span>{text(label)}</span>{" "}
              <span className="vaultCount">
                {have === need ? (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                ) : null}
                {`${have}/${need}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
