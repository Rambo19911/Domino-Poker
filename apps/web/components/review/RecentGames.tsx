"use client";

import { getStoreItem, hasMatchReview } from "@domino-poker/shared";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { isLocale, type AppStrings, type Locale } from "../../lib/i18n";
import { LEAGUE_EMBLEM } from "../../lib/league/leaguePictures";
import { dayEndOf } from "../../lib/league/ownWeek";
import type { LeagueTexts } from "../../lib/league/texts";
import { isOfLeague, recentGames, type RecentGame } from "../../lib/review/openReview";
import { whenPlayed, type PlayedGame } from "../../lib/review/playedGame";
import { SITE_NAME } from "../../lib/site";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { formatInstant } from "../../lib/text/format";
import { Button } from "../ui/Button";
import { ReviewButton } from "./ReviewButton";

const ANALYST = getStoreItem("bot.sage.match-analyst")?.name;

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
        {SITE_NAME} · {text("reviewRecent")}
      </h3>
      <Games {...games} owned={owned} locale={locale} text={text} />
    </section>
  );
}

type Recent = Awaited<ReturnType<typeof recentGames>> & {
  /** Null: no game of the league is among them. */
  readonly words: LeagueTexts | null;
};

/** The league's words, in all their languages, are not in the page's first load: they come with the first game of it. */
async function withWords(recent: Awaited<ReturnType<typeof recentGames>>, locale: Locale): Promise<Recent> {
  if (!recent.games.some(isOfLeague)) return { ...recent, words: null };
  try {
    const { leagueTexts } = await import("../../lib/league/texts");
    return { ...recent, words: leagueTexts(locale) };
  } catch {
    return { games: recent.games.filter((game) => !isOfLeague(game)), complete: false, words: null };
  }
}

function Games({ labels: t, account, owned, getToken, locale, text }: Omit<RecentGamesProps, "onOpenAdvisor"> & { readonly locale: Locale; readonly text: ShopTexts }) {
  const [recent, setRecent] = useState<Recent | null>(null);
  const read = useCallback(async (): Promise<void> => {
    setRecent(null);
    setRecent(await withWords(await recentGames(account, getToken), locale));
  }, [account, getToken, locale]);
  useEffect(() => void read(), [read]);

  if (recent === null) return <p className="statsHint">…</p>;
  const { games, complete, words } = recent;
  return (
    <>
      {games.length === 0 && complete ? <p className="statsHint">{t.statsNoGamesMode}</p> : null}
      {games.length === 0 ? null : (
        <ul className="recentList">
          {games.map((game, nth) => {
            const { mark, name, facts, played, opens } = rowOf(game, complete && nth === 0, t, words, locale);
            return (
              <li key={game.source.matchId}>
                {mark}
                <span className="recentWhat">
                  {name}
                  <span>
                    {whenPlayed(game.finishedAt, locale, text)} · {facts}
                  </span>
                </span>
                {opens ?? <ReviewButton source={game.source} played={played} owned={owned} getToken={getToken} labels={t} />}
              </li>
            );
          })}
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

interface Row {
  /** The place; of a game of the league, which has none, its own mark. */
  readonly mark: ReactNode;
  readonly name: string;
  readonly facts: string;
  readonly played: PlayedGame;
  /** In place of the button: when the game can be looked at, if that is not now. */
  readonly opens?: string;
}

function rowOf(game: RecentGame, isLast: boolean, t: AppStrings, words: LeagueTexts | null, locale: Locale): Row {
  if (!isOfLeague(game)) {
    return {
      mark: <b>{placeName(t, game.placement)}</b>,
      name: game.source.from === "server" ? t.modeMultiplayer : t.modeSinglePlayer,
      facts: `${t.roundCount}: ${game.rounds}`,
      played: { ...game, isLast }
    };
  }
  const [name, points] = [words!("title"), words!("points", { count: game.points })];
  return {
    mark: <img src={LEAGUE_EMBLEM} alt="" width={36} height={36} draggable={false} />,
    name,
    facts: points,
    played: { finishedAt: game.finishedAt, isLast, ofLeague: { name, points } },
    ...(game.isDayOver ? {} : { opens: words!("analysisAt", { clock: formatInstant(locale, dayEndOf(game.source.day), "time") }) })
  };
}

const placeName = (t: AppStrings, placement: number): string => [t.statsPlace1, t.statsPlace2, t.statsPlace3, t.statsPlace4][placement - 1] ?? "";
