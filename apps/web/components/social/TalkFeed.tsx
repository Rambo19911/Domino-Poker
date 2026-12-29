"use client";

import { Fragment, memo, useImperativeHandle, useMemo, useRef, type MouseEvent, type ReactNode, type Ref } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { dayStart, talkTime, useToday } from "../../lib/social/talkTime";
import { useAboveKeyboard } from "../../lib/social/useAboveKeyboard";
import { useTalkPlace, type Numbers } from "../../lib/social/useTalkPlace";
import { useFreshLines } from "../LiveText";
import { keepFocus, TalkField, type TalkFieldProps } from "./TalkField";
import { TalkRow, type TalkLine, type TalkView } from "./TalkLine";

export type { Said, TalkLine, TalkView } from "./TalkLine";

export interface TalkWords extends Pick<TalkFieldProps, "label" | "placeholder"> {
  /** While nobody has written. */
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
  /** Up to which line the reader had read as these lines were first known. */
  readonly readSeq: number;
  /** The reader has seen everything up to this line. Told no more than once in two seconds. */
  readonly onRead: (seq: number) => void;
  readonly view: TalkView<Line>;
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

function Talk<Line extends TalkLine>({ talk, lines, readSeq, onRead, view, send, maxLength, words, labels, locale }: TalkFeedProps<Line>) {
  const box = useRef<HTMLDivElement>(null);
  const open = useRef<OpenTalkWays>(null);
  useAboveKeyboard(box);
  return (
    <div ref={box} className="talk">
      {lines === null ? (
        <div className="talkView" aria-busy="true" />
      ) : (
        <OpenTalk ways={open} lines={lines} readSeq={readSeq} onRead={onRead} view={view} words={words} labels={labels} locale={locale} />
      )}
      <TalkField talk={talk} maxLength={maxLength} label={words.label} placeholder={words.placeholder} labels={labels} send={send} onSent={() => open.current?.toEnd()} />
    </div>
  );
}

interface OpenTalkWays {
  readonly toEnd: () => void;
}

interface OpenTalkProps<Line extends TalkLine> extends Pick<TalkFeedProps<Line>, "readSeq" | "onRead" | "view" | "words" | "labels" | "locale"> {
  readonly ways: Ref<OpenTalkWays>;
  readonly lines: readonly Line[];
}

function OpenTalk<Line extends TalkLine>({ ways, lines, readSeq, onRead, view, words, labels, locale }: OpenTalkProps<Line>) {
  const { drawn, last, news, toRead } = useMemo(() => numbersOf(lines, view), [lines, view]);
  const { feed, firstNew, below, onScroll, toEnd, onGrown } = useTalkPlace({ last, news, toRead }, readSeq, onRead);
  useImperativeHandle(ways, () => ({ toEnd }));
  const goDown = (event: MouseEvent<HTMLButtonElement>): void => {
    // The button goes: whoever has come to it by the keyboard is among the lines then.
    if (document.activeElement === event.currentTarget) feed.current?.focus({ preventScroll: true });
    toEnd();
  };
  return (
    <div className="talkView">
      {drawn.length === 0 ? <p className="talkEmpty">{words.empty}</p> : null}
      <div ref={feed} className="talkFeed" role="log" aria-label={words.label} tabIndex={0} onScroll={onScroll}>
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

function numbersOf<Line extends TalkLine>(lines: readonly Line[], view: TalkView<Line>): Numbers & { readonly drawn: readonly Line[] } {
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
