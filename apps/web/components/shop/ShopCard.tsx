import type { StoreItem } from "@domino-poker/shared";

import { artPath, COIN_PICTURE } from "../../lib/store/shopArt";

/** One item in the store's grid: its picture, name and price. */
export function ShopCard({ item }: { readonly item: StoreItem }) {
  const picture = artPath(item.id);
  return (
    <li className="shopCard" data-kind={item.kind}>
      <span className="shopCardArt">
        {picture === undefined ? null : <img src={picture} alt="" loading="lazy" draggable={false} />}
      </span>
      <span className="shopCardName">{item.name}</span>
      <span className="shopCardPrice">
        {item.price.toLocaleString()}
        <img className="shopCardCoin" src={COIN_PICTURE} alt="" draggable={false} />
      </span>
    </li>
  );
}
