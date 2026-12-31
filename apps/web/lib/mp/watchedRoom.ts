import type { ServerEvent } from "@domino-poker/shared";

import { isSeated, type ClientView } from "./clientView";

/**
 * A room the player only looks at. The server tells the changes of a room to who sits in it; to everybody it sends the
 * list of rooms. So the list says when to ask for the room again, and the answer is what is shown.
 */

type Sight = Pick<ClientView, "room" | "identity" | "game" | "lobby">;

/** The room shown is one its player has no seat in. After a game the table stays, though its room is gone. */
export const isWatching = (view: Pick<ClientView, "room" | "identity" | "game">): boolean => view.room !== undefined && view.game.snapshot === undefined && !isSeated(view);

const listed = ({ room, lobby }: Sight) => lobby.rooms.find(({ id }) => id === room?.id);

/** The room in the list is not as it is shown. One that waits and has nobody online in it is not in the list either. */
function isOutdated(view: Sight): boolean {
  const now = listed(view);
  return now?.status !== view.room?.status || now?.seatsFilled !== view.room?.seatsFilled || now?.hostDisplayId !== view.room?.hostDisplayId;
}

/** Whether the room has to be asked for again after what the server has just said. `view`: with that in it. */
export function isToLookAgain(view: Sight, event: ServerEvent): boolean {
  if (!isWatching(view)) return false;
  // A seat that changed hands leaves the list as it was: the press on it tells.
  return event.type === "ERROR" ? event.code === "ROOM_FULL" : event.type === "LOBBY_STATE" && isOutdated(view);
}

/** The room that was looked at is no more. As long as the list has it the refusal may be of another one, that a friend's link leads to. */
export const isClosed = (view: Sight, event: ServerEvent): boolean =>
  event.type === "ERROR" && event.code === "ROOM_NOT_FOUND" && isWatching(view) && listed(view) === undefined;
