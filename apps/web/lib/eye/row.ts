import type { VisualSeat } from "../mp/gameTableView";
import { HAND_ROWS, placeInRow } from "../mp/handRow";
import { moment, type Moment } from "./moment";

/** What lies on the place of a row, as the computer's table has written it there. */
function tilesAt(stage: HTMLElement, seat: VisualSeat, nth: number): readonly HTMLElement[] {
  const { left, top } = placeInRow(HAND_ROWS[seat], nth);
  return [...stage.querySelectorAll<HTMLElement>(".hiddenTile, .revealedTile")].filter(({ style }) => style.left === `${left}px` && style.top === `${top}px`);
}

/** How a row makes room for an opened tile, or closes up behind one that is played: `waits` as long as that is looked at. */
export const ROW = { makesRoom: { lasts: 500, waits: 0.72 }, closes: { lasts: 640, waits: 0.5 } } as const;

/**
 * The tiles on the places `from` to `to` have come there from the place beside it, the one nearer to the avatar where `by`
 * is -1. A hand that is one stone is left alone where its pieces do so by themselves (`isStoneToo`).
 */
export function slideRow(stage: HTMLElement, seat: VisualSeat, { from, to, by, isStoneToo }: { readonly from: number; readonly to: number; readonly by: 1 | -1; readonly isStoneToo: boolean }, { lasts, waits }: (typeof ROW)[keyof typeof ROW]): Moment {
  const { right, down } = HAND_ROWS[seat];
  const was = `${right * by}px ${down * by}px`;
  const tiles = Array.from({ length: Math.max(0, to - from + 1) }, (_, nth) => tilesAt(stage, seat, from + nth)).flat();
  const stone = tiles.find((tile) => tile.matches(".frozenTile"));
  const moved = stone === undefined ? tiles : isStoneToo ? [...tiles, stone.parentElement!.querySelector<HTMLElement>(".frozenAlong")!] : tiles.filter((tile) => !tile.matches(".frozenTile"));
  return moment(
    (timed) => {
      for (const tile of moved) timed(tile, [{ at: 0, translate: was }, { at: lasts * waits, translate: was, easing: "cubic-bezier(.45,0,.2,1)" }, { at: lasts, translate: "0px 0px" }]);
    },
    () => undefined
  );
}
