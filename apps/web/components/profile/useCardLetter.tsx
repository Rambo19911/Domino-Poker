"use client";

import type { PublicKey, social } from "@domino-poker/shared";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { useSteady } from "../../lib/friends/useSteadyOrder";
import type { Viewer } from "../../lib/friends/viewer";
import type { AppStrings, Locale } from "../../lib/i18n";
import { footOf } from "../../lib/letters/footOf";
import { lettersWith } from "../../lib/letters/lettersWith";
import type { TalkNow, TalkOfTwo } from "../../lib/letters/TalkOfTwo";
import { hasDraft } from "../../lib/social/drafts";
import { useSocialNews } from "../../lib/social/useSocial";
import { useSwitches } from "../../lib/switches/useSwitches";
import { useLettersCode, type LettersCode } from "../friends/useLettersCode";

export interface CardLetterProps {
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Whose card it is. */
  readonly person: social.Person;
  /** The account that looks at it; null: a guest, or the one whose card it is. */
  readonly reader: Viewer | null;
  /** The player has blocked them: nothing of letters is there. */
  readonly isBlocked: boolean;
  /** The hand is at work on the card's actions, and no button comes or goes under it. */
  readonly isBusy: boolean;
  readonly playClick: () => void;
}

/** The button among the card's actions that opens and closes the line to write in. */
export interface MessageButton {
  readonly label: string;
  /** For where there is only room for a sign. */
  readonly longLabel: string;
  readonly isOpen: boolean;
  readonly onPress: () => void;
}

export interface CardLetter {
  /** Null: the player may not write. `coming`: nobody knows yet whether they may. */
  readonly message: MessageButton | "coming" | null;
  /** The last line of the card. Its place is there from the first moment, and empty while it is closed (profile-card.css). */
  readonly line: ReactNode;
}

/** A letter to somebody from their card. Whether one may write is asked as the card opens; while letters are off nothing is. */
export function useCardLetter({ labels, locale, person, reader, isBlocked, isBusy, playClick }: CardLetterProps): CardLetter {
  const letters = useLettersTo(reader?.token ?? null, person.u);
  const place = useRef<HTMLDivElement>(null);
  const { isOpen, toggle } = useOpenLine(reader, person.u, typeof letters !== "string");
  const steady = useSteady(answeredIn(letters), isBusy);

  if (reader === null || letters === "off") return { message: null, line: null };
  const closed = <div className="cardLetter" />;
  if (isBlocked || letters === "none") return { message: null, line: closed };
  if (letters === "coming") return { message: "coming", line: closed };

  const { code, talk, now } = letters;
  const t = code.letterTexts(locale);
  const onPress = (): void => {
    playClick();
    // The field is there at once: a phone opens its keyboard only for what gets the focus within the press.
    flushSync(toggle);
    showLine(place.current!);
  };
  return {
    message: buttonOf(steady, now.hasFailed, { label: t("message"), longLabel: t("startWith", { name: person.name }), isOpen, onPress }),
    line: (
      <div ref={place} className="cardLetter">
        {isLineSeen(now, isOpen) ? <code.CardLine talk={talk} letters={now.letters} foot={footOf(now)} person={person} me={reader.key} t={t} labels={labels} playClick={playClick} /> : null}
      </div>
    )
  };
}

/** Whether the line is open: after a press, and from the first moment for who has begun to write to this player. `isThere`: the letters are. */
function useOpenLine(reader: Viewer | null, player: PublicKey, isThere: boolean): { readonly isOpen: boolean; readonly toggle: () => void } {
  const [pressed, setPressed] = useState<boolean | null>(null);
  // Not asked again as the player writes: the line would go with the last letter they take back.
  const me = reader?.key;
  const wasBegun = useMemo(() => isThere && me !== undefined && hasDraft(lettersWith(me, player)), [isThere, me, player]);
  const isOpen = pressed ?? wasBegun;
  return { isOpen, toggle: () => setPressed(!isOpen) };
}

/** How the letters stand, once the server has said whether the player may write; null before that. */
const answeredIn = (letters: Letters | string): TalkNow | null => (typeof letters !== "string" && letters.now.may !== null ? letters.now : null);

/** Who waits for a yes has it too, and reads in the line that they wait. */
const hasButton = (now: TalkNow): boolean => ["field", "waits"].includes(footOf(now));

/** `now`: null while it is not known whether the player may write. */
function buttonOf(now: TalkNow | null, hasFailed: boolean, button: MessageButton): CardLetter["message"] {
  if (now === null) return hasFailed ? null : "coming";
  return hasButton(now) ? button : null;
}

/** What they ask the player is there without a press. */
const isLineSeen = (now: TalkNow, isOpen: boolean): boolean => now.may !== null && (footOf(now) === "answer" || (isOpen && hasButton(now)));

/** After the press: what was pressed stays in sight over the line, also where the card has no more room to grow, and one can write. */
function showLine(line: HTMLElement): void {
  line.closest('[role="dialog"]')?.querySelector(".cardActions")?.scrollIntoView({ block: "nearest" });
  line.querySelector("input")?.focus({ preventScroll: true });
}

const nothing = (): null => null;
/** Where there are no letters nothing is asked and nothing heard. */
const NO_TALK = { ask: nothing, hear: nothing, get: nothing, subscribe: () => nothing } as const satisfies Record<"ask" | "hear" | "get" | "subscribe", unknown>;

interface Letters {
  readonly code: LettersCode;
  readonly talk: TalkOfTwo;
  readonly now: TalkNow;
}

/** The letters of the account with this token and `player`. `off`: there are none for it; `none`: their code could not be brought. */
function useLettersTo(token: string | null, player: PublicKey): Letters | "off" | "coming" | "none" {
  const { isSettled, isOn } = useSwitches();
  const isWanted = token !== null && isOn("letters");
  const code = useLettersCode(isWanted && isSettled);
  const letters = useTalk(code === "coming" ? null : code, token, player);
  if (!isWanted) return "off";
  return !isSettled || code === "coming" ? "coming" : (letters ?? "none");
}

function useTalk(code: LettersCode | null, token: string | null, player: PublicKey): Letters | null {
  const there = useMemo(() => (code === null || token === null ? null : { code, talk: new code.TalkOfTwo(token, player) }), [code, token, player]);
  const talk = there?.talk ?? NO_TALK;
  useSocialNews((message) => talk.hear(message));
  useEffect(() => void talk.ask(), [talk]);
  const now = useSyncExternalStore<TalkNow | null>(talk.subscribe, talk.get, nothing);
  return there && now && { ...there, now };
}
