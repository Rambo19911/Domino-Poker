/**
 * Classic Domino over the socket (design 02, "Protokols"; 05, "Reāllaiks"):
 * the `CLASSIC_*` family behind the capability `classic1`. Each schema is the
 * whole list of what its message may carry: a field it does not name is
 * dropped as the message is parsed, so a client cannot hand the server an
 * entry id or an account, and the server cannot leak one to a client.
 *
 * Every command about a room names it. The design lists `CLASSIC_LEAVE`,
 * `CLASSIC_ADD_BOT`, `CLASSIC_REMOVE_BOT`, `CLASSIC_PLAY_AGAIN`, `CLASSIC_PLAY`
 * and `CLASSIC_CHAT` without one, as an account sits in one room at most; but a
 * second click on "Leave" that arrives after the account sat down elsewhere
 * would then leave the new room. With the room named it is refused instead.
 *
 * `CLASSIC_STATE`, `CLASSIC_EVENT` and the chat lines a client is sent belong to
 * the match at the table and are declared with it (slice 6c).
 */
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { z } from "zod";

import { maxIdentifierLength } from "../clientMessages.js";
import { MAX_ENTRY_FEE } from "../economy.js";

/** What a client names in HELLO `capabilities` to be sent Classic messages. */
export const CLASSIC_CAPABILITY = "classic1";

/** Every Classic message type, either way, starts with this; no other message type does. */
export const CLASSIC_MESSAGE_PREFIX = "CLASSIC_";

const roomId = z.string().min(1).max(maxIdentifierLength);
const seat = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const pip = z.number().int().min(0).max(6);
const { min, max, step } = CLASSIC_CONFIG.target;

/** R11: the score a match is played to. */
export const classicTargetSchema = z.number().int().min(min).max(max).multipleOf(step);
/** J2: 0 is a free room. */
export const classicEntryFeeSchema = z.number().int().min(0).max(MAX_ENTRY_FEE);

// ---- what a connection may send ----

const inRoom = { roomId };

export const classicClientMessageSchema = z.discriminatedUnion("type", [
  /** The connection is sent the room list now and after every change (`CLASSIC_ROOMS`). */
  z.object({ type: z.literal("CLASSIC_LIST_SUBSCRIBE") }),
  z.object({ type: z.literal("CLASSIC_LIST_UNSUBSCRIBE") }),
  /** A new room, with its creator at seat 0 (05, "Gaita" 3). */
  z.object({ type: z.literal("CLASSIC_CREATE"), target: classicTargetSchema, entryFee: classicEntryFeeSchema }),
  /** The connection watches the room named, and no longer the one it watched. */
  z.object({ type: z.literal("CLASSIC_VIEW"), ...inRoom }),
  z.object({ type: z.literal("CLASSIC_UNVIEW") }),
  z.object({ type: z.literal("CLASSIC_SIT"), ...inRoom, seat }),
  z.object({ type: z.literal("CLASSIC_LEAVE"), ...inRoom }),
  z.object({ type: z.literal("CLASSIC_ADD_BOT"), ...inRoom, seat }),
  z.object({ type: z.literal("CLASSIC_REMOVE_BOT"), ...inRoom, seat }),
  /** `turnId` is the turn the client saw open. */
  z.object({
    type: z.literal("CLASSIC_PLAY"),
    ...inRoom,
    turnId: z.number().int().min(0),
    tile: z.object({ side1: pip, side2: pip }),
    end: z.enum(["left", "right"])
  }),
  z.object({ type: z.literal("CLASSIC_PLAY_AGAIN"), ...inRoom }),
  /** Any string is a request: whether the text will do is the chat's to answer. */
  z.object({ type: z.literal("CLASSIC_CHAT"), ...inRoom, text: z.string() })
]);

export type ClassicClientMessage = z.infer<typeof classicClientMessageSchema>;

// ---- what a connection is sent ----

export const classicCloseReasons = ["owner_left", "owner_gone", "expired", "maintenance", "admin"] as const;
export type ClassicCloseReason = (typeof classicCloseReasons)[number];

