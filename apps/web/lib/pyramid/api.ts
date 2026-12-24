import type { PyramidDay, PyramidFinish, PyramidFinished } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";
import type { SavedGame } from "./saved";

/** A connection that hangs is none. The server may be asked twice: a clock starts once, and a day is paid once. */
const GIVE_UP_MS = 10_000;

/** Asks for something with a day in it. What comes without one is no answer: one that was cut off, or the page a public network puts in its place. */
async function requestDay<Answer extends { readonly day: unknown }>(path: string, init: RequestInit): Promise<AuthResult<Answer>> {
  const answer = await requestJson<Partial<Answer> | null | undefined>(path, init);
  if (!answer.ok) return answer;
  return answer.data?.day === undefined ? { ok: false, status: 0, error: "network_error" } : { ok: true, data: answer.data as Answer };
}

/** Today's pyramid. Without a token, or with one that has run out, as a guest may see it. */
export function apiPyramidDay(token: string | undefined): Promise<AuthResult<PyramidDay>> {
  return requestDay("/daily/pyramid", jsonInit("GET", undefined, token));
}

/** The day's pyramid with its tiles. */
export type OpenedPyramid = PyramidDay & { readonly deal: string };

/** Opens today's pyramid: an account's clock starts, the first time only. The token as above: a guest has no clock there. */
export function apiOpenPyramid(token: string | undefined): Promise<AuthResult<OpenedPyramid>> {
  return requestDay("/daily/pyramid/open", { ...jsonInit("POST", {}, token), signal: AbortSignal.timeout(GIVE_UP_MS) });
}

/** The most the server takes. The table counts on. */
const MOST_UNDOS = 9_999;

/** Sends a cleared pyramid. The first result the server takes counts, and pays; sent again, it is answered with that one. */
export function apiFinishPyramid(token: string | undefined, { day, moves, undos }: SavedGame): Promise<AuthResult<PyramidFinished>> {
  const body: PyramidFinish = { day, moves: [...moves], undos: Math.min(undos, MOST_UNDOS) };
  return requestDay("/daily/pyramid/finish", { ...jsonInit("POST", body, token), signal: AbortSignal.timeout(GIVE_UP_MS) });
}
