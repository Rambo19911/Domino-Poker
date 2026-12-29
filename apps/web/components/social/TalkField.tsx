"use client";

import { useRef, useState, type FormEvent, type MouseEvent } from "react";

import type { AppStrings } from "../../lib/i18n";
import { useDraft } from "../../lib/social/drafts";
import { MpEmojiPicker } from "../mp/MpEmojiPicker";

export interface TalkFieldProps {
  /** Names the talk and who reads it: what they have begun to write is kept under this. */
  readonly talk: string;
  readonly maxLength: number;
  readonly label: string;
  readonly placeholder: string;
  readonly labels: AppStrings;
  /** Why the words did not go, for the player to read; `null`: they did. */
  readonly send: (text: string) => Promise<string | null>;
  /** The words are on their way. */
  readonly onSent: () => void;
}

/** For a button that is pressed while one writes: the field keeps the focus, and so a phone its keyboard. */
export const keepFocus = (event: MouseEvent): void => event.preventDefault();

/** Where one writes, at the foot of a talk. It is empty again at once; what did not go comes back into it. */
export function TalkField({ talk, maxLength, label, placeholder, labels: t, send, onSent }: TalkFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const draft = useDraft(talk);
  const [isOnWay, setOnWay] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isEmpty = draft.text.trim() === "";

  const change = (text: string): void => {
    setProblem(null);
    draft.change(text);
  };
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const text = draft.text.trim();
    // One after another, or two could change places on their way.
    if (isEmpty || isOnWay) return;
    // The button goes dark with the empty field: whoever has pressed it by the keyboard can write on.
    if (document.activeElement === (event.nativeEvent as SubmitEvent).submitter) input.current?.focus();
    change("");
    setOnWay(true);
    onSent();
    const why = await send(text);
    setOnWay(false);
    if (why === null) return;
    draft.putBack(text);
    setProblem(why);
  };

  return (
    <>
      {problem === null ? null : (
        <p className="talkProblem" role="alert">
          {problem}
        </p>
      )}
      <form className="mpChatFoot talkFoot" onSubmit={submit}>
        <MpEmojiPicker inputRef={input} value={draft.text} maxLength={maxLength} label={t.mpEmojiPicker} insertLabel={t.mpEmojiInsert} onChange={change} />
        <input
          ref={input}
          className="mpChatInput"
          type="text"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={maxLength}
          placeholder={placeholder}
          aria-label={label}
          value={draft.text}
          onChange={(event) => change(event.currentTarget.value)}
        />
        <button className="mpPrimaryButton mpChatSend" type="submit" disabled={isEmpty} aria-busy={isOnWay} onMouseDown={keepFocus}>
          {t.mpSend}
        </button>
      </form>
    </>
  );
}
