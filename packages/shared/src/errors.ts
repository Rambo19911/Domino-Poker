import { z } from "zod";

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
  "MOVE_REJECTED"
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
