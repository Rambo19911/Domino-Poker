"use client";

import { tileKey, tileLabel, type DominoTile } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import type { Locale } from "../../lib/i18n";
import { useNewsWords } from "../../lib/notices/useNewsWords";
import type { BidAnalysis, Choice, Grade, MoveAnalysis, RoundAnalysis } from "../../lib/review/gameAnalysis";
import { biddingOrder, foundOf, handOf, isFault, lossOf, tableOf, tricksOf, type HeldTile, type OtherView, type TableView, type TrickView } from "../../lib/review/gameView";
import { bidWords, chanceInTable, eyeWords, moveWords, type EyeWords, type Words } from "../../lib/review/reasonText";
import { lightningTexts } from "../../lib/store/texts";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { nextIndex, panelId, tabId } from "../ui/Tabs";
import { BidChart } from "./BidChart";
import { bidByPlace, tileByPlace } from "./byPlace";
import { Swap } from "./Overview";
import { Filled, gradeText, Sentence, Sign, Tile, whole, type Texts } from "./parts";

interface RoundProps extends Texts {
  readonly review: MatchReview;
  readonly round: RoundAnalysis;
  /** By seat, the player's own too. */
  readonly names: readonly string[];
  /** What it opens at; `null`: at what cost the most. */
  readonly at: Choice | null;
  readonly onBack: () => void;
  /** `null`: there is none on that side. */
  readonly onStep: { readonly previous: (() => void) | null; readonly next: (() => void) | null };
}

/** 0: the bid; 1 to 7: a trick. */
type Step = number;

/** One round, a choice at a time: the bid, then the seven tricks. */
export function RoundReview({ review, round, names, at, onBack, onStep, ...texts }: RoundProps) {
  const { text, locale } = texts;
  const { bid, end } = round;
  const base = useId();
  const tricks = tricksOf(review, round);
  const stepOf = (choice: Choice): Step => (choice.kind === "bid" ? 0 : review.decisions[choice.index]!.trick);
  const first = at ?? round.deciding;
  // Held as the round was opened: while the numbers settle, the moment being read stays.
  const opened = { round: round.round, step: first === null ? 0 : stepOf(first) };
  const [held, setHeld] = useState(opened);
  if (held.round !== round.round) setHeld(opened);
  const { step } = held;
  const deciding = round.deciding === null ? null : stepOf(round.deciding);
  const trick = tricks[step - 1];
  return (
    <div className="reviewRoundView">
      <header className="reviewRoundHead">
        <Button variant="text" size="sm" onClick={onBack}>
          <Arrow to="left" />
          {text("reviewAll")}
        </Button>
        <div>
          <h3 tabIndex={-1} data-round-title>
            {text("reviewRoundOf", { round: round.round, rounds: review.rounds })}
          </h3>
          <p>{end === null ? `${text("reviewYourBid")}: ${bid}` : text("reviewResult", { bid, taken: end.taken, points: whole(end.points, locale) })}</p>
        </div>
        <nav>
          <StepButton label={text("reviewPreviousRound")} to="left" onGo={onStep.previous} />
          <StepButton label={text("reviewNextRound")} to="right" onGo={onStep.next} />
        </nav>
      </header>
      <Steps base={base} label={text("reviewSteps")} count={tricks.length + 1} step={step} onStep={(to) => setHeld({ round: round.round, step: to })}>
        {(nth) => (nth === 0 ? <BidStep round={round} text={text} /> : <TrickStep trick={tricks[nth - 1]!} seat={review.seat} text={text} />)}
      </Steps>
      <div className="reviewPanel" role="tabpanel" id={panelId(base, "step")} aria-labelledby={tabId(base, String(step))} data-step={step === 0 ? "bid" : "trick"}>
        {trick === undefined ? (
          <BidPanel review={review} round={round} names={names} isDeciding={deciding === 0} {...texts} />
        ) : (
          <TrickPanel review={review} round={round} trick={trick} names={names} isDeciding={deciding === trick.trick} {...texts} />
        )}
      </div>
    </div>
  );
}

