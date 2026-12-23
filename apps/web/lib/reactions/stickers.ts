import type { ReactionId } from "@domino-poker/shared";

const PREFIX = "sticker.";

/** What of a sticker's id names its picture and its motion; null: it is an emoji. */
export function stickerOf(id: ReactionId): string | null {
  return id.startsWith(PREFIX) ? id.slice(PREFIX.length) : null;
}

/** For who hears the page: a sticker's name is the same in every language, as all names of the store are, and an emoji is read as it is. */
export function stickerName(id: ReactionId): string {
  const words = stickerOf(id)?.replaceAll("-", " ");
  return words === undefined ? id : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}
