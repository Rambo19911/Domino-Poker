"use client";

import { getStoreItem, hasMatchReview } from "@domino-poker/shared";
import { useCallback, useEffect, useState } from "react";

import { isLocale, type AppStrings, type Locale } from "../../lib/i18n";
import { recentGames } from "../../lib/review/openReview";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { intlLocale } from "../../lib/text/translate";
import { Button } from "../ui/Button";
import { ReviewButton } from "./ReviewButton";

const ANALYST = getStoreItem("bot.sage.4")?.name;

interface RecentGamesProps {
  readonly labels: AppStrings;
  /** Public key of the account. */
  readonly account: string;
  /** What it bought in the store; `null`: not known yet. */
  readonly owned: readonly string[] | null;
  readonly getToken: () => string | undefined;
  readonly onOpenAdvisor: () => void;
}

/** The last games of the account, each with its review; for who has not bought it, what it is and an example. */
export function RecentGames({ owned, onOpenAdvisor, ...games }: RecentGamesProps) {
  const { labels, getToken } = games;
  const locale = isLocale(labels.localeCode) ? labels.localeCode : "en";
  const text = shopTexts(locale);
  if (owned === null) return null;
  if (!hasMatchReview(owned)) {
    return (
      <section className="recentGames">
        <button type="button" className="labOffer" onClick={onOpenAdvisor}>
          <span className="labName">{ANALYST}</span>
          <span className="labOfferText">{text("aboutSage4")}</span>
        </button>
        <ReviewButton source={{ from: "example" }} owned={owned} getToken={getToken} labels={labels} />
      </section>
    );
  }
  return (
    <section className="recentGames" aria-labelledby="recent-games-title">
      <h3 className="labName" id="recent-games-title">
        {text("reviewRecent")}
      </h3>
      <Games {...games} owned={owned} locale={locale} text={text} />
    </section>
  );
}

function Games({ labels: t, account, owned, getToken, locale, text }: Omit<RecentGamesProps, "onOpenAdvisor"> & { readonly locale: Locale; readonly text: ShopTexts }) {
  const [recent, setRecent] = useState<Awaited<ReturnType<typeof recentGames>> | null>(null);
  const read = useCallback(async (): Promise<void> => {
    setRecent(null);
    setRecent(await recentGames(account, getToken));
  }, [account, getToken]);
  useEffect(() => void read(), [read]);

  if (recent === null) return <p className="statsHint">…</p>;
  const { games, complete } = recent;
  return (
    <>
      {games.length === 0 && complete ? <p className="statsHint">{t.statsNoGamesMode}</p> : null}
      {games.length === 0 ? null : (
        <ul className="recentList">
          {games.map((game) => (
            <li key={game.source.matchId}>
              <b>{placeName(t, game.placement)}</b>
              <span className="recentWhat">
                {game.source.from === "server" ? t.modeMultiplayer : t.modeSinglePlayer}
                <span>
                  {dayAndTime(locale, game.finishedAt)} · {t.roundCount}: {game.rounds}
                </span>
              </span>
              <ReviewButton source={game.source} owned={owned} getToken={getToken} labels={t} />
            </li>
          ))}
        </ul>
      )}
      {complete ? null : (
        <div className="labFailed" role="alert">
          <p>{t.authErrorNetwork}</p>
          <Button onClick={() => void read()}>{text("tryAgain")}</Button>
        </div>
      )}
    </>
  );
}

const placeName = (t: AppStrings, placement: number): string => [t.statsPlace1, t.statsPlace2, t.statsPlace3, t.statsPlace4][placement - 1] ?? "";

/** The day and the time on the player's own clock. A browser that lacks the language gets numbers alone. */
function dayAndTime(locale: Locale, instant: number): string {
  const named = Intl.DateTimeFormat.supportedLocalesOf(intlLocale(locale)).length > 0;
  return new Intl.DateTimeFormat(named ? intlLocale(locale) : "uk", { day: "numeric", month: named ? "short" : "numeric", hour: "2-digit", minute: "2-digit" }).format(instant);
}
