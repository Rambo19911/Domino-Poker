import { loadPicture } from "../slam/picture";
import { EYE_SHEET, EYE_SIGNS } from "./pieces";

/** The pictures that can be drawn at once, by address: kept, so that the browser keeps them as well. */
const here = new Map<string, HTMLImageElement>();

/** What does not come is asked for again at the next table. */
export async function askForEye(): Promise<void> {
  const missing = [EYE_SHEET, ...Object.values(EYE_SIGNS)].filter((address) => !here.has(address));
  await Promise.all(missing.map((address) => loadPicture(address).then((picture) => here.set(address, picture), () => undefined)));
}

/** Nobody waits for the eye of light: a tile that is opened before it is here is seen open, and no more. */
export const isEyeHere = (): boolean => here.has(EYE_SHEET);
