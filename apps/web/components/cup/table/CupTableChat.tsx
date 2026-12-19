"use client";

import type { cup } from "@domino-poker/shared";
import { useRef, type FormEvent } from "react";

import type { CupTexts } from "../../../lib/cup/texts";
import type { AppStrings } from "../../../lib/i18n";
import { MpChatFeed } from "../../mp/MpChatFeed";
import { MpEmojiPicker } from "../../mp/MpEmojiPicker";

/** The longest line the table's chat takes: the server's own limit. */
const MAX_LENGTH = 200;

/**
 * The chat of a cup table: one for its players and its watchers (decision 25),
 * drawn with the multiplayer chat's feed, emoji picker and look.
 */
export function CupTableChat({
  labels,
  t,
  lines,
  draft,
  sending,
  problem,
  onDraft,
  onSend
}: {
  readonly labels: AppStrings;
  readonly t: CupTexts;
  readonly lines: readonly cup.TableChatMessage[];
  readonly draft: string;
  readonly sending: boolean;
  /** Why the last line did not go, in words. */
  readonly problem: string | null;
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
      <h3 className="cupTableChatTitle">{t("ttChat")}</h3>
      <MpChatFeed
        labels={labels}
        lines={lines.map((line) => ({
          id: line.id,
          author: line.author.name,
          tag: line.author.role === "spectator" ? t("ttChatWatcher") : undefined,
          text: line.text
        }))}
        empty={t("ttChatEmpty")}
      />
      {problem !== null ? (
        <p className="mpChatError" role="alert">
          {problem}
        </p>
      ) : null}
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
          aria-label={t("ttChat")}
          value={draft}
          onChange={(event) => onDraft(event.currentTarget.value)}
        />
        <button className="mpPrimaryButton mpChatSend" type="submit" disabled={sending || draft.trim() === ""}>
          {labels.mpSend}
        </button>
      </form>
    </div>
  );
}
