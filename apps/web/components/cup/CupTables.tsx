"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";

import type { cup } from "@domino-poker/shared";

import type { CupFormat } from "../../lib/cup/format";
import type { CupLiveApi } from "../../lib/cup/live/useCupLive";
import type { CupModel } from "../../lib/cup/model";
import { stageName, stageRule } from "../../lib/cup/stageText";
import { isMine, playingCount, raceView, seatsOf, visibleTables, type MyPlace, type TableFilter } from "../../lib/cup/tablesView";
import { weekOf } from "../../lib/cup/model";
import type { CupTexts } from "../../lib/cup/texts";
import { formatNumber } from "../../lib/text/format";

import { CupPlayerAvatar } from "./CupPlayerAvatar";

/**
 * The Tables tab: the stages of the cup that is played, every table of the
 * one shown, and beside them the runners-up race of the heats or how the stage
 * goes on. Watching a table is slice 5d's: `onOpenTable` is the hook it fills;
 * without it a table is not a control at all.
 */
export function CupTables({
  cup: model,
  live,
  viewerId,
  t,
  f,
  onOpenTable
}: {
  readonly cup: CupModel;
  readonly live: CupLiveApi;
  readonly viewerId: string | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly onOpenTable?: (stage: number, tableNo: number) => void;
}) {
  const [filter, setFilter] = useState<TableFilter>("all");
  const [query, setQuery] = useState("");
  const played = live.state.summary?.data.played ?? null;
  const shown = live.stage;
  const seat = live.state.me?.data.seat ?? null;
  const mine: MyPlace | null = seat === null || played === null || played.cupId !== model.id ? null : seat;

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
        <StageRail played={played} shown={shown} t={t} f={f} onPick={(index) => live.showStage(index === played.current ? null : index)} />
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
  onPick
}: {
  readonly played: cup.PlayedCup;
  readonly shown: number;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly onPick: (index: number) => void;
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
      {played.stages.map((stage) => {
        const live = stage.state === "running";
        const sub =
          stage.state === "complete"
            ? t("tbStageDone")
            : live
              ? t("tbStagePlaying", { playing: stage.tables - stage.tablesDone, tables: stage.tables })
              : t("tbStagePlan", { count: stage.tables, players: formatNumber(f.locale, stage.players) });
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
            <span className="cupRailSub">{sub}</span>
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
  readonly onOpenTable: ((stage: number, tableNo: number) => void) | undefined;
}) {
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
      {visible.length === 0 ? (
        <p className="cupTablesEmpty">{t("tbNoMatch")}</p>
      ) : (
        <div className="cupTableGrid">
          {visible.map((table) => (
            <TableCard
              key={table.no}
              table={table}
              players={stage.players}
              rounds={rounds}
              final={final}
              mine={isMine(stage.stage, table, mine)}
              t={t}
              onOpen={onOpenTable === undefined ? undefined : () => onOpenTable(stage.stage, table.no)}
            />
          ))}
        </div>
      )}
    </>
  );
}

/**
 * One table. Drawn again only when its own data changes: a delta keeps every
 * table it does not touch the same object (`applyOps`).
 */
const TableCard = memo(function TableCard({
  table,
  players,
  rounds,
  final,
  mine,
  t,
  onOpen
}: {
  readonly table: cup.LiveTable;
  readonly players: readonly cup.LivePlayer[];
  readonly rounds: number;
  readonly final: boolean;
  readonly mine: boolean;
  readonly t: CupTexts;
  readonly onOpen: (() => void) | undefined;
}) {
  const seats = seatsOf(table, players);
  const state =
    table.paused === true
      ? t("tbPaused")
      : table.st === "play"
        ? t("tbRound", { round: table.r, rounds })
        : table.st === "wait"
          ? t("tbWaiting")
          : t("tbDone");
  const body = (
    <>
      <header className="cupCardHead">
        <b>{t("tbTable", { table: table.no })}</b>
        {mine ? <span className="cupCardMine">{t("tbYourTable")}</span> : null}
        <span className="cupCardState">{state}</span>
      </header>
      <ol className="cupSeats">
        {seats.map((seat, index) => (
          <li key={index} className="cupSeat" data-fate={seat.fate ?? undefined} data-bot={seat.player === null || undefined}>
            {seat.player === null ? (
              <span className="cupSeatBot" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <rect x="5" y="8" width="14" height="11" rx="3" />
                  <rect x="11" y="3" width="2" height="5" />
                  <circle cx="9.5" cy="13" r="1.6" fill="var(--cup-layer)" />
                  <circle cx="14.5" cy="13" r="1.6" fill="var(--cup-layer)" />
                </svg>
              </span>
            ) : (
              <CupPlayerAvatar player={seat.player} size={20} />
            )}
            <span className="cupSeatName">{seat.player?.n ?? t("botLabel")}</span>
            <SeatMarks seat={seat} t={t} />
            {final && seat.place !== null ? (
              <i className="cupMark" data-mark="place" data-place={seat.place}>
                {seat.place}
                <span className="srOnly">{t("plPlace", { place: String(seat.place) })}</span>
              </i>
            ) : null}
            <b className="cupSeatPoints">{seat.points}</b>
          </li>
        ))}
      </ol>
      {table.w > 0 ? <footer className="cupCardFoot">{t("tbWatching", { count: table.w })}</footer> : null}
    </>
  );
  const data = {
    "data-state": table.st,
    "data-mine": mine || undefined,
    "data-final": final || undefined,
    "data-paused": table.paused === true || undefined
  };
  return onOpen === undefined ? (
    <article className="cupCard" {...data}>
      {body}
    </article>
  ) : (
    <button type="button" className="cupCard" {...data} onClick={onOpen}>
      {body}
    </button>
  );
});

function SeatMarks({ seat, t }: { readonly seat: ReturnType<typeof seatsOf>[number]; readonly t: CupTexts }) {
  const fate =
    seat.fate === "through" ? (
      <i className="cupMark" data-mark="through" title={t("tbFateThrough")}>
        ✓<span className="srOnly">{t("tbFateThrough")}</span>
      </i>
    ) : seat.fate === "race" ? (
      <i className="cupMark" data-mark="race" title={t("tbFateRace")}>
        ?<span className="srOnly">{t("tbFateRace")}</span>
      </i>
    ) : seat.fate === "out" ? (
      <span className="srOnly">{t("tbFateOut")}</span>
    ) : null;
  return (
    <>
      {fate}
      {seat.autopilot ? (
        <i className="cupMark" data-mark="autopilot" title={t("tbAutopilot")}>
          A<span className="srOnly">{t("tbAutopilot")}</span>
        </i>
      ) : seat.away ? (
        <i className="cupMark" data-mark="away" title={t("tbAway")}>
          <span className="srOnly">{t("tbAway")}</span>
        </i>
      ) : null}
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
            <li key={line.row.u} className="cupRaceRow" data-mine={line.mine || undefined} data-through={line.place <= view.lucky || undefined}>
              <span className="cupRacePlace">{line.place}</span>
              <CupPlayerAvatar player={line.row} size={22} own={line.mine} />
              <span className="cupRaceName">{line.row.n}</span>
              <span className="cupRaceTable" data-live={line.row.live || undefined}>
                T{line.row.t}
              </span>
              <b className="cupRacePoints">{formatNumber(f.locale, line.row.pts)}</b>
              {line.cutBelow ? (
                <span className="cupRaceCut" role="presentation">
                  <span>{t("raceCut")}</span>
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {view.myPlaceBelow !== null ? <p className="cupRaceYou">{t("raceYou", { place: String(view.myPlaceBelow) })}</p> : null}
      {!view.final && view.lines.some((line) => line.row.live) ? <p className="cupFine">{t("raceLiveNote")}</p> : null}
    </>
  );
}
