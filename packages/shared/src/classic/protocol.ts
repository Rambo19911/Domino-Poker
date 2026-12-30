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
 * The table (slice 6c) is sent as `CLASSIC_STATE` (the table as it is: on
 * joining, viewing, reconnecting, or a change nothing happened in, such as an
 * (A) mark) and `CLASSIC_EVENT` (what happened, and the table after it). Each
 * carries the whole table, so a client never rebuilds it from events and a
 * lost frame costs nothing but an animation: the line says where its first
 * tile lies and each finished round how it ended, so a client that joins
 * halfway draws what the others do. The design's `CLASSIC_CHAT`
 * carries one line as it is said, or the lines so far to one who joins.
 *
 * All Fives is played in rooms of the same kind, over the same messages. What
 * came with it is optional, and missing means Classic; only its table has a
 * shape of its own. A page without `fives1` drops a whole message at a value it
 * does not know, and would show an All Fives room as Classic's, because it drops
 * `rules`: it must be sent nothing about such a room.
 */
import { CLASSIC_CONFIG, type Rules } from "@domino-poker/core/classic";
import { z } from "zod";

import { publicKeySchema } from "../avatarCatalog.js";
import { maxIdentifierLength } from "../clientMessages.js";
import { MAX_ENTRY_FEE } from "../economy.js";
import { giftErrorCodes, reactionErrorCodes } from "../errors.js";
import { publicLoadoutSchema } from "../loadout.js";
import { giftRequest, seatGiftSchema, tableGift } from "../tableGifts.js";
import { reactionIdSchema } from "../tableReactions.js";

/** What a client names in HELLO `capabilities` to be sent Classic messages. */
export const CLASSIC_CAPABILITY = "classic1";

/** What a client names beside it to be sent anything about All Fives rooms too. */
export const FIVES_CAPABILITY = "fives1";

/** Every Classic message type, either way, starts with this; no other message type does. */
export const CLASSIC_MESSAGE_PREFIX = "CLASSIC_";

const roomId = z.string().min(1).max(maxIdentifierLength);
const seat = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
/** R1: the pips of a tile's side, typed as the core types them. */
const pip = z.literal([0, 1, 2, 3, 4, 5, 6]);
/** Where a tile goes: Classic's line has the first two, All Fives all four. */
const arm = z.enum(["left", "right", "up", "down"]);
const rules = z.enum(["classic", "fives"] satisfies Rules[]);
/** Which of the two games; missing: Classic. A game not known is refused, never taken for Classic. */
const ofGame = { rules: rules.optional() };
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
  z.object({ type: z.literal("CLASSIC_CREATE"), target: classicTargetSchema, entryFee: classicEntryFeeSchema, ...ofGame }),
  /** The connection watches the room named, and no longer the one it watched. */
  z.object({ type: z.literal("CLASSIC_VIEW"), ...inRoom }),
  z.object({ type: z.literal("CLASSIC_UNVIEW") }),
  z.object({ type: z.literal("CLASSIC_SIT"), ...inRoom, seat }),
  /**
   * `pressedIn` is there when "Leave" was pressed while the link was lost and is said once it is back: the match the
   * page showed then, `null` for none. Such a leave is refused with `wrong_state`, and the room sent anew, when it would
   * cost the fee of another match, or take the seat from its person who is there from another device.
   */
  z.object({ type: z.literal("CLASSIC_LEAVE"), ...inRoom, pressedIn: z.string().nullable().optional() }),
  z.object({ type: z.literal("CLASSIC_ADD_BOT"), ...inRoom, seat }),
  z.object({ type: z.literal("CLASSIC_REMOVE_BOT"), ...inRoom, seat }),
  /** `turnId` is the turn the client saw open. In a Classic room `up` and `down` are ends no tile fits. */
  z.object({
    type: z.literal("CLASSIC_PLAY"),
    ...inRoom,
    turnId: z.number().int().min(0),
    tile: z.object({ side1: pip, side2: pip }),
    end: arm
  }),
  z.object({ type: z.literal("CLASSIC_PLAY_AGAIN"), ...inRoom }),
  /** Any string is a request: whether the text will do is the chat's to answer. */
  z.object({ type: z.literal("CLASSIC_CHAT"), ...inRoom, text: z.string() }),
  /** A reaction to the match the sender plays in. Which seat it comes from, the server knows. */
  z.object({ type: z.literal("CLASSIC_REACTION_SEND"), ...inRoom, reactionId: reactionIdSchema }),
  /** A gift for another seat of the match the sender plays in. */
  z.object({ type: z.literal("CLASSIC_GIFT_SEND"), ...inRoom, ...giftRequest })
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
  "not_playing",
  /** A move when another seat is to move, or between rounds. */
  "not_your_turn",
  /** A move for a turn that is over (K12): a copy of a move, or one the clock beat. */
  "stale_turn",
  /** A tile the seat does not hold, or one that fits no open end (R6). */
  "illegal_play",
  /** J20. */
  "guests_cannot_chat",
  /** One line per author per interval, as at a cup table. */
  "chat_rate_limited",
  /** The whole table has said all it may in this second. */
  "chat_busy",
  /** Empty, or nothing left once cut. */
  "chat_bad_text"
] as const;
export type ClassicErrorCode = (typeof classicErrorCodes)[number];

