import type { SeasonSet, StoreItem, StoreItemKind } from "@domino-poker/shared";
import type { CSSProperties, ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { ItemState } from "../../lib/store/itemState";
import { useEarnedTitle } from "../../lib/store/LoadoutContext";
import { cardPicture, COIN_PICTURE, isDrawn, scrimStyle } from "../../lib/store/shopArt";
import { seasonTexts, shopTexts } from "../../lib/store/texts";
import { formatNumber } from "../../lib/text/format";
import { DominoTileView, HiddenTile } from "../DominoTileView";
import { TitleWords } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { CardBanner } from "../profile/CardHead";
import type { ShopPlayer } from "./ItemPreview";
import { SeasonGlyph } from "./SeasonGlyph";
import { SoundArt } from "./SoundArt";
import { PackOfStickers } from "./StickersPreview";

/**
 * One item in the store's grid, a button that picks it: its picture, name and price.
 * Without an item it is the standard look of its kind. There is
 * no box round the picture. On a phone (`store.css`) small marks stand for the words of its state.
 */
export function ShopCard({ labels: t, locale, kind, item, state, part, player, picked, onPick }: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly kind: StoreItemKind;
  readonly item: StoreItem | null;
  readonly state: ItemState;
  /** The item is a whole collection, and this much of it the player has. */
  readonly part?: Pick<SeasonSet, "have" | "need"> | undefined;
  readonly player: ShopPlayer;
  readonly picked: boolean;
  readonly onPick: () => void;
}) {
  const text = shopTexts(locale);
  // A title is its words, also one that has a sign of its own.
  const picture = kind === "title" ? undefined : cardPicture(kind, item);
  const name = item === null ? standardName(kind, locale) : item.name;
  const owned = state.kind === "owned" || state.kind === "ownedToWear" || state.kind === "worn";
  return (
    <li>
      <button type="button" className="shopCard" data-kind={kind} data-state={state.kind} aria-pressed={picked} onClick={onPick}>
        <span className="shopCardArt" style={isDrawn(item) ? scrimStyle(picture) : STILL_PLACE}>
          {cardDrawing(kind, item) ?? <CardFace kind={kind} item={item} name={name} player={player} src={picture?.src} />}
          {state.kind === "worn" ? <Mark path={CHECK} /> : null}
          {state.kind === "locked" ? <Mark path={LOCK} /> : null}
        </span>
        <span className={kind === "title" ? "shopCardName srOnly" : "shopCardName"}>{name}</span>
        {item?.season === undefined ? null : part === undefined ? (
          <span className="shopCardTag" data-tag="season" data-season={item.season}>
            <SeasonGlyph season={item.season} />
            <span>{seasonTexts(locale, item.season).name}</span>
          </span>
        ) : (
          <span className="shopCardTag" data-tag="part" data-season={item.season}>{text("setHave", { have: part.have, need: part.need })}</span>
        )}
        {state.kind === "worn" ? <span className="shopCardTag" data-tag="worn">{text("equipped")}</span> : null}
        {owned && state.kind !== "worn" && item !== null ? <span className="shopCardTag">{t.storeOwned}</span> : null}
        {state.kind === "soon" ? <span className="shopCardTag" data-tag="soon">{text("soon")}</span> : null}
        {state.kind === "locked" ? <span className="srOnly">{text("locked")}</span> : null}
        <span className="shopCardPrice">
          {state.kind === "ownedToWear" || state.kind === "owned" ? <Mark path={CHECK} /> : null}
          {item === null ? <span className="shopCardYours">{kind === "title" ? <span aria-hidden="true">{name}</span> : text("yours")}</span> : null}
          {item === null || owned ? null : <Needed locale={locale} item={item} state={state} />}
        </span>
      </button>
    </li>
  );
}

/** A still picture of what the game does not draw is seen whole, and its place grows where the others of its kind are only as high as a word. */
const WHOLE: CSSProperties = { objectFit: "contain" };
const STILL_PLACE: CSSProperties = { minHeight: "min-content" };

/** The picture of what is not drawn piece by piece; without one, its word. */
function CardFace({ src, ...word }: Parameters<typeof CardWord>[0] & { readonly src: string | undefined }) {
  if (src === undefined) return <CardWord {...word} />;
  return <img src={src} style={isDrawn(word.item) ? undefined : WHOLE} alt="" loading="lazy" draggable={false} />;
}

/** What it takes to have the item: coins, or a level of the crystal of the player's team. */
function Needed({ locale, item, state }: { readonly locale: Locale; readonly item: StoreItem; readonly state: ItemState }) {
  if (state.kind === "locked" && state.level !== undefined) return <span className="shopCardYours">{shopTexts(locale)("bonusLevel", { level: state.level })}</span>;
  return (
    <>
      {formatNumber(locale, item.price)}
      <img className="shopCoin" src={COIN_PICTURE} alt="" draggable={false} />
    </>
  );
}

/** What is drawn by the game and not from a picture: a tile of each material, one with the standard back, a card's standard ground, what a sound pack sounds like, and the stickers of a pack. */
function cardDrawing(kind: StoreItemKind, item: StoreItem | null): ReactNode {
  if (!isDrawn(item)) return undefined;
  if (kind === "tile_material") return <DominoTileView tile={{ side1: 6, side2: 3 }} look={{ material: item?.id, onShow: true }} />;
  if (kind === "sound_pack") return <SoundArt item={item} />;
  if (kind === "sticker_pack") return <PackOfStickers item={item} />;
  return item === null ? standardDrawing(kind) : undefined;
}

function standardDrawing(kind: StoreItemKind): ReactNode {
  if (kind === "banner") return <CardBanner id={undefined} />;
  return kind === "tile_back" ? <HiddenTile orientation="vertical" /> : undefined;
}

/** An item without a picture is its own words: a title, the player's name on a nameplate, or else what it is called. */
function CardWord({ kind, item, name, player }: { readonly kind: StoreItemKind; readonly item: StoreItem | null; readonly name: string; readonly player: ShopPlayer }) {
  const earned = useEarnedTitle();
  if (kind === "nameplate") {
    return <PlayerName variant="full" loadout={{ plate: item?.id }} className="shopCardPlate" aria-hidden="true">{player.name}</PlayerName>;
  }
  if (kind !== "title") return <span className="shopCardWord" aria-hidden="true">{name}</span>;
  return <span className="shopCardWord" aria-hidden="true"><TitleWords loadout={{ title: item?.id }}>{item === null ? (earned ?? name) : name}</TitleWords></span>;
}

const CHECK = "m5 12.5 4.5 4.5L19 7.5";
const LOCK = "M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11";

function Mark({ path }: { readonly path: string }) {
  return (
    <svg className="shopCardMark" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** What the standard look of a kind is called. */
export function standardName(kind: StoreItemKind, locale: Locale): string {
  return shopTexts(locale)(kind === "title" ? "earnedTitle" : "defaultLook");
}
