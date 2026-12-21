"use client";

import { useRef, type FormEvent } from "react";

import type { AppStrings } from "../lib/i18n";
import { MpChatFeed, type ChatLine } from "./mp/MpChatFeed";
import { MpEmojiPicker } from "./mp/MpEmojiPicker";

/** The longest line a table's chat takes: the servers' own limit. */
const MAX_LENGTH = 200;

/**
 * A game table's chat (the cup's tables, Classic Domino's rooms), drawn with the
 * multiplayer chat's feed, emoji picker and look. `readOnly`: why this person
 * may only read it; the line to write is then not shown.
 */
export function TableChat({
  labels,
  title,
  lines,
  empty,
  draft,
  sending,
  problem,
  readOnly = null,
  onDraft,
  onSend
}: {
  readonly labels: AppStrings;
  readonly title: string;
  readonly lines: readonly ChatLine[];
  /** What the feed says while it has no line. */
  readonly empty: string;
  readonly draft: string;
  readonly sending: boolean;
  /** Why the last line did not go, in words. */
  readonly problem: string | null;
  readonly readOnly?: string | null;
  readonly onDraft: (text: string) => void;
  readonly onSend: (text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (draft.trim() !== "") onSend(draft);
  };
  return (
    <div className="cupTableChat">
      <h3 className="cupTableChatTitle">{title}</h3>
      <MpChatFeed labels={labels} lines={lines} empty={empty} />
      {problem !== null ? (
        <p className="mpChatError" role="alert">
          {problem}
        </p>
      ) : null}
      {readOnly !== null ? (
        <p className="tableChatReadOnly">{readOnly}</p>
      ) : (
        <form className="mpChatFoot" onSubmit={submit}>
          <MpEmojiPicker
            inputRef={input}
            value={draft}
            maxLength={MAX_LENGTH}
            label={labels.mpEmojiPicker}
            insertLabel={labels.mpEmojiInsert}
            onChange={onDraft}
          />
          <input
            ref={input}
            className="mpChatInput"
            type="text"
            maxLength={MAX_LENGTH}
            placeholder={labels.mpChatPlaceholder}
            aria-label={title}
            value={draft}
            onChange={(event) => onDraft(event.currentTarget.value)}
          />
          <button className="mpPrimaryButton mpChatSend" type="submit" disabled={sending || draft.trim() === ""}>
            {labels.mpSend}
          </button>
        </form>
      )}
    </div>
  );
}
