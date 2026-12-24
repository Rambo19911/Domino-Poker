"use client";

import { useContext, useEffect, useState } from "react";

import type { Rect, TablePlaces } from "../../../lib/classic/tableLayout";
import { HINT_MS, HINT_SETTLE_MS, hintPlace, mostPoints, type AnyScene, type TutorialHint } from "../../../lib/classic/tutorial/hints";
import { hintWords, tutorialTexts } from "../../../lib/classic/tutorial/texts";
import type { TableTutorial } from "../../../lib/classic/tutorial/useTutorial";
import { isFives } from "../../../lib/fives/scene";
import type { Locale } from "../../../lib/i18n";
import { intlLocale } from "../../../lib/text/translate";
import { Presence, PresenceContext } from "../../usePresence";

import "../../../styles/classic-tutorial.css";

/**
 * The first game's hints on the table: the hint of the moment in the place the
 * table's layout keeps for one (`TablePlaces.hint`), with the one way to end the
 * tutorial. Which hint is `useTutorial`'s; this draws it once its moment has
 * stood, gives it its time, and takes it away again.
 *
 * It is never in the way: nothing of it takes a click but "Skip tutorial", and it
 * takes no focus; the table announces it politely (`TableContent`'s live region).
 * This file, the hints' texts and their styles are a chunk of their own, loaded
 * for a first match only.
 */
export function ClassicTutorial({
  tutorial,
  scene,
  at,
  locale
}: {
  readonly tutorial: TableTutorial;
  readonly scene: AnyScene;
  readonly at: TablePlaces;
  readonly locale: Locale;
}) {
  const { onShown, onExpire, onSkip } = tutorial;
  const hint = useSettled(tutorial.hint);
  const t = tutorialTexts(locale, isFives(scene) ? "fives" : "classic");
  const points = isFives(scene) ? mostPoints(scene) : 0;

  // A hint counts as shown from here, where it is drawn; and here its time starts.
  useEffect(() => {
    if (hint === null) return undefined;
    onShown(hint);
    const time = setTimeout(() => onExpire(hint), HINT_MS);
    return () => clearTimeout(time);
  }, [hint, onShown, onExpire]);

  return (
    <Presence open={hint !== null}>
      {hint === null ? null : (
        <Hint key={hint} hint={hint} place={at.hint[hintPlace(scene)]} phone={at.roundNo !== null} lang={intlLocale(locale)} words={hintWords(hint, t, { target: scene.target, points })} skip={t("skip")} onSkip={onSkip} />
      )}
    </Presence>
  );
}

/** The hint of the moment once the moment has stood `HINT_SETTLE_MS`; `null` until then, and when the moment has passed. */
function useSettled(hint: TutorialHint | null): TutorialHint | null {
  const [settled, setSettled] = useState<TutorialHint | null>(null);
  useEffect(() => {
    if (hint === null) return undefined;
    const time = setTimeout(() => setSettled(hint), HINT_SETTLE_MS);
    return () => clearTimeout(time);
  }, [hint]);
  // The last hint to have stood is this moment's or it is none: a hint is drawn once, so none stands twice.
  return settled === hint ? settled : null;
}

/** One hint: its words, and under them the way out of the tutorial. It keeps the place it came to while it goes. */
function Hint({
  hint,
  place,
  phone,
  lang,
  words,
  skip,
  onSkip
}: {
  readonly hint: TutorialHint;
  readonly place: Rect;
  /** There the whole hint is one bubble; on a computer the words are, with the button beside them. */
  readonly phone: boolean;
  readonly lang: string;
  readonly words: string;
  readonly skip: string;
  readonly onSkip: () => void;
}) {
  const status = useContext(PresenceContext);
  return (
    <div className={`classicHint${phone ? " glass" : ""}`} data-hint={hint} data-status={status} lang={lang} style={{ left: place.x, top: place.y, width: place.w, maxHeight: place.h }}>
      <p className={`classicHintText${phone ? "" : " glass"}`}>{words}</p>
      <button type="button" className="classicHintSkip" onClick={onSkip}>
        {skip}
      </button>
    </div>
  );
}
