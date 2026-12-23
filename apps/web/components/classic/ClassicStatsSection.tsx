"use client";

import type { classic } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { CLASSIC_NAME } from "../../lib/classic/brand";
import { fetchClassicStats } from "../../lib/classic/standingsApi";
import { statsView, type Figure } from "../../lib/classic/standingsView";
import { classicTexts } from "../../lib/classic/texts";
import type { AppStrings, Locale } from "../../lib/i18n";

type Load = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly stats: classic.ClassicStats };

/**
 * The signed-in player's Classic Domino statistics in their profile: a part of its own
 * under Domino Poker's, never mixed with it. Read when the part is shown.
 */
export function ClassicStatsSection({ getToken, labels: t, locale }: { readonly getToken: () => string | undefined; readonly labels: AppStrings; readonly locale: Locale }) {
  const ct = classicTexts(locale);
  const [load, setLoad] = useState<Load>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: "loading" });
    void fetchClassicStats(getToken()).then((read) => {
      if (cancelled) return;
      setLoad(read.kind === "ready" ? { status: "ready", stats: read.data } : { status: "error" });
    });
    return () => {
      cancelled = true;
    };
  }, [getToken]);

  return (
    <section className="classicStats" aria-labelledby="classic-stats-title">
      <h3 className="statsHeading" id="classic-stats-title">
        {CLASSIC_NAME}
      </h3>
      <p className="statsHint">{ct("statsLead")}</p>
      {load.status === "loading" ? (
        <p className="statsHint">…</p>
      ) : load.status === "error" ? (
        <p className="authError" role="alert">
          {t.statsLoadError}
        </p>
      ) : (
        <StatsFigures stats={load.stats} labels={t} locale={locale} />
      )}
    </section>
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
