/**
 * The messages to a Classic page as the release before All Fives reads them: a kept copy of
 * `classicServerMessageSchema` as it was then. A page that was open before a release goes on reading with
 * it, and drops a whole message when it meets a value it does not know. Never bring it up to date.
 * Looks, gifts, reactions and keys are not copied: they are the same for every game.
 */
import { z } from "zod";

import { publicKeySchema } from "../../src/avatarCatalog.js";
import { maxIdentifierLength } from "../../src/clientMessages.js";
import { giftErrorCodes, reactionErrorCodes } from "../../src/errors.js";
import { publicLoadoutSchema } from "../../src/loadout.js";
import { seatGiftSchema, tableGift } from "../../src/tableGifts.js";
import { reactionIdSchema } from "../../src/tableReactions.js";

const roomId = z.string().min(1).max(maxIdentifierLength);
const seat = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const pip = z.literal([0, 1, 2, 3, 4, 5, 6]);

const classicCloseReasons = ["owner_left", "owner_gone", "expired", "maintenance", "admin"] as const;
const classicErrorCodes = [
  "wrong_state",
  "seat_taken",
  "already_seated",
  "not_seated",
  "not_owner",
  "not_a_bot",
  "guests_free_only",
  "insufficient_coins",
  "invalid",
  "guests_cannot_create",
  "room_not_found",
  "busy_elsewhere",
  "has_open_room",
  "rate_limited",
  "not_playing",
  "not_your_turn",
  "stale_turn",
  "illegal_play",
  "guests_cannot_chat",
  "chat_rate_limited",
  "chat_busy",
  "chat_bad_text"
] as const;
const refusalCode = z.enum([...classicErrorCodes, ...reactionErrorCodes, ...giftErrorCodes]);
const roomStates = ["WAITING", "COUNTDOWN", "PLAYING", "RESULT", "REMATCH"] as const;

const look = { loadout: publicLoadoutSchema.optional().catch(undefined) };

const person = { name: z.string(), avatar: z.string().nullable(), publicKey: publicKeySchema.nullable().catch(null), ...look };

const gift = { gift: seatGiftSchema.optional().catch(undefined) };

const roomSeat = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("free") }),
  z.object({ kind: z.literal("bot"), ...look, ...gift }),
  z.object({ kind: z.literal("leaverBot"), ...look, ...gift }),
  z.object({
    kind: z.literal("human"),
    ...person,
    ...gift,
    pending: z.boolean(),
    away: z.boolean()
  })
]);

const four = <T extends z.ZodType>(item: T) => z.tuple([item, item, item, item]).readonly();
const seats = four(roomSeat);
const coins = z.number().int().min(0);

const roomViewFields = z.object({
  id: roomId,
  state: z.enum(roomStates),
  target: z.number().int(),
  entryFee: z.number().int(),
  ownerSeat: seat.nullable(),
  seats,
  startsAt: z.number().optional(),
  expiresAt: z.number().optional(),
  decideBy: z.number().optional(),
  ownerAwayUntil: z.number().optional(),
  pot: z.number().int().optional(),
  payout: z.object({ shares: four(coins), burned: coins }).optional()
});

const roomView = roomViewFields.refine((room) => (room.payout !== undefined) === (room.state === "RESULT" && room.entryFee > 0));

const roomSummary = z.object({
  id: roomId,
  owner: z.object(person),
  target: z.number().int(),
  entryFee: z.number().int(),
  state: z.enum(roomStates),
  seats
});

const tile = z.object({ side1: pip, side2: pip });
const placedTile = z.object({ left: pip, right: pip, seat: seat.optional() });
const line = z
  .object({ tiles: z.array(placedTile).readonly(), first: z.number().int().min(0) })
  .refine((one) => one.first < Math.max(1, one.tiles.length));
const hand = z.array(tile).readonly();
const hands = four(hand);
const totals = four(z.number().int());
const pipFlags = z.tuple([z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean()]).readonly();
const standings = z.array(seat).length(4).readonly();

const roundResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("out"), winner: seat, gain: z.number().int(), hands, line }),
  z.object({ kind: z.literal("blocked"), winner: seat, gain: z.number().int(), hands, line }),
  z.object({ kind: z.literal("blockedTie"), hands, line })
]);

const roundGain = z.discriminatedUnion("kind", [
  z.object({ round: z.number().int(), kind: z.enum(["out", "blocked"]), seat, gain: z.number().int() }),
  z.object({ round: z.number().int(), kind: z.literal("blockedTie"), seat: z.null(), gain: z.literal(0) })
]);

const playingPhase = z.object({
  kind: z.literal("playing"),
  hand: hand.optional(),
  handCounts: four(z.number().int()),
  line,
  turn: seat,
  passesInRow: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  lead: seat,
  passedOn: four(pipFlags),
  revealed: z.array(z.object({ seat, tile })).readonly().optional(),
  chargedTile: tile.optional()
});

const tablePhase = z.discriminatedUnion("kind", [
  playingPhase,
  z.object({ kind: z.literal("roundOver"), result: roundResult, nextLead: seat }),
  z.object({ kind: z.literal("matchOver"), result: roundResult, standings })
]);

const tableView = z.object({
  matchId: z.string(),
  target: z.number().int(),
  round: z.number().int(),
  turnId: z.number().int(),
  totals,
  gains: z.array(roundGain).readonly(),
  phase: tablePhase,
  autopilot: four(z.boolean()),
  turnClock: z.object({ opensAt: z.number(), endsAt: z.number() }).optional(),
  nextRoundAt: z.number().optional()
});

const classicEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ROUND_STARTED"), round: z.number().int(), lead: seat }),
  z.object({ type: z.literal("PLAYED"), seat, tile, end: z.enum(["left", "right"]), source: z.enum(["player", "timeout", "opening"]) }),
  z.object({ type: z.literal("PASSED"), seat }),
  z.object({ type: z.literal("ROUND_ENDED"), round: z.number().int(), result: roundResult, totals }),
  z.object({ type: z.literal("MATCH_ENDED"), standings, totals })
]);

const chatLine = z.object({
  id: z.string(),
  at: z.number(),
  text: z.string(),
  author: z.object({ name: z.string(), seat: seat.nullable(), publicKey: publicKeySchema.nullish().catch(null) })
});

const atTable = { roomId, serverNow: z.number(), you: seat.nullable(), table: tableView };

export const releasedServerMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("CLASSIC_ROOMS"), serverNow: z.number(), rooms: z.array(roomSummary).readonly() }),
  z.object({ type: z.literal("CLASSIC_ROOM"), serverNow: z.number(), room: roomView, you: seat.nullable() }),
  z.object({ type: z.literal("CLASSIC_ROOM_CLOSED"), roomId, reason: z.enum(classicCloseReasons), gameOver: z.literal(true).optional() }),
  z.object({ type: z.literal("CLASSIC_ERROR"), code: refusalCode, roomId: roomId.optional() }),
  z.object({ type: z.literal("CLASSIC_STATE"), ...atTable }),
  z.object({ type: z.literal("CLASSIC_EVENT"), ...atTable, events: z.array(classicEvent).readonly() }),
  z.object({ type: z.literal("CLASSIC_CHAT"), roomId, messages: z.array(chatLine).readonly() }),
  z.object({ type: z.literal("CLASSIC_REACTION"), roomId, seat, reactionId: reactionIdSchema }),
  z.object({ type: z.literal("CLASSIC_GIFT"), roomId, ...tableGift })
]);
