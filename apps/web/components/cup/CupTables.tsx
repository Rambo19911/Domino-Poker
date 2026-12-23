"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cup as shared, type cup } from "@domino-poker/shared";

import type { CupFormat } from "../../lib/cup/format";
import type { CupLiveApi } from "../../lib/cup/live/useCupLive";
import type { CupModel } from "../../lib/cup/model";
import { stageName, stageProgress, stageRule } from "../../lib/cup/stageText";
import { isMine, playingCount, raceView, viewerAt, visibleTables, watchOffer, type MyPlace, type TableFilter, type TableViewer } from "../../lib/cup/tablesView";
import { weekOf } from "../../lib/cup/model";
import type { CupTexts } from "../../lib/cup/texts";
import { formatNumber } from "../../lib/text/format";

import { CupPlayerAvatar, GoneAvatar } from "./CupPlayerAvatar";
import { PatronBadge } from "./PatronBadge";
import { opener, TableCard, watchReason } from "./CupTableCard";

export interface CupTablesProps {
  readonly cup: CupModel;
  readonly live: CupLiveApi;
  readonly viewerId: string | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
  /** `own`: the table is the viewer's own: it opens rather than being watched. */
  readonly onOpenTable?: (stage: number, tableNo: number, own: boolean) => void;
  /** The viewer's own table is held here and can be opened. */
  readonly canOpenOwn?: boolean;
}

/**
 * One stage of the cup that is played: the row of its stages, every table of
 * the one shown, and beside them the runners-up race of the heats or how the stage
 * goes on. With `onOpenTable` a table card opens the viewer's own table or
 * watches another, and says up front why it cannot; without it a table is
 * not a control at all.
 */
export function CupTables({
  cup: model,
  live,
  viewerId,
  t,
  f,
  onOpenTable,
  canOpenOwn = false,
  onGrid
}: CupTablesProps & {
  /** Back to the grid of the whole cup. */
  readonly onGrid?: () => void;
}) {
  const [filter, setFilter] = useState<TableFilter>("all");
  const [query, setQuery] = useState("");
  const played = live.state.summary?.data.played ?? null;
  const shown = live.stage;
  const seat = live.state.me?.data.seat ?? null;
  const viewer = viewerAt(live.state, model.id, viewerId);
  const { mine } = viewer;

  if (played === null || shown === null) {
    return <p className="cupTablesEmpty">{live.state.summary === null ? loadingText(live, t) : t("tbNoCup")}</p>;
  }
  const stageRow = played.stages[shown];
  const held = live.state.stages[shown];
  const race = live.state.race?.data ?? null;

  return (
    <div className="cupTables" data-heats={stageRow?.rule === "heats" || undefined}>
      <div className="cupRailWrap">
        <PlayedCupLabel played={played} cupId={model.id} t={t} />
        <StageRail
          played={played}
          shown={shown}
          t={t}
          f={f}
          onPick={(index) => live.showStage(index === played.current ? null : index)}
          {...(onGrid === undefined ? {} : { onGrid })}
        />
      </div>
      <div className="cupTablesMain">
        {held === undefined ? (
          <p className="cupTablesEmpty">{loadingText(live, t)}</p>
        ) : held.data === null ? (
          <p className="cupTablesEmpty">{shown === 0 ? t("tbNotDrawn") : t("tbStageNotDrawn")}</p>
        ) : (
          <StageTables
            stage={held.data}
            rounds={stageRow?.rounds ?? 0}
            final={stageRow?.rule === "final"}
            mine={mine}
            filter={filter}
            query={query}
            onFilter={setFilter}
            onQuery={setQuery}
            t={t}
            f={f}
            viewer={viewer}
            canOpenOwn={canOpenOwn}
            onOpenTable={onOpenTable}
          />
        )}
      </div>
      <aside className="cupTablesSide">
        {stageRow?.rule === "heats" && race !== null && race.cupId === played.cupId ? (
          <Race race={race} viewerId={viewerId} myPlace={mine === null ? null : (seat?.race ?? null)} t={t} f={f} />
        ) : stageRow !== undefined ? (
          <>
            <h3>{t("sideHowTitle")}</h3>
            <p className="cupNote">
              {t("stagePlayers", { players: stageRow.players })} {stageRule(stageRow, t)}
            </p>
          </>
        ) : null}
      </aside>
    </div>
  );
}

