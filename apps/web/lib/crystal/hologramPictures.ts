import { parseCrest, type Picture } from "@domino-poker/shared";

import { loadPicture } from "../slam/picture";
import { CREST_HOLOGRAM_SHEET } from "../store/shopArt";
import { wornCrestLayers } from "../teams/crestDrawing";
import { crestLight } from "./crestLight";

/** The layers of a crest of light (`CrestLight`), each by the address of its picture. */
export interface CrestPictures {
  readonly laurel: string | null;
  readonly field: string;
  readonly frame: string;
  readonly figure: string;
}

/** What a hologram is drawn with; `crest` is null for who has none, and where the parts of theirs do not come: it is whole without it. */
export interface HologramPictures {
  readonly crest: CrestPictures | null;
}

interface Crest {
  readonly coming: Promise<CrestPictures | null>;
  /** Undefined until it is known. */
  here?: CrestPictures | null;
}

/** So many crests are kept, those that were asked for last. A table has one, and the next table's may come before it is gone. */
const MOST = 4;
const crests = new Map<string, Crest>();
let sheet: Promise<unknown> | undefined;
let isSheetHere = false;

/** What can be drawn at once; undefined: some of it is still to come. */
export function hologramHere(code: string | null): HologramPictures | undefined {
  if (!isSheetHere) return undefined;
  const crest = code === null ? null : crests.get(code)?.here;
  return crest === undefined ? undefined : { crest };
}

/** Asks for all of it, and rejects where the hologram itself does not come. What does not come is asked for again at the next table. */
export async function askForHologram(code: string | null): Promise<HologramPictures> {
  const crest = code === null ? null : askForCrest(code);
  sheet ??= loadPicture(CREST_HOLOGRAM_SHEET).then(
    () => void (isSheetHere = true),
    (error: unknown) => {
      sheet = undefined;
      throw error;
    }
  );
  await sheet;
  return { crest: await crest };
}

function askForCrest(code: string): Promise<CrestPictures | null> {
  const known = crests.get(code);
  crests.delete(code);
  const crest = known ?? made(code);
  crests.set(code, crest);
  const [oldest] = crests.keys();
  if (crests.size > MOST) forget(oldest!);
  return crest.coming;
}

function made(code: string): Crest {
  const crest: Crest = { coming: draw(code).catch(() => null) };
  void crest.coming.then((pictures) => {
    crest.here = pictures;
    if (pictures === null && crests.get(code) === crest) crests.delete(code);
  });
  return crest;
}

function forget(code: string): void {
  const { coming } = crests.get(code)!;
  crests.delete(code);
  void coming.then((pictures) => {
    for (const address of Object.values(pictures ?? {})) if (address !== null) URL.revokeObjectURL(address);
  });
}

async function draw(code: string): Promise<CrestPictures | null> {
  const light = await crestLight(await wornCrestLayers(code), parseCrest(code)!, () => !crests.has(code));
  if (light === null) return null;
  const [laurel, field, frame, figure] = await Promise.all([light.laurel && addressOf(light.laurel), addressOf(light.field), addressOf(light.frame), addressOf(light.figure)]);
  return { laurel, field, frame, figure };
}

/** A picture for the stylesheet: one address for all the places it is drawn in. */
async function addressOf({ width, height, data }: Picture): Promise<string> {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  const file = await new Promise<Blob>((take, refuse) => canvas.toBlob((blob) => (blob === null ? refuse(new Error("A crest of light cannot be kept")) : take(blob)), "image/webp", 0.9));
  const address = URL.createObjectURL(file);
  // Decoded before it is seen, or the crest would build itself out of nothing.
  await loadPicture(address);
  return address;
}
