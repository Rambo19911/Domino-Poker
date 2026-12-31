"use client";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { LeagueState } from "../../lib/league/gameState";
import type { LeagueTexts } from "../../lib/league/texts";
import type { MpGameTableView, MpTableSeat } from "../../lib/mp/gameTableView";
import { seatLabel } from "../../lib/mp/seatLabel";
import { formatNumber } from "../../lib/text/format";
import { Dialog } from "../Dialog";
import { PlayerName } from "../PlayerName";
import { WinnerGif } from "../WinnerGif";

export interface LeagueEndProps {
  /** Null: the last trick has just been played, and the server has not said yet that the day counts. */
  readonly over: LeagueState["over"];
  /** The table under the window; null: the page has come after the end. */
  readonly table: MpGameTableView | null;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly t: LeagueTexts;
  readonly onClose: () => void;
}

/** How the day's game ended: the places of the four, or a word why there are none. */
export function LeagueEnd({ over, table, labels, locale, t, onClose }: LeagueEndProps) {
  const isPlayedOut = table?.phase === "gameEnd";
  return (
    <Dialog ariaLabelledBy="league-end-title" className={`alertDialog ${isPlayedOut ? "summaryDialog" : ""}`} onEscape={onClose}>
      <h2 id="league-end-title">{isPlayedOut ? labels.gameOver : t("title")}</h2>
      {isPlayedOut ? <Places table={table} labels={labels} locale={locale} /> : <Said points={over?.points} t={t} />}
      <div className="dialogActions">
        <button className="primaryButton" type="button" onClick={onClose}>
          {labels.ok}
        </button>
      </div>
    </Dialog>
  );
}

/** Without points the day was over before the game. */
function Said({ points, t }: { readonly points: number | undefined; readonly t: LeagueTexts }) {
  if (points === undefined) return <p>{t("dayOver")}</p>;
  return (
    <>
      <p>{t("alreadyPlayed")}</p>
      <p className="leaguePoints">{t("todayResult", { points: t("points", { count: points }) })}</p>
    </>
  );
}

function Places({ table: { seats, standingsSeatOrder }, labels, locale }: { readonly table: MpGameTableView; readonly labels: AppStrings; readonly locale: Locale }) {
  const nameOf = (seat: MpTableSeat): string => seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, labels);
  const ranked = standingsSeatOrder.flatMap((index) => seats.filter(({ gameSeatIndex }) => gameSeatIndex === index));
  return (
    <>
      <div className="winnerBanner">
        {labels.winner}: {ranked.slice(0, 1).map(nameOf)}
      </div>
      <dl className="finalScores">
        {ranked.map((seat, nth) => (
          <div className={nth === 0 ? "winnerRow" : ""} key={seat.gameSeatIndex}>
            <WinnerGif place={nth + 1} className="finalScorePlace" />
            <PlayerName as="dt" variant="compact" loadout={seat.loadout}>{nameOf(seat)}</PlayerName>
            <dd>
              {formatNumber(locale, seat.totalScore)} {labels.pointsLabel}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