const Arrow = ({ to }: { readonly to: "left" | "right" }) => (
  <svg className="reviewArrow" viewBox="0 0 24 24" aria-hidden="true">
    <path d={to === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
  </svg>
);

/** With nowhere to go it stays where it is, and keeps the focus. */
function StepButton({ label, to, onGo }: { readonly label: string; readonly to: "left" | "right"; readonly onGo: (() => void) | null }) {
  return (
    <IconButton label={label} aria-disabled={onGo === null} onClick={() => onGo?.()}>
      <Arrow to={to} />
    </IconButton>
  );
}

function Steps({ base, label, count, step, onStep, children }: { readonly base: string; readonly label: string; readonly count: number; readonly step: Step; readonly onStep: (step: Step) => void; readonly children: (nth: Step) => ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent): void => {
    const next = nextIndex(event.key, step, count);
    if (next === null) return;
    event.preventDefault();
    onStep(next);
    row.current!.querySelectorAll<HTMLElement>("[role=tab]")[next]!.focus();
  };
  return (
    <div ref={row} className="reviewSteps" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {Array.from({ length: count }, (_none, nth) => (
        <button key={nth} type="button" role="tab" id={tabId(base, String(nth))} aria-selected={nth === step} aria-controls={panelId(base, "step")} tabIndex={nth === step ? 0 : -1} onClick={() => onStep(nth)}>
          {children(nth)}
        </button>
      ))}
    </div>
  );
}

function BidStep({ round: { bid, bidding }, text }: { readonly round: RoundAnalysis } & Pick<Texts, "text">) {
  return (
    <>
      <span className="reviewStepName">
        {text("reviewBidTab")} <Mark found={bidding} text={text} />
      </span>
      <b className="reviewBidNumber">{bid}</b>
    </>
  );
}

function TrickStep({ trick: { trick, plays, own }, seat, text }: { readonly trick: TrickView; readonly seat: number } & Pick<Texts, "text">) {
  return (
    <>
      <span className="reviewStepName">
        <span aria-hidden="true">{trick}</span>
        <span className="srOnly">{text("reviewTrick", { trick })}</span> <Mark found={own?.found ?? null} text={text} />
      </span>
      <span className="reviewStepTiles" aria-hidden="true">
        {plays.map((play) => (
          <span key={play.seat} data-own={play.seat === seat || undefined}>
            <Tile move={{ tile: play.tile }} />
          </span>
        ))}
      </span>
    </>
  );
}

/** The sign of a choice, with what it cost where it was a mistake. */
function Mark({ found, text }: { readonly found: BidAnalysis | MoveAnalysis | null } & Pick<Texts, "text">) {
  if (found?.grade == null) return null;
  return (
    <>
      <Sign grade={found.grade} />
      <span className="srOnly">{gradeText(found.grade, text)}</span>
      {isFault(found.grade) ? <span className="reviewStepLoss">{`\u2212${lossOf(found)}`}</span> : null}
    </>
  );
}

interface PanelProps extends Texts {
  readonly review: MatchReview;
  readonly round: RoundAnalysis;
  readonly names: readonly string[];
  readonly isDeciding: boolean;
}

/** Why a bid is not judged. */
const NOT_JUDGED = { clockOrBot: "reviewBidNotYours", unknown: "reviewBidsUnknown" } as const satisfies Record<Exclude<RoundAnalysis["bidBy"], "player">, string>;

function BidPanel({ review, round, names, isDeciding, ...texts }: PanelProps) {
  const { text, locale } = texts;
  const { bidding } = round;
  return (
    <>
      <div className="reviewWords">
        <Judged title={text("reviewBidTab")} found={bidding} isDeciding={isDeciding} review={review} words={bidding === null ? [] : bidWords(bidding, locale)} {...texts}>
          {bidding === null ? null : round.bidBy !== "player" ? text(NOT_JUDGED[round.bidBy]) : <BidVerdict review={review} bidding={bidding} text={text} locale={locale} />}
        </Judged>
        <section className="reviewOrder">
          <h4>{text("reviewOrder")}</h4>
          <ol>
            {biddingOrder(round, review.seat).map(({ seat, bid, leads }) => (
              <li key={seat} data-own={seat === review.seat || undefined}>
                <span className="reviewWho">{names[seat]}</span>
                <span>
                  {bid === null ? text("reviewBidsLater") : text("reviewBidWas", { bid })}
                  {leads ? <small>{`, ${text("reviewLeads")}`}</small> : null}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
      <div className="reviewShown">
        <div className="reviewBoard">
          <h4>{text("reviewHand")}</h4>
          <Hand hand={round.dealt.map((tile) => ({ tile, choices: [] }))} {...texts} areAllOpen />
        </div>
        {bidding === null ? null : <BidChart bidding={bidding} text={text} locale={locale} />}
      </div>
    </>
  );
}

/** How the bid stands beside the others of its chart. */
function BidVerdict({ review, bidding, text, locale }: Pick<PanelProps, "review" | "text" | "locale"> & { readonly bidding: BidAnalysis }) {
  const byPlace = bidByPlace(review, bidding);
  if (byPlace !== null) return <Sentence words={byPlace} locale={locale} />;
  return isFault(bidding.grade) ? text("reviewBidMore", { best: bidding.best, points: lossOf(bidding) }) : text("reviewBidRight", { bid: bidding.bid });
}

/** Why the tile is not judged, or how it stands beside the others of the hand; `null`: its grade says it all. */
function tileVerdict(review: MatchReview, own: TrickView["own"], found: MoveAnalysis | null, { text, locale }: Texts): ReactNode {
  if (own === null) return text("reviewTileNotYours");
  if (own.isForced) return text("reviewForced");
  const byPlace = found === null ? null : tileByPlace(review, found);
  return byPlace === null ? null : <Sentence words={byPlace} locale={locale} />;
}

function TrickPanel({ review, round, trick, names, isDeciding, ...texts }: PanelProps & { readonly trick: TrickView }) {
  const { text, locale } = texts;
  const { own } = trick;
  const found = own === null ? null : (foundOf(round, { kind: "move", index: own.index }) as MoveAnalysis | null);
  const table = own === null ? null : tableOf(review, own.index);
  return (
    <>
      <div className="reviewWords">
        <Judged title={text("reviewTrick", { trick: trick.trick })} found={found} isDeciding={isDeciding} review={review} words={found === null ? [] : moveWords(review, found, names, locale)} {...texts}>
          {tileVerdict(review, own, found, texts)}
        </Judged>
      </div>
      <div className="reviewBoard">
        {table === null ? null : <OwnBid table={table} text={text} />}
        <Played trick={trick} table={table} grade={found?.grade ?? null} seat={review.seat} names={names} {...texts} />
        {own === null || own.isForced ? null : (
          <>
            <h4>{text("reviewHandNumbers")}</h4>
            <Hand hand={handOf(review, found, own.index)} grade={found?.grade ?? "best"} {...texts} />
          </>
        )}
      </div>
    </>
  );
}

/** How good a choice was, what was better, and why. */
function Judged({ title, found, isDeciding, review, words, children, text, locale }: Texts & {
  readonly title: string;
  readonly found: BidAnalysis | MoveAnalysis | null;
  readonly isDeciding: boolean;
  readonly review: MatchReview;
  readonly words: readonly Words[];
  readonly children: ReactNode;
}) {
  const grade = found?.grade ?? null;
  const changed = eyeWords(review, found);
  return (
    <section className="reviewJudged" aria-live="polite">
      <h4>
        {title}
        {grade === null ? null : (
          <span>
            <Sign grade={grade} /> {gradeText(grade, text)}
            {isFault(grade) ? `, ${text("reviewCost", { points: lossOf(found) })}` : null}
          </span>
        )}
      </h4>
      {isFault(grade) ? <Swap found={found!} review={review} text={text} /> : null}
      {children === null ? null : <p>{children}</p>}
      {words.map((one) => (
        <p key={one.key}>
          <Sentence words={one} locale={locale} />
        </p>
      ))}
      {changed === null ? null : <EyeChanged words={changed} locale={locale} />}
      {isDeciding ? <p className="reviewDeciding">{text("reviewDeciding")}</p> : null}
    </section>
  );
}

/** The words of the Eye come a moment later, and only to a review that has a use for them. */
function EyeChanged({ words: { key, values }, locale }: { readonly words: EyeWords; readonly locale: Locale }) {
  const news = useNewsWords(locale);
  return news ? (
    <p>
      <Filled template={news(key)} values={values} />
    </p>
  ) : null;
}

const AIM_TEXT = { needs: "reviewNeeds", none: "reviewNoMore", any: "reviewAnyTrick", worthless: "reviewWorthless" } as const;

/** What the player had bid and taken, and so what they were after. */
function OwnBid({ table: { own, aim }, text }: Pick<Texts, "text"> & { readonly table: TableView }) {
  const { bid, taken } = own;
  return <p className="reviewOwn">{text(AIM_TEXT[aim], { bid, taken, left: bid - taken })}</p>;
}

/**
 * The trick as it went, in the order the tiles came, each with its player and what they had bid and taken by
 * then. The tiles that came after the player's stand back: nobody knew them yet.
 */
function Played({ trick: { plays, winner }, table, grade, seat, names, ...texts }: Texts & { readonly trick: TrickView; readonly table: TableView | null; readonly grade: Grade | null; readonly seat: number; readonly names: readonly string[] }) {
  const { labels, text } = texts;
  const at = plays.findIndex((play) => play.seat === seat);
  const asked = table?.asked ?? null;
  return (
    <>
      <h4>
        {text("reviewOnTable")}
        {asked === null ? null : <b className="reviewAsked">{`${labels.required}: ${asked === "trump" ? labels.trump : asked}`}</b>}
        {winner === null ? null : <span>{text("reviewTookIt", { name: names[winner]! })}</span>}
      </h4>
      <ol className="reviewTrick">
        {plays.map(({ seat: who, ...move }, nth) => (
          <li key={who} data-later={(at !== -1 && nth > at) || undefined}>
            <span className="reviewPlayed">
              <Tile move={move} />
              {who === seat && grade !== null ? <Sign grade={grade} /> : null}
            </span>
            <span>
              <span className="reviewWho">{names[who]}</span>
              <Other one={table?.others.find((other) => other.seat === who)} name={names[who]!} {...texts} />
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** What another player had bid and taken, and which of their tiles the player saw. */
function Other({ one, name, labels, text, locale }: Texts & { readonly one: OtherView | undefined; readonly name: string }) {
  if (one === undefined) return null;
  return (
    <>
      <span>{text("reviewBidHas", { bid: one.bid, taken: one.taken })}</span>
      {one.revealed.map((tile) => (
        <Revealed key={tileKey(tile)} tile={tile}>
          <span className="srOnly">{lightningTexts(labels.localeCode).seen(tileLabel(tile))}</span>
        </Revealed>
      ))}
      {one.opened.map((tile) => (
        <Revealed key={tileKey(tile)} tile={tile}>
          <i className="eyeSign" data-on="open" aria-hidden="true" />
          <EyeSeen name={name} tile={tile} locale={locale} />
        </Revealed>
      ))}
    </>
  );
}

const Revealed = ({ tile, children }: { readonly tile: DominoTile; readonly children: ReactNode }) => (
  <span className="reviewRevealed">
    <Tile move={{ tile }} />
    {children}
  </span>
);

function EyeSeen({ name, tile, locale }: { readonly name: string; readonly tile: DominoTile; readonly locale: Locale }) {
  const news = useNewsWords(locale);
  return news ? <span className="srOnly">{news("eyeSeen", { name, tile: tileLabel(tile) })}</span> : null;
}

function Hand({ hand, grade = "best", areAllOpen = false, text, locale }: Texts & { readonly hand: readonly HeldTile[]; readonly grade?: Grade; readonly areAllOpen?: boolean }) {
  return (
    <ul className="reviewHand" style={{ "--tiles": hand.length } as CSSProperties}>
      {hand.map(({ tile, choices }) => (
        <li key={tileKey(tile)}>
          <Tile move={{ tile }} mayPlay={areAllOpen || choices.length > 0} />
          {choices.map(({ number, points, makesBid, isPlayed, isBest }) => (
            <span key={number ?? "only"} className="reviewChoice" data-chosen={isPlayed || isBest || undefined}>
              <span>
                {isPlayed || isBest ? <Sign grade={isBest ? "best" : grade} /> : null}
                {number === null ? null : <i>{number}</i>}
              </span>
              <b>{whole(points, locale)}</b>
              <small>{chanceInTable(makesBid, locale)}</small>
              <span className="srOnly">{[isPlayed ? text("reviewPlayed") : "", isBest ? text("reviewBetter") : ""].filter(Boolean).join(", ")}</span>
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
