import type { MpTableSeat } from "../../lib/mp/gameTableView";

/**
 * The (A) on a seat's circle while the autopilot plays it: one mark for the
 * multiplayer table and the cup, desktop and phone. It sits on the circle's
 * top-left edge, opposite the rank badge, and does not hide the picture. Drawn
 * as SVG so it scales with the circle. Decorative: the seat's note carries the
 * words.
 */
export function AutoPlayMark({ status }: { readonly status: MpTableSeat["status"] }) {
  if (status !== "auto_play") {
    return null;
  }
  return (
    <svg className="autoPlayMark" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" />
      <text x="12" y="12.5" textAnchor="middle" dominantBaseline="central">
        A
      </text>
    </svg>
  );
}
