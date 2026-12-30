import { z } from "zod";

/** Why a table did not take a reaction, in every game. */
export const reactionErrorCodes = [
  /** A sticker of a pack the sender does not own. */
  "reaction_not_owned",
  /** The sender's last one is too recent. */
  "reaction_rate_limited"
] as const;

export type ReactionErrorCode = (typeof reactionErrorCodes)[number];

/** Why a table did not take a gift, in every game. */
export const giftErrorCodes = [
  /** The sender's last one is too recent, or the server could not learn whether this one was paid: the same request, with the same uuid, may be sent again. */
  "gift_rate_limited",
  "insufficient_coins",
  /** The request's uuid was used before, for another gift, seat or match. */
  "gift_mismatch"
] as const;

export type GiftErrorCode = (typeof giftErrorCodes)[number];

/** Why a press of Crystal Eye opened nothing, in every game. A turn that is another's or over is refused as a move is. */
export const eyeErrorCodes = [
  /** The sender plays this game without it. */
  "eye_not_owned",
  /** The sender has had this round's use. */
  "eye_used",
  /** The seat has no back with this number for the sender: the own seat, or a tile that was played, turned up or opened by a mate meanwhile. */
  "eye_no_such_back"
] as const;

export type EyeErrorCode = (typeof eyeErrorCodes)[number];

/**
 * Protokola kļūdu kodi. Apvieno transporta/validācijas kodus ar lobby/istabu
 * kodiem (sakrīt ar servera `LobbyErrorCode`) un gājienu kodiem.
 */
export const protocolErrorCodes = [
  // Transports / validācija
  "PROTOCOL_VERSION_MISMATCH",
  "INVALID_MESSAGE",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  /** The account is signed out everywhere: its password was set anew. The connection closes, and the next one is a guest's. */
  "SESSION_ENDED",
  // Lobby / istabas
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "GAME_ALREADY_STARTED",
  "NOT_HOST",
  "ALREADY_IN_ROOM",
  "FORBIDDEN",
  // Zelta monētas (Fāze 3): maksas istabā nepietiek bilances dalības maksai.
  "INSUFFICIENT_FUNDS",
  // Gājieni / kārta
  "NOT_YOUR_TURN",
  "ACTION_TOO_LATE",
  "MOVE_REJECTED",
  ...reactionErrorCodes,
  ...giftErrorCodes,
  ...eyeErrorCodes
] as const;

export type ProtocolErrorCode = (typeof protocolErrorCodes)[number];

export const errorCodeSchema = z.enum(protocolErrorCodes);

/**
 * Drošs kļūdas payload klientam — tikai kods + cilvēklasāms ziņojums un
 * neobligāts `requestId` korelācijai. Nekādu iekšēju detaļu/steku.
 */
export const errorPayloadSchema = z.object({
  code: errorCodeSchema,
  message: z.string(),
  requestId: z.string().optional()
});

export type ErrorPayload = z.infer<typeof errorPayloadSchema>;

/**
 * Weekly Cup: why an account may not do something in a cup right now. The server
 * sends only the code; the client turns it into text in the player's language.
 * A separate list on purpose: these codes travel over the cup's HTTP routes, so
 * adding one never changes the WebSocket protocol enum above.
 */
export const cupErrorCodes = [
  /** The request names a cup that is not the current one. */
  "CUP_NOT_CURRENT",
  "CUP_REGISTRATION_CLOSED",
  "CUP_ALREADY_REGISTERED",
  "CUP_INSUFFICIENT_COINS",
  "CUP_NOT_REGISTERED",
  /** Check-in has opened: from here the way out is not to check in. */
  "CUP_WITHDRAW_CLOSED",
  "CUP_CHECK_IN_NOT_OPEN",
  "CUP_CHECK_IN_CLOSED",
  "CUP_ALREADY_CHECKED_IN"
] as const;

export type CupErrorCode = (typeof cupErrorCodes)[number];

