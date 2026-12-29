"use client";

import { useLayoutEffect, useRef, type FormEvent, type MouseEvent } from "react";

import type { AppStrings } from "../../lib/i18n";
import { useDraft, type Sent } from "../../lib/social/drafts";
import { MpEmojiPicker } from "../mp/MpEmojiPicker";

export interface TalkFieldProps {
  /** Names the talk and who reads it: what they have begun to write is kept under this. */
  readonly talk: string;
  readonly maxLength: number;
  readonly label: string;
  readonly placeholder: string;
  readonly labels: AppStrings;
  /**
   * Why the words did not go, for the player to read; `null`: they did. After an answer that was lost the same words come
   * with the same `id`: they are then to be in the talk once.
   */
  readonly send: (text: string, id: string) => Promise<string | null>;
  /** The number of the last line, if the lines are known. */
  readonly last: number | null;
  /** Whether what went stands among the lines. */
  readonly isThere: (sent: Sent) => boolean;
  /** The words are on their way. */
  readonly onSent: () => void;
}

/** For a button that is pressed while one writes: the field keeps the focus, and so a phone its keyboard. */
export const keepFocus = (event: MouseEvent): void => event.preventDefault();

/** Where one writes, at the foot of a talk. It is empty again at once; what did not go comes back into it. */
export function TalkField({ talk, maxLength, label, placeholder, labels: t, send, last, isThere, onSent }: TalkFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const { now, draft } = useDraft(talk);
  const { text, sent, problem } = now;
  const isOnWay = sent?.isOnWay === true;
  const isEmpty = text.trim() === "";

  const hasCome = sent !== null && isThere(sent);
  useLayoutEffect(() => {
    if (hasCome) draft.cameThrough();
  }, [hasCome, draft]);

  const change = (next: string): void => draft.type(next);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // One after another, or two could change places on their way.
    if (isEmpty || isOnWay) return;
    // The button goes dark with the empty field: whoever has pressed it by the keyboard can write on.
    if (document.activeElement === (event.nativeEvent as SubmitEvent).submitter) input.current?.focus();
    void draft.send(last, send);
    onSent();
  };

  return (
    <>
      {problem === null ? null : (
        <p className="talkProblem" role="alert">
          {problem}
        </p>
      )}
      <form className="mpChatFoot talkFoot" onSubmit={submit}>
        <MpEmojiPicker inputRef={input} value={text} maxLength={maxLength} label={t.mpEmojiPicker} insertLabel={t.mpEmojiInsert} onChange={change} />
        <input
          ref={input}
          className="mpChatInput"
          type="text"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={maxLength}
          placeholder={placeholder}
          aria-label={label}
          value={text}
          onChange={(event) => change(event.currentTarget.value)}
        />
        <button className="mpPrimaryButton mpChatSend" type="submit" disabled={isEmpty} aria-busy={isOnWay} onMouseDown={keepFocus}>
          {t.mpSend}
        </button>
      </form>
    </>
  );
}