/** Those, and why the table did not take a reaction or a gift: the codes of every other game. */
const refusalCode = z.enum([...classicErrorCodes, ...reactionErrorCodes, ...giftErrorCodes]);
export type ClassicRefusalCode = z.infer<typeof refusalCode>;

const roomStates = ["WAITING", "COUNTDOWN", "PLAYING", "RESULT", "REMATCH"] as const;

/** What a person or a bot wears, at the table only: the room list does not carry it. */
const look = { loadout: publicLoadoutSchema.optional().catch(undefined) };

/**
 * A person as everyone sees them. `avatar`: as `publicAvatarKey` makes it. `publicKey`:
 * what their account is known by. A guest has `null` for both; a server from before keys
 * were told sends no key.
 */
const person = { name: z.string(), avatar: z.string().nullable(), publicKey: publicKeySchema.nullable().catch(null), ...look };

/** The gifts the seat was given in the round being played: in a room's view only, not in the room list. */
const gift = { gift: seatGiftSchema.optional().catch(undefined) };

const roomSeat = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("free") }),
  z.object({ kind: z.literal("bot"), ...look, ...gift }),
  /** A bot that plays for someone who left the match (J9); the seat is freed when it ends (J11), but stays the bot's in a room's last result (J14). */
  z.object({ kind: z.literal("leaverBot"), ...look, ...gift }),
  z.object({
    kind: z.literal("human"),
    ...person,
    ...gift,
    /** The fee is still being taken (07, `reserved`). */
    pending: z.boolean(),
    /** Disconnected in a match: the autopilot plays the seat, which stays theirs (J15). */
    away: z.boolean()
  })
]);

const four = <T extends z.ZodType>(item: T) => z.tuple([item, item, item, item]).readonly();
const seats = four(roomSeat);
const coins = z.number().int().min(0);

