"use client";

import { memo } from "react";

import { cup as shared, type cup } from "@domino-poker/shared";

import type { CupFormat } from "../../lib/cup/format";
import { seatsShown, sitterName, type SeatView, type TableViewer, type WatchOffer } from "../../lib/cup/tablesView";
import type { CupTexts } from "../../lib/cup/texts";

import { BotMark } from "./BotMark";
import { CupPlayerAvatar, GoneAvatar } from "./CupPlayerAvatar";
import { PatronBadge } from "./PatronBadge";

/**
 * One table. Drawn again only when its own data changes: a delta keeps every
 * table it does not touch the same object (`applyOps`).
 */
export const TableCard = memo(function TableCard({
  table,
  players,
  rounds,
  final,
  mine,
  t,
  f,
  offer,
  onOpen
}: {
  readonly table: cup.LiveTable;
  readonly players: readonly cup.LivePlayer[];
  readonly rounds: number;
  readonly final: boolean;
  readonly mine: boolean;
  readonly t: CupTexts;
  readonly f: CupFormat;
  /** What the card would do, while tables can be opened; null when they cannot. */
  readonly offer: WatchOffer | null;
  readonly onOpen: (() => void) | undefined;
}) {
  const seats = seatsShown(table, players);
  const state = tableState(table, rounds, t);
  const watches = offer?.kind === "watch";
  const words = [t("tbTable", { table: table.no }), mine ? t("tbYourTable") : "", state, seats.map((seat) => sitterName(seat.player, t("botLabel"))).join(", "), watches ? t("ttWatch") : ""];
  return (
    <article
      className="cupCard"
      data-state={table.st}
      data-mine={mine || undefined}
      data-final={final || undefined}
      data-paused={table.paused === true || undefined}
    >
      {/* Over all the card shows, and as large; the players' pictures stand over it: they are buttons of their own. */}
      {onOpen === undefined ? null : <button type="button" className="cupCardOpen" aria-label={words.filter((word) => word !== "").join(". ")} onClick={onOpen} />}
      <header className="cupCardHead">
        <b>{t("tbTable", { table: table.no })}</b>
        {mine ? <span className="cupCardMine">{t("tbYourTable")}</span> : null}
        <span className="cupCardState">{state}</span>
      </header>
      <ol className="cupSeats">
        {seats.map((seat, index) => (
          <li key={index} className="cupSeat" data-fate={seat.fate ?? undefined} data-bot={seat.player === null || undefined}>
            {seat.player === null ? (
              <BotMark />
            ) : seat.player === "gone" ? (
              <GoneAvatar size={20} />
            ) : (
              <CupPlayerAvatar player={seat.player} size={20} />
            )}
            <span className="cupSeatName">{sitterName(seat.player, t("botLabel"))}</span>
            {seat.player !== null && seat.player !== "gone" && seat.player.patron ? <PatronBadge localeCode={f.locale} /> : null}
            <SeatMarks seat={seat} t={t} />
            {final && seat.place !== null ? (
              <i className="cupMark" data-mark="place" data-place={seat.place}>
                {seat.place}
                <span className="srOnly">{t("plPlace", { place: f.place(seat.place) })}</span>
              </i>
            ) : null}
            <b className="cupSeatPoints">{seat.points ?? shared.GONE_NAME}</b>
          </li>
        ))}
      </ol>
      {table.w > 0 || watches ? (
        <footer className="cupCardFoot">
          {table.w > 0 ? <span>{t("tbWatching", { count: table.w })}</span> : null}
          {watches ? <span className="cupCardWatch">{t("ttWatch")}</span> : null}
        </footer>
      ) : offer?.kind === "no" && offer.why === "full" ? (
        <footer className="cupCardFoot">{t("ttWatchFull")}</footer>
      ) : null}
    </article>
  );
});

/** What pressing a card does: open the viewer's own table, watch another, or nothing. */
export function opener(
  stage: number,
  tableNo: number,
  onOpenTable: ((stage: number, tableNo: number, own: boolean) => void) | undefined,
  offer: WatchOffer,
  canOpenOwn: boolean
): (() => void) | undefined {
  if (onOpenTable === undefined) return undefined;
  if (offer.kind === "own") return canOpenOwn ? () => onOpenTable(stage, tableNo, true) : undefined;
  return offer.kind === "watch" ? () => onOpenTable(stage, tableNo, false) : undefined;
}

function SeatMarks({ seat, t }: { readonly seat: SeatView; readonly t: CupTexts }) {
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

/** Why the viewer cannot watch any table now; null when nothing stands in the way. */
export function watchReason(viewer: TableViewer, t: CupTexts): string | null {
  if (!viewer.signedIn) return t("ttWatchNeedsAccount");
  return viewer.playing ? t("ttWatchAfterYours") : null;
}

/** What a table does now, in words. */
export function tableState(table: cup.LiveTable, rounds: number, t: CupTexts): string {
  if (table.paused === true) return t("tbPaused");
  switch (table.st) {
    case "play":
      return t("tbRound", { round: table.r, rounds });
    case "wait":
      return t("tbWaiting");
    case "done":
      return t("tbDone");
  }
}
