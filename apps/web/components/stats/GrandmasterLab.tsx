"use client";

import { getStoreItem, hasAdvancedStats, type AdvancedStats } from "@domino-poker/shared";
import { useCallback, useEffect, useId, useState } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { bidRows, fetchAdvancedStats, weekPoints, winPercent, type StatsScope } from "../../lib/stats/advancedStats";
import { shopTexts } from "../../lib/store/texts";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { intlLocale } from "../../lib/text/translate";
import { Button } from "../ui/Button";
import { RateTable } from "./RateTable";
import { WinRateChart } from "./WinRateChart";

const NAME = getStoreItem("bot.sage.grandmaster-lab")?.name;

interface LabProps {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly getToken: () => string | undefined;
}

/**
 * The advanced statistics, sold as the last level of the Sage: under the free ones in the
 * profile. For who does not own them, one row that leads to where they are sold.
 */
export function GrandmasterLab({ store: { owned, status, load }, onOpenAdvisor, ...lab }: LabProps & {
  readonly store: Pick<UsePlayerStore, "owned" | "status" | "load">;
  readonly onOpenAdvisor: () => void;
}) {
  const text = shopTexts(lab.locale);
  useEffect(() => void load(), [load]);

  if (owned !== null && !hasAdvancedStats(owned)) {
    return (
      <section className="lab">
        <button type="button" className="labOffer" onClick={onOpenAdvisor}>
          <span className="labName">{NAME}</span>
          <span className="labOfferText">{text("aboutSage5")}</span>
        </button>
      </section>
    );
  }
  return (
    <section className="lab" aria-labelledby="lab-title">
      <h3 className="labName" id="lab-title">
        {NAME}
      </h3>
      {owned !== null ? (
        <OwnedLab {...lab} />
      ) : status === "failed" ? (
        <NotLoaded labels={lab.labels} again={text("tryAgain")} onAgain={() => void load()} />
      ) : (
        <Loading />
      )}
    </section>
  );
}

function OwnedLab({ labels, locale, getToken }: LabProps) {
  /** `undefined`: not here yet; `null`: it did not come. */
  const [stats, setStats] = useState<AdvancedStats | null>();
  const read = useCallback(async (): Promise<void> => {
    setStats(undefined);
    setStats((await fetchAdvancedStats(getToken())) ?? null);
  }, [getToken]);
  useEffect(() => void read(), [read]);

  if (stats === undefined) return <Loading />;
  if (stats === null) return <NotLoaded labels={labels} again={shopTexts(locale)("tryAgain")} onAgain={() => void read()} />;
  return <LabNumbers stats={stats} labels={labels} locale={locale} />;
}

function Loading() {
  return <p className="statsHint">…</p>;
}

function NotLoaded({ labels: t, again, onAgain }: { readonly labels: AppStrings; readonly again: string; readonly onAgain: () => void }) {
  return (
    <div className="labFailed" role="alert">
      <p>{t.statsLoadError}</p>
      <Button onClick={onAgain}>{again}</Button>
    </div>
  );
}

function LabNumbers({ stats, labels: t, locale }: { readonly stats: AdvancedStats; readonly labels: AppStrings; readonly locale: Locale }) {
  const text = shopTexts(locale);
  const id = useId();
  const [scope, setScope] = useState<StatsScope>("all");
  const scopes = { all: text("labAll"), sp: t.modeSinglePlayer, mp: t.modeMultiplayer } as const satisfies Record<StatsScope, string>;
  const bots = { medium: t.difficultyMedium, hard: t.difficultyHard, epic: t.difficultyEpic, bosses: text("labBosses") };
  const count = new Intl.NumberFormat(intlLocale(locale));

  return (
    <>
      <div className="labScopes" role="group" aria-labelledby="lab-title">
        {(Object.keys(scopes) as StatsScope[]).map((each) => (
          <button key={each} type="button" aria-pressed={each === scope} onClick={() => setScope(each)}>
            {scopes[each]}
          </button>
        ))}
      </div>

      <div className="labPart">
        <h4 className="labHeading" id={`${id}-bids`}>
          {text("labBids")}
        </h4>
        <RateTable
          labelledBy={`${id}-bids`}
          head={[text("labBid"), text("labPlayed"), text("labMade")]}
          rows={bidRows(stats, scope).map(({ bid, played, percent }) => ({ name: String(bid), count: count.format(played), percent }))}
          untold={text("labCollecting")}
        />
      </div>

      <div className="labPart">
        <h4 className="labHeading" id={`${id}-weeks`}>
          {text("labWeeks")}
        </h4>
        <WinRateChart labelledBy={`${id}-weeks`} points={weekPoints(stats, scope)} count={count} labels={t} locale={locale} />
      </div>

      <div className="labPart">
        <h4 className="labHeading" id={`${id}-bots`}>
          {text("labBots")}
        </h4>
        <p className="labNote">{text("labBotsNote", { epic: t.difficultyEpic })}</p>
        <RateTable
          labelledBy={`${id}-bots`}
          head={["", t.statsGames, t.statsWinRate]}
          rows={(["medium", "hard", "epic", "bosses"] as const).map((kind) => ({
            name: bots[kind],
            count: count.format(stats.bots[kind].games),
            percent: winPercent(stats.bots[kind])
          }))}
          untold={t.statsNoGamesMode}
        />
      </div>
    </>
  );
}
