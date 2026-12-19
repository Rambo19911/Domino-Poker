import { cup as shared, type CupErrorCode } from "@domino-poker/shared";

import type { CupFailure } from "./cupApi";
import type { CupModel } from "./model";
import type { CupTexts } from "./texts";

/** Why the cup refused a command, in words. Every code has its own. */
export function refusalText(code: CupErrorCode, cup: Pick<CupModel, "entryFee">, t: CupTexts): string {
  switch (code) {
    case "CUP_NOT_CURRENT":
      return t("refusedNotCurrent");
    case "CUP_REGISTRATION_CLOSED":
      return t("refusedRegistrationClosed");
    case "CUP_ALREADY_REGISTERED":
      return t("refusedAlreadyRegistered");
    case "CUP_INSUFFICIENT_COINS":
      return t("refusedInsufficientCoins", { fee: cup.entryFee });
    case "CUP_NOT_REGISTERED":
      return t("refusedNotRegistered");
    case "CUP_WITHDRAW_CLOSED":
      return t("refusedWithdrawClosed");
    case "CUP_CHECK_IN_NOT_OPEN":
      return t("refusedCheckInNotOpen");
    case "CUP_CHECK_IN_CLOSED":
      return t("refusedCheckInClosed");
    case "CUP_ALREADY_CHECKED_IN":
      return t("refusedAlreadyCheckedIn");
  }
}

/** Why a command did not get through, in words. */
export function failureText(failure: CupFailure, t: CupTexts): string {
  switch (failure) {
    case "offline":
      return t("failOffline");
    case "signed_out":
      return t("failSignedOut");
    case "rate_limited":
      return t("failRateLimited");
    case "server":
      return t("failServer");
  }
}

/** Why the cup shown may be out of date, in words. */
export function staleText(failure: CupFailure, t: CupTexts): string {
  if (failure === "offline") return t("staleOffline");
  return failure === "rate_limited" ? t("staleRateLimited") : t("staleServer");
}

/** Why a cup was cancelled, in words; null where this client has none for the reason. */
export function cancelText(reason: shared.CupCancelReason | null, t: CupTexts): string | null {
  switch (reason) {
    case null:
      return null;
    case "below_min_field":
      return t("ovCancelledWhy", { min: shared.CUP_CONFIG.minField });
    case "start_missed":
      return t("ovCancelledStartMissed");
    case "server_down":
      return t("ovCancelledServerDown");
    case "admin":
      return t("ovCancelledAdmin");
  }
}
