import type { DailyRewards, TreeCollectAnswer, TreeGrowAnswer, WheelSpinAnswer, WheelView } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";

/** The spins of an account, until when, and its tree. */
export function apiDailyRewards(token: string): Promise<AuthResult<DailyRewards>> {
  return requestJson<DailyRewards>("/daily/rewards", jsonInit("GET", undefined, token));
}

export type SpinReply =
  | { readonly kind: "spun"; readonly answer: WheelSpinAnswer }
  /** The account has no such spin (any more); `wheel` tells what it has. */
  | { readonly kind: "gone"; readonly wheel: WheelView }
  | { readonly kind: "failed" };

/** Makes the spin `ref`, the `next` of the last answer. Asked again for the same one, the server tells the same spin and pays nothing more. */
export async function apiSpinWheel(token: string, ref: string): Promise<SpinReply> {
  const result = await requestJson<WheelSpinAnswer>("/daily/wheel/spin", jsonInit("POST", { ref }, token));
  if (result.ok) return { kind: "spun", answer: result.data };
  return result.status === 409 ? { kind: "gone", wheel: (result.body as { readonly wheel: WheelView }).wheel } : { kind: "failed" };
}

/** Collects all the fruit that waits. */
export function apiCollectFruit(token: string): Promise<AuthResult<TreeCollectAnswer>> {
  return requestJson<TreeCollectAnswer>("/daily/tree/collect", jsonInit("POST", undefined, token));
}

/** Buys a step of the tree. Asked again for one that is owned, the server takes nothing more. */
export function apiGrowTree(token: string, step: number): Promise<AuthResult<TreeGrowAnswer>> {
  return requestJson<TreeGrowAnswer>("/daily/tree/grow", jsonInit("POST", { step }, token));
}
