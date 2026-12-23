"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { FEW_GAMES, weekTexts, type WeekPoint } from "../../lib/stats/advancedStats";
import { shopTexts } from "../../lib/store/texts";
import { nextIndex } from "../ui/Tabs";

/** The height of the drawing: the scale from 100 % down to 0 %, and room for half a point over and under it. */
const SCALE = 132;
const ROOM = 8;
const TICKS = [100, 50, 0];

const heightOf = (percent: number): number => ROOM + (1 - percent / 100) * SCALE;
const across = (week: number, weeks: number): string => `${((week + 0.5) / weeks) * 100}%`;
const few = ({ games }: WeekPoint): boolean => games > 0 && games <= FEW_GAMES;

/** How a week is told in words. */
interface WeekWords {
  readonly dates: (point: WeekPoint) => string;
  readonly games: (point: WeekPoint) => string;
}

/**
 * The win rate week by week. The line joins only weeks that follow each other: a week without
 * games is a gap in it, not a zero. One week is read out over the drawing, the latest that was
 * played until the player points at another one or moves there with the arrow keys.
 */
export function WinRateChart({ labelledBy, points, count, labels: t, locale }: {
  /** Id of the heading that names the chart. */
  readonly labelledBy: string;
  readonly points: readonly WeekPoint[];
  readonly count: Intl.NumberFormat;
  readonly labels: AppStrings;
  readonly locale: Locale;
}) {
  const days = weekTexts(locale);
  const [picked, setPicked] = useState<number | null>(null);

  const played = points.map(({ games }) => games > 0);
  if (played.filter(Boolean).length < 2) return <p className="labNote">{shopTexts(locale)("labTwoWeeks")}</p>;

  const latest = played.lastIndexOf(true);
  const at = picked ?? latest;
  const shown = points[at]!;
  const words: WeekWords = {
    dates: ({ start }) => days.whole(start),
    games: ({ games }) => (games === 0 ? t.statsNoGamesMode : `${t.statsGames}: ${count.format(games)}`)
  };

  return (
    <>
      {/* Over the drawing and not beside the point: there a finger would cover it. */}
      <p className="labReadout">
        {shown.percent === null ? null : <strong>{shown.percent}%</strong>}
        <span>{words.dates(shown)}</span>
        <span>{words.games(shown)}</span>
      </p>
      <div className="labChart">
        <div className="labScale" aria-hidden="true">
          {TICKS.map((tick) => (
            <span key={tick} style={{ top: heightOf(tick) }}>
              {tick}%
            </span>
          ))}
        </div>
        <div className="labPlot">
          <Drawing points={points} at={at} latest={latest} />
          <WeekStrips labelledBy={labelledBy} points={points} at={at} words={words} onPick={setPicked} />
          <Dates points={points} firstDay={days.firstDay} />
        </div>
      </div>
      {points.some(few) ? (
        <p className="labKey">
          <svg width="10" height="10" aria-hidden="true">
            <circle className="labDot" data-few cx="5" cy="5" />
          </svg>
          {t.statsGames}: 1–{FEW_GAMES}
        </p>
      ) : null}
      <div className="srOnly">
        <WeekTable labelledBy={labelledBy} head={[shopTexts(locale)("labWeek"), t.statsWinRate, t.statsGames]} points={points} count={count} words={words} />
      </div>
    </>
  );
}

function Drawing({ points, at, latest }: { readonly points: readonly WeekPoint[]; readonly at: number; readonly latest: number }) {
  const x = (week: number): string => across(week, points.length);
  return (
    <svg width="100%" height={SCALE + 2 * ROOM} aria-hidden="true">
      {TICKS.map((tick) => (
        <line key={tick} className="labGrid" x1="0" x2="100%" y1={heightOf(tick)} y2={heightOf(tick)} />
      ))}
      <line className="labPointer" x1={x(at)} x2={x(at)} y1={ROOM} y2={ROOM + SCALE} />
      {points.slice(1).map((point, week) => (
        <Stretch key={point.start} from={points[week]!} to={point} x1={x(week)} x2={x(week + 1)} />
      ))}
      {points.map((point, week) =>
        point.percent === null ? null : (
          <circle
            key={point.start}
            className="labDot"
            data-few={few(point) || undefined}
            data-latest={week === latest || undefined}
            data-picked={week === at || undefined}
            cx={x(week)}
            cy={heightOf(point.percent)}
          />
        )
      )}
    </svg>
  );
}

/** The line from one week to the next; none when either had no games. */
function Stretch({ from, to, x1, x2 }: { readonly from: WeekPoint; readonly to: WeekPoint; readonly x1: string; readonly x2: string }) {
  if (from.percent === null || to.percent === null) return null;
  return <line className="labLine" data-few={few(from) || few(to) || undefined} x1={x1} y1={heightOf(from.percent)} x2={x2} y2={heightOf(to.percent)} />;
}

/** A strip over each week, as high as the drawing, to point at; one stop for the Tab key. */
function WeekStrips({ labelledBy, points, at, words, onPick }: {
  readonly labelledBy: string;
  readonly points: readonly WeekPoint[];
  readonly at: number;
  readonly words: WeekWords;
  readonly onPick: (week: number) => void;
}) {
  const strips = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent): void => {
    const next = nextIndex(event.key, at, points.length);
    if (next === null) return;
    event.preventDefault();
    strips.current?.querySelectorAll("button")[next]?.focus();
  };
  return (
    <div className="labWeeks" ref={strips} role="group" aria-labelledby={labelledBy} onKeyDown={onKeyDown}>
      {points.map((point, week) => (
        <button
          key={point.start}
          type="button"
          tabIndex={week === at ? 0 : -1}
          aria-label={[words.dates(point), ...(point.percent === null ? [] : [`${point.percent}%`]), words.games(point)].join(", ")}
          onFocus={() => onPick(week)}
          onPointerEnter={() => onPick(week)}
        />
      ))}
    </div>
  );
}

/** The first day of as many weeks as stand apart on the narrowest phone, the current week's among them. */
function Dates({ points, firstDay }: { readonly points: readonly WeekPoint[]; readonly firstDay: (start: number) => string }) {
  const last = points.length - 1;
  return (
    <div className="labDates" aria-hidden="true">
      {points.map(({ start }, week) =>
        (last - week) % 5 === 0 ? (
          <span key={start} style={week === last ? undefined : { left: across(week, points.length) }}>
            {firstDay(start)}
          </span>
        ) : null
      )}
    </div>
  );
}

function WeekTable({ labelledBy, head, points, count, words }: {
  readonly labelledBy: string;
  readonly head: readonly string[];
  readonly points: readonly WeekPoint[];
  readonly count: Intl.NumberFormat;
  readonly words: WeekWords;
}) {
  return (
    <table aria-labelledby={labelledBy}>
      <thead>
        <tr>
          {head.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.start}>
            <th scope="row">{words.dates(point)}</th>
            {point.percent === null ? (
              <td colSpan={2}>{words.games(point)}</td>
            ) : (
              <>
                <td>{point.percent}%</td>
                <td>{count.format(point.games)}</td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
