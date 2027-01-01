"use client";

import { Fragment, memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, type FocusEvent, type MouseEvent, type ReactNode, type Ref, type RefObject } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { Sent } from "../../lib/social/drafts";
import { dayStart, talkTime, useToday } from "../../lib/social/talkTime";
import { useAboveKeyboard } from "../../lib/social/useAboveKeyboard";
import { useTalkPlace, type Numbers } from "../../lib/social/useTalkPlace";
import { EmptyPlace } from "../decor/EmptyPlace";
import { useFreshLines } from "../LiveText";
import { keepFocus, TalkField, type TalkFieldProps } from "./TalkField";
import { TalkRow, type TalkLine, type TalkView } from "./TalkLine";

export type { Said, Speaker, TalkLine, TalkView } from "./TalkLine";

export interface TalkWords extends Pick<TalkFieldProps, "label" | "placeholder"> {
  /** While nobody has written, also when something has happened. */
  readonly empty: string;
  /** Over the first line that has not been read. */
  readonly isNew: string;
  /** On the button that leads down to as many new lines. */
  readonly below: (count: number) => string;
  /** In place of the name of who has no account any more. */
  readonly gone: string;
}

export interface TalkFeedProps<Line extends TalkLine> extends Pick<TalkFieldProps, "talk" | "send" | "maxLength"> {
  /** All that is kept, in the order of their numbers; `null`: not known yet. A line that has not changed is the same object. */
  readonly lines: readonly Line[] | null;
  /** In place of the lines when they do not come. */
  readonly failed?: ReactNode;
  /** Up to which line the reader had read as these lines were first known. */
  readonly readSeq: number;
  /** The reader has seen everything up to this line. Told no more than once in two seconds. */
  readonly onRead: (seq: number) => void;
  /** The reader has come near the first line, and there may be older ones. Told again and again while they are there. */
  readonly onEarly?: () => void;
  readonly view: TalkView<Line>;
  /** In the place of the field: what is to be answered first, or why nothing can be written. What was begun to write is kept. */
  readonly foot?: ReactNode;
  /** Another one whenever something in a line is drawn in another way, though the line is the same: it may be higher then. */
  readonly shape?: string;
  readonly words: TalkWords;
  readonly labels: AppStrings;
  readonly locale: Locale;
}

/**
 * A talk of two or of ten: its lines, and the field to write in. It opens where the reader stopped, and no line moves
 * under their eyes. It fills the box it is put into, which has a height of its own. What the lines are, how one is sent
 * and who translates, it is told.
 */
export function TalkFeed<Line extends TalkLine>(props: TalkFeedProps<Line>) {
  return <Talk key={props.talk} {...props} />;
}

function Talk<Line extends TalkLine>({ talk, lines, failed, readSeq, onRead, onEarly, view, foot, shape = "", send, maxLength, words, labels, locale }: TalkFeedProps<Line>) {
  const box = useRef<HTMLDivElement>(null);
  const open = useRef<OpenTalkWays>(null);
  useAboveKeyboard(box);
  return (
    <div ref={box} className="talk">
      {lines === null ? (
        <div className="talkView" aria-busy={!failed}>
          {failed ? <div className="talkEmpty">{failed}</div> : null}
        </div>
      ) : (
        <OpenTalk ways={open} lines={lines} readSeq={readSeq} onRead={onRead} onEarly={onEarly} view={view} shape={shape} words={words} labels={labels} locale={locale} />
      )}
      {foot ?? (
        <TalkField
          talk={talk}
          maxLength={maxLength}
          label={words.label}
          placeholder={words.placeholder}
          labels={labels}
          send={send}
          last={lines === null ? null : (lines.at(-1)?.seq ?? 0)}
          isThere={(sent) => lines !== null && isAmong(lines, view, sent)}
          onSent={() => open.current?.toEnd()}
        />
      )}
    </div>
  );
}

/** The reader's own words stand in the talk after all that was there as they went. */
const isAmong = <Line extends TalkLine>(lines: readonly Line[], view: TalkView<Line>, { text, after }: Sent): boolean =>
  after !== null && lines.some((line) => line.seq > after && view.isOwn(line) && view.said(line)?.text === text);

interface OpenTalkWays {
  readonly toEnd: () => void;
}

interface OpenTalkProps<Line extends TalkLine> extends Pick<TalkFeedProps<Line>, "readSeq" | "onRead" | "view" | "words" | "labels" | "locale"> {
  readonly onEarly: (() => void) | undefined;
  readonly ways: Ref<OpenTalkWays>;
  readonly shape: string;
  readonly lines: readonly Line[];
}

