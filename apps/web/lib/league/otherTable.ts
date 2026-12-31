import { classic, cup } from "@domino-poker/shared";

import type { ClientView } from "../mp/clientView";
import { isInGoingRoom } from "../mp/MultiplayerClient";
import type { OtherTable } from "./gameState";

/**
 * At which other table the player sits, by what comes on the games' line. The server sends the table of whoever has a seat
 * by itself, as the line opens and with every change of it.
 */
export const tableInView = (view: ClientView): OtherTable | null => (isInGoingRoom(view) ? "poker" : null);

export function tableInClassicFrame(frame: unknown): OtherTable | null {
  const message = classic.classicServerMessageSchema.safeParse(frame).data;
  return message?.type === "CLASSIC_ROOM" && message.you !== null ? (message.room.rules ?? "classic") : null;
}

/** The cup's server goes on sending a table that has its result. */
export function tableInCupFrame(frame: unknown): OtherTable | null {
  const message = cup.tableServerMessageSchema.safeParse(frame).data;
  return message?.type === "CUP_TABLE" && message.result === undefined ? "cup" : null;
}