/** Over the tabs of a cup that is not this week's: whose tables and players they are. */
export function PlayedCupLabel({ played, cupId, t }: { readonly played: cup.PlayedCup; readonly cupId: string; readonly t: CupTexts }) {
  if (played.cupId === cupId) return null;
  const week = weekOf(played.cupId);
  return (
    <p className="cupTablesLast">
      {t("lastCupTitle")}
      {week === null ? null : <span> · {t("week", { week: String(week) })}</span>}
    </p>
  );
}

function loadingText(live: CupLiveApi, t: CupTexts): string {
  return live.link === "lost" || live.link === "stopped" ? t("tbOffline") : t("tbLoading");
}

function StageRail({
  played,
  shown,
  t,
  f,
  onPick,
  onGrid
}: {
  readonly played: cup.PlayedCup;
  readonly shown: number;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly onPick: (index: number) => void;
  readonly onGrid?: () => void;
}) {
  const nextIndex = played.stages.findIndex((stage) => stage.state === "pending");
  const rail = useRef<HTMLDivElement>(null);
  // On a narrow screen the rail scrolls: the stage shown is brought into it, without moving the page.
  useEffect(() => {
    const box = rail.current;
    const pressed = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (box == null || pressed == null) return;
    const left = pressed.offsetLeft - box.offsetLeft;
    if (left < box.scrollLeft || left + pressed.offsetWidth > box.scrollLeft + box.clientWidth) {
      box.scrollLeft = left - (box.clientWidth - pressed.offsetWidth) / 2;
    }
  }, [shown]);
  return (
    <div className="cupRail" ref={rail} role="group" aria-label={t("tbStages")}>
      {onGrid === undefined ? null : (
        <button type="button" className="cupRailStage cupRailGrid" onClick={onGrid}>
          <span className="cupRailName">
            <span aria-hidden="true">‹ </span>
            {t("tbGrid")}
          </span>
        </button>
      )}
      {played.stages.map((stage) => {
        const live = stage.state === "running";
        return (
          <button
            key={stage.index}
            type="button"
            className="cupRailStage"
            aria-pressed={stage.index === shown}
            data-state={stage.state}
            data-final={stage.rule === "final" || undefined}
            onClick={() => onPick(stage.index)}
          >
            <span className="cupRailName">
              {stageName(stage, t)}
              {live ? <i className="cupRailBadge" data-live="">{t("tbStageLive")}</i> : null}
              {!live && stage.index === nextIndex && played.current === null && stage.index > 0 ? (
                <i className="cupRailBadge">{t("tbStageNext")}</i>
              ) : null}
            </span>
            <span className="cupRailSub">{stageProgress(stage, t, f)}</span>
          </button>
        );
      })}
    </div>
  );
}

const FILTERS: readonly TableFilter[] = ["all", "live", "done", "mine"];

function filterLabel(filter: TableFilter, t: CupTexts): string {
  switch (filter) {
    case "all":
      return t("tbFilterAll");
    case "live":
      return t("tbFilterLive");
    case "done":
      return t("tbFilterDone");
    case "mine":
      return t("tbFilterMine");
  }
}

