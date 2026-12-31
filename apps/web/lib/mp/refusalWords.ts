import type { ProtocolErrorCode } from "@domino-poker/shared";

import { cupTexts } from "../cup/texts";
import { getAppStrings, type Locale } from "../i18n";
import { shopTexts } from "../store/texts";
import { updateTexts } from "../update/texts";

type Words = (locale: Locale) => string;

const failed: Words = (locale) => getAppStrings(locale).authErrorGeneric;
const tooFast: Words = (locale) => getAppStrings(locale).authErrorRateLimited;
const notNow: Words = (locale) => getAppStrings(locale).mpRoomNotNow;

/** What the server of a room refuses, in words that load with the page. Reactions, gifts and Crystal Eye tell their own. */
const WORDS: Readonly<Record<ProtocolErrorCode, Words>> = {
  PROTOCOL_VERSION_MISMATCH: (locale) => getAppStrings(locale).mpConnError,
  INVALID_MESSAGE: failed,
  RATE_LIMITED: tooFast,
  INTERNAL_ERROR: (locale) => cupTexts(locale)("failServer"),
  SESSION_ENDED: (locale) => cupTexts(locale)("failSignedOut"),
  ROOM_NOT_FOUND: (locale) => updateTexts(locale)("roomGone"),
  ROOM_FULL: (locale) => getAppStrings(locale).mpSeatTaken,
  GAME_ALREADY_STARTED: (locale) => getAppStrings(locale).mpPublicRoomsHint,
  NOT_HOST: notNow,
  ALREADY_IN_ROOM: (locale) => getAppStrings(locale).mpActiveRoomNote,
  FORBIDDEN: notNow,
  INSUFFICIENT_FUNDS: (locale) => getAppStrings(locale).mpEntryFeeTooHigh,
  NOT_YOUR_TURN: (locale) => cupTexts(locale)("ttTurnNotYours"),
  ACTION_TOO_LATE: (locale) => cupTexts(locale)("ttTurnPassed"),
  // Of a bid as of a tile.
  MOVE_REJECTED: (locale) => cupTexts(locale)("ttTurnFailed"),
  reaction_not_owned: notNow,
  reaction_rate_limited: tooFast,
  gift_rate_limited: tooFast,
  insufficient_coins: (locale) => shopTexts(locale)("giftShort"),
  gift_mismatch: failed,
  eye_not_owned: notNow,
  eye_used: notNow,
  eye_no_such_back: notNow
};

const isKnown = (code: string): code is ProtocolErrorCode => Object.hasOwn(WORDS, code);

/** Why the server of a room said no, in the player's language: never in its own English, also where the page does not know the code. */
export function refusalWords(code: string, locale: Locale): string {
  return (isKnown(code) ? WORDS[code] : failed)(locale);
}
