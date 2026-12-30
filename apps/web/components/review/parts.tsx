"use client";

import { tileKey, tileLabel, type DominoTile } from "@domino-poker/core";
import { Fragment, type ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { ShopMessages } from "../../lib/locales/shop/types";
import type { Grade, ReviewMove } from "../../lib/review/gameAnalysis";
import { calledNumber } from "../../lib/review/gameView";
import type { Words, WordValues } from "../../lib/review/reasonText";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { shopMessagesOf, type ShopTexts } from "../../lib/store/texts";
import { intlLocale } from "../../lib/text/translate";
import { DominoTileView } from "../DominoTileView";

/** What every part of the review is written with. */
export interface Texts {
  readonly labels: AppStrings;
  readonly text: ShopTexts;
  readonly locale: Locale;
}

/** A whole number with a real minus. */
export const whole = (value: number, locale: Locale): string => new Intl.NumberFormat(intlLocale(locale)).format(Math.round(value) || 0).replace("-", "\u2212");

const GRADE_TEXT = { best: "reviewBest", good: "reviewGood", inaccurate: "reviewInaccurate", mistake: "reviewMistake" } as const satisfies Record<Grade, keyof ShopMessages>;
export const gradeText = (grade: Grade, text: ShopTexts): string => text(GRADE_TEXT[grade]);

/** Colours look the same to some: each grade also has a sign of its own. */
const SIGNS: Readonly<Record<Grade, string>> = { best: "✓", good: "✓", inaccurate: "!", mistake: "✕" };

export function Sign({ grade }: { readonly grade: Grade }) {
  return (
    <span className="reviewSign" data-grade={grade} aria-hidden="true">
      {SIGNS[grade]}
    </span>
  );
}

/** A tile at the size of the place it lies in, with the number it was called by. */
export function Tile({ move, mayPlay = true }: { readonly move: ReviewMove; readonly mayPlay?: boolean }) {
  const look = useLoadout();
  const called = calledNumber(move);
  return (
    <span className="reviewTile">
      <span aria-hidden="true">
        <DominoTileView tile={move.tile} isPlayable={mayPlay} isStill look={look} />
      </span>
      {called === null ? null : (
        <b className="reviewCalled" aria-hidden="true">
          {called}
        </b>
      )}
      <span className="srOnly">{nameOf(move)}</span>
    </span>
  );
}

const nameOf = (move: ReviewMove): string => {
  const called = calledNumber(move);
  return `${tileLabel(move.tile)}${called === null ? "" : ` (${called})`}`;
};

/** A tile among words, lying on its side, as high as a line. */
function InlineTile({ move }: { readonly move: ReviewMove }) {
  const look = useLoadout();
  const called = calledNumber(move);
  return (
    <>
      <span className="reviewInline" aria-hidden="true">
        <DominoTileView tile={move.tile} isStill look={look} />
      </span>
      {called === null ? null : <span aria-hidden="true"> ({called})</span>}
      <span className="srOnly">{nameOf(move)}</span>
    </>
  );
}

export const Sentence = ({ words: { key, values }, locale }: { readonly words: Words; readonly locale: Locale }) => <Filled template={shopMessagesOf(locale)[key]} values={values} />;

/** One sentence, with its tiles drawn in it. */
export function Filled({ template, values }: { readonly template: string; readonly values: WordValues }) {
  return template
    .split(/\{(\w+)\}/u)
    .map((part, nth): ReactNode => <Fragment key={nth}>{nth % 2 === 0 ? part : drawn(values[part])}</Fragment>);
}

function drawn(value: WordValues[string] | undefined): ReactNode {
  if (typeof value !== "object") return value;
  if (isTiles(value)) return value.map((tile) => <InlineTile key={tileKey(tile)} move={{ tile }} />);
  return <InlineTile move={value} />;
}

const isTiles = (value: object): value is readonly DominoTile[] => Array.isArray(value);
