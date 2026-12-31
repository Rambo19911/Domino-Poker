"use client";

import { tileLabel } from "@domino-poker/core";
import { useCallback, useRef, useState, type CSSProperties, type MouseEvent, type Ref } from "react";

import type { AnalystTexts } from "../../lib/analyst/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import { useCounted } from "../../lib/league/useCounted";
import { numbersAt, STAGES, trickSpots, type Stage } from "../../lib/puzzles/layout";
import { canPlay, ownTiles, type OwnTile } from "../../lib/puzzles/ownTiles";
import type { DayPuzzle, PlaceView } from "../../lib/puzzles/puzzleView";
import type { Phase } from "../../lib/puzzles/usePhase";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { whole } from "../review/parts";
import { Drawn, EmptyPlace, Light, Numbers, RightSign, RisingColumn, StandingTile, type TileState } from "./parts";

interface Moment {
  readonly phase: Phase;
  readonly stage: Stage;
  readonly locale: Locale;
  readonly text: AnalystTexts;
  /** The words that the review of a game has too. */
  readonly review: ShopTexts;
}

interface SceneProps {
  readonly puzzle: DayPuzzle;
  readonly phase: Phase;
  readonly stage: Stage;
  readonly places: readonly PlaceView[];
  /** By seat. */
  readonly names: readonly string[];
  /** The move that is on its way to the server. */
  readonly chosen: number | null;
  readonly onChoose: (choice: number) => void;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly text: AnalystTexts;
}

/** The trick in the arch, and the hand on the platform. After the answer each tile one could have chosen stands as high as its points. */
export function StageScene({ puzzle, phase, stage, places, names, chosen, onChoose, labels, locale, text }: SceneProps) {
  /** The tile that waits for its number. */
  const [calling, setCalling] = useState<string | null>(null);
  const caller = useRef<HTMLButtonElement>(null);
  const putAway = useCallback((): void => {
    caller.current?.focus({ preventScroll: true });
    setCalling(null);
  }, []);
  const pressBeside = (event: MouseEvent): void => {
    if ((event.target as Element).closest("button") === null) putAway();
  };
  const choose = (choice: number): void => {
    putAway();
    onChoose(choice);
  };
  const pick = ({ key, ways }: OwnTile): void => {
    if (key === calling) putAway();
    else if (ways.length === 1) choose(ways[0]!.choice);
    else setCalling(key);
  };

  const tiles = ownTiles(puzzle, phase, stage);
  const asked = tiles.find(({ key }) => key === calling);
  const moment: Moment = { phase, stage, locale, text, review: shopTexts(locale) };
  return (
    <div className="pzScene" style={{ "--stage-w": `${stage.w}px`, "--stage-h": `${stage.h}px` } as CSSProperties}>
      <div className="pzStage" role="group" aria-label={text("question")} onClick={pressBeside}>
        <Drawn className="pzGround" name={stage.picture} />
        <Trick places={places} names={names} {...moment} />
        {tiles.map(({ key, told, risesFor }) => (told === null ? null : <TileColumn key={key} told={told} risesFor={risesFor} {...moment} />))}
        {tiles.map((one) => (
          <HandTile
            key={one.key}
            one={one}
            ref={one.key === calling ? caller : undefined}
            isCalling={one.key === calling}
            isChosen={one.ways.some(({ choice }) => choice === chosen)}
            onPick={() => pick(one)}
            {...moment}
          />
        ))}
        {asked === undefined ? null : <Numbers label={labels.chooseNumber} ways={asked.ways} at={numbersAt(asked.at, stage)} onChoose={choose} onClose={putAway} />}
      </div>
    </div>
  );
}

