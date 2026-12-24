"use client";

import { tileKey, tileLabel, type DominoTile } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";
import { useId, useState, type CSSProperties, type ReactNode } from "react";

import { isLocale, type AppStrings } from "../../lib/i18n";
import { calledNumber, chance, mistakeView, whyBetter, type BidView, type HandTile, type MistakeView, type SeatView } from "../../lib/review/mistakeView";
import type { ReviewMove } from "../../lib/review/gameAnalysis";
import type { ReviewedMove } from "../../lib/review/reviewedMove";
import { seatLabel } from "../../lib/mp/seatLabel";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { lightningTexts, type ShopTexts } from "../../lib/store/texts";
import { DominoTileView } from "../DominoTileView";
import { Button } from "../ui/Button";

interface Texts {
  readonly labels: AppStrings;
  readonly text: ShopTexts;
}

/** The biggest mistakes of a game, one at a time, in the order they were made. */
export function Mistakes({ review, worst, labels, text }: Texts & { readonly review: MatchReview; readonly worst: readonly ReviewedMove[] }) {
  const title = useId();
  const mistakes = [...worst].sort((one, other) => one.index - other.index);
  // By its place in the game: another one found meanwhile does not take away the one being read.
  const [picked, setPicked] = useState(mistakes[0]!.index);
  const at = Math.max(0, mistakes.findIndex(({ index }) => index === picked));
  const move = mistakes[at]!;
  const view = mistakeView(review, move);
  return (
    <>
      <section className="reviewMistake" aria-labelledby={title}>
        <h3 className="reviewMoment" id={title} aria-live="polite">
          {mistakes.length > 1 ? <b>{text("reviewNth", { nth: at + 1, total: mistakes.length })}</b> : null}{" "}
          <span>{text("reviewWhere", { round: view.round, rounds: review.rounds, trick: view.trick })}</span>
        </h3>
        <Board view={view} review={review} labels={labels} text={text} />
        <Verdict move={move} own={view.own} labels={labels} text={text} />
      </section>
      {mistakes.length > 1 ? <Steps at={at} of={mistakes.length} onGo={(to) => setPicked(mistakes[to]!.index)} text={text} /> : null}
    </>
  );
}

/** From one mistake to another. A button with nowhere to go stays where it is, and keeps the focus. */
function Steps({ at, of, onGo, text }: { readonly at: number; readonly of: number; readonly onGo: (to: number) => void; readonly text: ShopTexts }) {
  const step = (to: number, name: string) => (
    <Button variant="secondary" aria-disabled={to < 0 || to >= of} onClick={() => (to < 0 || to >= of ? undefined : onGo(to))}>
      {name}
    </Button>
  );
  return (
    <div className="reviewSteps">
      {step(at - 1, text("reviewPrevious"))}
      <span aria-hidden="true">
        {at + 1} / {of}
      </span>
      {step(at + 1, text("reviewNext"))}
    </div>
  );
}

function Verdict({ move, own, labels, text }: Texts & { readonly move: ReviewedMove; readonly own: BidView }) {
  const locale = isLocale(labels.localeCode) ? labels.localeCode : "en";
  return (
    <div className="reviewVerdict">
      <div className="reviewMoves">
        {(["played", "best"] as const).map((which) => (
          <figure key={which} data-move={which}>
            <figcaption>
              <Sign of={which} />
              {text(which === "played" ? "reviewPlayed" : "reviewBetter")}
            </figcaption>
            <Tile move={move[which]} />
            <p>
              <strong>{chance(which === "played" ? move.before : move.after, locale)}</strong> <span>{text("reviewChance")}</span>
            </p>
          </figure>
        ))}
      </div>
      <h4>{text("reviewWhy")}</h4>
      <p className="reviewWhy">{whyBetter(move, own, text)}</p>
      <p className="reviewNote">{text("reviewNote")}</p>
    </div>
  );
}

