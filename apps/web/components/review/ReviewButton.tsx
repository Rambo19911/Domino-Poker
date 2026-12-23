"use client";

import { hasMatchReview } from "@domino-poker/shared";
import { useCallback, useState } from "react";

import { isLocale, type AppStrings } from "../../lib/i18n";
import type { ReviewSource, ReviewViewer } from "../../lib/review/openReview";
import type { PlayedGame } from "../../lib/review/playedGame";
import { shopTexts } from "../../lib/store/texts";
import { Button } from "../ui/Button";
import { ReviewWindow } from "./ReviewWindow";

export interface ReviewButtonProps extends ReviewViewer {
  readonly source: ReviewSource;
  /** Missing: nobody here knows more of the game than its moves. */
  readonly played?: PlayedGame | undefined;
  readonly labels: AppStrings;
  readonly onPress?: (() => void) | undefined;
}

/** Opens the review of a game over whatever it stands in; to who has not bought it, the example. */
export function ReviewButton({ source, played, owned, getToken, labels, onPress }: ReviewButtonProps) {
  const [isOpen, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const text = shopTexts(isLocale(labels.localeCode) ? labels.localeCode : "en");
  const isSample = source.from === "example" || (owned !== null && !hasMatchReview(owned));
  return (
    <>
      <Button
        variant="secondary"
        className="reviewButton"
        onClick={() => {
          onPress?.();
          setOpen(true);
        }}
      >
        {text(isSample ? "reviewSample" : "reviewButton")}
      </Button>
      {isOpen ? <ReviewWindow source={source} played={played} owned={owned} getToken={getToken} labels={labels} onClose={close} /> : null}
    </>
  );
}
