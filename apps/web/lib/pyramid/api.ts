import type { PyramidDay } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";

/** Today's pyramid. Without a token, or with one that has run out, as a guest may see it. */
export function apiPyramidDay(token: string | undefined): Promise<AuthResult<PyramidDay>> {
  return requestJson("/daily/pyramid", jsonInit("GET", undefined, token));
}
