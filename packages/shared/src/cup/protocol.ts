/**
 * A cup table over the socket: what the connection of a seated account is sent
 * and what it may send, and the same for a connection that watches the table.
 * Each schema here is the whole list of what its message may carry: a field
 * that is not named is dropped as the message is parsed.
 *
 * The table message is always the seat's whole view, so any one of them is
 * enough to draw the table; the events beside it only say what just happened,
 * for a screen that wants to animate it. There is no delta to apply and so no
 * gap to recover from: a connection that missed messages needs only the next.
 *
 * What people wear is the one thing not in every message: a message with events
 * leaves it out, because it is large and does not change by play. The first
 * message a connection is sent has no events, and neither has the one that
 * tells of a change, so a client keeps the looks of the last message without.
 */
import { z } from "zod";

import { publicKeySchema, type PublicKey } from "../avatarCatalog.js";
import { eyePress, maxIdentifierLength } from "../clientMessages.js";
import { cupTableReplyCodeSchema } from "../errors.js";
import { publicLoadoutSchema } from "../loadout.js";
import { giftRequest, seatGiftSchema, tableGift } from "../tableGifts.js";
import { reactionIdSchema } from "../tableReactions.js";
import type { SeatNo } from "./draw.js";
import type { Four, MatchResult } from "./table.js";

/** What a client names in HELLO `capabilities` to be sent cup messages. */
export const CUP_CAPABILITY = "cup1";

/** Every cup message type, either way, starts with this; no other message type does. */
export const CUP_MESSAGE_PREFIX = "CUP_";

const identifier = z.string().min(1).max(maxIdentifierLength);
const pip = z.number().int().min(0).max(6);
const tile = z.object({ side1: pip, side2: pip });
const seatNo = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);

const tableKey = {
  cupId: identifier,
  /** Index of the stage, from 0. */
  stage: z.number().int().min(0),
  /** From 1. */
  tableNo: z.number().int().min(1)
};

// ---- what a connection may send ----

/**
 * Every request names the table it is for, so one meant for a table the account
 * has left can never land on its next one, and carries an id the answer repeats.
 */
const request = { requestId: identifier, table: z.object(tableKey) };

/** `turnId` is the turn the client saw open: `view.game.turnId`. */
const turn = { ...request, turnId: identifier };

export const tableClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("CUP_TABLE_BID"), ...turn, bid: z.number().int().min(0).max(7) }),
  z.object({ type: z.literal("CUP_TABLE_MOVE"), ...turn, tile, declaredNumber: pip.optional() }),
  /** A press on a back with Crystal Eye. The turn goes on, and what was opened is in the views alone. */
  z.object({ type: z.literal("CUP_TABLE_OPEN_EYE"), ...turn, ...eyePress }),
  /** "I'm back": the account takes its seat back from the autopilot. */
  z.object({ type: z.literal("CUP_TABLE_RESUME"), ...request }),
  /** A reaction to the match the account plays in. Which seat it comes from, the server knows. */
  z.object({ type: z.literal("CUP_TABLE_REACTION_SEND"), ...request, reactionId: reactionIdSchema }),
  /** A gift for another seat of the match the account plays in. */
  z.object({ type: z.literal("CUP_TABLE_GIFT_SEND"), ...request, ...giftRequest }),

  // ---- what any signed-in connection may ask about watching ----

  /** The connection watches the table named, and no longer the one it watched. */
  z.object({ type: z.literal("CUP_TABLE_WATCH"), ...request }),
  /** The connection watches nothing. It names no table: a connection watches one at most. */
  z.object({ type: z.literal("CUP_TABLE_UNWATCH"), requestId: identifier }),

  // ---- what anyone at a table, seated or watching, may say ----

  /**
   * A line for the chat of the table named, from an account that sits at it or
   * a connection that watches it. Who wrote it and in what role is the server's
   * to say. Any string is a request: whether the text will do is the chat's to
   * answer, with a code of its own.
   */
  z.object({ type: z.literal("CUP_TABLE_CHAT_SEND"), ...request, text: z.string() })
]);

