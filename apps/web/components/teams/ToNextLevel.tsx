import { shortAmount } from "../../lib/teams/amount";
import type { CrystalNow } from "../../lib/teams/crystal";
import type { PartProps } from "../../lib/teams/parts";
import { withNodes } from "../../lib/teams/withNodes";
import { Fill } from "./Fill";

export type CrystalWords = Pick<PartProps<unknown>, "t" | "locale"> & { readonly now: CrystalNow };

/** How far it is to the next level. `isWhole`: there is room for all that is known of it, else for what matters most. */
export function ToNextLevel({ now, t, locale, isWhole = false }: CrystalWords & { readonly isWhole?: boolean }) {
  const { next, ahead } = now;
  if (next === null)
    return (
      <>
        <div className="tmBar">
          <i />
        </div>
        <p>{t("highestLevel")}</p>
      </>
    );
  const { level, price, isPaid } = next;
  const says = (done: string | number, whole: string | number): string => (isPaid ? t("coinsAhead", { coins: done }) : t("toLevel", { done, price: whole, next: level }));
  const hints = hintsOf(now, t);
  return (
    <>
      <div className="tmBar" role="progressbar" aria-label={says(ahead, price)} aria-valuemin={0} aria-valuenow={Math.min(ahead, price)} aria-valuemax={price}>
        {/* Of another level it is another bar. */}
        <Fill key={level} part={Math.min(ahead / price, 1)} />
      </div>
      <p aria-hidden="true">{withNodes(says("{sum}", shortAmount(locale, price)), { sum: <b>{shortAmount(locale, ahead)}</b> })}</p>
      {(isWhole ? hints : hints.slice(0, 1)).map((hint) => (
        <p key={hint}>{hint}</p>
      ))}
    </>
  );
}

/** What else is to be known of the next level, the most important first: the days that are missing, and what it pays. */
function hintsOf({ next, days }: CrystalNow, t: CrystalWords["t"]): readonly string[] {
  if (next === null) return [];
  const missing = days === null ? [] : [next.isPaid ? t("daysMissing", { count: days.needed - days.done }) : t("daysPlayed", { done: days.done, days: days.needed })];
  return next.pays === null ? missing : [...missing, t("nextPays", { next: next.level, coins: next.pays })];
}
