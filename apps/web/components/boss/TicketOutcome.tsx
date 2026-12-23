"use client";

import { ARENA_EMBLEM_SRC } from "../../lib/boss/bossArt";
import { newBossTitles, nextBossTitle } from "../../lib/boss/ticketCards";
import type { TicketResult } from "../../lib/boss/ticketStore";
import type { AppStrings, Locale } from "../../lib/i18n";
import { artPath } from "../../lib/store/shopArt";
import { shopTexts } from "../../lib/store/texts";

/** What a game on a ticket brought: its points, and the titles and the trophy that came with them. */
export function TicketOutcome({ result, labels, locale }: { readonly result: TicketResult | null; readonly labels: AppStrings; readonly locale: Locale }) {
  const text = shopTexts(locale);
  return (
    <div className="bossOutcome" role="status">
      {content()}
    </div>
  );

  function content() {
    switch (result?.kind) {
      case undefined:
        return null;
      case "noPoints":
        return <p>{text("bossNoPoints")}</p>;
      case "sending":
        return <p>{text("bossSending")}</p>;
      case "notCounted":
        return <p>{text("bossNotCounted")}</p>;
      case "refused":
        return <p>{labels.authErrorGeneric}</p>;
      case "won": {
        const { awarded: count, points, trophy } = result;
        const titles = newBossTitles(points, count);
        const next = nextBossTitle(points);
        return (
          <>
            <div className="gameEndReward">
              <img className="gameEndRewardIcon" src={ARENA_EMBLEM_SRC} alt="" width={512} height={512} draggable={false} />
              <span className="gameEndRewardValue">{text(count === 1 ? "bossPointWon" : "bossPointsWon", { count })}</span>
            </div>
            {trophy ? (
              <p className="bossNews">
                <img src={artPath("trophy.boss-slayer")} alt="" draggable={false} />
                {text("bossNewTrophy")}
              </p>
            ) : null}
            {titles.map((title) => (
              <p className="bossNews" key={title}>{text("bossNewTitle", { title })}</p>
            ))}
            {titles.length > 0 ? <p>{text("bossTitleWear", { tab: text("tabIdentity"), section: text("sectionTitles") })}</p> : null}
            {titles.length === 0 && next !== undefined ? <p>{text("bossNextTitle", { ...next })}</p> : null}
          </>
        );
      }
    }
  }
}