/** What the player saw, from their own bid to the tiles they could choose from. */
function Board({ view, review, labels, text }: Texts & { readonly view: MistakeView; readonly review: MatchReview }) {
  const nameOf = (seat: number): string => seatLabel(review.names[seat] ?? undefined, true, seat, labels);
  return (
    <div className="reviewBoard">
      <h4>{labels.tricksBid}</h4>
      <p className="reviewOwn">{ownBid(view.own, text)}</p>
      <ul className="reviewSeats">
        {view.others.map((one) => (
          <Seat key={one.seat} view={one} name={nameOf(one.seat)} labels={labels} text={text} />
        ))}
      </ul>
      {view.trickTiles.length === 0 ? (
        <p className="reviewLed">{text("reviewYouLead")}</p>
      ) : (
        <>
          <h4>
            {text("reviewOnTable")}
            {view.asked === null ? null : <b className="reviewAsked">{`${labels.required}: ${view.asked === "trump" ? labels.trump : view.asked}`}</b>}
          </h4>
          <ol className="reviewTrick">
            {view.trickTiles.map((move) => (
              <li key={move.seat}>
                <Tile move={move} />
                <span className="reviewWho">{nameOf(move.seat)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <h4>{text("reviewHand")}</h4>
      <ul className="reviewHand" aria-label={text("reviewHand")} style={{ "--tiles": view.hand.length } as CSSProperties}>
        {view.hand.map((one) => (
          <InHand key={tileKey(one.tile)} {...one} text={text} />
        ))}
      </ul>
    </div>
  );
}

const ownBid = ({ bid, taken }: BidView, text: ShopTexts): string => (bid > taken ? text("reviewNeeds", { bid, taken, left: bid - taken }) : text("reviewNoMore", { bid, taken }));

function Seat({ view: { bid, taken, revealed }, name, labels, text }: Texts & { readonly view: SeatView; readonly name: string }) {
  return (
    <li>
      <span className="reviewWho">{name}</span>{" "}
      <span>{text("reviewBidHas", { bid, taken })}</span>
      {revealed.map((tile) => (
        <span key={tileKey(tile)} className="reviewRevealed">
          <Tile move={{ tile }} />
          <span className="srOnly">{lightningTexts(labels.localeCode).seen(tileLabel(tile))}</span>
        </span>
      ))}
    </li>
  );
}

function InHand({ tile, mayPlay, isPlayed, isBest, text }: HandTile & { readonly text: ShopTexts }) {
  const marks: ReactNode[] = [];
  if (isPlayed) marks.push(<Sign key="played" of="played" />);
  if (isBest) marks.push(<Sign key="best" of="best" />);
  return (
    <li data-played={isPlayed || undefined} data-best={isBest || undefined}>
      <Tile move={{ tile }} mayPlay={mayPlay} />
      {marks.length === 0 ? null : <span className="reviewMarks">{marks}</span>}
      <span className="srOnly">{[isPlayed ? text("reviewPlayed") : "", isBest ? text("reviewBetter") : ""].filter(Boolean).join(", ")}</span>
    </li>
  );
}

/** Red and green look the same to some: each also has a sign of its own. */
function Sign({ of }: { readonly of: "played" | "best" }) {
  return (
    <span className="reviewSign" data-move={of} aria-hidden="true">
      {of === "played" ? "✕" : "✓"}
    </span>
  );
}

/** A tile at the size of the place it lies in, with the number it was called by. */
function Tile({ move, mayPlay = true }: { readonly move: { readonly tile: DominoTile; readonly declaredNumber?: number | undefined }; readonly mayPlay?: boolean }) {
  const look = useLoadout();
  const called = calledNumber(move as ReviewMove);
  return (
    <span className="reviewTile">
      <span aria-hidden="true">
        <DominoTileView tile={move.tile} isPlayable={mayPlay} look={look} />
      </span>
      {called === null ? null : (
        <b className="reviewCalled" aria-hidden="true">
          {called}
        </b>
      )}
      <span className="srOnly">
        {tileLabel(move.tile)}
        {called === null ? "" : ` (${called})`}
      </span>
    </span>
  );
}
