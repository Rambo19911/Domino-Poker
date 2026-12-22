import type { AuthResult } from "../../lib/auth/authApi";
import { unanswered } from "../../lib/auth/retryUnanswered";
import { readErrorBalance } from "../../lib/slots/slotsApi";
import type { SpinFailure } from "./app/GameController";

/**
 * Why a spin has no result. `network` is every answer that is not the game
 * server's own: the spin may be settled there, so the controller keeps its id.
 * A 402 carries the account's balance, the only way to mend a stale one here.
 */
export function spinFailureOf(result: Extract<AuthResult<unknown>, { readonly ok: false }>): SpinFailure {
  if (unanswered(result.status)) return { reason: "network" };
  switch (result.status) {
    case 401:
      return { reason: "unauthorized" };
    case 402: {
      const balance = readErrorBalance(result.body);
      return { reason: "insufficient", ...(balance === undefined ? {} : { balance }) };
    }
    case 429:
      return { reason: "rate_limited" };
    default:
      return { reason: "failed" };
  }
}
