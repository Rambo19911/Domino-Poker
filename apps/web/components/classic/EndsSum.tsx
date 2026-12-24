import { fives } from "@domino-poker/core/classic";

import type { TablePlaces } from "../../lib/classic/tableLayout";
import { sumParts } from "../../lib/fives/scene";
import type { FivesTexts } from "../../lib/fives/texts";
import { classicPhoneButton } from "../../lib/reactions/buttonPlaces";

/**
 * The open ends of an All Fives table as an addition, "4 + 5 + 10 = 19": over the hand,
 * on the right; on a phone under the pill, the total over its addition. A screen reader
 * hears it at the line (`fivesEndsWords`).
 */
export function EndsSum({ laid, places, phone, t }: { readonly laid: readonly fives.LaidTile[]; readonly places: TablePlaces; readonly phone: boolean; readonly t: FivesTexts }) {
  const { pill, verdict, k } = places;
  // `left` is the right edge: the words grow away from the right end of the hand's place, on a
  // phone from where a room has the reactions' button.
  const place = phone ? { left: classicPhoneButton(places).x - 6 * k, top: pill.y + pill.h + 5 * k, height: 44 * k } : { left: verdict.x + verdict.w, top: pill.y - 6, height: pill.h - 3 };
  return (
    <div className="fivesSum" data-phone={phone || undefined} style={place} aria-hidden="true">
      {laid.length === 0 ? (
        <span>{t("anyTileStarts")}</span>
      ) : (
        <>
          <span>{sumParts(laid).join(" + ")}</span>
          <b>
            {phone ? "" : "= "}
            {fives.sumOf(laid)}
          </b>
        </>
      )}
    </div>
  );
}