const roomViewFields = z.object({
  id: roomId,
  ...ofGame,
  state: z.enum(roomStates),
  target: z.number().int(),
  entryFee: z.number().int(),
  /** `null` once the owner has left a match: its result is the room's last, and nobody chooses what follows it (J14). */
  ownerSeat: seat.nullable(),
  seats,
  /** `COUNTDOWN`, `REMATCH`: when the match starts, on the server's clock. */
  startsAt: z.number().optional(),
  /** `WAITING`: when the room closes unless it fills (K13). */
  expiresAt: z.number().optional(),
  /** `RESULT`: when the room closes unless its owner chooses (J13); with no owner (`ownerSeat: null`), when it closes (J14). */
  decideBy: z.number().optional(),
  /** While the owner is disconnected: when the room closes unless they come back (J4). */
  ownerAwayUntil: z.number().optional(),
  /** `PLAYING`: the coins in the bank. */
  pot: z.number().int().optional(),
  /**
   * `RESULT` of a match played for coins: what became of its pot. Each seat's
   * share (0: paid nothing) and the coins nobody was paid (J16, J17) add up to
   * the pot, and are what the ledger paid. A free room's result has none.
   */
  payout: z.object({ shares: four(coins), burned: coins }).optional()
});

/** A payout is there exactly in the result of a room with a fee: a client tells a match for coins by it. */
const roomView = roomViewFields.refine((room) => (room.payout !== undefined) === (room.state === "RESULT" && room.entryFee > 0));

export type ClassicRoomView = z.infer<typeof roomView>;
export type ClassicRoomSeat = z.infer<typeof roomSeat>;

const roomSummary = z.object({
  id: roomId,
  ...ofGame,
  owner: z.object(person),
  target: z.number().int(),
  entryFee: z.number().int(),
  state: z.enum(roomStates),
  seats
});

export type ClassicRoomSummary = z.infer<typeof roomSummary>;

// ---- the match at the table (slice 6c) ----

const tile = z.object({ side1: pip, side2: pip });
/** `seat`: who played it, as the room's seats run; a server from before it was told does not send it. */
const placedTile = z.object({ left: pip, right: pip, seat: seat.optional() });
/** `first`: where in `tiles` the round's first tile lies (0 for an empty line), so every client draws the line the same. */
const line = z
  .object({ tiles: z.array(placedTile).readonly(), first: z.number().int().min(0) })
  .refine((one) => one.first < Math.max(1, one.tiles.length));
const hand = z.array(tile).readonly();
const hands = four(hand);
const totals = four(z.number().int());
const pipFlags = z.tuple([z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean()]).readonly();
/** 1st place first, each seat once (R12). */
const standings = z.array(seat).length(4).readonly();

const roundResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("out"), winner: seat, gain: z.number().int(), hands, line }),
  z.object({ kind: z.literal("blocked"), winner: seat, gain: z.number().int(), hands, line }),
  z.object({ kind: z.literal("blockedTie"), hands, line })
]);

/** A finished round: how it ended, and who gained what. A round nobody won (R9) names no seat and gives nothing. */
const roundGain = z.discriminatedUnion("kind", [
  z.object({ round: z.number().int(), kind: z.enum(["out", "blocked"]), seat, gain: z.number().int() }),
  z.object({ round: z.number().int(), kind: z.literal("blockedTie"), seat: z.null(), gain: z.literal(0) })
]);

/**
 * A round in play. `hand` and `chargedTile` (Lightning) are the receiver's own
 * and are sent to its seat only: a spectator's table has neither (J23).
 * Everyone sees the line, how many tiles each holds, on which numbers each
 * passed (R7, public) and the tiles Lightning turned up.
 */
const playingPhase = z.object({
  kind: z.literal("playing"),
  hand: hand.optional(),
  handCounts: four(z.number().int()),
  line,
  turn: seat,
  passesInRow: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  lead: seat,
  passedOn: four(pipFlags),
  /**
   * Tiles Lightning turned up that are still in a hand; missing when there are none. One that
   * is new beside a `PLAYED` was turned up by that play: no event says so, because a client from
   * before Lightning refuses a whole message for an event it does not know.
   */
  revealed: z.array(z.object({ seat, tile })).readonly().optional(),
  chargedTile: tile.optional()
});

/** A round or the match is over: every hand is open (01, "Ko spēlētājs redz"). */
const tablePhase = z.discriminatedUnion("kind", [
  playingPhase,
  z.object({ kind: z.literal("roundOver"), result: roundResult, nextLead: seat }),
  z.object({ kind: z.literal("matchOver"), result: roundResult, standings })
]);

