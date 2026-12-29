"use client";

import type { PublicKey } from "@domino-poker/shared";
import { memo, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import type { AppStrings } from "../../lib/i18n";
import { CupPlayerAvatar, GoneAvatar } from "../cup/CupPlayerAvatar";
import { LiveText } from "../LiveText";
import { MpChatTranslationText, TranslateButton, type ChatTranslationState } from "../mp/MpChatTranslation";

/** One row of a talk: words, or something that happened. */
export interface TalkLine {
  /** Larger than that of every line before it. */
  readonly seq: number;
  readonly at: number;
}

/** Whoever has written it. Without a key the account is gone, and without a picture none is known: its place stays empty then. */
export interface Speaker {
  readonly u: PublicKey | null;
  readonly name: string;
  readonly avatar: string | null;
}

/** What somebody has written. */
export interface Said {
  /** `null`: the account is gone, and its name with it. */
  readonly by: Speaker | null;
  readonly text: string;
  /** A few words after the name, such as "asks for". */
  readonly after?: string | undefined;
  /** Before the words, on their line. */
  readonly before?: ReactNode;
  /** Lines of its own under the words. */
  readonly under?: ReactNode;
  /** What can be done about it, at the end of the row. Whatever draws nothing takes no room. */
  readonly answer?: ReactNode;
}

/**
 * What the lines of a talk are. Of each line only what is in it may be read here. What changes while the line stays the
 * same (whether a request still waits) is asked for inside of what is drawn: with another view all lines are drawn anew.
 */
export interface TalkView<Line extends TalkLine> {
  /** The reader's own, or about themself: such a line is never new to them. */
  readonly isOwn: (line: Line) => boolean;
  /** `null`: nobody's words. */
  readonly said: (line: Line) => Said | null;
  /** What is drawn for a line that is nobody's words; `null`: nothing. A picture in it has its size before it is loaded. */
  readonly other: (line: Line) => ReactNode;
  /** The words of a line in the reader's language; `null` when that failed. No function: nothing can be translated now. */
  readonly translate: ((line: Line) => Promise<string | null>) | null;
}

const FACE = 32;

interface TalkRowProps<Line extends TalkLine> {
  readonly line: Line;
  readonly view: TalkView<Line>;
  /** It came while the talk was open. */
  readonly isFresh: boolean;
  /** In place of the name of who has no account any more. */
  readonly gone: string;
  readonly labels: AppStrings;
  readonly clock: (at: number) => string;
  /** It has become higher. */
  readonly onGrown: (row: HTMLElement) => void;
}

function Row<Line extends TalkLine>(props: TalkRowProps<Line>) {
  const said = props.view.said(props.line);
  return said === null ? <Happened {...props} /> : <Message {...props} said={said} />;
}

const attributes = ({ line, isFresh }: Pick<TalkRowProps<TalkLine>, "line" | "isFresh">) => ({ "data-seq": line.seq, "data-fresh": isFresh || undefined });

const When = ({ at, clock }: { readonly at: number; readonly clock: (at: number) => string }) => <time dateTime={new Date(at).toISOString()}>{clock(at)}</time>;

function Happened<Line extends TalkLine>({ line, view, isFresh, clock }: TalkRowProps<Line>) {
  return (
    <li {...attributes({ line, isFresh })} className="talkEvent">
      {view.other(line)}
      <When at={line.at} clock={clock} />
    </li>
  );
}

const Face = ({ by, isOwn }: Pick<Said, "by"> & { readonly isOwn: boolean }) =>
  by === null || by.u === null || by.avatar === null ? <GoneAvatar size={FACE} /> : <CupPlayerAvatar player={{ u: by.u, n: by.name, a: by.avatar }} size={FACE} own={isOwn} />;

function Message<Line extends TalkLine>({ line, view, isFresh, gone, labels, clock, onGrown, said }: TalkRowProps<Line> & { readonly said: Said }) {
  const { by, text, after, before, under, answer } = said;
  const row = useRef<HTMLLIElement>(null);
  const isOwn = view.isOwn(line);
  const translation = useTranslation(line, view.translate, row, onGrown);
  return (
    <li {...attributes({ line, isFresh })} ref={row} className="talkSaid" data-own={isOwn || undefined}>
      <Face by={by} isOwn={isOwn} />
      <div className="talkHead">
        <b>{by === null ? gone : by.name}</b>
        {after ? <span>{after}</span> : null}
        <When at={line.at} clock={clock} />
        {isOwn || view.translate === null ? null : <TranslateButton labels={labels} text={text} {...translation.sign} />}
      </div>
      <div className="talkWords">
        {before}
        <LiveText text={text} fresh={isFresh} />
        <MpChatTranslationText labels={labels} state={translation.shown} />
        {under}
      </div>
      {answer ? <div className="talkAnswer">{answer}</div> : null}
    </li>
  );
}

/** Drawn once: another line that comes, and whatever is pressed beside another one, does not touch it. */
export const TalkRow = memo(Row) as typeof Row;

const isThere = (state: ChatTranslationState | undefined): boolean => state?.status === "translated";
const answered = (text: string | null): ChatTranslationState => (text === null ? { status: "error" } : { status: "translated", text });

/** The translation under a message: asked for by the first press, put away by the next, and there without asking after that. */
function useTranslation<Line>(line: Line, translate: ((line: Line) => Promise<string | null>) | null, row: RefObject<HTMLElement | null>, onGrown: (row: HTMLElement) => void) {
  const [state, setState] = useState<ChatTranslationState>();
  const [isShown, setShown] = useState(false);
  const shown = isShown ? state : undefined;
  const isAsked = state?.status === "loading";
  const press = async (): Promise<void> => {
    if (isAsked || translate === null) return;
    if (isThere(state)) return setShown(!isShown);
    setState({ status: "loading" });
    setShown(true);
    setState(answered(await translate(line)));
  };
  useLayoutEffect(() => {
    if (shown !== undefined && shown.status !== "loading") onGrown(row.current!);
  }, [shown, row, onGrown]);
  return { shown, sign: { "aria-pressed": isThere(shown), "aria-busy": isAsked, onClick: press } };
}
