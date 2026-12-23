"use client";

import { getAppStrings, type Locale } from "../../lib/i18n";
import { ReviewButton } from "../review/ReviewButton";

const NOTHING: readonly string[] = [];
const noToken = (): undefined => undefined;

/** Lets the review of a game be seen before it is bought. */
export function ReviewSample({ locale }: { readonly locale: Locale }) {
  return (
    <div className="shopSample">
      <ReviewButton source={{ from: "example" }} owned={NOTHING} getToken={noToken} labels={getAppStrings(locale)} />
    </div>
  );
}
