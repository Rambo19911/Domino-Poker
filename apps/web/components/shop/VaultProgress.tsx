import { VAULT_ITEMS, vaultLevels, vaultSets, type VaultSet } from "@domino-poker/shared";

import type { Locale } from "../../lib/i18n";
import { shopTexts } from "../../lib/store/texts";

/** The sets in the order they are shown: what each is called, and what it gives. */
const SETS = [
  { set: "doubles", label: "vaultDoubles", reward: "vaultDoublesReward" },
  { set: "trumps", label: "vaultTrumps", reward: "vaultTrumpsReward" },
  { set: "all", label: "vaultAll", reward: "vaultAllReward" }
] as const;

/** How much of the vault is done, and a button for each set, which shows its tiles until it is pressed again. */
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
        <span className="vaultBar">
          <span style={{ width: `${(done / whole) * 100}%` }} />
        </span>
      </div>
      <div className="vaultSets">
        {SETS.map(({ set, label, reward }) => (
          <button key={set} type="button" className="vaultSet" title={text(reward)} aria-pressed={set === highlighted} onClick={() => onHighlight(set === highlighted ? null : set)}>
            <span>{text(label)}</span> <span className="vaultCount">{`${sets[set].have}/${sets[set].need}`}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
