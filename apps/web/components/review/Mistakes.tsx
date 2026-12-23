"use client";

import { tileKey, tileLabel, type DominoTile } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";
import { useId, useState, type CSSProperties, type ReactNode } from "react";

import { isLocale, type AppStrings } from "../../lib/i18n";
import { calledNumber, chance, mistakeView, whyBetter, type HandTile, type MistakeView, type SeatView } from "../../lib/review/mistakeView";
import type { ReviewedMove, ReviewMove } from "../../lib/review/reviewedMove";
import { seatLabel } from "../../lib/mp/seatLabel";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { lightningTexts, type ShopTexts } from "../../lib/store/texts";
import { DominoTileView } from "../DominoTileView";
import { Button } from "../ui/Button";
import { panelId, tabId, Tabs } from "../ui/Tabs";

interface Texts {
  readonly labels: AppStrings;
  readonly text: ShopTexts;
}

/** The biggest mistakes of a game, one at a time. */
export function Mistakes({ review, worst, labels, text }: Texts & { readonly review: MatchReview; readonly worst: readonly ReviewedMove[] }) {
  const base = useId();
  // By its place in the game: a bigger one found meanwhile does not take away the one being read.
  const [picked, setPicked] = useState(worst[0]!.index);
  const at = Math.max(0, worst.findIndex(({ index }) => index === picked));
  const move = worst[at]!;
  const id = String(move.index);
  return (
    <>
      <Tabs
        base={base}
        className="reviewTabs"
        label={text("reviewTitle")}
        tabs={worst.map(({ index }, nth) => ({ id: String(index), label: `${nth + 1} · ${labels.roundLabel} ${review.decisions[index]!.round}` }))}
        selected={id}
        onSelect={(next) => setPicked(Number(next))}
      />
      <div className="reviewMistake" role="tabpanel" id={panelId(base, id)} aria-labelledby={tabId(base, id)} tabIndex={0}>
        <Board view={mistakeView(review, move)} review={review} labels={labels} text={text} />
        <div className="reviewVerdict">
          <Verdict move={move} bid={review.decisions[move.index]!.bids[review.seat]!} labels={labels} text={text} />
          {worst.length > 1 ? (
            <Button className="reviewNext" onClick={() => setPicked(worst[(at + 1) % worst.length]!.index)}>
              {text("reviewNext")}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Verdict({ move, bid, labels, text }: Texts & { readonly move: ReviewedMove; readonly bid: number }) {
  const locale = isLocale(labels.localeCode) ? labels.localeCode : "en";
  return (
    <>
      <div className="reviewMoves">
        {(["played", "best"] as const).map((which) => (
          <figure key={which} data-move={which}>
            <figcaption>
              <Sign of={which} />
              {text(which === "played" ? "reviewPlayed" : "reviewBetter")}
            </figcaption>
            <Tile move={move[which]} />
            <strong>{chance(which === "played" ? move.before : move.after, locale)}</strong>
          </figure>
        ))}
      </div>
      <p className="reviewWhy">{whyBetter(move, bid, text, locale)}</p>
      <p className="reviewNote">{text("reviewNote")}</p>
    </>
  );
}

function Board({ view, review, labels, text }: Texts & { readonly view: MistakeView; readonly review: MatchReview }) {
  const nameOf = (seat: number): string => (seat === review.seat ? labels.you : seatLabel(review.names[seat] ?? undefined, true, seat, labels));
  return (
    <section className="reviewBoard">
      <p className="reviewMoment">
        <span>
          {labels.roundLabel} {view.round}/{review.rounds} · {text("reviewTrick", { trick: view.trick })}
        </span>
        {view.asked === null ? null : <b className="reviewAsked">{view.asked === "trump" ? labels.trump : `${labels.required}: ${view.asked}`}</b>}
      </p>
      <p className="reviewCounts" aria-hidden="true">
        {labels.tricksWon} / {labels.tricksBid}
      </p>
      <ul className="reviewSeats">
        {view.seats.map((one) => (
          <Seat key={one.seat} view={one} name={nameOf(one.seat)} isYou={one.seat === review.seat} labels={labels} />
        ))}
      </ul>
      <ol className="reviewTrick">
        {view.trickTiles.map((move) => (
          <li key={move.seat}>
            <Tile move={move} />
            <span className="reviewWho">{nameOf(move.seat)}</span>
          </li>
        ))}
        <li>
          <span className="reviewOwnPlace" aria-hidden="true">
            ?
          </span>
          <span className="reviewWho">{labels.you}</span>
        </li>
      </ol>
      <h3 className="reviewHandTitle">{text("reviewHand")}</h3>
      <ul className="reviewHand" aria-label={text("reviewHand")} style={{ "--tiles": view.hand.length } as CSSProperties}>
        {view.hand.map((one) => (
          <InHand key={tileKey(one.tile)} {...one} text={text} />
        ))}
      </ul>
    </section>
  );
}

function Seat({ view: { bid, taken, revealed }, name, isYou, labels }: { readonly view: SeatView; readonly name: string; readonly isYou: boolean; readonly labels: AppStrings }) {
  return (
    <li data-you={isYou || undefined}>
      <span className="reviewWho">{name}</span>
      <b aria-hidden="true">
        {taken}/{bid}
      </b>
      <span className="srOnly">
        {labels.tricksWon}: {taken}, {labels.tricksBid}: {bid}
      </span>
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
