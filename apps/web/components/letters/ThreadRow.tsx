"use client";

import type { social } from "@domino-poker/shared";

import type { LetterTexts } from "../../lib/letters/texts";
import { useWhen } from "../../lib/teams/useWhen";
import type { FriendRowWays } from "../friends/FriendList";
import { LetterFace } from "./LetterFace";

export interface ThreadRowProps {
  readonly thread: social.ThreadRow;
  readonly isOpen: boolean;
  readonly t: LetterTexts;
  readonly ways: FriendRowWays;
  readonly onOpen: () => void;
}

/** A talk in the list: with whom, its last words, when they came, and how many are new. */
export function ThreadRow({ thread: { with: person, last, unread }, isOpen, t, ways: { locale, words }, onOpen }: ThreadRowProps) {
  const { short, said } = useWhen(locale)(last.at);
  return (
    <li>
      <button type="button" className="personRow ltThread" data-with={person.u} data-unread={unread > 0 || undefined} aria-current={isOpen || undefined} onClick={onOpen}>
        <LetterFace person={person} size={44} words={words} />
        <span className="personWords">
          <b>{person.name}</b>
          <small>
            <span>{last.mine ? t("youWrote", { text: last.text }) : last.text}</span>
          </small>
        </span>
        <span className="ltWhen">
          <time dateTime={new Date(last.at).toISOString()} title={said}>
            <span aria-hidden="true">{short}</span>
            <span className="srOnly">{said}</span>
          </time>
          {unread === 0 ? null : (
            <b>
              <span aria-hidden="true">{unread}</span>
              <span className="srOnly">{t("newBelow", { count: unread })}</span>
            </b>
          )}
        </span>
      </button>
    </li>
  );
}