const tableView = z.object({
  rules: z.literal("classic").optional(),
  matchId: z.string(),
  target: z.number().int(),
  round: z.number().int(),
  /** The turn a move is for (`CLASSIC_PLAY.turnId`). */
  turnId: z.number().int(),
  totals,
  gains: z.array(roundGain).readonly(),
  phase: tablePhase,
  /** (A): the server plays this seat for its person now, who is away (J15) or let the clock run out three times in a row (K7). */
  autopilot: four(z.boolean()),
  /** `playing`: the turn's clock (J18) opens once the passes are shown and runs out at `endsAt`; then the server moves for the seat. */
  turnClock: z.object({ opensAt: z.number(), endsAt: z.number() }).optional(),
  /** `roundOver`: when the next round is dealt. */
  nextRoundAt: z.number().optional()
});

export type ClassicTableView = z.infer<typeof tableView>;

const roundStarted = z.object({ type: z.literal("ROUND_STARTED"), round: z.number().int(), lead: seat });
const passed = z.object({ type: z.literal("PASSED"), seat });
const matchEnded = z.object({ type: z.literal("MATCH_ENDED"), standings, totals });

/** The engine's events, as it says them: none of them holds a hand still in play. */
const classicEvent = z.discriminatedUnion("type", [
  roundStarted,
  z.object({ type: z.literal("PLAYED"), seat, tile, end: z.enum(["left", "right"]), source: z.enum(["player", "timeout", "opening"]) }),
  passed,
  z.object({ type: z.literal("ROUND_ENDED"), round: z.number().int(), result: roundResult, totals }),
  matchEnded
]);

export type ClassicTableEvent = z.infer<typeof classicEvent>;

// ---- the same for All Fives ----

/** `near` touches the arm, `far` looks outwards. `arm: null`: the round's first tile, its left number in `near`. */
const laidTile = z.object({ arm: arm.nullable(), near: pip, far: pip, seat });
/** The tiles in the order they were played, because the table is drawn from that order: only the first lies on no arm. */
const laid = z
  .array(laidTile)
  .readonly()
  .refine((tiles) => tiles.every((one, index) => (one.arm === null) === (index === 0)));

/** `gain`: what the winner got for the hands. `target`: a play reached the match's target, and the hands did not count. */
const fivesRoundResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["out", "blocked"]), winner: seat, gain: z.number().int(), hands, laid }),
  z.object({ kind: z.literal("blockedTie"), hands, laid }),
  z.object({ kind: z.literal("target"), winner: seat, hands, laid })
]);

/** A finished round. `gain` is for the hands alone, `points` all that each seat got in the round. */
const fivesGain = z.discriminatedUnion("kind", [
  z.object({ round: z.number().int(), kind: z.enum(["out", "blocked"]), seat, gain: z.number().int(), points: totals }),
  z.object({ round: z.number().int(), kind: z.literal("blockedTie"), seat: z.null(), gain: z.literal(0), points: totals }),
  z.object({ round: z.number().int(), kind: z.literal("target"), seat, gain: z.literal(0), points: totals })
]);

const fivesTableView = tableView.extend({
  rules: z.literal("fives"),
  /** The turn at which each seat's total last grew: on equal totals the one who got there first is higher. */
  scoredAt: totals,
  gains: z.array(fivesGain).readonly(),
  phase: z.discriminatedUnion("kind", [
    playingPhase.omit({ line: true }).extend({ laid }),
    z.object({ kind: z.literal("roundOver"), result: fivesRoundResult, nextLead: seat }),
    z.object({ kind: z.literal("matchOver"), result: fivesRoundResult, standings })
  ])
});

export type FivesTableView = z.infer<typeof fivesTableView>;

