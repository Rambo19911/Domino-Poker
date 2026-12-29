"use client";

import type { ChatMessage } from "@domino-poker/shared";
import type { ButtonHTMLAttributes } from "react";

import type { AppStrings } from "../../lib/i18n";
import { translateChatMessage } from "../../lib/mp/chatTranslation";

export type ChatTranslationState =
  | { readonly status: "loading" }
  | { readonly status: "translated"; readonly text: string }
  | { readonly status: "error" };

/** Words are translated: a line of emoji alone reads the same in every language. */
const HAS_WORDS = /\p{L}/u;

interface TranslateButtonProps extends Pick<ButtonHTMLAttributes<HTMLButtonElement>, "disabled" | "onClick" | "aria-busy" | "aria-pressed"> {
  readonly labels: AppStrings;
  /** The message it stands beside. */
  readonly text: string;
}

/** The sign that translates a message, alike in every chat. Whoever draws it says how: it asks nobody by itself. */
export function TranslateButton({ labels: t, text, ...button }: TranslateButtonProps) {
  if (!HAS_WORDS.test(text)) return null;
  return (
    <button className="mpChatTranslateButton" type="button" aria-label={t.mpTranslateMessage} title={t.mpTranslateMessage} {...button}>
      <TranslateIcon />
    </button>
  );
}

/** The sign in the public chats, whose words the public route translates. */
export function MpChatTranslationButton({
  labels: t,
  message,
  state,
  onStateChange
}: {
  readonly labels: AppStrings;
  readonly message: Pick<ChatMessage, "text">;
  readonly state: ChatTranslationState | undefined;
  readonly onStateChange: (state: ChatTranslationState) => void;
}) {
  const translate = async () => {
    if (state?.status === "loading") return;
    onStateChange({ status: "loading" });
    const result = await translateChatMessage(message.text, t.localeCode);
    onStateChange(
      result.ok ? { status: "translated", text: result.translatedText } : { status: "error" }
    );
  };
  return <TranslateButton labels={t} text={message.text} disabled={state?.status === "loading"} onClick={translate} />;
}

export function MpChatTranslationText({
  labels: t,
  state
}: {
  readonly labels: AppStrings;
  readonly state: ChatTranslationState | undefined;
}) {
  if (state?.status === "translated") {
    return <blockquote className="mpChatTranslation">{state.text}</blockquote>;
  }
  if (state?.status === "error") {
    return <span className="mpChatTranslation mpChatTranslationError">{t.mpTranslationFailed}</span>;
  }
  return null;
}

function TranslateIcon() {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 5h8" />
      <path d="M8 3v2" />
      <path d="M6 9c1.2 2 3.1 3.5 5.5 4.5" />
      <path d="M11 5c-.6 2.7-2.2 5-5 7" />
      <path d="M13 19l3.5-8 3.5 8" />
      <path d="M14.2 16h4.6" />
    </svg>
  );
}
