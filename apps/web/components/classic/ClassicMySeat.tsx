import type { Hand, Tile } from "@domino-poker/core/classic";
import { tileEquals, type DominoTile } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";

import type { Onward, Person, Verdict } from "../../lib/classic/scene";
import type { VerdictWords } from "../../lib/classic/tableWords";
import type { TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import type { Locale } from "../../lib/i18n";
import type { ShownLightning } from "../../lib/slam/useLanding";
import { FrozenDeal } from "../crystal/FrozenDeal";
import { ChargeMark, markedTile } from "../mp/LightningTiles";
import { box, HeldTiles } from "./ClassicSeats";
import { ClassicTile } from "./ClassicTile";

/** The hand as the player holds it: smaller numbers first. */
export function sortedHand(hand: Hand): Tile[] {
  return [...hand].sort((a, b) => a.side1 - b.side1 || a.side2 - b.side2);
}

/**
 * The player's tiles. On the player's turn the tiles that fit an end are lit and the
 * others dimmed; a tile picked to choose its end is lifted. `look`: what the player
 * wears.
 */
export function ClassicHand({
  hand,
  places,
  playable,
  myTurn,
  picked,
  lightning,
  look,
  onTap,
  t,
  locale
}: {
  readonly hand: Hand;
  readonly places: TablePlaces;
  readonly playable: readonly Tile[];
  readonly myTurn: boolean;
  readonly picked: Tile | null;
  readonly lightning: ShownLightning;
  readonly look: PublicLoadout | undefined;
  readonly onTap: (tile: Tile) => void;
  readonly t: ClassicTexts;
  readonly locale: Locale;
}) {
  const { cx, y, tile, gap } = places.hand;
  const tiles = sortedHand(hand);
  const left = cx - (tiles.length * tile + (tiles.length - 1) * gap) / 2;
  return (
    <div className="classicHand" role="group">
      <FrozenDeal look={look} count={tiles.length} />
      {tiles.map((one, i) => {
        const can = playable.some((p) => tileEquals(p, one));
        const lifted = picked !== null && tileEquals(picked, one);
        const { isCharged, button } = markedTile({ localeCode: locale, name: t("playTile", { tile: `${one.side1}-${one.side2}` }), tile: one, lightning });
        const state = myTurn ? (can ? " can" : " cant") : "";
        return (
          <button
            key={`${one.side1}-${one.side2}`}
            type="button"
            className={`classicHandTile${state}${lifted ? " picked" : ""}`}
            style={{ left: left + i * (tile + gap), top: y, fontSize: tile }}
            {...button}
            aria-pressed={lifted}
            disabled={!can}
            onClick={() => onTap(one)}
          >
            <ClassicTile first={one.side1} second={one.side2} look={look} isAlive state={!myTurn ? "wait" : !can ? "off" : lifted ? "pick" : "open"} />
            {isCharged ? <ChargeMark /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** A hand only its owner sees, where the hand's tiles go: a spectator's view of the bottom seat. */
export function HandBacks(held: {
  readonly count: number;
  readonly opened: readonly DominoTile[];
  readonly person: Person;
  readonly places: TablePlaces;
  readonly phone: boolean;
  readonly locale: Locale;
  readonly isTurn?: boolean;
}) {
  return (
    <div className="classicHand">
      <HeldTiles seat={0} {...held} />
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

/** A title of All Fives with more letters than this is written smaller: at full size it takes a third line, which is cut. */
const LONG_TITLE = 20;
const FIVES_LOOK = "classicVerdict fivesVerdict";
const fivesLook = (title: string): string => (title.length > LONG_TITLE ? `${FIVES_LOOK} long` : FIVES_LOOK);

/**
 * The round's result in the hand's place: who won and why, the gain as an addition,
 * and what comes next: a button on to the next round (or to the match's result), or
 * the seconds until the next round is dealt by itself. `fives`: All Fives, whose words
 * are longer, asks for more room for them (classic-fives.css).
 */
export function ClassicVerdict({
  verdict,
  words,
  fives = false,
  places,
  last,
  onward,
  onNext,
  t
}: {
  readonly verdict: Verdict;
  readonly words: VerdictWords;
  readonly fives?: boolean;
  readonly places: TablePlaces;
  readonly last: boolean;
  readonly onward: Onward;
  readonly onNext: () => void;
  readonly t: ClassicTexts;
}) {
  return (
    <section className={fives ? fivesLook(words.title) : "classicVerdict"} style={box(places.verdict)} aria-live="polite">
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
