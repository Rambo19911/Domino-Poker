/**
 * A deal, as it is seen and heard: one moment for the sounds of a table and for what is drawn over its hands. There is one
 * table on the page. A deal that was missed, or that comes with less motion, is told to nobody.
 */
const told = new Set<() => void>();

/** Until what it gives back is called. */
export function onDeal(hear: () => void): () => void {
  told.add(hear);
  return () => void told.delete(hear);
}

export function tellDeal(): void {
  for (const hear of [...told]) hear();
}
