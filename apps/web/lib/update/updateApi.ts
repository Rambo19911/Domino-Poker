import { update } from "@domino-poker/shared";

import { serverHttpBase } from "../mp/serverHttpBase";

/**
 * What `GET /update/status` came to. `absent`: a server from before the update
 * service, or one whose answer makes no sense; `silent`: no server answered.
 */
export type StatusAnswer =
  | { readonly kind: "status"; readonly status: update.UpdateStatus }
  | { readonly kind: "absent" }
  | { readonly kind: "silent" };

export async function fetchUpdateStatus(): Promise<StatusAnswer> {
  try {
    const response = await fetch(`${serverHttpBase()}/update/status`, { cache: "no-store" });
    if (response.status >= 500) return { kind: "silent" };
    const parsed = update.updateStatusSchema.safeParse(response.ok ? await response.json() : null);
    return parsed.success ? { kind: "status", status: parsed.data } : { kind: "absent" };
  } catch (error) {
    // A body that is no JSON is an answer; a request that failed is none.
    return error instanceof SyntaxError ? { kind: "absent" } : { kind: "silent" };
  }
}
