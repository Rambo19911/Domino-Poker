"use client";

import { useState, type CSSProperties } from "react";

import { effectsAllowed } from "../lib/effects/motion";

/** From one letter to the next, and the most a whole message takes, in milliseconds. */
const LETTER_MS = 30;
const LONGEST_MS = 1_200;
/** How long a letter takes to settle on the line (styles/effects.css). */
const SETTLE_MS = 420;
/** More new lines than this at once are a history that was loaded, not somebody writing. */
const MOST_AT_ONCE = 2;

/**
 * A message that has just come in, written letter by letter: each drops onto
 * the line, still lit, and cools. The text itself is on the page from the start,
 * for its place and assistive technology; the letters are drawn over it.
 */
export function LiveText({ text, className, fresh }: { readonly text: string; readonly className?: string; readonly fresh: boolean }) {
  // Decided once, as the line appears: one that is already written is not written again.
  const [writing, setWriting] = useState(() => fresh && effectsAllowed());
  if (!writing) return <span className={className}>{text}</span>;
  const letters = signsOf(text);
  const step = Math.min(LETTER_MS, LONGEST_MS / letters.length);
  return (
    <span className={className} data-writing="">
      <span className="liveTextWords">{text}</span>
      <span className="liveTextLetters" aria-hidden="true" style={{ "--settle": `${SETTLE_MS}ms` } as CSSProperties}>
        {letters.map((letter, index) => (
          <i key={index} style={{ animationDelay: `${Math.round(index * step)}ms` }} onAnimationEnd={index === letters.length - 1 ? () => setWriting(false) : undefined}>
            {letter}
          </i>
        ))}
      </span>
    </span>
  );
}

/** The signs of a text as they are read: an emoji made of several characters is one. */
export function signsOf(text: string): readonly string[] {
  return typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), ({ segment }) => segment) : [...text];
}

/** Which of these lines came in while the list was on the screen. */
export function useFreshLines(ids: readonly string[]): ReadonlySet<string> {
  const [seen, setSeen] = useState(() => ({ last: ids.at(-1), all: new Set(ids), fresh: new Set<string>() }));
  if (seen.last === ids.at(-1)) return seen.fresh;
  const added = ids.filter((id) => !seen.all.has(id));
  const next = { last: ids.at(-1), all: new Set(ids), fresh: new Set(added.length <= MOST_AT_ONCE ? added : []) };
  setSeen(next);
  return next.fresh;
}
