"use client";

import type { Rules } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { fetchClassicStats } from "../../lib/classic/standingsApi";
import { STANDINGS_GAMES, standingsWords, statsView, type Figure } from "../../lib/classic/standingsView";
import { classicTexts } from "../../lib/classic/texts";
import { FIVES_ON } from "../../lib/fives/fivesSwitch";
import { fivesTexts } from "../../lib/fives/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import { panelId, tabId, Tabs } from "../ui/Tabs";

type Load = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly stats: classic.ClassicStats };

/**
 * The signed-in player's Classic Domino statistics in their profile: a part of its own
 * under Domino Poker's, never mixed with it, and a switch to All Fives' own. Read
 * when the part is shown, and anew at each turn of the switch.
 */
export function ClassicStatsSection({
  getToken,
  labels: t,
  locale,
  opensOn = "classic"
}: {
  readonly getToken: () => string | undefined;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** The game whose numbers show first. */
  readonly opensOn?: Rules;
}) {
  const [rules, setRules] = useState(opensOn);
  const words = standingsWords(rules, locale);
  const [load, setLoad] = useState<Load>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: "loading" });
    void fetchClassicStats(getToken(), rules).then((read) => {
      if (cancelled) return;
      setLoad(read.kind === "ready" ? { status: "ready", stats: read.data } : { status: "error" });
    });
    return () => {
      cancelled = true;
    };
  }, [getToken, rules]);

  return (
    <section className="classicStats" aria-labelledby="classic-stats-title">
      <h3 className="statsHeading" id="classic-stats-title">
        {words.name}
      </h3>
      <GameStandings base="classic-stats" locale={locale} rules={rules} onRules={setRules}>
        <p className="statsHint">{words.lead}</p>
        {load.status === "loading" ? (
          <p className="statsHint">…</p>
        ) : load.status === "error" ? (
          <p className="authError" role="alert">
            {t.statsLoadError}
          </p>
        ) : (
          <StatsFigures stats={load.stats} labels={t} locale={locale} />
        )}
      </GameStandings>
    </section>
  );
}

/**
 * One game's standings under the switch between the two games; without All Fives
 * in the build, the standings alone. From the first turn on, their place never gets
 * lower than it was at a turn: a window in the middle of the screen would shrink
 * round a shorter list and take the switch away from under the finger.
 */
export function GameStandings({
  base,
  locale,
  rules,
  onRules,
  children
}: {
  /** Prefix of the ids of the switch and its panel, unique on the page. */
  readonly base: string;
  readonly locale: Locale;
  readonly rules: Rules;
  readonly onRules: (rules: Rules) => void;
  readonly children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  if (!FIVES_ON) return children;
  return (
    <>
      <Tabs
        base={base}
        className="standingsSwitch"
        label={fivesTexts(locale)("nextGame")}
        tabs={STANDINGS_GAMES}
        selected={rules}
        onSelect={(next) => {
          setHeight(panel.current?.offsetHeight);
          onRules(next);
        }}
      />
      <div
        ref={panel}
        className="standingsPanel"
        id={panelId(base, rules)}
        role="tabpanel"
        aria-labelledby={tabId(base, rules)}
        style={{ minHeight: height }}
      >
        {children}
      </div>
    </>
  );
}

function StatsFigures({ stats, labels, locale }: { readonly stats: classic.ClassicStats; readonly labels: AppStrings; readonly locale: Locale }) {
  const ct = classicTexts(locale);
  const view = statsView(stats, labels, ct);
  return (
    <>
      <Figures figures={view.totals} />
      <Figures figures={view.places} />
      <h4 className="statsHeading">{ct("statRatedTitle")}</h4>
      <p className="statsHint">{ct("statRatedLead")}</p>
      <Figures figures={view.rated} />
      <p className="classicStatsNote">{view.ratedNote}</p>
    </>
  );
}

/** Numbers under their names. */
function Figures({ figures }: { readonly figures: readonly Figure[] }) {
  return (
    <dl className="classicFigures">
      {figures.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