function OpenTalk<Line extends TalkLine>({ ways, lines, readSeq, onRead, onEarly, view, shape, words, labels, locale }: OpenTalkProps<Line>) {
  const { drawn, last, news, toRead } = useMemo(() => numbersOf(lines, view), [lines, view]);
  const { feed, firstNew, below, onScroll, toEnd, onGrown } = useTalkPlace({ last, news, toRead, shape }, readSeq, onRead);
  useImperativeHandle(ways, () => ({ toEnd }));
  const keeps = useKeepsFocus(feed);
  const scrolled = (): void => {
    onScroll();
    const { scrollTop, clientHeight } = feed.current!;
    if (scrollTop < clientHeight) onEarly?.();
  };
  const goDown = (event: MouseEvent<HTMLButtonElement>): void => {
    // The button goes: whoever has come to it by the keyboard is among the lines then.
    if (document.activeElement === event.currentTarget) feed.current?.focus({ preventScroll: true });
    toEnd();
  };
  return (
    <div className="talkView">
      <div ref={feed} className="talkFeed" role="log" aria-label={words.label} tabIndex={0} onScroll={scrolled} {...keeps}>
        {lines.some((line) => view.said(line) !== null) ? null : <EmptyPlace place="noWords">{words.empty}</EmptyPlace>}
        <Lines lines={drawn} firstNew={firstNew} view={view} isNew={words.isNew} gone={words.gone} labels={labels} locale={locale} onGrown={onGrown} />
      </div>
      {below === 0 ? null : (
        <button className="talkBelow" type="button" onMouseDown={keepFocus} onClick={goDown}>
          {words.below(below)}
          <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9.5l6 6 6-6" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** What was pressed in a line goes when it is done: whoever pressed it by the keyboard is then among the lines, not nowhere. */
function useKeepsFocus(feed: RefObject<HTMLElement | null>): { readonly onFocus: () => void; readonly onBlur: (event: FocusEvent<HTMLElement>) => void } {
  const isIn = useRef(false);
  useLayoutEffect(() => {
    if (isIn.current && document.activeElement === document.body) feed.current!.focus({ preventScroll: true });
  });
  return {
    onFocus: () => {
      isIn.current = true;
    },
    onBlur: ({ relatedTarget: next }) => {
      // Out of a window one comes back.
      if (next !== null && next.closest('[role="dialog"]') === null) isIn.current = false;
    }
  };
}

function numbersOf<Line extends TalkLine>(lines: readonly Line[], view: TalkView<Line>): Omit<Numbers, "shape"> & { readonly drawn: readonly Line[] } {
  const drawn = lines.filter((line) => view.said(line) !== null || view.other(line) !== null);
  const seqs = (some: readonly Line[]): readonly number[] => some.filter((line) => !view.isOwn(line)).map(({ seq }) => seq);
  return { drawn, last: lines.at(-1)?.seq ?? 0, news: seqs(drawn), toRead: seqs(lines) };
}

interface LinesProps<Line extends TalkLine> {
  readonly lines: readonly Line[];
  readonly firstNew: number | undefined;
  readonly view: TalkView<Line>;
  readonly isNew: string;
  readonly gone: string;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly onGrown: (row: HTMLElement) => void;
}

function AllLines<Line extends TalkLine>({ lines, firstNew, view, isNew, gone, labels, locale, onGrown }: LinesProps<Line>): ReactNode {
  const time = useMemo(() => talkTime(locale), [locale]);
  const today = useToday();
  const fresh = useFreshLines(lines.map(({ seq }) => String(seq)));
  return (
    <ol className="talkLines">
      {lines.map((line, nth) => {
        const day = dayStart(line.at);
        const before = lines[nth - 1];
        return (
          <Fragment key={line.seq}>
            {line.seq === firstNew ? (
              <li className="talkNew" data-news="">
                {isNew}
              </li>
            ) : null}
            {before === undefined || dayStart(before.at) !== day ? <li className="talkDay">{time.day(line.at, today)}</li> : null}
            <TalkRow line={line} view={view} isFresh={fresh.has(String(line.seq))} gone={gone} labels={labels} clock={time.clock} onGrown={onGrown} />
          </Fragment>
        );
      })}
    </ol>
  );
}

/** Not drawn again as the reader scrolls and the number of new lines below changes. */
const Lines = memo(AllLines) as typeof AllLines;
