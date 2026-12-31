import { useEffectEvent, useLayoutEffect, useRef } from "react";

import { stillOpen, type TablePlay } from "./tablePlay";

/**
 * Closes the chat that lies open over a phone's table when the game asks for the player: at a turn of theirs that
 * comes, and when the match has ended. The end of a round asks nothing. Opened again in that same turn, it stays.
 */
export function useGivingWay(isOpen: boolean, { ownTurn, over }: TablePlay, close: () => void): void {
  const from = useRef<TablePlay | null>(null);
  const giveWay = useEffectEvent(close);
  // Before the page is painted: the window that asks is never seen under the chat.
  useLayoutEffect(() => {
    const now: TablePlay = { ownTurn, round: null, over };
    from.current = isOpen ? stillOpen(from.current ?? now, now) : null;
    if (isOpen && from.current === null) giveWay();
  }, [isOpen, ownTurn, over]);
}
