"use client";

import { aboutOf } from "../../lib/store/shopTabs";
import { shopTexts } from "../../lib/store/texts";
import { ItemOffer, type ItemOfferProps } from "./ItemOffer";
import { ItemPreview, type ShopPlayer } from "./ItemPreview";
import { standardName } from "./ShopCard";

/** The item picked: how it looks on the player, what it is for, and the one thing to do with it now. */
export function ItemPanel({ player, ...offer }: ItemOfferProps & { readonly player: ShopPlayer }) {
  const { locale, kind, item } = offer;
  const about = aboutOf(kind, item);
  return (
    <>
      <ItemPreview kind={kind} item={item} player={player} />
      <h3 className="shopItemName">{item === null ? standardName(kind, locale) : item.name}</h3>
      <p className="shopItemAbout">{about === undefined ? "" : shopTexts(locale)(about)}</p>
      <ItemOffer {...offer} />
    </>
  );
}
