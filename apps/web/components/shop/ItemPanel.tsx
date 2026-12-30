"use client";

import type { StoreItem, StoreItemKind } from "@domino-poker/shared";
import { useState } from "react";

import { aboutOf } from "../../lib/store/shopTabs";
import { shopTexts } from "../../lib/store/texts";
import { ItemOffer, type ItemOfferProps } from "./ItemOffer";
import { ItemPreview, type ShopPlayer } from "./ItemPreview";
import { FrameAgain } from "./LookPreview";
import { PackSample, type SampleSound } from "./PackSample";
import { standardName } from "./ShopCard";
import { ReviewSample } from "./ReviewSample";
import { SlamAgain } from "./SlamPreview";
import { StickersAgain } from "./StickersPreview";

interface ItemPanelProps extends ItemOfferProps {
  readonly player: ShopPlayer;
  readonly sound: SampleSound;
  /** The id of its name, for a window that is called by it. */
  readonly nameId?: string;
}

/** The item picked: how it looks on the player, what it is for, and the one thing to do with it now. */
export function ItemPanel({ player, sound, nameId, ...offer }: ItemPanelProps) {
  const { locale, kind, item } = offer;
  const text = shopTexts(locale);
  const about = aboutOf(kind, item);
  const [again, setAgain] = useState(0);
  return (
    <>
      <ItemPreview kind={kind} item={item} player={player} again={again} locale={locale} />
      <h3 id={nameId} className="shopItemName">{item === null ? standardName(kind, locale) : item.name}</h3>
      <p className="shopItemAbout">{about === undefined ? "" : text(about)}</p>
      {kind === "sound_pack" ? <PackSample item={item} sound={sound} text={text} /> : null}
      {isPlayed(kind, item) ? <SlamAgain onPlay={() => setAgain(again + 1)} text={text} /> : null}
      {kind === "avatar_frame" ? <FrameAgain id={item?.id} onPlay={() => setAgain(again + 1)} text={text} /> : null}
      {kind === "sticker_pack" ? <StickersAgain onPlay={() => setAgain(again + 1)} text={text} /> : null}
      {item?.id === "bot.sage.match-analyst" ? <ReviewSample locale={locale} /> : null}
      <ItemOffer {...offer} />
    </>
  );
}

const PLAYED: readonly StoreItemKind[] = ["slam_fx", "victory_fx", "entrance", "eye"];
/** Its preview is an effect that is over after a moment. Without a gate a player simply sits at the table. */
const isPlayed = (kind: StoreItemKind, item: StoreItem | null): boolean => PLAYED.includes(kind) && !(kind === "entrance" && item === null);
