import type { league } from "@domino-poker/shared";
import { useId } from "react";

import type { Locale } from "../../lib/i18n";
import { medalOf } from "../../lib/league/leaguePictures";
import type { CardView } from "../../lib/profile/playerCard";
import { leagueWords } from "../../lib/profile/leagueApi";
import { ratingLine, type LinePoint } from "../../lib/profile/ratingLine";
import { formatNumber } from "../../lib/text/format";

const RIBBON = "/assets/league/L21-ribbon.avif";

/** How a player stands in the league, and their rating. Who has neither has no place for it either. It is told and leads nowhere. */
export function CardLeague({ locale, standing, rating }: { readonly locale: Locale } & Pick<CardView, "standing" | "rating">) {
  const words = leagueWords(locale);
  if (words === null || (standing === null && rating === null)) return null;
  const number = (value: number): string => formatNumber(locale, value);
  return (
    <div className="cardLeague" role="group" aria-label={words("title")}>
      {standing === null ? null : (
        <div className="cardLevel">
          <img className="cardMedal" src={medalOf(standing.level, "small")} alt="" draggable={false} />
          <p>
            <b>
              <img src={RIBBON} alt="" draggable={false} />
              <span>{words("level", { level: standing.level })}</span>
            </b>
            <small>{words("best", { level: standing.bestLevel })}</small>
          </p>
        </div>
      )}
      {rating === null ? null : (
        <div className="cardRating">
          <p>
            <b>{number(rating.now)}</b>
            <small>{words("rating")}</small>
          </p>
          {rating.weeks.length === 0 ? null : <Line weeks={rating.weeks} label={words("ratingLine", { from: number(rating.weeks[0]!.rating), to: number(rating.weeks.at(-1)!.rating) })} />}
        </div>
      )}
    </div>
  );
}

const [WIDTH, HEIGHT, EDGE] = [132, 44, 5];
const at = ({ x, y }: LinePoint): string => `${(EDGE + x * (WIDTH - 2 * EDGE)).toFixed(1)} ${(HEIGHT - EDGE - y * (HEIGHT - 2 * EDGE)).toFixed(1)}`;
const through = (points: readonly LinePoint[]): string => `M${points.map(at).join("L")}`;

/** The rating after each week: solid where weeks follow each other, dashed over those not played, its last point marked. */
function Line({ weeks, label }: { readonly weeks: NonNullable<league.LeaguePlayerCard["rating"]>["weeks"]; readonly label: string }) {
  const under = useId();
  const { runs, holes } = ratingLine(weeks);
  const [cx, cy] = at(runs.at(-1)!.at(-1)!).split(" ");
  return (
    <svg className="cardLine" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
      <title>{label}</title>
      <linearGradient id={under} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopOpacity="0.32" />
        <stop offset="1" stopOpacity="0" />
      </linearGradient>
      <path className="cardLineFoot" d={`M${EDGE} ${HEIGHT - 0.5}H${WIDTH - EDGE}`} />
      {holes.map((hole) => <path key={hole[1].x} className="cardLineHole" d={through(hole)} />)}
      {runs.map((run) => (
        <g key={run[0]!.x}>
          <path fill={`url(#${under})`} d={`${through(run)}V${HEIGHT}H${at(run[0]!).split(" ")[0]}Z`} />
          <path className="cardLineRun" data-alone={run.length === 1 || undefined} d={run.length > 1 ? through(run) : `${through(run)}h0`} />
        </g>
      ))}
      <circle cx={cx} cy={cy} r="3.6" />
    </svg>
  );
}
