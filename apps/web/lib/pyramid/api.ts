import type { PyramidDay } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";

/** Today's pyramid. Without a token, or with one that has run out, as a guest may see it. */
export function apiPyramidDay(token: string | undefined): Promise<AuthResult<PyramidDay>> {
  return requestJson("/daily/pyramid", jsonInit("GET", undefined, token));
}

/** The day's pyramid with its tiles. */
export type OpenedPyramid = PyramidDay & { readonly deal: string };

/** Opens today's pyramid: an account's clock starts, the first time only. The token as above: a guest has no clock there. */
export function apiOpenPyramid(token: string | undefined): Promise<AuthResult<OpenedPyramid>> {
  return requestJson("/daily/pyramid/open", jsonInit("POST", {}, token));
}
