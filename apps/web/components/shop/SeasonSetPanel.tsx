import { SEASON_SETS, STORE_CATALOG, WHOLE_SET_OFF_PERCENT, type SeasonId } from "@domino-poker/shared";
import { useEffect, useState, type ReactNode } from "react";

import type { Locale } from "../../lib/i18n";
import { cardPicture } from "../../lib/store/shopArt";
import type { SetOnShow } from "../../lib/store/shopTabs";
import { seasonTexts, shopTexts } from "../../lib/store/texts";
import { formatNumber } from "../../lib/text/format";
import { tryTheme } from "../../lib/theme";
import { Button } from "../ui/Button";
import { firstClick, ItemOffer, type ItemOfferProps, type MoreToDo } from "./ItemOffer";
import { ItemPreview, type ShopPlayer } from "./ItemPreview";
import { SeasonGlyph } from "./SeasonGlyph";

/**
 * A season's whole collection in the panel: the look it brings, which of its goods the player has,
 * and all that is missing in one purchase.
 */
export function SeasonSetPanel({ shown, player, ...offer }: SetOfferProps & {
  readonly shown: SetOnShow;
  readonly player: ShopPlayer;
}) {
  const { labels, locale } = offer;
  const { season, item, state, set } = shown;
  const text = shopTexts(locale);
  const words = seasonTexts(locale, season);
  const more = useMoreToDo(shown, offer);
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
      <p className="shopItemAbout">{isWhole(set) ? words.allYear : words.gives}</p>
      <SetParts shown={shown} ownedLabel={labels.storeOwned} />
      <ItemOffer {...offer} kind={item.kind} item={item} state={state} first={null} buyLabel={buyLabelOf(set, locale)} more={more} />
    </>
  );
}

/** What the panel of a collection says for itself, and not for an item. */
type SetOfferProps = Omit<ItemOfferProps, "kind" | "item" | "state" | "first" | "buyLabel" | "more">;

const isWhole = ({ missing }: SetOnShow["set"]): boolean => missing.length === 0;

/** Until all of the goods are the player's the look can be tried on; from then on they can be put on with it. */
function useMoreToDo({ season, item, set, wearAll }: SetOnShow, { locale, buying, actions }: SetOfferProps): MoreToDo | undefined {
  const text = shopTexts(locale);
  const [tried, setTried] = useState(false);
  useTriedOn(tried && !isWhole(set) ? season : null);
  if (!isWhole(set)) {
    const button = (
      <Button className="setTry" data-beside="" disabled={buying === item.id} onClick={firstClick(() => setTried(!tried))}>
        {text(tried ? "setTakeOff" : "setTryOn")}
      </Button>
    );
    return { before: button };
  }
  if (wearAll === null) return undefined;
  return { after: <Button className="shopWear" data-beside="" onClick={firstClick(() => actions.onWearAll(wearAll))}>{text("setWearAll")}</Button> };
}

function SetParts({ shown: { season, set }, ownedLabel }: { readonly shown: SetOnShow; readonly ownedLabel: string }) {
  const lacking = set.missing.map((missing) => missing.item.id);
  return (
    <ul className="setParts">
      {STORE_CATALOG.filter(({ id }) => SEASON_SETS[season].includes(id)).map((good) => (
        <li key={good.id}>
          <img src={cardPicture(good.kind, good)?.src} alt={good.name} data-missing={lacking.includes(good.id) || undefined} draggable={false} />
          {lacking.includes(good.id) ? null : <Tick label={ownedLabel} />}
        </li>
      ))}
    </ul>
  );
}

/** What the button that buys says; for who has none of the goods also what they cost one by one, crossed out. */
function buyLabelOf({ have, missing, oneByOne, price }: SetOnShow["set"], locale: Locale): ReactNode {
  const text = shopTexts(locale);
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

/** Draws the page in the look of a season for as long as it is given one. Whatever ends that, the panel that goes too, brings back what is worn. */
function useTriedOn(season: SeasonId | null): void {
  useEffect(() => {
    if (season === null) return;
    tryTheme(season);
    return () => tryTheme(null);
  }, [season]);
}

/** The way to a season's whole collection from the club, with how much of it the player has. */
export function WayToSet({ locale, shown: { season, set }, picked, onPick }: SetLinkProps & { readonly picked: boolean }) {
  const words = seasonTexts(locale, season);
  return (
    <button type="button" className="setLink" aria-pressed={picked} onClick={onPick}>
      {isWhole(set) ? words.yours : set.have > 0 ? words.toLook(set.have, set.need) : <Saving locale={locale}>{words.whole}</Saving>}
      <Arrow />
    </button>
  );
}

/** The same way from one of the goods. The discount is said here too: it is gone once the first of them is bought alone. */
export function PartOfSet({ locale, shown: { season, set }, onPick }: SetLinkProps) {
  const words = seasonTexts(locale, season).partOf;
  return (
    <button type="button" className="setLink" data-season={season} onClick={onPick}>
      <SeasonGlyph season={season} />
      {set.have > 0 ? words : <Saving locale={locale}>{words}</Saving>}
      <Arrow />
    </button>
  );
}

interface SetLinkProps {
  readonly locale: Locale;
  readonly shown: SetOnShow;
  readonly onPick: () => void;
}

function Saving({ locale, children }: { readonly locale: Locale; readonly children: string }) {
  return <span>{children} <b>{shopTexts(locale)("setOff", { percent: WHOLE_SET_OFF_PERCENT })}</b></span>;
}

/** On what leads somewhere else. */
export function Arrow() {
  return (
    <svg className="setArrow" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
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
