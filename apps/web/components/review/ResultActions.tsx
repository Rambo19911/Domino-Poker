"use client";

import type { AppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { ReviewButton, type ReviewButtonProps } from "./ReviewButton";

/** The game a window with a result may be asked to review; missing: none. */
export type ResultReview = Pick<ReviewButtonProps, "source" | "played" | "owned" | "getToken"> | undefined;

/** Under a game's result: the way out, which has the focus first, and the way to its review. */
export function ResultActions({ audio, labels, review, onClose }: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly review: ResultReview; readonly onClose: () => void }) {
  return (
    <div className="resultActions">
      <button className="primaryButton" type="button" onClick={onClose}>
        {labels.ok}
      </button>
      {review === undefined ? null : <ReviewButton {...review} labels={labels} onPress={() => audio.play("uiClick")} />}
    </div>
  );
}