export type TableClientMessage = z.infer<typeof tableClientMessageSchema>;

// ---- what a connection is sent ----

const moment = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("countdown"), startsAt: z.number() }),
  z.object({ kind: z.literal("dealing"), until: z.number() }),
  z.object({ kind: z.literal("play") }),
  z.object({ kind: z.literal("round_result"), round: z.number().int(), until: z.number().optional() }),
  z.object({ kind: z.literal("over") })
]);

const seatAtPlay = {
  seat: seatNo,
  bid: z.number().int(),
  tricksWon: z.number().int(),
  points: z.number().int(),
  handCount: z.number().int().min(0),
  /** The gifts the seat was given in the round being played. The server's tables add it to what they send: no view of `table` has it. */
  gift: seatGiftSchema.optional().catch(undefined)
};

const seat = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    ...seatAtPlay,
    /** What the person is known to others by. */
    publicKey: publicKeySchema,
    displayName: z.string(),
    /** As `publicAvatarKey` makes it. */
    avatar: z.string(),
    /** What the person wears; left out of a message with events. */
    loadout: publicLoadoutSchema.optional().catch(undefined),
    /** The person gave to the cup. In every message, unlike the look: it is a few bytes. */
    patron: z.literal(true).optional().catch(undefined),
    control: z.enum(["player", "autopilot"]),
    presence: z.enum(["online", "offline"])
  }),
  z.object({ kind: z.literal("filler"), ...seatAtPlay })
]);

const playedTile = z.object({ tile, playerIndex: z.number().int(), declaredNumber: pip.optional() });

const trickValidation = z.object({
  isValid: z.boolean(),
  actualWinnerIndex: z.number().int(),
  expectedWinnerIndex: z.number().int(),
  errorMessage: z.string().optional()
});

const tilesOfSeats = z.array(z.object({ seat: seatNo, tile })).readonly();

/** `PublicGame` of `table`: every index in it is a seat number. */
const game = z.object({
  phase: z.enum(["bidding", "playing", "roundEnd", "gameEnd"]),
  currentRound: z.number().int(),
  totalRounds: z.number().int(),
  dealerIndex: z.number().int(),
  currentPlayerIndex: z.number().int(),
  trickLeaderIndex: z.number().int(),
  requiredNumber: z.number().optional(),
  leadTile: tile.optional(),
  isTrumpLead: z.boolean(),
  isAceLead: z.boolean(),
  lastRoundWinnerIndex: z.number().optional(),
  currentTrick: z.array(playedTile).readonly(),
  completedTricks: z.array(z.array(playedTile).readonly()).readonly(),
  trickWinners: z.array(z.number().int()).readonly(),
  trickValidations: z.array(trickValidation).readonly(),
  eventSeq: z.number().int(),
  deadlineAt: z.number().optional(),
  turnId: z.string().optional(),
  /**
   * Tiles Lightning turned up that are still in a hand; missing when there are none. One that
   * is new beside a `move` was turned up by that move: no event says so, because a client from
   * before Lightning refuses a whole message for an event it does not know.
   */
  revealed: tilesOfSeats.optional(),
  /** How many tiles of each seat somebody has open with Crystal Eye; missing when there are none. No event says when it changes. */
  eyed: z.tuple([z.number().int(), z.number().int(), z.number().int(), z.number().int()]).readonly().optional()
});

/** `PublicTableView` of `table`: the table as anyone sees it. */
const tableInPublic = {
  ...tableKey,
  moment,
  /** `TableNotices` of `table`. */
  recovered: z.object({ round: z.number().int().min(1) }).optional(),
  paused: z.literal(true).optional(),
  seats: z.tuple([seat, seat, seat, seat]).readonly(),
  game
};

