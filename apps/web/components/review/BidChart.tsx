"use client";

import { useId, type CSSProperties } from "react";

import type { BidAnalysis } from "../../lib/review/gameAnalysis";
import { chanceInTable } from "../../lib/review/reasonText";
import { Sign, whole, type Texts } from "./parts";

/** What each bid would have brought with this hand: a column for each, with its points on it and how often it is made below. */
export function BidChart({ bidding: { options, bid, best, grade }, text, locale }: { readonly bidding: BidAnalysis } & Pick<Texts, "text" | "locale">) {
  const title = useId();
  const points = options.map((one) => one.points);
  const [top, low] = [Math.max(0, ...points), Math.min(0, ...points)];
  const part = (value: number): string => `${(100 * Math.abs(value)) / (top - low || 1)}%`;
  // A bid that is not judged leaves none marked: `best` is then no more than the clock's own.
  const markOf = (one: number) => (grade === null ? null : one === best ? "best" : one === bid ? grade : null);
  return (
    <figure className="reviewChart" style={{ "--above": part(top) } as CSSProperties}>
      <figcaption id={title}>{text("reviewChart")}</figcaption>
      <ol aria-labelledby={title}>
        {options.map((one, nth) => {
          const mark = markOf(nth);
          return (
            <li key={nth} data-mark={mark ?? undefined}>
              <span className="srOnly">{text("reviewBidLine", { bid: nth, points: whole(one.points, locale), often: chanceInTable(one.makesBid, locale) })}</span>
              <span className="reviewColumn" aria-hidden="true">
                <span data-below={one.points < 0 || undefined} style={{ height: part(one.points) }}>
                  <b>{whole(one.points, locale)}</b>
                </span>
              </span>
              <span className="reviewBidOf" aria-hidden="true">
                {nth}
                {mark === null ? null : <Sign grade={mark} />}
              </span>
              <small aria-hidden="true">{chanceInTable(one.makesBid, locale)}</small>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
