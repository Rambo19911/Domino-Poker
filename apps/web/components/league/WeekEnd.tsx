"use client";

import { league, type ParcelKind } from "@domino-poker/shared";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { ordinal } from "../../lib/cup/ordinal";
import { effectsAllowed } from "../../lib/effects/motion";
import type { AppStrings, Locale } from "../../lib/i18n";
import { COLUMN, LAUREL, LEVELS, medalOf } from "../../lib/league/leaguePictures";
import { signed, weekDates } from "../../lib/league/ownWeek";
import type { LeagueTexts } from "../../lib/league/texts";
import { useClimb, type Climb } from "../../lib/league/useClimb";
import { usePrizeGift } from "../../lib/league/usePrizeGift";
import { isFirstTop, type ClosedWeeks, type EndedWeeks } from "../../lib/league/useWeekEnd";
import { loadParcelArt, lookOf } from "../../lib/parcels/art";
import { letFall } from "../../lib/teams/fallenGift";
import { withNodes } from "../../lib/teams/withNodes";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";
import { Dialog } from "../Dialog";
import { LivePicture } from "../live/LivePicture";
import { Button } from "../ui/Button";

type Result = league.LeagueWeekResult;

export interface WeekEndProps {
  readonly ended: EndedWeeks;
  readonly token: string | null;
  readonly playClick: () => void;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly t: LeagueTexts;
  readonly onDone: () => void;
}

/**
 * How the player's last week in the league ended, and what they have missed since. Whoever goes up sees the medal of the new level
 * come out of the old one first; all else is only told. The first time on the highest level has had a scene of its own before this.
 */
export function WeekEnd({ ended, token, playClick, labels, locale, t, onDone }: WeekEndProps) {
  const { closed } = ended;
  const { result, away } = closed;
  const level = levelAfter(closed);
  const goesUp = result?.outcome === "up" && away === null;
  const climb = useClimb(level, goesUp && !isFirstTop(closed));
  const [isSkipped, setIsSkipped] = useState(false);
  const isTold = climb.isTold || isSkipped;
  const skip = (): void => {
    playClick();
    climb.hush();
    setIsSkipped(true);
  };
  const gift = usePrizeGift(token, result?.week ?? null);
  return (
    <Dialog ariaLabelledBy="week-end-title" className="weekEnd" onEscape={isTold ? onDone : skip}>
      <Columns level={level} climb={climb} isSkipped={isSkipped} goesUp={goesUp} isTold={isTold} />
      {isTold ? null : (
        <div className="weSkip">
          <h2 id="week-end-title" className="srOnly">{t("title")}</h2>
          <Button variant="text" onClick={skip}>{t("skip")}</Button>
        </div>
      )}
      <Words ended={ended} isTold={isTold} gift={gift} labels={labels} locale={locale} t={t} onDone={onDone} />
    </Dialog>
  );
}

/** Of the two one is always there. */
const levelAfter = ({ result, away }: ClosedWeeks): number => (away === null ? result!.newLevel : away.to);

const TITLES = { up: "wentUp", stayed: "stayed", heldBack: "stayed", down: "wentDown" } as const satisfies Record<Result["outcome"], string>;

const titleOf = (closed: ClosedWeeks, t: LeagueTexts): string => t(closed.away === null ? TITLES[closed.result!.outcome] : "wentDown", { level: levelAfter(closed) });

// ---- the medal on its column ----

interface ColumnsProps {
  readonly level: number;
  readonly climb: Climb;
  readonly isSkipped: boolean;
  readonly goesUp: boolean;
  readonly isTold: boolean;
}

const MEDAL = { width: 768, height: 768 };

/** The own level large, the one below and the one above beside it. */
function Columns({ level, climb: { still, cue, onBegin, onEnd }, isSkipped, goesUp, isTold }: ColumnsProps) {
  // A film that is skipped goes with its picture.
  const own = isSkipped ? { still: medalOf(level), cue: null } : { still, cue };
  return (
    <div className="weScene" aria-hidden="true" data-up={goesUp || undefined} data-told={isTold || undefined} style={{ "--column": `url("${COLUMN}")` } as CSSProperties}>
      {goesUp ? <span className="weRays" /> : null}
      <Beside at="below" level={level - 1} />
      <span className="weColumn" data-at="own">
        <span className="weMedal">
          <LivePicture key={isSkipped ? "still" : "film"} clear still={own.still} loop={own.still} cue={own.cue} onBegin={onBegin} onEnd={onEnd} {...MEDAL} />
        </span>
      </span>
      <Beside at="above" level={level + 1} />
      {goesUp ? SPARKS.map(([x, y, size, glow], nth) => <i key={nth} style={{ left: `${x}%`, top: `${y}%`, width: size, height: size, "--glow": glow } as CSSProperties} />) : null}
    </div>
  );
}

function Beside({ at, level }: { readonly at: "below" | "above"; readonly level: number }) {
  if (!LEVELS.includes(level)) return null;
  return (
    <span className="weColumn" data-at={at}>
      <img className="weMedal" src={medalOf(level, "small")} alt="" draggable={false} />
    </span>
  );
}

