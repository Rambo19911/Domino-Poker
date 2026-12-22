import { useEffect, useRef } from "react";
import type { Seat } from "@domino-poker/core/classic";
import type { PublicLoadout } from "@domino-poker/shared";

import { namesOf, SEATS, type RoundRecord, type TableScene, type TableView, type Verdict } from "../../lib/classic/scene";
import { endsWords, roundWords, type SeatNames } from "../../lib/classic/tableWords";
import type { TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import { PlayerName } from "../PlayerName";
import { TileHalf } from "./ClassicTile";

/**
 * The side panel, where the Domino Poker table has its info panel: the round and the
 * target, every seat's points with a bar to the target, the open ends ("Play a 3 or
 * a 5") and the rounds so far. On a phone it is the points and the open ends only.
 * The panel never reaches below the edge its place gives it (a room's chat stands
 * under it): what it always shows keeps its height, and the rounds scroll in the
 * room that is left.
 */
export function ClassicPanel({ scene, places, t }: { readonly scene: TableScene; readonly places: TablePlaces; readonly t: ClassicTexts }) {
  const { view, verdict } = scene;
  const who: SeatNames = { names: namesOf(scene), self: scene.self };
  return (
    <aside
      className="classicPanel"
      style={{ left: places.panel.x, top: places.panel.y, width: places.panel.w, maxHeight: places.panel.bottom - places.panel.y }}
      aria-label={t("scoreLabel")}
    >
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
            loadout={scene.seats[seat].person.loadout}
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
  name,
  loadout
}: {
  readonly seat: Seat;
  readonly total: number;
  readonly target: number;
  readonly turn: boolean;
  readonly gain: string;
  readonly mine: boolean;
  readonly name: string;
  /** What the player there wears. */
  readonly loadout: PublicLoadout | undefined;
}) {
  return (
    <div className={`classicRow${mine ? " me" : ""}${turn ? " turn" : ""}`} data-seat={seat}>
      <i aria-hidden="true">{mine ? "▸" : ""}</i>
      <PlayerName variant="compact" loadout={loadout} className="classicRowName">{name}</PlayerName>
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

/**
 * Every round so far: who won each and what. The round whose result is shown is
 * marked. The list scrolls from its newest end (`classic-table.css`), and a round
 * that ends brings it back there, wherever the player had scrolled to.
 */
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
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current !== null) list.current.scrollTop = 0;
  }, [history.length]);
  if (history.length === 0) return null;
  return (
    <>
      <h3 id="classic-rounds-title">{t("roundsSoFar")}</h3>
      <div className="classicHistoryView" ref={list} role="group" aria-labelledby="classic-rounds-title" tabIndex={0}>
        <ol className="classicHistory">
          {history.map((record) => {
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
      </div>
    </>
  );
}
