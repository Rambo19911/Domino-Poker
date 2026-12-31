import type { ReactNode } from "react";

import type { BestOne } from "../../lib/around/around";
import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { Locale } from "../../lib/i18n";
import { formatNumber } from "../../lib/text/format";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { AroundSign, type Shade, type SignName } from "./AroundSign";

export interface AroundPanelProps {
  readonly locale: Locale;
  readonly round: number;
  readonly rounds: number;
  /** "Round 4 of 7". */
  readonly roundWords: string;
  /** What stands beside the round. */
  readonly beside?: ReactNode;
  readonly counts: Counted | null;
  readonly best: { readonly title: string; readonly people: readonly BestOne[] };
}

export interface Counted {
  readonly title: string;
  readonly parts: readonly { readonly sign: SignName; readonly shade: Shade; readonly count: number; readonly word: string }[];
}

/**
 * What goes on around the table, on a computer: the round, how far the others are, and three names. It stands in the
 * column of the table of points and is a panel like that one. Nothing in it moves by itself.
 */
export function AroundPanel({ locale, round, rounds, roundWords, beside, counts, best }: AroundPanelProps) {
  return (
    <aside className="infoPanel aroundPanel" data-frame="corners" aria-label={roundWords}>
      <div className="infoPanelHeader">
        <div className="roundTitle">{roundWords}</div>
        {beside === undefined ? null : <div className="aroundBeside">{beside}</div>}
      </div>
      <div className="aroundRounds" aria-hidden="true">
        {Array.from({ length: rounds }, (_, nth) => (
          <i key={nth} data-shade={shadeOf(nth + 1, round)} />
        ))}
      </div>
      {counts === null ? null : <Counts {...counts} locale={locale} />}
      {best.people.length === 0 ? null : (
        <section className="aroundPart">
          <h3>{best.title}</h3>
          <ol className="aroundBest">
            {best.people.map((one) => (
              <Best key={one.key} one={one} locale={locale} />
            ))}
          </ol>
        </section>
      )}
    </aside>
  );
}

/** The round that is played stands out from those that are over, and those to come are empty. */
const shadeOf = (nth: number, round: number): Shade => (nth === round ? "full" : nth < round ? "half" : "empty");

function Counts({ title, parts, locale }: Counted & Pick<AroundPanelProps, "locale">) {
  return (
    <section className="aroundPart">
      <h3>{title}</h3>
      <div className="aroundBar" aria-hidden="true">
        {parts.map(({ sign, shade, count }) => (count === 0 ? null : <i key={sign} data-shade={shade} style={{ flexGrow: count }} />))}
      </div>
      <ul className="aroundCounts">
        {parts.map(({ sign, shade, count, word }) => (
          <li key={sign}>
            <AroundSign name={sign} shade={shade} />
            <b>{formatNumber(locale, count)}</b> {word}
          </li>
        ))}
      </ul>
    </section>
  );
}

const FACE = 32;

function Best({ one: { name, avatar, loadout, length, points }, locale }: { readonly one: BestOne } & Pick<AroundPanelProps, "locale">) {
  return (
    <li>
      <PlayerAvatar place="cup" src={avatarUrl(avatar)} loadout={loadout} listSize={FACE} />
      <PlayerName variant="compact" loadout={loadout} className="aroundName" title={name}>{name}</PlayerName>
      <span className="aroundLength" aria-hidden="true">
        <i style={{ width: `${100 * length}%` }} />
      </span>
      {points === undefined ? null : <span className="aroundPoints">{formatNumber(locale, points)}</span>}
    </li>
  );
}
