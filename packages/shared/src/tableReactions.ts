import { z } from "zod";

/**
 * What a player can react with at a table: the one list, for every game. An emoji
 * is free. A sticker is sent by whoever owns the pack it is listed under.
 */

export const FREE_REACTIONS = ["🙂", "😄", "😁", "😂", "🤣", "😅", "😉", "😎", "🤔", "😮", "🥳", "😏"] as const;

/** Each pack of the store's catalogue and the stickers in it. */
export const STICKER_PACKS = {
  "stickers.moods": ["sticker.blank-shock", "sticker.sweating", "sticker.sleepy", "sticker.crying-laughing"],
  "stickers.respect": ["sticker.bravo", "sticker.champagne-toast", "sticker.heart-eyes", "sticker.respect"],
  "stickers.attitude": ["sticker.sly-bluff", "sticker.furious-trump", "sticker.cool-boss", "sticker.detective"],
  "stickers.big-moments": ["sticker.double-six-power", "sticker.mind-blown", "sticker.busted-bid", "sticker.victory"]
} as const;

/** The one reader of a reaction from outside. An id this build does not know is not a reaction: it has nothing to show for it. */
export const reactionIdSchema = z.enum([...FREE_REACTIONS, ...Object.values(STICKER_PACKS).flat()]);

export type ReactionId = z.infer<typeof reactionIdSchema>;

const PACK_OF: ReadonlyMap<string, string> = new Map(
  Object.entries(STICKER_PACKS).flatMap(([pack, stickers]) => stickers.map((sticker) => [sticker, pack] as const))
);

/** The store item one must own to send it; undefined for a free one. */
export function reactionPack(id: ReactionId): string | undefined {
  return PACK_OF.get(id);
}
