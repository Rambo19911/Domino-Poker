import type { Seat } from "@domino-poker/core/classic";

import type { SpMatch } from "../../lib/classic/spMatch";
import type { TableView, Verdict } from "../../lib/classic/spView";
import { endsWords, roundWords, seatName } from "../../lib/classic/tableWords";
import type { TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import { TileHalf } from "./ClassicTile";

/** The rounds the panel lists: the latest ones. */
const LISTED_ROUNDS = 6;
const SEATS: readonly Seat[] = [0, 1, 2, 3];

/**
 * The side panel, where the Domino Poker table has its info panel: the round and the
 * target, every seat's points with a bar to the target, the open ends ("Play a 3 or
 * a 5") and the rounds so far. On a phone it is the points and the open ends only.
 */
export function ClassicPanel({
  match,
  view,
  verdict,
  places,
  me,
  t
}: {
  readonly match: SpMatch;
  readonly view: TableView;
  readonly verdict: Verdict | null;
  readonly places: TablePlaces;
  readonly me: string;
  readonly t: ClassicTexts;
}) {
  const { game } = match;
  const ends = endsWords(view, t);
  const shownRound = view.open ? game.round : null;
  return (
    <aside className="classicPanel" style={{ left: places.panel.x, top: places.panel.y, width: places.panel.w }} aria-label={t("scoreLabel")}>
      <header>
        <b>{t("round", { round: game.round })}</b>
        <span>{t("firstTo", { target: game.target })}</span>
      </header>
      <div className="classicRows">
        {SEATS.map((seat) => (
          <div key={seat} className={`classicRow${seat === 0 ? " me" : ""}${view.turn === seat ? " turn" : ""}`} data-seat={seat}>
            <i aria-hidden="true">{seat === 0 ? "▸" : ""}</i>
            <span className="classicRowName">{seatName(seat, me)}</span>
            <span className="classicBar" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (game.totals[seat] / game.target) * 100)}%` }} />
            </span>
            <em>{verdict !== null && verdict.kind !== "blockedTie" && verdict.winner === seat ? `+${verdict.gain}` : ""}</em>
            <b className="classicTotal">{game.totals[seat]}</b>
          </div>
        ))}
      </div>
      {ends === null ? null : (
        <>
          <h3>{t("openEnds")}</h3>
          <div className="classicEnds">
            {view.ends === null ? null : (
              <>
                <span className="classicEndFace">
                  <TileHalf pips={view.ends.left} />
                </span>
                <span className="classicEndFace">
                  <TileHalf pips={view.ends.right} />
                </span>
              </>
            )}
            <span className="classicEndsText">{ends}</span>
          </div>
        </>
      )}
      {match.history.length === 0 ? null : (
        <>
          <h3>{t("roundsSoFar")}</h3>
          <ol className="classicHistory">
            {match.history.slice(-LISTED_ROUNDS).map((record) => (
              <li
                key={record.round}
                className={`${record.kind !== "blockedTie" && record.winner === 0 ? "me" : ""}${record.round === shownRound ? " now" : ""}`}
              >
                <span>{record.round}</span>
                <span>{roundWords(record, t, me)}</span>
                <span>{record.kind === "blockedTie" ? "0" : `+${record.gain}`}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </aside>
  );
}