export const cupErrorCodeSchema = z.enum(cupErrorCodes);

/**
 * Weekly Cup: why a donation was not taken; after any of them the account has
 * its coins. A list of its own: the first two are the codes above, and the last
 * two answer no command of an entry.
 */
export const cupDonationErrorCodes = [
  "CUP_NOT_CURRENT",
  "CUP_INSUFFICIENT_COINS",
  /** The cup has started or is cancelled. */
  "CUP_DONATIONS_CLOSED",
  /** The donation's id was used before, for another amount or another cup. */
  "CUP_DONATION_MISMATCH"
] as const;

export type CupDonationErrorCode = (typeof cupDonationErrorCodes)[number];

/**
 * Weekly Cup: why a cup table did not do what a connection asked of it. These
 * travel over the socket in the table's own reply, never in an `ERROR` event,
 * so adding one changes neither enum above.
 */
export const cupTableErrorCodes = [
  /** The message is not one the table knows, or a field of it is missing or out of range. */
  "CUP_TABLE_BAD_REQUEST",
  /** The connection is not signed in: a seat, a place among the watchers and a line of the chat belong to an account. */
  "CUP_TABLE_SIGN_IN_REQUIRED",
  /** The account holds no seat at the table named, or no such table is being played. */
  "CUP_TABLE_NOT_SEATED",
  /** No turn is open, or the open turn is another seat's. */
  "CUP_TABLE_NOT_YOUR_TURN",
  /** The turn the request was made for is over: the seat has moved or its clock ran out. */
  "CUP_TABLE_TURN_PASSED",
  /** The game does not allow this bid or this tile now. */
  "CUP_TABLE_MOVE_REJECTED"
] as const;

export type CupTableErrorCode = (typeof cupTableErrorCodes)[number];

export const cupTableErrorCodeSchema = z.enum(cupTableErrorCodes);

/**
 * Weekly Cup: why a table may not be watched by the connection that asked. A
 * list of its own beside the seats' codes above: the rules of watching are not
 * the rules of play, and a new one changes no other list.
 */
export const cupTableWatchErrorCodes = [
  /** No table of that name is being played on this server. */
  "CUP_TABLE_WATCH_NOT_LIVE",
  /** The account has a seat at the table named: its connections are sent that table as its seat. */
  "CUP_TABLE_WATCH_OWN_TABLE",
  /** The account's own match is not over: until it is, its connections belong to its table. */
  "CUP_TABLE_WATCH_STILL_PLAYING",
  /** The table has as many watchers as it takes. */
  "CUP_TABLE_WATCH_FULL"
] as const;

export type CupTableWatchErrorCode = (typeof cupTableWatchErrorCodes)[number];

/** Weekly Cup: why a table's chat did not take a line. */
export const cupTableChatErrorCodes = [
  /** The text is empty or longer than a line may be. */
  "CUP_TABLE_CHAT_BAD_TEXT",
  /** The author's last line is too recent. */
  "CUP_TABLE_CHAT_RATE_LIMITED",
  /** The table has taken all the lines it takes in a second: the same line may be sent again in a moment. */
  "CUP_TABLE_CHAT_BUSY",
  /** The sender neither sits at the table named nor watches it, or no such table is being played. */
  "CUP_TABLE_CHAT_NOT_AT_TABLE"
] as const;

export type CupTableChatErrorCode = (typeof cupTableChatErrorCodes)[number];

/** Every code of a cup table's own. */
export const cupTableReplyCodes = [...cupTableErrorCodes, ...cupTableWatchErrorCodes, ...cupTableChatErrorCodes] as const;

/** Those, and why the table did not take a reaction, a gift or a press of Crystal Eye: the codes of every other game. */
export const cupTableReplyCodeSchema = z.enum([...cupTableReplyCodes, ...reactionErrorCodes, ...giftErrorCodes, ...eyeErrorCodes]);

export type CupTableReplyCode = z.infer<typeof cupTableReplyCodeSchema>;
