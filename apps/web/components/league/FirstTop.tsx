"use client";

import { useContext, useState } from "react";

import type { Locale } from "../../lib/i18n";
import { TOP_STAND, TOP_TROPHY } from "../../lib/league/leaguePictures";
import type { LeagueTexts } from "../../lib/league/texts";
import { TOP_GIFTS, wearTopGifts } from "../../lib/league/topGifts";
import { TOP_MEDAL, useFirstTop } from "../../lib/league/useFirstTop";
import { parcelTexts } from "../../lib/parcels/texts";
import { OwnedContext } from "../../lib/store/OwnedContext";
import { picturePath, titleLook } from "../../lib/store/shopArt";
import { shopTexts } from "../../lib/store/texts";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";

export interface FirstTopProps {
  readonly token: string | null;
  readonly playClick: () => void;
  readonly locale: Locale;
  readonly t: LeagueTexts;
  /** The player has answered. */
  readonly onDone: () => void;
}

const PICTURE = { alt: "", draggable: false } as const;

/**
 * The first time on the highest level of the league, once in a life, over the whole window: its medal is struck, the trophy comes to stand
 * beside it, and the title and the emblem are handed over. This is where the three gifts are opened.
 */
export function FirstTop({ token, playClick, locale, t, onDone }: FirstTopProps) {
  const { page, part, film, isGiven, skip, take } = useFirstTop(token);
  const { wear, state } = useWearing(token, onDone);
  const answer = (then: () => void) => (): void => {
    playClick();
    take();
    then();
  };
  const pressSkip = (): void => {
    playClick();
    skip();
  };
  const later = answer(onDone);
  return (
    <Dialog ariaLabelledBy="first-top-title" className="firstTop" onEscape={isGiven ? later : pressSkip}>
      <div ref={page} className="ftPage" data-is={part}>
        <Things film={film} />
        {isGiven ? null : (
          <div className="ftSkip">
            <h2 id="first-top-title" className="srOnly">{t("title")}</h2>
            <Button variant="text" onClick={pressSkip}>{t("skip")}</Button>
          </div>
        )}
        <div className="ftWords" aria-hidden={!isGiven}>
          <h2 id={isGiven ? "first-top-title" : undefined} data-part="title">{t("firstTop")}</h2>
          <Gifts locale={locale} />
          <div className="ftAnswers">
            {isGiven ? (
              <>
                <Button autoFocus loading={state === "saving"} onClick={answer(wear)}>{shopTexts(locale)("equip")}</Button>
                <Button variant="secondary" onClick={later}>{parcelTexts(locale)("later")}</Button>
              </>
            ) : null}
          </div>
          <p className="ftFailed" role="alert">{state === "failed" ? t("failed") : ""}</p>
        </div>
      </div>
    </Dialog>
  );
}

/** Puts on what was given. The screens that show what the player wears hear of it, and then the scene is done with. */
function useWearing(token: string | null, onWorn: () => void) {
  const { load } = useContext(OwnedContext);
  const [state, setState] = useState<"calm" | "saving" | "failed">("calm");
  const wear = async (): Promise<void> => {
    setState("saving");
    const isWorn = token !== null && (await wearTopGifts(token));
    void load();
    if (isWorn) onWorn();
    else setState("failed");
  };
  return { state, wear: () => void wear() };
}

/** What stands on the marble, and the light behind and before it. */
function Things({ film }: { readonly film: string | null }) {
  return (
    <div className="ftThings" data-part="shaken" aria-hidden="true">
      <canvas data-light="behind" />
      <img {...PICTURE} className="ftStand" data-part="stand" src={TOP_STAND} />
      <img {...PICTURE} className="ftTrophy" data-part="trophy" src={TOP_TROPHY} />
      {/* The still one is there from the beginning: one that comes when the film goes is missing for a picture of the screen. */}
      <span className="ftMedal" data-part="medal">
        <img {...PICTURE} decoding="sync" src={TOP_MEDAL} />
        {film === null ? null : <img {...PICTURE} src={film} />}
      </span>
      <canvas data-light="before" />
    </div>
  );
}

function Gifts({ locale }: { readonly locale: Locale }) {
  const { title, emblem } = TOP_GIFTS;
  const parcels = parcelTexts(locale);
  return (
    <ul className="ftGifts">
      <li data-part="title">
        <b className="titleLook" data-title={titleLook(title.id)}>{title.name}</b>
        <small>{parcels("newTitle")}</small>
      </li>
      <li data-part="emblem">
        <img {...PICTURE} src={picturePath(emblem.id)} />
        <span>
          <b>{emblem.name}</b>
          <small>{parcels("newEmblem")}</small>
        </span>
      </li>
    </ul>
  );
}
