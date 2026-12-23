import type { cup, ReactionErrorCode } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { EMPTY_ROOMS, reduceRooms, type RoomsState } from "../lib/classic/rooms/roomsState";
import { parseCupFrame } from "../lib/cup/live/frames";
import { EMPTY_TABLES, reduceTables, type TableState } from "../lib/cup/table/tableState";

/** A reaction is of the moment: it changes nothing of what a client holds of a room or a table. */
describe("a reaction leaves what the client holds as it was", () => {
  it("in a Classic room, and a refused one does not end what the screen waits for or tell the player anything", () => {
    const state: RoomsState = { ...EMPTY_ROOMS, asked: { kind: "create" } };
    expect(reduceRooms(state, { type: "frame", message: { type: "CLASSIC_REACTION", roomId: "room", seat: 1, reactionId: "🙂" }, now: 5 })).toBe(state);
    for (const code of ["reaction_not_owned", "reaction_rate_limited"] satisfies ReactionErrorCode[]) {
      expect(reduceRooms(state, { type: "frame", message: { type: "CLASSIC_ERROR", code, roomId: "room" }, now: 5 })).toBe(state);
    }
  });

  it("at a cup table", () => {
    const state: TableState = { ...EMPTY_TABLES, draft: "good l" };
    const frame = parseCupFrame({ type: "CUP_TABLE_REACTION", cupId: "cup-2026-W51", stage: 0, tableNo: 1, seat: 1, reactionId: "🙂" });
    const message = (frame as { readonly message: cup.TableServerMessage }).message;
    expect(message.type).toBe("CUP_TABLE_REACTION");
    expect(reduceTables(state, { type: "frame", message, now: 5 })).toBe(state);
  });
});
