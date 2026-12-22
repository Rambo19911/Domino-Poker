import { useState } from "react";

import type { AppStrings } from "../../lib/i18n";
import type { MpTableSeat } from "../../lib/mp/gameTableView";
import { sageUsedText } from "../../lib/store/texts";

/**
 * The eye of The Sage on a seat's circle, with the hints its player has used this
 * round, so that no hint is a secret from the table. It glints when the count
 * grows, not for a count that was there when the table opened.
 */
export function SageMark({ labels, seat }: { readonly labels: Pick<AppStrings, "localeCode">; readonly seat: Pick<MpTableSeat, "hintsUsed" | "visualSeat"> }) {
  const count = seat.hintsUsed ?? 0;
  const [seen, setSeen] = useState({ count, glints: 0 });
  if (seen.count !== count) {
    setSeen({ count, glints: count > seen.count ? seen.glints + 1 : 0 });
  }
  if (count === 0) {
    return null;
  }
  return (
    <span
      // A new element for each glint: the animation of a class that stays does not run again.
      key={seen.glints}
      className={`sageMark ${seat.visualSeat === 3 ? "rightSeat" : ""} ${seen.glints > 0 ? "glint" : ""}`}
      role="img"
      aria-label={sageUsedText(labels.localeCode, count)}
    >
      <svg className="sageEye" viewBox="0 0 24 16" aria-hidden="true">
        <path d="M1 8Q12-4 23 8Q12 20 1 8Z" />
        <circle cx="12" cy="8" r="3.6" />
      </svg>
      {count}
    </span>
  );
}