const fivesEvent = z.discriminatedUnion("type", [
  roundStarted,
  /** `sum`: the open ends added up after the play; `points`: what the player got for it. */
  z.object({ type: z.literal("PLAYED"), seat, tile, end: arm, source: z.enum(["player", "timeout"]), sum: z.number().int(), points: z.number().int() }),
  passed,
  z.object({ type: z.literal("ROUND_ENDED"), round: z.number().int(), result: fivesRoundResult, totals }),
  matchEnded
]);

export type FivesTableEvent = z.infer<typeof fivesEvent>;

// ---- every message ----

/**
 * A line of the room's chat. The author is named as the room shows them, with their seat or `null` for one who only
 * views. `publicKey`: what their account is known by; a server from before it was told does not send it.
 */
const chatLine = z.object({
  id: z.string(),
  at: z.number(),
  text: z.string(),
  author: z.object({ name: z.string(), seat: seat.nullable(), publicKey: publicKeySchema.nullish().catch(null) })
});

export type ClassicChatLine = z.infer<typeof chatLine>;

/**
 * `CLASSIC_STATE`: the table as it is now, to its seated and its viewers. `CLASSIC_EVENT`: what just happened at
 * the table, in order, and the table after it. `you`: the receiver's seat, whose hand the table shows; `null` for
 * a spectator.
 */
const tableMessages = <Table extends z.ZodType, Event extends z.ZodType>(table: Table, event: Event) => {
  const atTable = { roomId, serverNow: z.number(), you: seat.nullable(), table };
  return [
    z.object({ type: z.literal("CLASSIC_STATE"), ...atTable }),
    z.object({ type: z.literal("CLASSIC_EVENT"), ...atTable, events: z.array(event).readonly() })
  ] as const;
};

const classicMessage = z.discriminatedUnion("type", [
  /**
   * The whole list, to a connection that subscribed: rooms with a free seat first, newest first. `games`: what a
   * room may be opened for; an older server does not say, and would open a Classic room whatever `rules` it is sent.
   * A game not known here does not cost the list.
   */
  z.object({ type: z.literal("CLASSIC_ROOMS"), serverNow: z.number(), rooms: z.array(roomSummary).readonly(), games: z.array(rules).readonly().optional().catch(undefined) }),
  /** A room as it is now, to its seated and its viewers. `you`: the receiver's seat, if they hold one. */
  z.object({ type: z.literal("CLASSIC_ROOM"), serverNow: z.number(), room: roomView, you: seat.nullable() }),
  /** `gameOver`: nobody closed the room, its last game is over and its result was shown; `reason` is then only for a page that does not know the field. */
  z.object({ type: z.literal("CLASSIC_ROOM_CLOSED"), roomId, reason: z.enum(classicCloseReasons), gameOver: z.literal(true).optional() }),
  z.object({ type: z.literal("CLASSIC_ERROR"), code: refusalCode, roomId: roomId.optional() }),
  ...tableMessages(tableView, classicEvent),
  /** One new line, or the lines so far to a connection that joins the room. */
  z.object({ type: z.literal("CLASSIC_CHAT"), roomId, messages: z.array(chatLine).readonly() }),
  /** A player reacted, told to everyone in the room, the sender too. It is of the moment: no table shows it, and whoever joins later is not told of it. */
  z.object({ type: z.literal("CLASSIC_REACTION"), roomId, seat, reactionId: reactionIdSchema }),
  /** A gift was given, told to everyone in the room, the sender too. It is no event of the table: the room's view shows it until the round ends. */
  z.object({ type: z.literal("CLASSIC_GIFT"), roomId, ...tableGift })
]);

/** A table is one game's as a whole, with that game's events: the two are told apart by the table's `rules`. */
export const classicServerMessageSchema = z.union([classicMessage, z.discriminatedUnion("type", tableMessages(fivesTableView, fivesEvent))]);

export type ClassicServerMessage = z.infer<typeof classicServerMessageSchema>;