const GOLDEN_ANGLE = 2.399963;
/** Gold dust round the medal, the same each time: its place in parts of a hundred, its size, and how bright it is. */
const SPARKS = Array.from({ length: 46 }, (_, nth) => {
  const [turn, far] = [nth * GOLDEN_ANGLE, 14 + 34 * Math.sqrt((nth + 1) / 46)];
  return [50 + far * Math.cos(turn), 40 + 0.82 * far * Math.sin(turn), 2 + ((nth * 7) % 5), 0.25 + ((nth * 13) % 10) / 14] as const;
});

// ---- the words ----

/** They have their place from the first moment on, so that the medal does not move when they come. */
function Words({ ended: { closed, bestLevel }, isTold, gift, labels, locale, t, onDone }: Pick<WeekEndProps, "ended" | "labels" | "onDone"> & Pick<EndedProps, "isTold" | "gift" | "locale" | "t">) {
  const { result, away } = closed;
  return (
    <div className="weWords" aria-hidden={!isTold}>
      <h2 id={isTold ? "week-end-title" : undefined}>{titleOf(closed, t)}</h2>
      {away === null ? null : <p>{t("wasAway", { count: away.weeks, from: away.from, to: away.to, best: bestLevel })}</p>}
      {result === null ? null : <Ended result={result} bestLevel={away === null ? bestLevel : null} gift={gift} isTold={isTold} locale={locale} t={t} />}
      <Button key={isTold ? "told" : "waits"} disabled={!isTold} autoFocus={isTold} onClick={onDone}>{labels.continueGame}</Button>
    </div>
  );
}

interface EndedProps {
  readonly result: Result;
  /** What stays to whoever goes down; null: it is said already. */
  readonly bestLevel: number | null;
  readonly gift: ParcelKind | null;
  readonly isTold: boolean;
  readonly locale: Locale;
  readonly t: LeagueTexts;
}

function Ended({ result, bestLevel, gift, isTold, locale, t }: EndedProps) {
  const { week, place, people, points, hasWon } = result;
  const inGroup = t("weekResult", { place: ordinal(locale, place), people, count: points });
  return (
    <>
      {hasWon ? (
        <div className="weWon">
          <span style={{ backgroundImage: `url("${LAUREL}")` }}><b>{ordinal(locale, place)}</b></span>
          <p><b>{t("wonGroup")}</b><br />{inGroup}</p>
        </div>
      ) : (
        <p>{inGroup}</p>
      )}
      <ul className="weFacts">
        <li>{weekDates(locale, week)}</li>
        {factsOf(result, bestLevel, locale, t).map((fact) => <li key={fact}>{fact}</li>)}
      </ul>
      <Prize prize={result.prize} gift={gift} isTold={isTold} locale={locale} t={t} />
    </>
  );
}

/** What else there is to say of the week, each only where it is so. */
function factsOf({ outcome, topWeeks, isBest, rating }: Result, bestLevel: number | null, locale: Locale, t: LeagueTexts): readonly string[] {
  return [
    outcome === "heldBack" && t("enoughButFive", { best: league.LEAGUE_CONFIG.bestUp }),
    outcome === "down" && bestLevel !== null && t("bestLevel", { level: bestLevel }),
    topWeeks > 0 && t("topWeeks", { count: topWeeks }),
    isBest && t("newBestWeek"),
    rating !== null && t("ratingMoved", { rating: formatNumber(locale, rating.now), change: signed(locale, rating.change) })
  ].filter((fact) => fact !== false);
}

/** The sum, and where it is: the gift is opened in the lobby and nowhere else. */
function Prize({ prize: { done, days, earned }, gift, isTold, locale, t }: Pick<EndedProps, "gift" | "isTold" | "locale" | "t"> & Pick<Result, "prize">) {
  if (earned === 0) return <p>{t("noPrize")}</p>;
  const coins = <span className="lgCoins"><CoinGif />{formatNumber(locale, earned)}</span>;
  return (
    <div className="wePrize">
      {gift === null ? null : <WrappedGift kind={gift} isTold={isTold} />}
      <p>
        {withNodes(t("prizeForDays", { done, days }), { coins })}
        {gift === null ? null : <small>{t("prizeWaits")}</small>}
      </p>
    </div>
  );
}

const MOST_DENSE = 2;

/** With the words it falls into its place as the gifts of a crystal do, and stirs once. */
function WrappedGift({ kind, isTold }: { readonly kind: ParcelKind; readonly isTold: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!isTold) return undefined;
    const sheet = canvas.current!;
    const { clientWidth: width, clientHeight: height } = sheet;
    const density = Math.min(window.devicePixelRatio || 1, MOST_DENSE);
    Object.assign(sheet, { width: Math.round(width * density), height: Math.round(height * density) });
    const pen = sheet.getContext("2d");
    if (pen === null) return undefined;
    pen.scale(density, density);
    // It stands on the middle of its base: the near corner lies a little lower.
    const way = { from: { x: width / 2, y: 0 }, to: { x: width / 2, y: height * 0.83 }, size: width * 0.86, nth: 0 };
    let stop: (() => void) | null = null;
    let isOver = false;
    loadParcelArt(kind, lookOf(sheet)).then(
      (art) => {
        if (!isOver) stop = letFall(pen, kind, art, way, 0, !effectsAllowed());
      },
      // Without its pictures the words tell of it.
      () => undefined
    );
    return () => {
      isOver = true;
      stop?.();
    };
  }, [kind, isTold]);
  return <canvas ref={canvas} aria-hidden="true" />;
}
