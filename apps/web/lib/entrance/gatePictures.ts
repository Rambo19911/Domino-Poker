import { loadPicture } from "../slam/picture";
import { GRAND_ENTRANCE_SHEET } from "../store/shopArt";
import { wornCrestAddress } from "../teams/crestUrl";

/** The pictures of the gates that can be drawn at once, by address: kept, so that the browser keeps them as well. */
const here = new Map<string, HTMLImageElement>();

/** What does not come is asked for again at the next table. */
async function ask(address: string): Promise<void> {
  if (!here.has(address)) await loadPicture(address).then((picture) => here.set(address, picture), () => undefined);
}

/** Asks for all that the gate of a player is drawn with, and tells when no more of it will come. `crest`: the code of their team's. */
export async function askForGate(crest: string | null): Promise<void> {
  await Promise.all([ask(GRAND_ENTRANCE_SHEET), ...(crest === null ? [] : [ask(wornCrestAddress(crest))])]);
}

/** Nobody waits for a gate: one whose pictures are not here as it is due does not rise. */
export const isGateHere = (): boolean => here.has(GRAND_ENTRANCE_SHEET);

/** The picture of a crest; null where there is none, or none yet: the gate is whole without it. */
export function crestHere(crest: string | null): string | null {
  const address = crest === null ? null : wornCrestAddress(crest);
  return address !== null && here.has(address) ? address : null;
}
