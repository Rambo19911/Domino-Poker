import { useState } from "react";

import type { AppStrings } from "../../lib/i18n";
import type { MpTableSeat } from "../../lib/mp/gameTableView";
import { sageUsedText } from "../../lib/store/texts";

/**
 * A bulb on a seat's circle with the hints its player has used this round written
 * on it, so that no hint is a secret from the table. Not at the viewer's own seat:
 * their hint button is there, and says how many are left. It glints when the count
 * grows, not for a count that was there when the table opened.
 */
export function SageMark({ labels, seat }: { readonly labels: Pick<AppStrings, "localeCode">; readonly seat: Pick<MpTableSeat, "hintsUsed" | "visualSeat" | "isViewer"> }) {
  const count = seat.isViewer ? 0 : seat.hintsUsed ?? 0;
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
      className={`sageMark ${seen.glints > 0 ? "glint" : ""}`}
      data-seat={seat.visualSeat}
      role="img"
      aria-label={sageUsedText(labels.localeCode, count)}
    >
      <svg viewBox="0 0 24 30" aria-hidden="true">
        <path d="M12 1.5a10 10 0 0 0-6.2 17.8c1.2 1 1.7 2 1.7 3.2h9c0-1.2.5-2.2 1.7-3.2A10 10 0 0 0 12 1.5z" />
        <path className="sageBulbFoot" d="M8.6 25.4h6.8M10.2 28.2h3.6" />
      </svg>
      <b>{count}</b>
    </span>
  );
}
