"use client";

import { useMemo, useState } from "react";

import type { cup } from "@domino-poker/shared";

import { cupGrid, type GridTable } from "../../lib/cup/grid";
import { playedOf } from "../../lib/cup/live/topics";
import { viewerAt, watchOffer } from "../../lib/cup/tablesView";

import { CupGrid } from "./CupGrid";
import { opener, TableCard, watchReason } from "./CupTableCard";
import { CupTables, PlayedCupLabel, type CupTablesProps } from "./CupTables";

/**
 * The Tables tab: the whole cup as one grid, and from a stage's heading the
 * list of its tables. The grid is this week's cup: before the draw its cards
 * are as many as the registered players fill, and empty. The cup played last
 * is one press away until the next one is drawn.
 */
export function CupTablesTab(props: CupTablesProps) {
  const { cup: model, live, t } = props;
  const [listed, setListed] = useState(false);
  // By its id: whoever watches a final keeps seeing it when the next cup opens.
  const [cupId, setCupId] = useState(model.id);
  const played = playedOf(live.state);
  const last = played !== null && played.cupId !== model.id ? played : null;
  const nothingPlanned = model.phase === "cancelled";
  const shown = last !== null && (cupId === last.cupId || nothingPlanned) ? last : last === null ? played : null;

  if (listed && shown !== null) return <CupTables {...props} onGrid={() => setListed(false)} />;
  if (shown === null && nothingPlanned) return <p className="cupTablesEmpty">{t("tbNoCup")}</p>;
  return (
    <div className="cupWhole">
      {last === null || nothingPlanned ? null : (
        <div className="cupFilters cupWholePick" role="group" aria-label={t("title")}>
          <button type="button" className="cupFilter" aria-pressed={shown === null} onClick={() => setCupId(model.id)}>
            {model.week === null ? t("title") : t("week", { week: String(model.week) })}
          </button>
          <button type="button" className="cupFilter" aria-pressed={shown !== null} onClick={() => setCupId(last.cupId)}>
            <PlayedCupLabel played={last} cupId={model.id} t={t} />
          </button>
        </div>
      )}
      <WholeCup
        {...props}
        key={shown?.cupId ?? model.id}
        played={shown}
        onStage={(index) => {
          live.showStage(index);
          setListed(true);
        }}
      />
    </div>
  );
}

function WholeCup({
  cup: model,
  live,
  viewerId,
  t,
  f,
  onOpenTable,
  canOpenOwn = false,
  played,
  onStage
}: CupTablesProps & {
  /** The cup drawn in the grid; null while it is this week's plan. */
  readonly played: cup.PlayedCup | null;
  readonly onStage: (index: number) => void;
}) {
  const topics = live.state.stages;
  const viewer = viewerAt(live.state, model.id, viewerId);
  const { mine } = viewer;
  const planned = model.stages;
  const stages = useMemo(() => played?.stages ?? planned.map((row) => row.stage), [played, planned]);
  const view = useMemo(
    () => cupGrid(stages, (index) => (played === null ? null : (topics[index]?.data ?? null)), mine),
    [stages, topics, played, mine]
  );
  const offline = live.link === "lost" || live.link === "stopped";

  const details = ({ stage, table }: GridTable) => {
    const topic = topics[stage]?.data;
    const row = stages[stage];
    if (topic == null || table === null || row === undefined) return null;
    const final = row.rule === "final";
    const offer = watchOffer(topic, table, viewer, final);
    const why = onOpenTable === undefined || table.st === "done" || offer.kind === "own" ? null : watchReason(viewer, t);
    return (
      <>
        <TableCard
          table={table}
          players={topic.players}
          rounds={row.rounds}
          final={final}
          mine={offer.kind === "own"}
          t={t}
          f={f}
          offer={onOpenTable === undefined ? null : offer}
          onOpen={opener(stage, table.no, onOpenTable, offer, canOpenOwn)}
        />
        {why === null ? null : <p className="cupFine">{why}</p>}
      </>
    );
  };

  return (
    <CupGrid
      view={view}
      viewerId={viewerId}
      note={offline ? t("tbOffline") : played === null ? t("tbNotDrawn") : null}
      details={details}
      {...(played === null ? {} : { onStage })}
      t={t}
      f={f}
    />
  );
}
