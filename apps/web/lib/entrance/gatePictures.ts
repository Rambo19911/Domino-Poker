import { askFor, isHere } from "../crystal/pictures";
import { GRAND_ENTRANCE_SHEET } from "../store/shopArt";
import { wornCrestAddress } from "../teams/crestUrl";

/** Asks for all that the gate of a player is drawn with, and tells when no more of it will come. `crest`: the code of their team's. */
export async function askForGate(crest: string | null): Promise<void> {
  await Promise.all([askFor(GRAND_ENTRANCE_SHEET), ...(crest === null ? [] : [askFor(wornCrestAddress(crest))])]);
}

/** Nobody waits for a gate: one whose pictures are not here as it is due does not rise. */
export const isGateHere = (): boolean => isHere(GRAND_ENTRANCE_SHEET);

/** The picture of a crest; null where there is none, or none yet: the gate is whole without it. */
export function crestHere(crest: string | null): string | null {
  const address = crest === null ? null : wornCrestAddress(crest);
  return address !== null && isHere(address) ? address : null;
}