/**
 * Why a request was refused. The first eight are the room's own (`roomStep`);
 * the rest are decided before a request reaches a room.
 */
export const classicErrorCodes = [
  "wrong_state",
  "seat_taken",
  "already_seated",
  "not_seated",
  "not_owner",
  "not_a_bot",
  "guests_free_only",
  "insufficient_coins",
  /** The message is not one of the protocol's. */
  "invalid",
  /** J20. */
  "guests_cannot_create",
  "room_not_found",
  /** J19: the account plays in an MP room or a cup match. */
  "busy_elsewhere",
  /** 07, "Drošība": one open room per account. */
  "has_open_room",
  "rate_limited",
  /** A move or a chat line for a room with no match the connection can play or talk at. */
  "not_playing"
] as const;
export type ClassicErrorCode = (typeof classicErrorCodes)[number];

const roomStates = ["WAITING", "COUNTDOWN", "PLAYING", "RESULT", "REMATCH"] as const;

/** A person as everyone sees them. `avatar`: a preset id or `custom:<userId>:<version>`; `null` for a guest. */
const person = { name: z.string(), avatar: z.string().nullable() };

const roomSeat = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("free") }),
  z.object({ kind: z.literal("bot") }),
  /** A bot that plays for someone who left the match (J9); the seat is freed when it ends (J11). */
  z.object({ kind: z.literal("leaverBot") }),
  z.object({
    kind: z.literal("human"),
    ...person,
    /** The fee is still being taken (07, `reserved`). */
    pending: z.boolean(),
    /** Disconnected in a match: the autopilot plays the seat, which stays theirs (J15). */
    away: z.boolean()
  })
]);

const seats = z.tuple([roomSeat, roomSeat, roomSeat, roomSeat]).readonly();

const roomView = z.object({
  id: roomId,
  state: z.enum(roomStates),
  target: z.number().int(),
  entryFee: z.number().int(),
  /** `null` once the owner has left a match: the room closes when it ends (J14). */
  ownerSeat: seat.nullable(),
  seats,
  /** `COUNTDOWN`, `REMATCH`: when the match starts, on the server's clock. */
  startsAt: z.number().optional(),
  /** `WAITING`: when the room closes unless it fills (K13). */
  expiresAt: z.number().optional(),
  /** `RESULT`: when the room closes unless its owner chooses (J13). */
  decideBy: z.number().optional(),
  /** While the owner is disconnected: when the room closes unless they come back (J4). */
  ownerAwayUntil: z.number().optional(),
  /** `PLAYING`: the coins in the bank. */
  pot: z.number().int().optional()
});

export type ClassicRoomView = z.infer<typeof roomView>;
export type ClassicRoomSeat = z.infer<typeof roomSeat>;

const roomSummary = z.object({
  id: roomId,
  owner: z.object(person),
  target: z.number().int(),
  entryFee: z.number().int(),
  state: z.enum(roomStates),
  seats
});

export type ClassicRoomSummary = z.infer<typeof roomSummary>;

export const classicServerMessageSchema = z.discriminatedUnion("type", [
  /** The whole list, to a connection that subscribed: rooms with a free seat first, newest first. */
  z.object({ type: z.literal("CLASSIC_ROOMS"), serverNow: z.number(), rooms: z.array(roomSummary).readonly() }),
  /** A room as it is now, to its seated and its viewers. `you`: the receiver's seat, if they hold one. */
  z.object({ type: z.literal("CLASSIC_ROOM"), serverNow: z.number(), room: roomView, you: seat.nullable() }),
  z.object({ type: z.literal("CLASSIC_ROOM_CLOSED"), roomId, reason: z.enum(classicCloseReasons) }),
  z.object({ type: z.literal("CLASSIC_ERROR"), code: z.enum(classicErrorCodes), roomId: roomId.optional() })
]);

export type ClassicServerMessage = z.infer<typeof classicServerMessageSchema>;
