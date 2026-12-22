"use client";

import { aboutOf } from "../../lib/store/shopTabs";
import { shopTexts } from "../../lib/store/texts";
import { ItemOffer, type ItemOfferProps } from "./ItemOffer";
import { ItemPreview, type ShopPlayer } from "./ItemPreview";
import { PackSample, type SampleSound } from "./PackSample";
import { standardName } from "./ShopCard";

/** The item picked: how it looks on the player, what it is for, and the one thing to do with it now. */
export function ItemPanel({ player, sound, ...offer }: ItemOfferProps & { readonly player: ShopPlayer; readonly sound: SampleSound }) {
  const { locale, kind, item } = offer;
  const text = shopTexts(locale);
  const about = aboutOf(kind, item);
  return (
    <>
      <ItemPreview kind={kind} item={item} player={player} />
      <h3 className="shopItemName">{item === null ? standardName(kind, locale) : item.name}</h3>
      <p className="shopItemAbout">{about === undefined ? "" : text(about)}</p>
      {kind === "sound_pack" ? <PackSample item={item} sound={sound} text={text} /> : null}
      <ItemOffer {...offer} />
    </>
  );
}
