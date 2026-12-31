import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { MAX_ENTRY_FEE } from "@domino-poker/shared";
import { z } from "zod";

import type { Rules, Seat } from "./room.js";
import type { RoomEvent } from "./roomEvents.js";
import type { NewRoom } from "./roomStep.js";

/**
 * The boundary of the room (design 05, 07): data from a socket, a debit, a
 * table or an admin becomes a `NewRoom` or a `RoomEvent` here, once, or is
 * refused. Inside, `roomStep` trusts it.
 */

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: "invalid" | "guests_cannot_create" };

const id = z.string().min(1);
const seat: z.ZodType<Seat> = z.literal([0, 1, 2, 3]);
const player = z.object({ id, registered: z.boolean() });
const rules: z.ZodType<Rules> = z.enum(["classic", "fives"]);
const { min, max, step } = CLASSIC_CONFIG.target;

const newRoom = z.object({
  id,
  rules,
  owner: player,
  target: z.number().int().min(min).max(max).multipleOf(step),
  fee: z.number().int().min(0).max(MAX_ENTRY_FEE)
});

const command = z.discriminatedUnion("type", [
  z.object({ type: z.literal("SIT"), seat }),
  z.object({ type: z.literal("ADD_BOT"), seat }),
  z.object({ type: z.literal("REMOVE_BOT"), seat }),
  z.object({ type: z.literal("LEAVE") }),
  z.object({ type: z.literal("PLAY_AGAIN") })
]);

/** 1st place first: each of the four seats once (R12). */
const standings = z
  .array(seat)
  .length(4)
  .refine((seats) => new Set(seats).size === 4);

const roomEvent: z.ZodType<RoomEvent> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("COMMAND"), player, command }),
  z.object({ type: z.literal("DISCONNECT"), playerId: id }),
  z.object({ type: z.literal("RECONNECT"), playerId: id }),
  z.object({ type: z.literal("ENTRY_SETTLED"), entryId: id, ok: z.boolean() }),
  z.object({ type: z.literal("TIMER") }),
  z.object({ type: z.literal("MATCH_ENDED"), matchId: id, standings, deleted: z.array(id) }),
  z.object({ type: z.literal("CLOSE"), reason: z.enum(["maintenance", "admin"]) })
]);

export function parseNewRoom(input: unknown): Parsed<NewRoom> {
  const parsed = newRoom.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "invalid" };
  }
  const { owner } = parsed.data;
  return owner.registered ? { ok: true, value: { ...parsed.data, owner: { id: owner.id, registered: true } } } : { ok: false, error: "guests_cannot_create" };
}

export function parseRoomEvent(input: unknown): Parsed<RoomEvent> {
  const parsed = roomEvent.safeParse(input);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: "invalid" };
}