function StageTables({
  stage,
  rounds,
  final,
  mine,
  filter,
  query,
  onFilter,
  onQuery,
  t,
  f,
  viewer,
  canOpenOwn,
  onOpenTable
}: {
  readonly stage: cup.StageTopic;
  readonly rounds: number;
  readonly final: boolean;
  readonly mine: MyPlace | null;
  readonly filter: TableFilter;
  readonly query: string;
  readonly onFilter: (filter: TableFilter) => void;
  readonly onQuery: (query: string) => void;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly viewer: TableViewer;
  readonly canOpenOwn: boolean;
  readonly onOpenTable: ((stage: number, tableNo: number, own: boolean) => void) | undefined;
}) {
  const why = onOpenTable === undefined ? null : watchReason(viewer, t);
  const sitsHere = mine !== null && mine.stage === stage.stage;
  const active = !sitsHere && filter === "mine" ? "all" : filter;
  const visible = useMemo(() => visibleTables(stage, active, query, mine), [stage, active, query, mine]);
  const playing = playingCount(stage);
  const total = stage.tables.length;
  return (
    <>
      <div className="cupTools">
        <input
          className="cupSearch"
          type="search"
          value={query}
          placeholder={t("tbSearch")}
          aria-label={t("tbSearch")}
          onChange={(event) => onQuery(event.target.value)}
        />
        <div className="cupFilters" role="group" aria-label={t("tbFilters")}>
          {FILTERS.filter((each) => each !== "mine" || sitsHere).map((each) => (
            <button key={each} type="button" className="cupFilter" aria-pressed={each === active} onClick={() => onFilter(each)}>
              {filterLabel(each, t)}
            </button>
          ))}
        </div>
        <p className="cupCount" aria-live="polite">
          {visible.length === total
            ? t("tbCount", { count: total, playing: formatNumber(f.locale, playing) })
            : t("tbShown", { shown: visible.length, tables: total })}
        </p>
      </div>
      {why !== null ? <p className="cupWatchWhy">{why}</p> : null}
      {visible.length === 0 ? (
        <p className="cupTablesEmpty">{t("tbNoMatch")}</p>
      ) : (
        <div className="cupTableGrid">
          {visible.map((table) => {
            const offer = watchOffer(stage, table, viewer, final);
            return (
              <TableCard
                key={table.no}
                table={table}
                players={stage.players}
                rounds={rounds}
                final={final}
                mine={isMine(stage.stage, table, mine)}
                t={t}
                f={f}
                offer={onOpenTable === undefined ? null : offer}
                onOpen={opener(stage.stage, table.no, onOpenTable, offer, canOpenOwn)}
              />
            );
          })}
        </div>
      )}
    </>
  );
}

function Race({
  race,
  viewerId,
  myPlace,
  t,
  f
}: {
  readonly race: cup.RaceTopic;
  readonly viewerId: string | null;
  readonly myPlace: number | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
}) {
  const view = raceView(race, viewerId, myPlace);
  return (
    <>
      <h3>{t("raceTitle")}</h3>
      <p className="cupNote">
        {t("raceLine", { count: view.lucky })} {view.final ? t("raceFinal") : view.live > 0 ? t("raceLive", { count: view.live }) : null}
      </p>
      {view.lines.length === 0 ? (
        <p className="cupNote">{t("raceEmpty")}</p>
      ) : (
        <ol className="cupRace">
          {view.lines.map((line) => (
            <li key={line.row.u || line.place} className="cupRaceRow" data-mine={line.mine || undefined} data-through={line.place <= view.lucky || undefined}>
              <span className="cupRacePlace">{line.place}</span>
              {"gone" in line.row ? <GoneAvatar size={22} /> : <CupPlayerAvatar player={line.row} size={22} own={line.mine} />}
              <span className="cupRaceName">{line.row.n}</span>
              {"gone" in line.row || !line.row.patron ? null : <PatronBadge localeCode={f.locale} />}
              {"gone" in line.row ? null : (
                <span className="cupRaceTable" data-live={line.row.live || undefined}>
                  T{line.row.t}
                </span>
              )}
              <b className="cupRacePoints">{"gone" in line.row ? shared.GONE_NAME : formatNumber(f.locale, line.row.pts)}</b>
              {line.cutBelow ? (
                <span className="cupRaceCut" role="presentation">
                  <span>{t("raceCut")}</span>
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {view.myPlaceBelow !== null ? <p className="cupRaceYou">{t("raceYou", { place: f.place(view.myPlaceBelow) })}</p> : null}
      {!view.final && view.lines.some((line) => line.row.live) ? <p className="cupFine">{t("raceLiveNote")}</p> : null}
    </>
  );
}
