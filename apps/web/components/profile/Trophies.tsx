"use client";

import { SHOWCASE_SIZE, TROPHY_IDS, type TrophyId } from "@domino-poker/shared";
import { useEffect, useRef, type ReactNode } from "react";

import type { Locale } from "../../lib/i18n";
import { trophyCondition, trophyName } from "../../lib/profile/trophyTexts";
import { artPath } from "../../lib/store/shopArt";
import { shopTexts } from "../../lib/store/texts";

const PLACES = Array.from({ length: SHOWCASE_SIZE }, (_, place) => place);

/** The trophies of a card. On the player's own (`onOpen`) the empty places are there too, and each is a button that opens the trophies there are. */
export function TrophyShowcase({ locale, trophies, focusPlace, onOpen }: {
  readonly locale: Locale;
  readonly trophies: readonly TrophyId[];
  /** The place to give the focus to: the trophies were just opened from it. */
  readonly focusPlace: number | null;
  readonly onOpen: ((place: number) => void) | null;
}) {
  const text = shopTexts(locale);
  const opened = useRef<HTMLButtonElement>(null);
  useEffect(() => opened.current?.focus({ preventScroll: true }), []);
  const places = onOpen === null ? PLACES.slice(0, trophies.length) : PLACES;
  if (places.length === 0) return null;
  return (
    <ul className="cardTrophies">
      {places.map((place) => {
        const id = trophies[place];
        const content =
          id === undefined ? (
            <>
              <span className="cardTrophyEmpty" aria-hidden="true">+</span>
              <span className="cardTrophyName">{text("cardEmptySlot")}</span>
            </>
          ) : (
            <Trophy id={id} />
          );
        return (
          <li key={place}>
            {onOpen === null ? (
              <div className="cardTrophy">{content}</div>
            ) : (
              <button type="button" className="cardTrophy" ref={place === focusPlace ? opened : undefined} onClick={() => onOpen(place)}>
                {content}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Every trophy there is to earn: those earned are put on the card and taken off it, the others say what they take. */
export function TrophyPicker({ locale, shown, earned, onToggle }: {
  readonly locale: Locale;
  readonly shown: readonly TrophyId[];
  readonly earned: readonly TrophyId[];
  readonly onToggle: (id: TrophyId) => void;
}) {
  return (
    <ul className="cardTrophies cardTrophyChoice">
      {TROPHY_IDS.map((id) => {
        const have = earned.includes(id);
        return (
          <li key={id}>
            <button type="button" className="cardTrophy" disabled={!have} aria-pressed={have ? shown.includes(id) : undefined} onClick={() => onToggle(id)}>
              <Trophy id={id}>{have ? null : <span className="cardTrophyCondition">{trophyCondition(locale, id)}</span>}</Trophy>
              {have && shown.includes(id) ? (
                <svg className="cardTrophyMark" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m5 12.5 4.5 4.5L19 7.5" />
                </svg>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Trophy({ id, children }: { readonly id: TrophyId; readonly children?: ReactNode }) {
  return (
    <>
      <img src={artPath(id)} alt="" draggable={false} />
      <span className="cardTrophyName">{trophyName(id)}</span>
      {children}
    </>
  );
}
