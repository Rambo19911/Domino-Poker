import { openedParcelSchema, parcelsSchema, type OpenedParcel, type Parcel } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";

/** What the server has laid ready to be opened (`/parcels`), checked as it comes in. */

/** Null: it did not come. */
export async function fetchParcels(token: string): Promise<readonly Parcel[] | null> {
  const answer = await requestJson<unknown>("/parcels", inTime(jsonInit("GET", undefined, token)));
  return answer.ok ? (parcelsSchema.safeParse(answer.data).data?.parcels ?? null) : null;
}

/** `purse_full`: it waits on. Null: it did not open, or nobody knows. Asked again it pays nothing twice. */
export async function openParcel(token: string, ref: string): Promise<OpenedParcel | "purse_full" | null> {
  const answer = await requestJson<unknown>("/parcels/open", inTime(jsonInit("POST", { ref }, token)));
  if (!answer.ok) return answer.error === "purse_full" ? "purse_full" : null;
  return openedParcelSchema.safeParse(answer.data).data ?? null;
}
