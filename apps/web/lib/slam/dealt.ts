/**
 * A deal, as it is seen and heard: one moment for the sounds of a table and for what is drawn over its hands. There is one
 * table on the page. A deal that was missed, or that comes with less motion, is told to nobody.
 */
const [deal, opening] = [teller(), teller()];

export const { on: onDeal, tell: tellDeal } = deal;
/** The table opens: with its first deal, and where a window counts to the start over it, once that is gone. */
export const { on: onOpening, tell: tellOpening } = opening;

function teller() {
  const told = new Set<() => void>();
  return {
    /** Until what it gives back is called. */
    on: (hear: () => void): (() => void) => {
      told.add(hear);
      return () => void told.delete(hear);
    },
    tell: (): void => {
      for (const hear of [...told]) hear();
    }
  };
}
