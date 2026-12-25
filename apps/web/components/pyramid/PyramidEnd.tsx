"use client";

import type { ComponentProps } from "react";

import type { Locale } from "../../lib/i18n";
import { parWords } from "../../lib/pyramid/dayView";
import { endLine, type EndView } from "../../lib/pyramid/endView";
import type { PyramidTexts } from "../../lib/pyramid/texts";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { useWaiting } from "./PyramidLayer";

interface Way {
  readonly label: string;
  readonly onPress: () => void;
}

export interface PyramidEndProps {
  readonly end: EndView;
  readonly par: number;
  /** Where the emblem lit up; without it in the middle of the window. */
  readonly place?: ComponentProps<typeof Dialog>["place"];
  readonly locale: Locale;
  readonly t: PyramidTexts;
  /** The ways on: the quiet one, and the one most players take. */
  readonly ways: readonly [quiet: Way, main: Way];
  readonly onRetry: () => Promise<void>;
  readonly onLeave: () => void;
}

/** How a pyramid was cleared: the parks, the par, and for the day's one what it brought. */
export function PyramidEnd({ end, par, place, locale, t, ways: [quiet, main], onRetry, onLeave }: PyramidEndProps) {
  return (
    <Dialog ariaLabelledBy="pyramid-end-title" className="alertDialog pyrEnd" place={place} onEscape={onLeave}>
      <div className="dialogScroll">
        <h2 id="pyramid-end-title">{t("clearedTitle")}</h2>
        <div className="pyrPar">
          <span>
            <b>{end.parks}</b>
            {t("yourParks")}
          </span>
          <span>
            <b>{par}</b>
            {t("par")}
          </span>
        </div>
        <p className="pyrVerdict">{parWords(end.over, t)}</p>
        <p>{endLine(end, t)}</p>
        {end.player === "oneself" ? null : <Outcome end={end} locale={locale} t={t} onRetry={onRetry} />}
        <div className="dialogActions">
          <button type="button" className="textButton" onClick={quiet.onPress}>
            {quiet.label}
          </button>
          <button type="button" className="primaryButton" onClick={main.onPress}>
            {main.label}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** The coins, or why there are none. Its place is there before the server has answered, so that the window does not grow under the pointer. */
function Outcome({ end: { coins, notes, canRetry }, locale, t, onRetry }: Pick<PyramidEndProps, "end" | "locale" | "t" | "onRetry">) {
  const [busy, retry] = useWaiting(onRetry);
  return (
    <div className="pyrOutcome" role="status">
      {coins === null ? null : (
        <div className="pyrCoins">
          +{formatNumber(locale, coins)} <CoinGif />
        </div>
      )}
      {notes.map((note) => (
        <p key={note}>{t(note)}</p>
      ))}
      {canRetry ? (
        <Button variant="text" loading={busy} onClick={retry}>
          {t("tryAgain")}
        </Button>
      ) : null}
    </div>
  );
}
