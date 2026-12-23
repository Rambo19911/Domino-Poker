"use client";

import { useLayoutEffect, useRef, useState } from "react";

import type { PublicKey } from "@domino-poker/shared";

import type { AppStrings } from "../../lib/i18n";
import { PersonName } from "../profile/PersonName";
import { LiveText, useFreshLines } from "../LiveText";
import { type ChatTranslationState, MpChatTranslationButton, MpChatTranslationText } from "./MpChatTranslation";

/** A line of a chat as the feed draws it: who wrote it, and a short word after the name, such as "watching". */
export interface ChatLine {
  readonly id: string;
  readonly author: string;
  /** What the author's account is known by; missing for one without. */
  readonly authorKey?: PublicKey | null | undefined;
  readonly tag?: string | undefined;
  readonly text: string;
}

/**
 * The multiplayer chat feed: the lines oldest first, kept scrolled to the
 * newest, each with its own translate button. Shared by the lobby's chat and
 * the cup table's chat, so both look and behave the same.
 */
export function MpChatFeed({
  labels: t,
  lines,
  empty
}: {
  readonly labels: AppStrings;
  readonly lines: readonly ChatLine[];
  /** What the feed says while it has no line. */
  readonly empty: string;
}) {
  const feedRef = useRef<HTMLUListElement>(null);
  const lastLineId = lines.at(-1)?.id;
  const fresh = useFreshLines(lines.map((line) => line.id));
  const [translations, setTranslations] = useState<Record<string, ChatTranslationState>>({});

  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;

    const scrollToBottom = () => {
      feed.scrollTop = feed.scrollHeight;
    };

    scrollToBottom();
    const frameId = window.requestAnimationFrame(scrollToBottom);
    return () => window.cancelAnimationFrame(frameId);
  }, [lines.length, lastLineId]);

  if (lines.length === 0) {
    return <p className="mpHint">{empty}</p>;
  }

  return (
    <ul className="mpChatFeed" ref={feedRef}>
      {lines.map((line) => (
        <li key={line.id} className="mpChatMessage" data-fresh={fresh.has(line.id) || undefined}>
          <span className="mpChip mpChatId">
            <PersonName name={line.author} publicKey={line.authorKey} />
            {line.tag ? <span className="mpChatTag"> · {line.tag}</span> : null}
          </span>
          {/* Renderē kā TEKSTU — React droši escapē; nekad dangerouslySetInnerHTML. */}
          <span className="mpChatBodyText">
            <LiveText className="mpChatText" text={line.text} fresh={fresh.has(line.id)} />
            <MpChatTranslationText labels={t} state={translations[line.id]} />
          </span>
          <MpChatTranslationButton
            labels={t}
            message={line}
            state={translations[line.id]}
            onStateChange={(nextState) => setTranslations((current) => ({ ...current, [line.id]: nextState }))}
          />
        </li>
      ))}
    </ul>
  );
}
