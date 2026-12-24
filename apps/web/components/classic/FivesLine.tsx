import { useMemo } from "react";

import type { LineBox } from "../../lib/classic/layoutLine";
import type { Four, SeatLook } from "../../lib/classic/scene";
import { endAt, layoutFives } from "../../lib/fives/layoutFives";
import { shownEnds, type FivesView } from "../../lib/fives/scene";
import { LaidTiles } from "./ClassicLine";

/** All Fives' line with its up to four arms. While the round is played, each open end has the number it counts where the next tile would lie. */
export function FivesLine({ view: { laid, open }, box, seats }: { readonly view: FivesView; readonly box: LineBox; readonly seats: Four<SeatLook> }) {
  const layout = useMemo(() => layoutFives(laid, box), [laid, box]);
  return (
    <LaidTiles layout={layout} seats={seats} last={laid.length - 1}>
      {open
        ? null
        : shownEnds(laid).map(({ arm, counts }) => {
            const { x, y } = endAt(layout, laid, arm);
            return (
              <span key={arm} className={counts === null ? "fivesEnd bare" : "fivesEnd"} data-arm={arm} style={{ left: x, top: y, fontSize: layout.tile * 0.62 }} aria-hidden="true">
                {counts}
              </span>
            );
          })}
    </LaidTiles>
  );
}
