"use client";

import type { StoreItem, StoreItemKind } from "@domino-poker/shared";
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { ItemState } from "../../lib/store/itemState";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { SHOP_TABS } from "../../lib/store/shopTabs";
import { seasonMonth, shopTexts, type ShopTexts } from "../../lib/store/texts";
import { Button } from "../ui/Button";
import { ItemPreview, type ShopPlayer } from "./ItemPreview";
import { standardName } from "./ShopCard";

/** What the player can do with the item in the panel. */
export interface ItemActions {
  readonly onBuy: (item: StoreItem) => void;
  /** Without an item: the standard look. */
  readonly onWear: (kind: StoreItemKind, item: StoreItem | null) => void;
  readonly onRequireLogin: () => void;
  readonly onEarnCoins: () => void;
}

/** The item picked: how it looks on the player, what it is for, and the one thing to do with it now. */
export function ItemPanel({ labels: t, locale, kind, item, state, player, buying, problem, first, actions }: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly kind: StoreItemKind;
  /** Null: the standard look of the kind. */
  readonly item: StoreItem | null;
  readonly state: ItemState;
  readonly player: ShopPlayer;
  /** Id of the item being paid for, this or another. */
  readonly buying: string | null;
  /** What went wrong last. */
  readonly problem: string | null;
  /** The item to buy before this one. */
  readonly first: { readonly name: string; readonly onPick: () => void } | null;
  readonly actions: ItemActions;
}) {
  const text = shopTexts(locale);
  const [asking, setAsking] = useState(false);
  const shown = parts();
  return (
    <>
      <ItemPreview kind={kind} item={item} player={player} />
      <h3 className="shopItemName">{item === null ? standardName(kind, locale) : item.name}</h3>
      <p className="shopItemAbout">{aboutOf(kind, item, text)}</p>
      {problem === null ? null : <p className="shopItemLine" role="alert">{problem}</p>}
      {shown.line === undefined ? null : <p className="shopItemLine">{shown.line}</p>}
      <ItemButtons>{shown.buttons}</ItemButtons>
      {shown.under === undefined ? null : <div className="shopItemUnder">{shown.under}</div>}
    </>
  );

  /** The line over the buttons, the buttons, and what is under them. */
  function parts(): { readonly line?: ReactNode | undefined; readonly buttons: ReactNode; readonly under?: ReactNode } {
    switch (state.kind) {
      case "worn":
        return { buttons: <Button variant="secondary" disabled>{text("equipped")}</Button> };
      case "ownedToWear":
        return { buttons: <Button className="shopWear" onClick={firstClick(() => actions.onWear(kind, item))}>{text("equip")}</Button> };
      case "owned":
        return { buttons: <Button variant="secondary" disabled>{t.storeOwned}</Button> };
      case "guest":
        return { buttons: <Button onClick={firstClick(actions.onRequireLogin)}>{text("guestBuy")}</Button> };
      case "offSeason":
        return {
          line: text("returnsIn", { month: seasonMonth(locale, state.season) }),
          buttons: <Button variant="secondary" disabled>{text("outOfSeason")}</Button>
        };
      case "locked":
        return { line: first === null ? undefined : buyFirst(first), buttons: <Button variant="secondary" disabled>{text("locked")}</Button> };
      case "short":
        return {
          line: <>{text("needMore", { missing: state.missing })} <Coin /></>,
          buttons: <Button variant="secondary" disabled>{priced("buy")}</Button>,
          under: <button type="button" className="shopLink" onClick={actions.onEarnCoins}>{text("earnCoins")}</button>
        };
      case "loading":
        return { buttons: <Button variant="secondary" disabled>{item === null ? text("equip") : priced("buy")}</Button> };
      case "forSale":
        return forSale(state.askFirst);
    }
  }

  function forSale(askFirst: boolean): ReturnType<typeof parts> {
    if (item === null) return { buttons: null };
    if (buying === item.id) return { buttons: <Button variant="secondary" disabled>{text("buying")}</Button> };
    const buy = () => {
      setAsking(false);
      actions.onBuy(item);
    };
    if (asking) {
      return {
        line: text("confirmAsk", { price: item.price }),
        buttons: (
          <>
            <Button className="shopBuy" disabled={buying !== null} onClick={firstClick(buy)}>{priced("confirm")}</Button>
            {/* Takes the focus from the button before: a key held down there must not confirm. */}
            <Button className="shopCancel" variant="secondary" autoFocus onClick={() => setAsking(false)}>{t.cancel}</Button>
          </>
        )
      };
    }
    return {
      buttons: <Button className="shopBuy" disabled={buying !== null} onClick={firstClick(askFirst ? () => setAsking(true) : buy)}>{priced("buy")}</Button>,
      under: text("noRefund")
    };
  }

  function priced(key: "buy" | "confirm"): ReactNode {
    return item === null ? null : <span>{text(key, { price: item.price })} <Coin /></span>;
  }

  function buyFirst({ name, onPick }: NonNullable<typeof first>): ReactNode {
    const [before, after] = text("buyFirst").split("{item}");
    return <>{before}<button type="button" className="shopLink" onClick={onPick}>{name}</button>{after}</>;
  }
}

/** One button takes the place of another as the state changes: the second click of a double click is not meant for it. */
function firstClick(action: () => void): (event: MouseEvent) => void {
  return (event) => {
    if (event.detail <= 1) action();
  };
}

function aboutOf(kind: StoreItemKind, item: StoreItem | null, text: ShopTexts): string {
  if (item === null) return text("aboutDefault");
  if (item.id === "slam.lightning") return text("aboutLightning");
  const about = SHOP_TABS.flatMap((tab) => tab.sections).find((section) => section.kind === kind)?.about;
  return about === null || about === undefined ? "" : text(about);
}

function Coin() {
  return <img className="shopCoin" src={COIN_PICTURE} alt="" draggable={false} />;
}

/** The panel's buttons. When the one in use goes or can no longer be pressed, the focus stays here. */
function ItemButtons({ children }: { readonly children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const inUse = useRef(false);
  useLayoutEffect(() => {
    const now = document.activeElement;
    const lost = now === null || now === document.body || now === row.current || (now instanceof HTMLButtonElement && now.disabled);
    if (inUse.current && lost) (row.current?.querySelector<HTMLElement>("button:not(:disabled)") ?? row.current)?.focus({ preventScroll: true });
  });
  return (
    <div
      ref={row}
      className="shopItemButtons"
      tabIndex={-1}
      onFocus={() => (inUse.current = true)}
      onBlur={(event) => {
        if (event.relatedTarget !== null && !event.currentTarget.contains(event.relatedTarget)) inUse.current = false;
      }}
    >
      {children}
    </div>
  );
}
