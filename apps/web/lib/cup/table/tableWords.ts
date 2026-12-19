import type { CupTableChatErrorCode, CupTableErrorCode, CupTableWatchErrorCode } from "@domino-poker/shared";

import type { CupTexts } from "../texts";

import type { TableNotice } from "./tableState";

/**
 * Why a cup table said no, in plain words: every code has its own text or a
 * calm general one. Never the server's English, never a code.
 */
export function turnProblemText(code: CupTableErrorCode | "offline", t: CupTexts): string {
  switch (code) {
    case "CUP_TABLE_MOVE_REJECTED":
      return t("ttTurnRejected");
    case "CUP_TABLE_TURN_PASSED":
      return t("ttTurnPassed");
    case "CUP_TABLE_NOT_YOUR_TURN":
      return t("ttTurnNotYours");
    case "offline":
      return t("ttTurnOffline");
    // A move from a page that is out of step with the table: the next message puts it right.
    case "CUP_TABLE_BAD_REQUEST":
    case "CUP_TABLE_SIGN_IN_REQUIRED":
    case "CUP_TABLE_NOT_SEATED":
      return t("ttTurnFailed");
  }
}

export function watchRefusalText(code: CupTableWatchErrorCode, t: CupTexts): string {
  switch (code) {
    case "CUP_TABLE_WATCH_STILL_PLAYING":
      return t("ttWatchAfterYours");
    case "CUP_TABLE_WATCH_OWN_TABLE":
      return t("ttWatchOwn");
    case "CUP_TABLE_WATCH_FULL":
      return t("ttWatchFull");
    case "CUP_TABLE_WATCH_NOT_LIVE":
      return t("ttWatchNotLive");
  }
}

export function chatProblemText(code: CupTableChatErrorCode | "offline", t: CupTexts): string {
  switch (code) {
    case "CUP_TABLE_CHAT_BAD_TEXT":
      return t("ttChatBadText");
    case "CUP_TABLE_CHAT_RATE_LIMITED":
      return t("ttChatRateLimited");
    case "CUP_TABLE_CHAT_BUSY":
      return t("ttChatBusy");
    case "CUP_TABLE_CHAT_NOT_AT_TABLE":
      return t("ttChatNotAtTable");
    case "offline":
      return t("ttChatOffline");
  }
}

export function noticeText(notice: TableNotice, t: CupTexts): string {
  switch (notice.kind) {
    case "watchRefused":
      return watchRefusalText(notice.code, t);
    case "watchEnded":
      return t("ttWatchEnded");
    case "watchClosed":
      return t("ttWatchClosed");
  }
}
