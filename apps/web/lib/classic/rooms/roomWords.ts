import type { classic } from "@domino-poker/shared";

import type { ClassicMessages } from "../../locales/classic/types";
import type { ClassicTexts } from "../texts";
import type { Notice } from "./roomsState";

type TextKey = { [K in keyof ClassicMessages]: ClassicMessages[K] extends string ? K : never }[keyof ClassicMessages];

const CLOSED: { readonly [R in classic.ClassicCloseReason]: TextKey } = {
  owner_left: "closedOwnerLeft",
  owner_gone: "closedOwnerGone",
  expired: "closedExpired",
  maintenance: "closedMaintenance",
  admin: "closedAdmin"
};

const REFUSED: { readonly [C in classic.ClassicErrorCode]: TextKey } = {
  wrong_state: "errWrongState",
  seat_taken: "errSeatTaken",
  already_seated: "errAlreadySeated",
  not_seated: "errNotSeated",
  not_owner: "errNotOwner",
  not_a_bot: "errNotABot",
  guests_free_only: "errGuestsFreeOnly",
  insufficient_coins: "errInsufficientCoins",
  invalid: "errInvalid",
  guests_cannot_create: "errGuestsCannotCreate",
  room_not_found: "errRoomNotFound",
  busy_elsewhere: "errBusyElsewhere",
  has_open_room: "errHasOpenRoom",
  rate_limited: "errRateLimited",
  not_playing: "errNotPlaying",
  not_your_turn: "errNotYourTurn",
  stale_turn: "errStaleTurn",
  illegal_play: "errIllegalPlay",
  guests_cannot_chat: "errGuestsCannotChat",
  chat_rate_limited: "errChatRateLimited",
  chat_busy: "errChatBusy",
  chat_bad_text: "errChatBadText"
};

/** A notice in plain words: why the room was closed, or why the server said no. */
export function noticeWords(notice: Notice, t: ClassicTexts): string {
  return t(notice.kind === "closed" ? CLOSED[notice.reason] : REFUSED[notice.code]);
}
