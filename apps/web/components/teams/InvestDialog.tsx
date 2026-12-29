"use client";

import type { CrystalNow } from "../../lib/teams/crystal";
import { crystalPictures } from "../../lib/teams/crystalPictures";
import { OwnCoinsDialog, type OwnCoinsProps } from "./OwnCoinsDialog";
import { ToNextLevel } from "./ToNextLevel";

/** Own coins for the crystal: before any go it is said what the next level takes and pays, and that they do not come back. */
export function InvestDialog({ now, ...props }: OwnCoinsProps & { readonly now: CrystalNow }) {
  const { state, t, locale } = props;
  return (
    <OwnCoinsDialog
      {...props}
      deed="invest"
      title={t("investTitle")}
      picture={
        <>
          <img className="tmCrystalStill" src={crystalPictures(now.level).still} alt="" draggable={false} />
          <div className="tmToNext">
            <strong>{t("level", { level: now.level })}</strong>
            <ToNextLevel now={now} t={t} locale={locale} isWhole />
          </div>
        </>
      }
      limit={{ most: now.takes, says: t("crystalTakes", { coins: now.takes }) }}
      note={t(state.closes === null ? "staysForGood" : "investCloses")}
      words={(amount) => (amount === null ? t("invest") : t("doInvest", { coins: amount }))}
    />
  );
}
