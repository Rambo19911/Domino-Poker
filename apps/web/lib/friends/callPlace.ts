import { useCallback, useSyncExternalStore } from "react";

import type { SharedConnection } from "../live/sharedConnection";
import { isSeated, type ClientView } from "../mp/clientView";

/** Over what the notice of a call stands. */
export type CallPlace = "lobby" | "rooms" | "table";

/** The screens a call is told over, by what stands there: a table here is one the player sits at alone, against bots. */
const PLACES: Readonly<Record<string, CallPlace>> = { lobby: "lobby", "mp-lobby": "rooms", "classic-rooms": "rooms", game: "table", classic: "table", pyramid: "table", "league-table": "table" };

export interface WhereCalled {
  /** The screen the shell shows. */
  readonly screen: string;
  /** Nothing the shell knows of stands between the player and another table: no seat in the cup or in a room of Classic Domino or All Fives. */
  readonly canAsk: boolean;
  /** A match of Domino Poker with others is on. */
  readonly isInMatch: boolean;
  readonly isPhone: boolean;
}

/** Null: the player is at a game with others, which nothing disturbs, or at a table on a phone, where there is no room for it. The call waits in the window Friends. */
export function callPlace({ screen, canAsk, isInMatch, isPhone }: WhereCalled): CallPlace | null {
  const place = PLACES[screen];
  if (place === undefined || !canAsk || isInMatch || (place === "table" && isPhone)) return null;
  return place;
}

/** Whether the player has a seat in a room of Domino Poker that waits no more. */
export function useIsInMatch(connection: Pick<SharedConnection, "gameView" | "onGameView"> | null): boolean {
  const subscribe = useCallback((hear: () => void) => connection?.onGameView(hear) ?? ((): void => undefined), [connection]);
  return useSyncExternalStore(subscribe, () => connection !== null && isInMatch(connection.gameView()), () => false);
}

const isInMatch = (view: ClientView): boolean => view.room !== undefined && view.room.status !== "WAITING" && isSeated(view);
