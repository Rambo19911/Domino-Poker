import { effectsAllowed } from "../effects/motion";
import { networkIsScarce } from "../preload/network";

/** Pictures move here: motion is wanted, the computer is not one that is spared, and nobody pays for each byte. */
export const picturesMove = (): boolean => effectsAllowed() && !networkIsScarce();

/** Moving pictures that are played once, held ready: a face that reacts seconds later reacts to nothing. */
const held = new Map<string, Promise<Blob | null>>();

/** The file of a clip, from the browser's cache where it is; null when it does not come, and then it is asked for again the next time. */
export function loadClip(path: string): Promise<Blob | null> {
  const known = held.get(path);
  if (known !== undefined) return known;
  const coming = fetchClip(path).catch(() => null);
  held.set(path, coming);
  void coming.then((blob) => blob === null && held.delete(path));
  return coming;
}

async function fetchClip(path: string): Promise<Blob | null> {
  const response = await fetch(path);
  return response.ok ? response.blob() : null;
}

/**
 * An address of its own for a clip that changes one picture into another, when the clip can be played and the picture it ends in is here
 * too. Null where nothing may move, and when one of the two does not come. Who gets the address gives it back.
 */
export async function loadChange(clip: string, end: string): Promise<string | null> {
  if (!picturesMove()) return null;
  const [blob, isEndHere] = await Promise.all([loadClip(clip), isShown(end)]);
  if (blob === null || !isEndHere) return null;
  const address = URL.createObjectURL(blob);
  if (await isShown(address)) return address;
  URL.revokeObjectURL(address);
  return null;
}

/** Whether the browser has the picture and can show it. */
function isShown(src: string): Promise<boolean> {
  const image = new Image();
  image.src = src;
  return image.decode().then(
    () => true,
    () => false
  );
}

/** Lets go of them when the place they are played in is left; the browser's cache still has the files. */
export function forgetClips(): void {
  held.clear();
}
