import type { cup } from "@domino-poker/shared";

import type { LiveState } from "./liveState";

/**
 * The cup as `GET /cup/current` would tell it, from the live topics: the same
 * view, so the same model and the same bar come out of it.
 *
 * Null while the live topics cannot tell it whole: no summary yet, or an
 * account whose own topic has not come (a guest's view would flash in its
 * place). When the server will not send `me` for the token, the view is a
 * guest's, as the HTTP route answers then.
 */
export function liveCupView(state: LiveState, signedIn: boolean, localNow: number): cup.CupView | null {
  if (state.summary === null || state.offset === null) return null;
  const account = state.me?.data.account;
  if (signedIn && account === undefined && !state.guest) return null;
  const { cup: summary, last } = state.summary.data;
  return {
    now: localNow + state.offset,
    cup: summary,
    ...(last === null ? {} : { last }),
    ...(account === undefined ? {} : { me: account })
  };
}
