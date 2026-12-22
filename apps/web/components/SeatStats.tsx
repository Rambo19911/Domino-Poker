import type { CSSProperties } from "react";

import type { AppStrings } from "../lib/i18n";
import type { VisualSeat } from "../lib/mp/gameTableView";

/**
 * The numbers beside an avatar on the desktop tables, single player and multiplayer:
 * the bid, the tricks won and, under them, the Dealer sign and the turn's clock.
 */
export function SeatStats({
  labels,
  visualSeat,
  bid,
  tricksWon,
  isDealer,
  remainingSeconds,
  style
}: {
  readonly labels: AppStrings;
  readonly visualSeat: VisualSeat;
  readonly bid: number;
  readonly tricksWon: number;
  readonly isDealer: boolean;
  /** The clock of this seat's turn; `undefined` = no clock. */
  readonly remainingSeconds?: number | undefined;
  readonly style: CSSProperties;
}) {
  const isSideSeat = visualSeat === 1 || visualSeat === 3;
  const hasClock = remainingSeconds !== undefined;
  return (
    <div className={`playerStats ${isSideSeat ? "sideSeat" : ""}`} style={style}>
      <StatsLine label={labels.tricksBid} value={bid < 0 ? "?" : bid} />
      <StatsLine label={labels.tricksWon} value={tricksWon} />
      {isDealer || hasClock ? (
        <div className="seatSigns">
          {isDealer ? <div className="dealerBadge">{labels.dealer}</div> : null}
          {hasClock ? <div className="mpSeatTimer" aria-label={`${remainingSeconds}s`}>{remainingSeconds}s</div> : null}
        </div>
      ) : null}
    </div>
  );
}

function StatsLine({ label, value }: { readonly label: string; readonly value: number | string }) {
  return (
    <div className="statsLine">
      <span className="statsLabel">{label}</span>: {value}
    </div>
  );
}
