import { parcelThing, type ParcelThing } from "@domino-poker/shared";

import { tellOtherTabs } from "../daily/otherTabs";
import { fetchParcels, openParcel } from "../parcels/parcelApi";
import { putOn } from "../parcels/wear";
import { createPlayerStore } from "../store/playerStore";
import { itemOfTheme, keptTheme } from "../theme";

/** What stays with whoever has reached the highest level of the league: each lies in the lobby as a gift, until the scene of that moment has shown it. */

const thing = (id: string): ParcelThing => parcelThing(id)!;
export const TOP_GIFTS = {
  trophy: thing("trophy.league-champion"),
  title: thing("reward.title.grand-champion"),
  emblem: thing("reward.emblem.domino-league")
} as const;
const IDS: ReadonlySet<string | null> = new Set(Object.values(TOP_GIFTS).map(({ id }) => id));

/** So long after an answer that did not come it is asked again. After the last one what is still shut waits in the lobby. */
const AGAIN_MS = [2_000, 6_000, 15_000, 40_000] as const;

/**
 * Opens the gifts of the highest level, as they were shown: nobody is to open them a second time in the lobby. What was opened
 * already stays so, and an answer that was lost costs nothing: the server is asked what still waits. It goes on when the window is shut.
 */
export async function openTopGifts(token: string): Promise<void> {
  for (const again of [...AGAIN_MS, null]) {
    if (await openWaiting(token)) return;
    if (again === null) return;
    await new Promise((go) => setTimeout(go, again));
  }
}

/** False: it is not known whether all of them are open. */
async function openWaiting(token: string): Promise<boolean> {
  const waiting = await fetchParcels(token);
  if (waiting === null) return false;
  const answers = await Promise.all(waiting.filter(({ item }) => IDS.has(item)).map(({ ref }) => openParcel(token, ref)));
  if (answers.some((answer) => answer !== null)) tellOtherTabs();
  return !answers.includes(null);
}

/** An answer that takes longer is none, and the player may press again. */
const GIVE_UP_MS = 10_000;

/** Puts on the title and the emblem, and shows the trophy on the player's card. False: it was not saved, or nobody knows. */
export async function wearTopGifts(token: string): Promise<boolean> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const none = new Promise<false>((give) => (late = setTimeout(give, GIVE_UP_MS, false)));
  return Promise.race([putAllOn(token), none]).finally(() => clearTimeout(late));
}

/** By a store of its own, which knows nothing older than this press: who shows what is worn has to ask the server anew. */
async function putAllOn(token: string): Promise<boolean> {
  const store = createPlayerStore({ getToken: () => token, onBalance: () => undefined, browserTheme: () => itemOfTheme(keptTheme())?.id });
  void putOn(TOP_GIFTS.trophy, store, token);
  await store.load();
  return store.wearAll({ title: TOP_GIFTS.title.id, medallion: TOP_GIFTS.emblem.id });
}