/** The four places in the order of play, each with what its player has bid and taken. After the answer only the tiles are left, small. */
function Trick({ places, names, phase, stage, review }: Moment & Pick<SceneProps, "places" | "names">) {
  const asks = phase === "ask";
  const spots = trickSpots(places.length, stage.trick, stage);
  const small = trickSpots(places.filter(({ move }) => move !== null).length, stage.told, stage);
  return places.map(({ seat, bid, taken, isOwn, move }, nth) => {
    const spot = spots[nth]!;
    return (
      <span key={seat} className="pzSeat">
        {isOwn ? null : (
          <p className="pzName" data-gone={!asks || undefined} style={{ left: spot.x, top: spot.y }}>
            <b>{names[seat]}</b> <BidOf words={review("reviewBidHas", { bid, taken })} short={stage === STAGES.tall ? `${bid}/${taken}` : null} />
          </p>
        )}
        {/* Who has played did so before those who are still to come: the first of the places are those of the tiles. */}
        {move === null ? <EmptyPlace at={spot} isOwn={isOwn} isGone={!asks} /> : <StandingTile tile={move.tile} label={tileLabel(move.tile)} at={asks ? spot : small[nth]!} state={asks ? undefined : "calm"} />}
      </span>
    );
  });
}

/** A phone has no room for the words: there it is written as at the phone's tables. Where they take two lines, a number stays with its word. */
const BidOf = ({ words, short }: { readonly words: string; readonly short: string | null }) =>
  short === null ? (
    <span className="pzBid">{words.replace(/ (?=\d)/gu, "\u00a0")}</span>
  ) : (
    <>
      <span aria-hidden="true">{short}</span>
      <span className="srOnly">{words}</span>
    </>
  );

/** On a narrower column the sign stands without its word: "Sinu oma" is 70 px wide. */
const NAMED_FROM = 72;

function TileColumn({ told: { column, points, isBest, isOwn }, risesFor, phase, stage, locale, text }: Moment & Pick<OwnTile, "risesFor"> & { readonly told: NonNullable<OwnTile["told"]> }) {
  const isTold = phase === "told";
  return (
    <>
      {isTold && isBest ? <Light column={column} stage={stage} /> : null}
      <RisingColumn column={column} shelf={stage.shelf} risesFor={risesFor} isBest={isTold && isBest}>
        <b>{phase === "rise" ? <Counting to={points} locale={locale} /> : whole(points, locale)}</b>
        {isTold && isOwn ? (
          <small className="pzMark">
            <RightSign isRight={isBest} />
            {column.w < NAMED_FROM ? null : text("yours")}
          </small>
        ) : null}
      </RisingColumn>
    </>
  );
}

const Counting = ({ to, locale }: { readonly to: number; readonly locale: Locale }) => whole(useCounted(to), locale);

interface HandTileProps extends Moment {
  readonly one: OwnTile;
  readonly ref: Ref<HTMLButtonElement> | undefined;
  readonly isCalling: boolean;
  readonly isChosen: boolean;
  readonly onPick: () => void;
}

function HandTile({ one, ref, isCalling, isChosen, onPick, phase, ...moment }: HandTileProps) {
  const asks = phase === "ask";
  const { tile, ways, at, told, risesFor } = one;
  const state = stateOf(one, phase);
  const seen = phase === "told" ? told : null;
  const shared = { tile, at, look: useLoadout(), state, label: seen === null ? tileLabel(tile) : toldLabel(seen, moment) };
  if (state === "off") return <StandingTile {...shared} isGone={!asks} />;
  const isExpanded = asks && ways.length > 1 ? isCalling : undefined;
  return <StandingTile {...shared} number={seen?.number} risesFor={risesFor} button={{ ref, isPicked: isCalling || isChosen, isExpanded, onPick: asks ? onPick : null }} />;
}

function stateOf(one: OwnTile, phase: Phase): TileState | undefined {
  if (one.told === null && !canPlay(one)) return "off";
  if (phase === "ask") return "open";
  if (phase !== "told") return undefined;
  return one.told!.isBest ? "lit" : "calm";
}

/** All that is seen of a tile and its column, in words. */
function toldLabel({ tile, number, points, isOwn, isBest }: NonNullable<OwnTile["told"]>, { locale, text, review }: Pick<Moment, "locale" | "text" | "review">): string {
  const called = number === null ? "" : ` (${number})`;
  return [`${tileLabel(tile)}${called}: ${whole(points, locale)}`, ...(isOwn ? [text("yours")] : []), ...(isBest ? [review("reviewBest")] : [])].join(", ");
}