/** What only the seat itself is told: `PlayerSnapshot` of the game says what each field is. */
const you = z.object({
  seat: seatNo,
  hand: z.array(tile).readonly(),
  chargedTile: tile.optional(),
  eyeTiles: tilesOfSeats.optional(),
  ownEyed: z.array(tile).readonly().optional(),
  ownEye: z.enum(["waiting", "ready", "spent"]).optional()
});

/** `SeatTableView` of `table`: the table as anyone sees it, and the viewer's own part. */
const seatTableView = z.object({ ...tableInPublic, you });

/**
 * The view a watcher is sent. It has no viewer and so no hand, and `you` says
 * so both ways: a seat's view is not of this type, so the server cannot be
 * written to put one here, and a message that carries one is refused whole
 * rather than read without it.
 */
const publicTableView = z.object({ ...tableInPublic, you: z.never().optional() });

/**
 * What just happened at the table, for animation only: the view beside it
 * already shows the outcome. A seat is named by its number. That a round was
 * dealt or is over, and that the match is over, is the view's `moment`.
 */
const tableEvent = z.discriminatedUnion("type", [
  /** A turn opened for the seat. */
  z.object({ type: z.literal("turn"), seat: seatNo }),
  z.object({ type: z.literal("bid"), seat: seatNo, bid: z.number().int() }),
  z.object({ type: z.literal("move"), seat: seatNo, tile, declaredNumber: pip.optional() }),
  /** The seat's move clock ran out; the bid or move that follows was made for it. */
  z.object({ type: z.literal("timeout"), seat: seatNo }),
  /** The seat took the trick. */
  z.object({ type: z.literal("trick"), seat: seatNo })
]);

export type TableEvent = z.infer<typeof tableEvent>;

const score = { seat: seatNo, points: z.number().int(), exactBids: z.number().int(), lastRoundPoints: z.number().int() };

const tableResult = z.object({
  /** The four seats, best first. Places count people only: a bot is listed where its score puts it and holds none. */
  ranking: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("user"), ...score, publicKey: publicKeySchema, place: z.number().int().min(1) }),
        z.object({ kind: z.literal("filler"), ...score })
      ])
    )
    .length(4)
});

export type TableResultView = z.infer<typeof tableResult>;

/** What a table message says beside its view: the same for a seat and for a watcher. */
const tableUpdate = {
  /**
   * The table's version. It grows with every message the table sends, so a
   * message whose `v` is not above the last one seen is stale or a copy.
   */
  v: z.number().int().min(0),
  /** The server's clock as the message was made: every instant in the view is on this clock. */
  serverNow: z.number(),
  events: z.array(tableEvent),
  /** There from the moment the match is over. */
  result: tableResult.optional()
};

const seatTableMessage = z.object({ type: z.literal("CUP_TABLE"), ...tableUpdate, view: seatTableView });

/** The table as its seat sees it. The first one a connection is sent has no events. */
export type SeatTableMessage = z.infer<typeof seatTableMessage>;

const publicTableMessage = z.object({ type: z.literal("CUP_TABLE_PUBLIC"), ...tableUpdate, view: publicTableView });

/**
 * The table as a connection that watches it is sent it: all that anyone at the
 * table sees, under the version and with the hints its seats are sent, and no
 * hand. A message type of its own, so that no field of it can ever hold one.
 */
export type PublicTableMessage = z.infer<typeof publicTableMessage>;

/**
 * The table is no longer played on this server: nothing more will come from
 * it, and a connection that watched it watches nothing.
 */
const tableClosedMessage = z.object({ type: z.literal("CUP_TABLE_CLOSED"), ...tableKey, v: z.number().int().min(0) });

/**
 * The connection no longer watches the table named, though it did not ask to
 * stop and the table is still played. `seated`: its account was given a seat
 * at a table that has just opened, and its connections belong to that table.
 */
const watchEndedMessage = z.object({ type: z.literal("CUP_TABLE_WATCH_ENDED"), ...tableKey, reason: z.enum(["seated"]) });

// ---- the table's chat: one for its four seats and its watchers ----

const author = { publicKey: publicKeySchema, name: z.string() };

