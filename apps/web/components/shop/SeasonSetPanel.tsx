import { SEASON_SETS, STORE_CATALOG, WHOLE_SET_OFF_PERCENT } from "@domino-poker/shared";
import type { ReactNode } from "react";

import { cardPicture } from "../../lib/store/shopArt";
import type { SetOnShow } from "../../lib/store/shopTabs";
import { seasonTexts, shopTexts } from "../../lib/store/texts";
import { formatNumber } from "../../lib/text/format";
import { ItemOffer, type ItemOfferProps } from "./ItemOffer";
import { ItemPreview, type ShopPlayer } from "./ItemPreview";

/**
 * A season's whole collection in the panel: the look it brings, which of its goods the player has,
 * and all that is missing in one purchase.
 */
export function SeasonSetPanel({ shown, player, ...offer }: Omit<ItemOfferProps, "kind" | "item" | "state" | "first" | "buyLabel"> & {
  readonly shown: SetOnShow;
  readonly player: ShopPlayer;
}) {
  const { labels: t, locale } = offer;
  const { season, item, state, set } = shown;
  const text = shopTexts(locale);
  const words = seasonTexts(locale, season);
  const lacking = set.missing.map((missing) => missing.item.id);
  return (
    <>
      <ItemPreview kind={item.kind} item={item} player={player} again={0} locale={locale} />
      <div className="setHead" data-season={season}>
        <h3 className="shopItemName">{words.name}</h3>
        {set.have === 0 ? (
          <span className="setBeside" data-saves="">{text("setOffAll", { percent: WHOLE_SET_OFF_PERCENT })}</span>
        ) : (
          <span className="setBeside">{text("setHave", { have: set.have, need: set.need })}</span>
        )}
      </div>
      <p className="shopItemAbout">{lacking.length === 0 ? words.allYear : words.gives}</p>
      <ul className="setParts">
        {STORE_CATALOG.filter(({ id }) => SEASON_SETS[season].includes(id)).map((good) => (
          <li key={good.id}>
            <img src={cardPicture(good.kind, good)?.src} alt={good.name} data-missing={lacking.includes(good.id) || undefined} draggable={false} />
            {lacking.includes(good.id) ? null : <Tick label={t.storeOwned} />}
          </li>
        ))}
      </ul>
      <ItemOffer {...offer} kind={item.kind} item={item} state={state} first={null} buyLabel={buyLabel()} />
    </>
  );

  /** What the button that buys says; for who has none of the goods also what they cost one by one, crossed out. */
  function buyLabel(): ReactNode {
    const { have, missing, oneByOne, price } = set;
    if (missing.length === 1) return text("setBuyLast", { price });
    if (have > 0) return text("setBuyOthers", { missing: missing.length, price });
    const [before, after] = text("setBuyAll").split("{price}");
    return (
      <>
        {before}
        <s aria-hidden="true">{formatNumber(locale, oneByOne)}</s> {formatNumber(locale, price)}
        {after}
        <span className="srOnly"> ({text("setInsteadOf", { price: oneByOne })})</span>
      </>
    );
  }
}

/** On a good that the player has. */
function Tick({ label }: { readonly label: string }) {
  return (
    <>
      <svg className="setTick" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 12.5 4 4L18 8" />
      </svg>
      <span className="srOnly">{label}</span>
    </>
  );
}
