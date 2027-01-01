"use client";

import { LETTERS_CONFIG, type social } from "@domino-poker/shared";
import { useLayoutEffect, useRef, useState } from "react";

import type { Foot } from "../../lib/letters/footOf";
import { lettersWith } from "../../lib/letters/lettersWith";
import { sendFrom } from "../../lib/letters/sendFrom";
import type { TalkOfTwo } from "../../lib/letters/TalkOfTwo";
import type { LetterTexts } from "../../lib/letters/texts";
import { cameAmong } from "../../lib/social/drafts";
import { useAboveKeyboard } from "../../lib/social/useAboveKeyboard";
import type { AppStrings } from "../../lib/i18n";
import { footFor } from "../letters/TalkPane";
import { TalkField } from "../social/TalkField";

export interface CardLineProps {
  readonly talk: TalkOfTwo;
  readonly letters: readonly social.Letter[] | null;
  readonly foot: Foot;
  readonly person: social.Person;
  /** The public key of the account that looks at the card. */
  readonly me: string;
  readonly t: LetterTexts;
  readonly labels: AppStrings;
  readonly playClick: () => void;
}

/** The last line of somebody's card: where a letter to them is written, what they ask, or why nothing can be written. */
export function CardLine({ foot, playClick, ...rest }: CardLineProps) {
  return footFor(foot, rest.talk, rest.person, rest.t, { playClick }) ?? <CardField {...rest} />;
}

/** The letters themselves are in their own window: here the field alone says that one has gone. */
function CardField({ talk, letters, person, me, t, labels }: Omit<CardLineProps, "foot" | "playClick">) {
  const [gone, setGone] = useState("");
  const box = useRoomOnCard();
  const send = async (text: string, id: string): Promise<string | null> => {
    // From the whole card: the field may go with the letter.
    const why = await sendFrom(box.current!.closest<HTMLElement>('[role="dialog"]'), talk, person, t, text, id);
    if (why === null) setGone(t("youWrote", { text }));
    return why;
  };
  return (
    <div ref={box}>
      <TalkField
        talk={lettersWith(me, person.u)}
        maxLength={LETTERS_CONFIG.letterLength}
        label={t("startWith", { name: person.name })}
        placeholder={gone || t("write")}
        labels={labels}
        send={send}
        last={letters && (letters.at(-1)?.seq ?? 0)}
        isThere={(sent) => cameAmong(letters ?? [], ownWords, sent)}
        onSent={() => undefined}
      />
      <p className="srOnly" role="status">{gone}</p>
    </div>
  );
}

const ownWords = ({ mine, text }: social.Letter): string | null => (mine ? text : null);

/** Keeps the whole card over a phone's keyboard, and the field is its last line. */
function useRoomOnCard() {
  const box = useRef<HTMLDivElement>(null);
  const around = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const field = box.current!;
    around.current = field.closest<HTMLElement>(".modalBackdrop");
    return () => {
      // It goes with the first letter to a stranger: whoever wrote is on the card then, not nowhere.
      if (field.contains(document.activeElement)) field.closest('[role="dialog"]')?.querySelector<HTMLElement>(".playerCard")?.focus({ preventScroll: true });
    };
  }, []);
  useAboveKeyboard(around);
  return box;
}
