import { loadoutPlace, type ParcelThing } from "@domino-poker/shared";

import { fetchOwnProfile, saveProfileChoice } from "../profile/profileApi";
import type { UsePlayerStore } from "../store/usePlayerStore";

/** Puts on what has just come out of its box: a trophy on the player's card, all else as the store does it. */
export async function putOn({ id, kind }: ParcelThing, store: Pick<UsePlayerStore, "load" | "wear">, token: string): Promise<void> {
  if (kind === "trophy") return showTrophy(id, token);
  const place = loadoutPlace(kind);
  if (place === undefined) return;
  // The place is changed in what the server knows, and it may never have been asked yet.
  await store.load();
  await store.wear(place, id);
}

/** Until the player has chosen which trophies are shown, a new one is by itself. */
async function showTrophy(id: string, token: string): Promise<void> {
  const own = await fetchOwnProfile(token);
  if (own === undefined || own.showcase === null || own.showcase.includes(id)) return;
  await saveProfileChoice(token, { publicStats: own.publicStats, showcase: [...own.showcase, id] });
}
