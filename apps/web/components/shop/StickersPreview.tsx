"use client";

import type { StoreItem } from "@domino-poker/shared";

import { lessMotion } from "../../lib/effects/motion";
import { stickersOf } from "../../lib/store/shopArt";
import type { ShopTexts } from "../../lib/store/texts";
import { ReactionPicture } from "../reactions/ReactionPicture";
import type { PreviewProps } from "./ItemPreview";
import { PlayAgain } from "./SlamPreview";

/** The four stickers of a pack. */
export function PackOfStickers({ item }: { readonly item: StoreItem | null }) {
  return (
    <span className="shopStickers">
      {stickersOf(item?.id ?? "").map((id) => <ReactionPicture key={id} id={id} />)}
    </span>
  );
}

/** The four of them, each making its motion as at a table: once as the pack is picked, and again each time `again` grows. */
export function StickersPreview({ item, again }: PreviewProps) {
  return <div key={`${item?.id} ${again}`} className="reactionPlays"><PackOfStickers item={item} /></div>;
}

/** Nothing where there is no motion to see again. */
export function StickersAgain({ onPlay, text }: { readonly onPlay: () => void; readonly text: ShopTexts }) {
  return lessMotion() ? null : <div className="shopSample"><PlayAgain onPlay={onPlay} text={text} /></div>;
}
