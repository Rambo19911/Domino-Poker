"use client";

import { useId, useState } from "react";

import type { MatchReview } from "@domino-poker/shared";

import type { BidAnalysis, Choice, GameAnalysis, MoveAnalysis } from "../../lib/review/gameAnalysis";
import { foundOf, lossOf, worstFirst, type RoundRow, type Verdict } from "../../lib/review/gameView";
import type { Habit } from "../../lib/review/habits";
import { habitText } from "../../lib/review/habitText";
import { bidWords, moveWords } from "../../lib/review/reasonText";
import { artPath } from "../../lib/store/shopArt";
import type { ShopTexts } from "../../lib/store/texts";
import { Button } from "../ui/Button";
import { Sentence, Sign, Tile, whole, type Texts } from "./parts";

const SUMMARY = { tilesOnly: "reviewBidsUnknown", perfect: "reviewPerfect", clean: "reviewClean", weakTiles: "reviewSumWeak", bids: "reviewSumBids", tiles: "reviewSumTiles", both: "reviewSumBoth" } as const satisfies Record<Verdict["summary"], string>;
const DEALT = { weak: "reviewTilesWeak", usual: "reviewTilesUsual", strong: "reviewTilesStrong" } as const;

export interface HabitsFound {
  readonly habits: readonly Habit[];
  /** In how many games they were looked for. */
  readonly games: number;
}

interface OverviewProps extends Texts {
  readonly review: MatchReview;
  readonly analysis: GameAnalysis;
  readonly verdict: Verdict;
  /** In what order the rounds that cost the most come, and which moment was the costliest: held still while the numbers settle. */
  readonly settled: { readonly order: readonly number[]; readonly worst: Verdict["worst"] };
  readonly found: HabitsFound;
  readonly names: readonly string[];
  readonly analyst: string;
  readonly onOpen: (round: number, choice: Choice | null) => void;
}

/** The whole game: the verdict, its costliest moment, what repeats, and every round in a line. */
export function Overview({ review, analysis, verdict, settled, found, names, analyst, onOpen, ...texts }: OverviewProps) {
  return (
    <div className="reviewOverview">
      <div className="reviewSummary">
        <VerdictOf verdict={verdict} analyst={analyst} {...texts} />
        {settled.worst === null ? null : <Costliest review={review} analysis={analysis} choice={settled.worst.choice} names={names} onOpen={onOpen} {...texts} />}
      </div>
      <div className="reviewSummary">
        <Rounds rows={verdict.rounds} order={settled.order} onOpen={onOpen} {...texts} />
        <Habits found={found} {...texts} />
      </div>
    </div>
  );
}

function VerdictOf({ verdict, analyst, text, locale }: Texts & { readonly verdict: Verdict; readonly analyst: string }) {
  const { summary, lost, inBids, inTiles, nearly, good, choices, tiles, tilesBy, areBidsKnown } = verdict;
  return (
    <section className="reviewVerdict">
      <div className="reviewSays">
        <img src={artPath(analyst)} alt="" draggable={false} />
        <p>{text(SUMMARY[summary], { points: nearly })}</p>
      </div>
      {lost === 0 ? null : (
        <>
          <p className="reviewLost">
            <span>{text("reviewLost")}</span>
            <strong>{text("reviewAbout", { points: lost })}</strong>
          </p>
          <Split inBids={inBids} inTiles={inTiles} most={lost} />
          <dl className="reviewParts">
            {areBidsKnown ? (
              <div data-part="bids">
                <dt>{text("reviewInBids")}</dt>
                <dd>{whole(inBids, locale)}</dd>
              </div>
            ) : null}
            <div data-part="tiles">
              <dt>{text("reviewInTiles")}</dt>
              <dd>{whole(inTiles, locale)}</dd>
            </div>
          </dl>
        </>
      )}
      <ul className="reviewFacts">
        <li>{text(DEALT[tiles], { points: tilesBy })}</li>
        <li>{text("reviewChoices", { good, total: choices })}</li>
      </ul>
    </section>
  );
}

/** What was lost in the bids and in the tiles, as one bar; `most`: what a whole bar stands for. */
function Split({ inBids, inTiles, most }: { readonly inBids: number; readonly inTiles: number; readonly most: number }) {
  const part = (name: string, value: number) => (value > 0 ? <span data-part={name} style={{ width: `${(100 * value) / most}%` }} /> : null);
  return (
    <span className="reviewSplit" aria-hidden="true">
      {part("bids", inBids)}
      {part("tiles", inTiles)}
    </span>
  );
}

function Costliest({ review, analysis, choice, names, onOpen, text, locale }: Texts & Pick<OverviewProps, "review" | "analysis" | "names" | "onOpen"> & { readonly choice: Choice }) {
  const title = useId();
  const round = choice.kind === "bid" ? choice.round : review.decisions[choice.index]!.round;
  const found = foundOf(analysis.rounds.find((one) => one.round === round)!, choice);
  if (found === null) return null;
  const isBid = "bid" in found;
  const [why] = isBid ? bidWords(found, locale) : moveWords(review, found, names, locale);
  return (
    <section className="reviewWorst" aria-labelledby={title}>
      <h3 id={title}>{text("reviewWorst")}</h3>
      <div>
        <Swap found={found} review={review} text={text} />
        <div>
          <p className="reviewWhen">{isBid ? text("reviewAtBid", { round }) : text("reviewAtTrick", { round, trick: review.decisions[found.index]!.trick })}</p>
          <p>{text("reviewCost", { points: lossOf(found) })}</p>
          <Button variant="secondary" size="sm" data-opens="worst" onClick={() => onOpen(round, choice)}>
            {text("reviewOpen")}
          </Button>
        </div>
      </div>
      {why === undefined ? null : (
        <p className="reviewWhy">
          <Sentence words={why} locale={locale} />
        </p>
      )}
    </section>
  );
}

