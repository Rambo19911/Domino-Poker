import { loadPicture } from "../slam/picture";

/** The pictures that can be drawn at once, by address: kept, so that the browser keeps them as well. */
const here = new Map<string, HTMLImageElement>();

/** Tells when it has come, or does not come: that one is asked for again the next time. */
export async function askFor(address: string): Promise<void> {
  if (!here.has(address)) await loadPicture(address).then((picture) => here.set(address, picture), () => undefined);
}

export const isHere = (address: string): boolean => here.has(address);
