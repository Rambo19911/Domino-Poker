"use client";

import { useEffect, useRef, useState } from "react";

import { cup as shared, type cup } from "@domino-poker/shared";

import type { CupFormat } from "../../lib/cup/format";
import type { CupLiveApi } from "../../lib/cup/live/useCupLive";
import { stageName } from "../../lib/cup/stageText";
import type { CupTexts } from "../../lib/cup/texts";
import { formatNumber } from "../../lib/text/format";
import { Button } from "../ui/Button";

import { CupPlayerAvatar } from "./CupPlayerAvatar";
import { PatronBadge } from "./PatronBadge";
import { PlayedCupLabel } from "./CupTables";

type Filter = "all" | "in" | "out";

/** How long typing rests before the search is sent: one request per pause, not per letter. */
const SEARCH_REST_MS = 350;

type ListState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly rows: readonly cup.PlayerRow[]; readonly next: string | null; readonly more: boolean }
  | { readonly kind: "failed"; readonly offline: boolean };

/**
 * The Players tab: everyone in the cup that is played, a page at a time, found
 * by name and filtered by who is still in. Asked over the socket; a new search
 * forgets the answers to the old one.
 */
export function CupPlayers({
  cupId,
  live,
  viewerId,
  t,
  f
}: {
  /** This week's cup: the players of another one are labelled as the last cup's. */
  readonly cupId: string;
  readonly live: CupLiveApi;
  readonly viewerId: string | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
}) {
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const asked = useRef(0);
  const { players } = live;
  const played = live.state.summary?.data.played ?? null;
  const open = live.link === "open";
  const stillIn = played?.stillIn;

  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim().slice(0, shared.MAX_PLAYER_QUERY)), SEARCH_REST_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // The first page: again for a new search, a new filter, a socket that is back, and someone going out.
  useEffect(() => {
    if (!open) return;
    asked.current += 1;
    const mine = asked.current;
    setList({ kind: "loading" });
    void players({ ...(query === "" ? {} : { q: query }), filter }).then((answer) => {
      if (mine !== asked.current) return;
      setList(answer.ok ? { kind: "ready", rows: answer.value.rows, next: answer.value.next, more: false } : { kind: "failed", offline: answer.code === "offline" });
    });
  }, [players, open, query, filter, stillIn]);

  const more = (): void => {
    if (list.kind !== "ready" || list.next === null) return;
    const mine = asked.current;
    const before = list;
    setList({ ...before, more: true });
    void players({ ...(query === "" ? {} : { q: query }), filter, cursor: list.next }).then((answer) => {
      if (mine !== asked.current) return;
      setList(answer.ok ? { kind: "ready", rows: [...before.rows, ...answer.value.rows], next: answer.value.next, more: false } : { ...before, more: false });
    });
  };

  const field = played?.stages[0]?.players;
  return (
    <div className="cupPlayers">
      {played === null ? null : <PlayedCupLabel played={played} cupId={cupId} t={t} />}
      <div className="cupTools">
        <input
          className="cupSearch"
          type="search"
          value={typed}
          maxLength={shared.MAX_PLAYER_QUERY}
          placeholder={t("plSearch")}
          aria-label={t("plSearch")}
          onChange={(event) => setTyped(event.target.value)}
        />
        <div className="cupFilters" role="group" aria-label={t("plFilters")}>
          {(["all", "in", "out"] as const).map((each) => (
            <button key={each} type="button" className="cupFilter" aria-pressed={each === filter} onClick={() => setFilter(each)}>
              {each === "all" ? t("plFilterAll") : each === "in" ? t("plFilterIn") : t("plFilterOut")}
            </button>
          ))}
        </div>
        {field !== undefined && played !== null ? (
          <p className="cupCount">
            {played.state === "running"
              ? t("plCount", { field: formatNumber(f.locale, field), stillIn: formatNumber(f.locale, played.stillIn) })
              : t("stagePlayers", { players: field })}
          </p>
        ) : null}
      </div>
      {played === null ? (
        <p className="cupTablesEmpty">{t("plNone")}</p>
      ) : !open && list.kind !== "ready" ? (
        <p className="cupTablesEmpty">{t("listOffline")}</p>
      ) : list.kind === "loading" ? (
        <p className="cupTablesEmpty">{t("loading")}</p>
      ) : list.kind === "failed" ? (
        <p className="cupTablesEmpty">{list.offline ? t("listOffline") : t("listFailed")}</p>
      ) : list.rows.length === 0 ? (
        <p className="cupTablesEmpty">{t("plNoMatch")}</p>
      ) : (
        <>
          <ul className="cupPeople">
            {list.rows.map((row) => (
              <li key={row.u} className="cupPerson" data-mine={row.u === viewerId || undefined} data-state={row.state}>
                <CupPlayerAvatar player={row} size={34} own={row.u === viewerId} />
                <span className="cupPersonName">{row.n}</span>
                {row.patron ? <PatronBadge localeCode={f.locale} /> : null}
                <span className="cupPersonState">{personState(row, played, t, f)}</span>
              </li>
            ))}
          </ul>
          {list.next !== null ? (
            <div className="cupMore">
              <Button className="cupAction" variant="secondary" loading={list.more} disabled={!open} onClick={more}>
                {t("plMore")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function personState(row: cup.PlayerRow, played: cup.PlayedCup, t: CupTexts, f: CupFormat): string {
  const stage = played.stages[row.stage];
  switch (row.state) {
    case "playing":
      return stage === undefined ? t("tbTable", { table: row.tableNo }) : t("plPlaying", { stage: stageName(stage, t), table: row.tableNo });
    case "eliminated":
      return stage === undefined ? t("tbFateOut") : t("plOut", { stage: stageName(stage, t) });
    case "finalist":
      return row.place === null ? t("plFinalist") : t("plPlace", { place: f.place(row.place) });
  }
}
