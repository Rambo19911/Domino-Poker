import type { Seat } from "@domino-poker/core/classic";

import { namesOf, SEATS, type RoundRecord, type TableScene, type TableView, type Verdict } from "../../lib/classic/scene";
import { endsWords, roundWords, type SeatNames } from "../../lib/classic/tableWords";
import type { TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import { TileHalf } from "./ClassicTile";

/** The rounds the panel lists: the latest ones. */
const LISTED_ROUNDS = 6;

/**
 * The side panel, where the Domino Poker table has its info panel: the round and the
 * target, every seat's points with a bar to the target, the open ends ("Play a 3 or
 * a 5") and the rounds so far. On a phone it is the points and the open ends only.
 */
export function ClassicPanel({ scene, places, t }: { readonly scene: TableScene; readonly places: TablePlaces; readonly t: ClassicTexts }) {
  const { view, verdict } = scene;
  const who: SeatNames = { names: namesOf(scene), self: scene.self };
  return (
    <aside className="classicPanel" style={{ left: places.panel.x, top: places.panel.y, width: places.panel.w }} aria-label={t("scoreLabel")}>
      <header>
        <b>{t("round", { round: scene.round })}</b>
        <span>{t("firstTo", { target: scene.target })}</span>
      </header>
      <div className="classicRows">
        {SEATS.map((seat) => (
          <ScoreRow
            key={seat}
            seat={seat}
            total={scene.totals[seat]}
            target={scene.target}
            turn={view.turn === seat}
            gain={gainOf(verdict, seat)}
            mine={who.self && seat === 0}
            name={who.names[seat]}
          />
        ))}
      </div>
      <OpenEnds view={view} t={t} />
      <RoundsSoFar history={scene.history} now={view.open ? scene.round : null} who={who} t={t} />
    </aside>
  );
}

/** What a seat won in the round just over; nothing for the others and while the round goes on. */
function gainOf(verdict: Verdict | null, seat: Seat): string {
  return verdict !== null && verdict.kind !== "blockedTie" && verdict.winner === seat ? `+${verdict.gain}` : "";
}

/** A seat's points, with a bar to the target. */
function ScoreRow({
  seat,
  total,
  target,
  turn,
  gain,
  mine,
  name
}: {
  readonly seat: Seat;
  readonly total: number;
  readonly target: number;
  readonly turn: boolean;
  readonly gain: string;
  readonly mine: boolean;
  readonly name: string;
}) {
  return (
    <div className={`classicRow${mine ? " me" : ""}${turn ? " turn" : ""}`} data-seat={seat}>
      <i aria-hidden="true">{mine ? "▸" : ""}</i>
      <span className="classicRowName">{name}</span>
      <span className="classicBar" aria-hidden="true">
        <i style={{ width: `${Math.min(100, (total / target) * 100)}%` }} />
      </span>
      <em>{gain}</em>
      <b className="classicTotal">{total}</b>
    </div>
  );
}

/** The numbers at the line's ends, and what to play on them. */
function OpenEnds({ view, t }: { readonly view: TableView; readonly t: ClassicTexts }) {
  const words = endsWords(view, t);
  if (words === null) return null;
  return (
    <>
      <h3>{t("openEnds")}</h3>
      <div className="classicEnds">
        {view.ends === null
          ? null
          : [view.ends.left, view.ends.right].map((pips, i) => (
              <span key={i} className="classicEndFace">
                <TileHalf pips={pips} />
              </span>
            ))}
        <span className="classicEndsText">{words}</span>
      </div>
    </>
  );
}

/** The latest rounds: who won each and what. The round whose result is shown is marked. */
function RoundsSoFar({
  history,
  now,
  who,
  t
}: {
  readonly history: readonly RoundRecord[];
  readonly now: number | null;
  readonly who: SeatNames;
  readonly t: ClassicTexts;
}) {
  if (history.length === 0) return null;
  return (
    <>
      <h3>{t("roundsSoFar")}</h3>
      <ol className="classicHistory">
        {history.slice(-LISTED_ROUNDS).map((record) => {
          const mine = who.self && record.kind !== "blockedTie" && record.winner === 0;
          return (
            <li key={record.round} className={`${mine ? "me" : ""}${record.round === now ? " now" : ""}`}>
              <span>{record.round}</span>
              <span>{roundWords(record, t, who)}</span>
              <span>{record.kind === "blockedTie" ? "0" : `+${record.gain}`}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
