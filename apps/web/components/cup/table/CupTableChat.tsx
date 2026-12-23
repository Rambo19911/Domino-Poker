"use client";

import type { cup } from "@domino-poker/shared";

import type { CupTexts } from "../../../lib/cup/texts";
import type { AppStrings } from "../../../lib/i18n";
import { TableChat } from "../../TableChat";

/** The chat of a cup table: one for its players and its watchers (decision 25). */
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
  return (
    <TableChat
      labels={labels}
      title={t("ttChat")}
      lines={lines.map((line) => ({
        id: line.id,
        author: line.author.name,
        authorKey: line.author.publicKey,
        tag: line.author.role === "spectator" ? t("ttChatWatcher") : undefined,
        text: line.text
      }))}
      empty={t("ttChatEmpty")}
      draft={draft}
      sending={sending}
      problem={problem}
      onDraft={onDraft}
      onSend={onSend}
    />
  );
}
