"use client";

import { useEffect, useState } from "react";

import type { CupFormat } from "../../lib/cup/format";
import type { CupLiveApi } from "../../lib/cup/live/useCupLive";
import { weekOf } from "../../lib/cup/model";
import { biggestPrizes, mostCups, type ChampionRows } from "../../lib/cup/tablesView";
import type { CupTexts } from "../../lib/cup/texts";
import { formatNumber } from "../../lib/text/format";

import { PlayerName } from "../PlayerName";
import { CupPlayerAvatar, GoneAvatar } from "./CupPlayerAvatar";

type ChampionsState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly rows: ChampionRows }
  | { readonly kind: "failed"; readonly offline: boolean };

/** The Champions tab: every paid cup's champion, latest first, and who won most. */
export function CupChampions({
  live,
  viewerId,
  t,
  f
}: {
  readonly live: CupLiveApi;
  readonly viewerId: string | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
}) {
  const [state, setState] = useState<ChampionsState>({ kind: "loading" });
  const open = live.link === "open";
  const { champions } = live;
  const lastId = live.state.summary?.data.last?.id;

  // Asked when the tab opens, when the socket is back, and when another cup is settled.
  useEffect(() => {
    if (!open) return;
    let current = true;
    void champions().then((answer) => {
      if (current) setState(answer.ok ? { kind: "ready", rows: answer.value } : { kind: "failed", offline: answer.code === "offline" });
    });
    return () => {
      current = false;
    };
  }, [champions, open, lastId]);

  if (state.kind !== "ready") {
    const text = state.kind === "failed" ? (state.offline ? t("listOffline") : t("listFailed")) : open ? t("loading") : t("listOffline");
    return <p className="cupTablesEmpty">{text}</p>;
  }
  if (state.rows.length === 0) {
    return <p className="cupTablesEmpty">{t("chEmpty")}</p>;
  }
  const number = (value: number): string => formatNumber(f.locale, value);
  const week = (cupId: string): string => {
    const value = weekOf(cupId);
    return value === null ? "" : t("chWeekN", { week: String(value) });
  };
  return (
    <div className="cupChampions">
      <div className="cupChampionsMain">
        <h3>{t("chPast")}</h3>
        <table className="cupChampionTable">
          <thead>
            <tr>
              <th scope="col">{t("chWeek")}</th>
              <th scope="col">{t("chChampion")}</th>
              <th scope="col" data-num="">
                {t("chPlayers")}
              </th>
              <th scope="col" data-num="">
                {t("chPrize")}
              </th>
            </tr>
          </thead>
          <tbody>
            {state.rows.map((row) => (
              <tr key={row.cupId} data-mine={row.u === viewerId || undefined}>
                <td>{week(row.cupId)}</td>
                <td>
                  <span className="cupChampion">
                    <Champion row={row} viewerId={viewerId} />
                  </span>
                </td>
                <td data-num="">{number(row.fieldSize)}</td>
                <td data-num="">{number(row.prize)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <aside className="cupChampionsSide">
        <h3>{t("chMost")}</h3>
        <ul className="cupPeople cupPeopleSmall">
          {mostCups(state.rows, 5).map((each) => (
            <li key={each.player.u} className="cupPerson" data-mine={each.player.u === viewerId || undefined}>
              <CupPlayerAvatar player={each.player} size={22} own={each.player.u === viewerId} />
              <PlayerName variant="compact" loadout={each.player.loadout} className="cupPersonName">{each.player.n}</PlayerName>
              <span className="cupPersonState">{t("chCups", { count: each.cups })}</span>
            </li>
          ))}
        </ul>
        <h3>{t("chBiggest")}</h3>
        <ul className="cupPeople cupPeopleSmall">
          {biggestPrizes(state.rows, 3).map((row) => (
            <li key={row.cupId} className="cupPerson" data-mine={row.u === viewerId || undefined}>
              <Champion row={row} viewerId={viewerId} className="cupPersonName" />
              <span className="cupPersonState">
                {week(row.cupId)}: {number(row.prize)}
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

/** The champion of a cup: the picture and the name, or neither once the account is deleted. */
function Champion({ row, viewerId, className }: { readonly row: ChampionRows[number]; readonly viewerId: string | null; readonly className?: string }) {
  if ("gone" in row) {
    return (
      <>
        <GoneAvatar size={22} />
        <span className={className}>{row.n}</span>
      </>
    );
  }
  return (
    <>
      <CupPlayerAvatar player={row} size={22} own={row.u === viewerId} />
      <PlayerName variant="compact" loadout={row.loadout} {...(className === undefined ? {} : { className })}>
        {row.n}
      </PlayerName>
    </>
  );
}
