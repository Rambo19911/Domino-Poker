import type { Hand, Tile } from "@domino-poker/core/classic";
import { tileEquals } from "@domino-poker/core";

import type { Onward, Verdict } from "../../lib/classic/scene";
import type { VerdictWords } from "../../lib/classic/tableWords";
import type { TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import type { TileChoice } from "../../lib/tileLook";
import { box, ClassicBack } from "./ClassicSeats";
import { ClassicTile } from "./ClassicTile";

/** The hand as the player holds it: smaller numbers first. */
export function sortedHand(hand: Hand): Tile[] {
  return [...hand].sort((a, b) => a.side1 - b.side1 || a.side2 - b.side2);
}

/**
 * The player's tiles. On the player's turn the tiles that fit an end are lit and the
 * others dimmed; a tile picked to choose its end is lifted. `look`: what the player
 * chose their tiles to be made of.
 */
export function ClassicHand({
  hand,
  places,
  playable,
  myTurn,
  picked,
  look,
  onTap,
  t
}: {
  readonly hand: Hand;
  readonly places: TablePlaces;
  readonly playable: readonly Tile[];
  readonly myTurn: boolean;
  readonly picked: Tile | null;
  readonly look: TileChoice | undefined;
  readonly onTap: (tile: Tile) => void;
  readonly t: ClassicTexts;
}) {
  const { cx, y, tile, gap } = places.hand;
  const tiles = sortedHand(hand);
  const left = cx - (tiles.length * tile + (tiles.length - 1) * gap) / 2;
  return (
    <div className="classicHand" role="group">
      {tiles.map((one, i) => {
        const can = playable.some((p) => tileEquals(p, one));
        const lifted = picked !== null && tileEquals(picked, one);
        const state = myTurn ? (can ? " can" : " cant") : "";
        return (
          <button
            key={`${one.side1}-${one.side2}`}
            type="button"
            className={`classicHandTile${state}${lifted ? " picked" : ""}`}
            style={{ left: left + i * (tile + gap), top: y, fontSize: tile }}
            aria-label={t("playTile", { tile: `${one.side1}-${one.side2}` })}
            aria-pressed={lifted}
            disabled={!can}
            onClick={() => onTap(one)}
          >
            <ClassicTile first={one.side1} second={one.side2} look={look} state={!myTurn ? "wait" : !can ? "off" : lifted ? "pick" : "open"} />
          </button>
        );
      })}
    </div>
  );
}

/** A hand only its owner sees: as many backs as it holds, where the hand's tiles go (a spectator's view of the bottom seat). */
export function HandBacks({ count, back, places, phone }: {
  readonly count: number;
  /** The back the hand's owner wears. */
  readonly back: string | undefined;
  readonly places: TablePlaces;
  readonly phone: boolean;
}) {
  const { cx, y, tile, gap } = places.hand;
  const left = cx - (count * tile + (count - 1) * gap) / 2;
  return (
    <div className="classicHand" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <ClassicBack key={i} back={back} place={{ x: left + i * (tile + gap), y, w: tile, h: 2 * tile }} phone={phone} />
      ))}
    </div>
  );
}

/** "Your turn", or "Choose an end" while a picked tile waits for its end. */
export function TurnPill({ places, choosing, t }: { readonly places: TablePlaces; readonly choosing: boolean; readonly t: ClassicTexts }) {
  const { x, y, h, fromRight } = places.pill;
  return (
    <div className={`classicPill${fromRight ? " fromRight" : ""}`} style={{ left: x, top: y, height: h }} role="status">
      {choosing ? t("chooseEnd") : t("yourTurn")}
    </div>
  );
}

/**
 * The round's result in the hand's place: who won and why, the gain as an addition,
 * and what comes next: a button on to the next round (or to the match's result), or
 * the seconds until the next round is dealt by itself.
 */
export function ClassicVerdict({
  verdict,
  words,
  places,
  last,
  onward,
  onNext,
  t
}: {
  readonly verdict: Verdict;
  readonly words: VerdictWords;
  readonly places: TablePlaces;
  readonly last: boolean;
  readonly onward: Onward;
  readonly onNext: () => void;
  readonly t: ClassicTexts;
}) {
  return (
    <section className="classicVerdict" style={box(places.verdict)} aria-live="polite">
      <div className="classicVerdictText">
        <h2>{words.title}</h2>
        {words.reason === null ? null : <p>{words.reason}</p>}
        {words.sum === null ? null : <p className="classicSum">{words.sum}</p>}
      </div>
      {verdict.kind === "blockedTie" ? null : <div className="classicGain">+{verdict.gain}</div>}
      {last || onward.kind === "button" ? (
        <button type="button" className="classicNext" onClick={onNext}>
          {last ? t("seeResult") : t("nextRound")}
        </button>
      ) : (
        <span className="classicNext classicNextIn" role="timer">
          {t("nextRoundIn", { seconds: onward.seconds })}
        </span>
      )}
    </section>
  );
}
