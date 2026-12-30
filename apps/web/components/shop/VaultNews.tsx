import { crystalBonus, REWARDS, type StoreItem } from "@domino-poker/shared";

import type { Locale } from "../../lib/i18n";
import { sectionLabel } from "../../lib/store/shopTabs";
import { shopTexts } from "../../lib/store/texts";
import { setsCompleted } from "../../lib/store/vaultSets";
import { Button } from "../ui/Button";

/** What the last tile of a set brought: a line for each set, and the way to what can be put on now. */
export function VaultNews({ locale, before, owned, onGo }: {
  readonly locale: Locale;
  /** Owned when the player last heard of it, and now. */
  readonly before: readonly string[];
  readonly owned: readonly string[];
  readonly onGo: (reward: StoreItem) => void;
}) {
  const text = shopTexts(locale);
  const [complete, after] = text("vaultSetDone").split("{reward}");
  return (
    <>
      {setsCompleted(before, owned).map(({ set, reward }) => (
        <p key={set}>
          {complete}
          <span>{text(reward)}</span>
          {after}
        </p>
      ))}
      {/* The crystal of the player's team may have grown meanwhile: that is no news of the vault. */}
      {REWARDS.filter(({ id }) => owned.includes(id) && !before.includes(id) && crystalBonus(id) === undefined).map((reward) => {
        const section = sectionLabel(reward.kind);
        return section === undefined ? null : (
          <Button key={reward.id} variant="secondary" size="sm" onClick={() => onGo(reward)}>
            {text(section)}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </Button>
        );
      })}
    </>
  );
}