/**
 * Who wrote a line. A seat is named as the table names it (the name frozen at
 * the draw) and says which seat; a watcher is named as its account was when
 * its connection signed in, and has no seat.
 */
const chatAuthor = z.discriminatedUnion("role", [
  z.object({ role: z.literal("seat"), ...author, seat: seatNo }),
  z.object({ role: z.literal("spectator"), ...author })
]);

export type TableChatAuthor = z.infer<typeof chatAuthor>;

/** `at` is on the server's clock. The text is as the chat stored it: cut, and with blocked words masked. */
const chatMessage = z.object({ id: z.string(), at: z.number(), text: z.string(), author: chatAuthor });

export type TableChatMessage = z.infer<typeof chatMessage>;

/** One new line, sent to everyone who sits at the table or watches it, its author included. */
const tableChatMessage = z.object({ type: z.literal("CUP_TABLE_CHAT_MESSAGE"), ...tableKey, message: chatMessage });

/** The latest lines, oldest first, sent to a connection as it joins a table whose chat has any. */
const tableChatHistory = z.object({ type: z.literal("CUP_TABLE_CHAT_HISTORY"), ...tableKey, messages: z.array(chatMessage) });

/**
 * A seat reacted, told to everyone who sits at the table or watches it, the
 * sender too. It is of the moment: it has no version, no view or list holds it,
 * and whoever joins later is not told of it.
 */
const tableReactionMessage = z.object({ type: z.literal("CUP_TABLE_REACTION"), ...tableKey, seat: seatNo, reactionId: reactionIdSchema });

/**
 * A gift was given, told as a reaction is, and with no version either: whoever
 * hears it shows it at once, and every table message after it has it beside its
 * seat until the round ends.
 */
const tableGiftMessage = z.object({ type: z.literal("CUP_TABLE_GIFT"), ...tableKey, ...tableGift });

/**
 * The answer to one request, sent to the connection that made it. A request
 * that could not be read is refused too, with its id if that much was readable.
 */
const tableReplyMessage = z.union([
  z.object({ type: z.literal("CUP_TABLE_REPLY"), requestId: identifier, ok: z.literal(true) }),
  z.object({
    type: z.literal("CUP_TABLE_REPLY"),
    requestId: identifier.optional(),
    ok: z.literal(false),
    code: cupTableReplyCodeSchema
  })
]);

export type TableReplyMessage = z.infer<typeof tableReplyMessage>;

export const tableServerMessageSchema = z.union([
  seatTableMessage,
  publicTableMessage,
  tableClosedMessage,
  watchEndedMessage,
  tableChatMessage,
  tableChatHistory,
  tableReactionMessage,
  tableGiftMessage,
  tableReplyMessage
]);

export type TableServerMessage = z.infer<typeof tableServerMessageSchema>;

/**
 * The result as the table's accounts are shown it. Written out field by field:
 * a `MatchResult` also holds each person's tie key, which is drawn from the
 * cup's seed and is nobody's to see before the cup is paid, and their account.
 * `seats`: the table's seats, which say who a person is to others.
 */
export function tableResultView(
  result: MatchResult,
  seats: Four<{ readonly kind: "user"; readonly publicKey: PublicKey } | { readonly kind: "filler" }>
): TableResultView {
  const keyAt = (seatNumber: SeatNo): PublicKey => {
    const shown = seats[seatNumber];
    if (shown.kind !== "user") {
      throw new Error(`The result has a person in seat ${seatNumber}, where the table has a bot.`);
    }
    return shown.publicKey;
  };
  return {
    ranking: result.ranking.map((ranked) => {
      const { seat: seatNumber, points, exactBids, lastRoundPoints } = ranked;
      const scored = { seat: seatNumber, points, exactBids, lastRoundPoints };
      return ranked.kind === "user"
        ? { kind: "user", ...scored, publicKey: keyAt(seatNumber), place: ranked.place }
        : { kind: "filler", ...scored };
    })
  };
}