/** What was chosen, and beside it what was better: two tiles, or two bids. */
export function Swap({ found, review, text }: { readonly found: BidAnalysis | MoveAnalysis; readonly review: MatchReview; readonly text: ShopTexts }) {
  const isBid = "bid" in found;
  const [chosen, best] = isBid ? [found.bid, found.best] : [found.played, found.best];
  const show = (one: number) => (isBid ? <b className="reviewBidNumber">{one}</b> : <Tile move={review.decisions[found.index]!.legal[one]!} />);
  return (
    <div className="reviewSwap">
      <figure>
        {show(chosen)}
        <figcaption>
          <Sign grade={found.grade ?? "best"} />
          {text(isBid ? "reviewYourBid" : "reviewPlayed")}
        </figcaption>
      </figure>
      <figure>
        {show(best)}
        <figcaption>
          <Sign grade="best" />
          {text("reviewBetter")}
        </figcaption>
      </figure>
    </div>
  );
}

function Habits({ found: { habits, games }, text }: Texts & { readonly found: HabitsFound }) {
  const title = useId();
  const [first] = habits;
  if (first === undefined) return null;
  return (
    <section className="reviewHabits" aria-labelledby={title}>
      <h3 id={title}>
        {text("reviewHabits")} <small>{games === 1 ? text("reviewHere") : text("reviewInLast", { games })}</small>
      </h3>
      <ul>
        {habits.map((habit) => (
          <li key={habit.kind}>
            <span>{text(habitText(habit.kind).name)}</span> <small>{text("reviewTimes", { times: habit.times, points: Math.round(habit.points) })}</small>
          </li>
        ))}
      </ul>
      <p>
        <b>{text("reviewAdvice")}:</b> {text(habitText(first.kind).advice)}
      </p>
    </section>
  );
}

/** Of more rounds than this those that cost the most come first, and a phone shows only so many until it is asked for the rest. */
const SEEN_AT_ONCE = 10;

function Rounds({ rows, order, onOpen, text, locale }: Texts & { readonly rows: readonly RoundRow[]; readonly order: readonly number[]; readonly onOpen: OverviewProps["onOpen"] }) {
  const title = useId();
  const isLong = rows.length > SEEN_AT_ONCE;
  const [isWorstFirst, setWorstFirst] = useState(isLong);
  const [areAllSeen, setAllSeen] = useState(!isLong);
  const most = Math.max(1, ...rows.map(({ lost }) => lost));
  const shown = isWorstFirst ? order.flatMap((round) => rows.find((one) => one.round === round) ?? []) : rows;
  return (
    <section className="reviewRounds" aria-labelledby={title}>
      <header>
        <h3 id={title}>{text("reviewRounds")}</h3>
        {isLong ? (
          <div role="group" aria-labelledby={title}>
            {([true, false] as const).map((worst) => (
              <button key={String(worst)} type="button" aria-pressed={worst === isWorstFirst} onClick={() => setWorstFirst(worst)}>
                {text(worst ? "reviewWorstFirst" : "reviewInOrder")}
              </button>
            ))}
          </div>
        ) : null}
      </header>
      <p className="reviewRow" aria-hidden="true">
        {(["reviewRound", "reviewBidCol", "reviewTakenCol", "reviewPointsCol", "reviewLostCol"] as const).map((key) => (
          <span key={key}>{text(key)}</span>
        ))}
      </p>
      <ol>
        {shown.map((row, nth) => (
          <li key={row.round} data-rest={(!areAllSeen && nth >= SEEN_AT_ONCE) || undefined}>
            <button type="button" className="reviewRow" data-opens={row.round} onClick={() => onOpen(row.round, null)}>
              <Row row={row} most={most} text={text} locale={locale} />
            </button>
          </li>
        ))}
      </ol>
      {areAllSeen ? null : (
        <Button className="reviewRest" variant="text" size="sm" onClick={() => setAllSeen(true)}>
          {text("reviewAll")}: {rows.length}
        </Button>
      )}
    </section>
  );
}

function Row({ row: { round, bid, end, inBids, inTiles, lost }, most, text, locale }: { readonly row: RoundRow; readonly most: number } & Pick<Texts, "text" | "locale">) {
  const isWell = lost === 0;
  return (
    <>
      <span className="srOnly">
        {text("reviewRound")} {round}. {end === null ? `${text("reviewBidCol")}: ${bid}.` : text("reviewResult", { bid, taken: end.taken, points: whole(end.points, locale) })}{" "}
        {isWell ? text("reviewWell") : text("reviewRoundLost", { points: lost })}
      </span>
      <b aria-hidden="true">{round}</b>
      <span aria-hidden="true">{bid}</span>
      <span aria-hidden="true">{end === null ? "–" : end.taken}</span>
      <span aria-hidden="true">{end === null ? "–" : whole(end.points, locale)}</span>
      <span className="reviewRowLost" aria-hidden="true">
        {isWell ? (
          <>
            <Sign grade="best" /> {text("reviewWell")}
          </>
        ) : (
          <>
            <b>{whole(lost, locale)}</b>
            <Split inBids={inBids} inTiles={inTiles} most={most} />
          </>
        )}
      </span>
    </>
  );
}

export const settledOf = (verdict: Verdict): OverviewProps["settled"] => ({ order: worstFirst(verdict.rounds), worst: verdict.worst });
