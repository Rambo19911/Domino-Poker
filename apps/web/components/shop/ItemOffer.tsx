"use client";

import type { LoadoutChoice, StoreItem, StoreItemKind } from "@domino-poker/shared";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { ItemState } from "../../lib/store/itemState";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { seasonTexts, shopTexts } from "../../lib/store/texts";
import { Button } from "../ui/Button";

/** What the player can do with the item in the panel. */
export interface ItemActions {
  readonly onBuy: (item: StoreItem) => void;
  /** Without an item: the standard look. */
  readonly onWear: (kind: StoreItemKind, item: StoreItem | null) => void;
  /** Several at once, each in its place. */
  readonly onWearAll: (choice: LoadoutChoice) => void;
  readonly onRequireLogin: () => void;
  readonly onEarnCoins: () => void;
}

export interface ItemOfferProps {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly kind: StoreItemKind;
  /** Null: the standard look of the kind. */
  readonly item: StoreItem | null;
  readonly state: ItemState;
  /** Id of the item being paid for, this or another. */
  readonly buying: string | null;
  /** The item was bought just now with the button here. */
  readonly bought: boolean;
  /** What went wrong last. */
  readonly problem: string | null;
  /** The item to buy before this one. */
  readonly first: { readonly name: string; readonly onPick: () => void } | null;
  /** What the button that buys says, with the price, where it is not the price of a single item. */
  readonly buyLabel?: ReactNode;
  readonly more?: MoreToDo | undefined;
  readonly actions: ItemActions;
}

/**
 * What else can be done here: a line over all that is said, and a button over or under the one of the item.
 * It steps back while the player is asked about the price. The buttons carry `data-beside`: when the item's
 * own button goes, the focus never falls on them by itself.
 */
export interface MoreToDo {
  readonly line?: ReactNode;
  readonly before?: ReactNode;
  readonly after?: ReactNode;
}

/** How long the button says that it has bought, before what follows the purchase takes its place. */
export const BOUGHT_MS = 1_500;

/** The line over the buttons, the buttons, and what is under them: null where two buttons need its room. */
interface Foot {
  readonly line?: ReactNode | undefined;
  readonly buttons: ReactNode;
  readonly under?: ReactNode;
  /** Nothing else can be done meanwhile. */
  readonly alone?: true;
}

/**
 * The foot of the panel: the one thing to do with the item now, what it costs, and what stands in the way.
 * What is said of a purchase is said here, in the button's own place, wherever in the store it was made.
 */
export function ItemOffer(offer: ItemOfferProps) {
  const { locale, bought, problem, more } = offer;
  const text = shopTexts(locale);
  /** The price the player was asked about. Of a whole collection it may change meanwhile, and a yes to one price is none to another. */
  const [askedFor, setAskedFor] = useState<number | null>(null);
  const rested = useRested(soldUnderButton(offer));
  const { line, buttons, under, alone } = footOf(offer, { askedFor, rested, ask: setAskedFor });
  const beside = alone ? undefined : more;
  return (
    <>
      {beside?.line}
      {problem === null ? null : <p className="shopItemLine" role="alert">{problem}</p>}
      {line === undefined ? null : <p className="shopItemLine">{line}</p>}
      <ItemButtons>
        {beside?.before}
        {buttons}
        {beside?.after}
      </ItemButtons>
      {/* There also when it is empty: the button stands where it stood as this comes and goes. */}
      {under === null ? null : <div className="shopItemUnder">{under}</div>}
      <p className="srOnly" role="status">{bought ? text("purchased") : ""}</p>
    </>
  );
}

/** The question before the coins go: the price it was asked for, if it was, and how to ask it or take it back. */
interface Question {
  readonly askedFor: number | null;
  readonly rested: boolean;
  readonly ask: (price: number | null) => void;
}

/** What can be done now with the item. */
function footOf(offer: ItemOfferProps, question: Question): Foot {
  const { labels: t, locale, kind, item, state, bought, actions } = offer;
  const text = shopTexts(locale);
  if (bought) return { buttons: <BoughtButton>{text("purchased")}</BoughtButton>, alone: true };
  switch (state.kind) {
    case "worn":
      return nothingToDo(text("equipped"));
    case "ownedToWear":
      return { buttons: <Button className="shopWear" onClick={firstClick(() => actions.onWear(kind, item))}>{text("equip")}</Button> };
    case "owned":
      return nothingToDo(t.storeOwned);
    case "forSale":
      return item === null ? { buttons: null } : forSale({ ...offer, item }, question, state.askFirst);
    default:
      return inTheWay(offer, state);
  }
}

/** What stands in the way of having the item, and what can be done about that. */
function inTheWay({ locale, item, first, buyLabel, kind, actions }: ItemOfferProps, state: Exclude<ItemState, { readonly kind: "worn" | "ownedToWear" | "owned" | "forSale" }>): Foot {
  const text = shopTexts(locale);
  const buyWords = item === null ? text("equip") : buyWordsOf({ locale, kind, item, buyLabel });
  switch (state.kind) {
    case "guest":
      return { buttons: <Button onClick={firstClick(actions.onRequireLogin)}>{text("guestBuy")}</Button> };
    case "offSeason":
      return { ...nothingToDo(text("outOfSeason")), line: seasonTexts(locale, state.season).returns };
    case "soon":
      return nothingToDo(text("comingSoon"));
    case "locked":
      return { ...nothingToDo(text("locked")), line: openerOf(state.level, first, locale) };
    case "short":
      return {
        ...nothingToDo(buyWords),
        line: <>{text("needMore", { missing: state.missing })} <Coin /></>,
        under: <button type="button" className="shopLink" onClick={actions.onEarnCoins}>{text("earnCoins")}</button>
      };
    case "loading":
      return nothingToDo(buyWords);
  }
}

const nothingToDo = (words: ReactNode): Foot => ({ buttons: <Button variant="secondary" disabled>{words}</Button> });

/** An item, and not the standard look. */
type Sold = ItemOfferProps & { readonly item: StoreItem };

function forSale(offer: Sold, { askedFor, rested, ask }: Question, askFirst: boolean): Foot {
  const { locale, item, buying, actions } = offer;
  const text = shopTexts(locale);
  if (buying === item.id) return nothingToDo(text("buying"));
  const buy = () => {
    ask(null);
    actions.onBuy(item);
  };
  if (askedFor === item.price) return confirmation(offer, buy, () => ask(null));
  return {
    buttons: <Button className="shopBuy" disabled={buying !== null || !rested} onClick={firstClick(askFirst ? () => ask(item.price) : buy)}>{buyWordsOf(offer)}</Button>,
    under: text("noRefund")
  };
}

function confirmation({ labels: t, locale, item: { price }, buying }: Sold, buy: () => void, cancel: () => void): Foot {
  const text = shopTexts(locale);
  return {
    line: text("confirmAsk", { price }),
    buttons: (
      <>
        <Button className="shopBuy" disabled={buying !== null} onClick={firstClick(buy)}><Priced>{text("confirm", { price })}</Priced></Button>
        {/* Takes the focus from the button before: a key held down there must not confirm. */}
        <Button className="shopCancel" variant="secondary" autoFocus onClick={cancel}>{t.cancel}</Button>
      </>
    ),
    under: null,
    alone: true
  };
}

/** What the button that buys says, with the price. */
function buyWordsOf({ locale, kind, item: { price }, buyLabel }: Pick<Sold, "locale" | "kind" | "item" | "buyLabel">): ReactNode {
  return <Priced>{buyLabel ?? shopTexts(locale)(kind === "vault_tier" ? "forge" : "buy", { price })}</Priced>;
}

function Priced({ children }: { readonly children: ReactNode }) {
  return <span>{children} <Coin /></span>;
}

/** What opens a locked item: a level of the crystal of the player's team, or another item. */
function openerOf(level: number | undefined, first: ItemOfferProps["first"], locale: Locale): ReactNode {
  if (level !== undefined) return shopTexts(locale)("bonusOf", { level });
  return first === null ? undefined : <BuyFirst locale={locale} {...first} />;
}

function BuyFirst({ locale, name, onPick }: NonNullable<ItemOfferProps["first"]> & { readonly locale: Locale }) {
  const [before, after] = shopTexts(locale)("buyFirst").split("{item}");
  return <>{before}<button type="button" className="shopLink" onClick={onPick}>{name}</button>{after}</>;
}

/** The button that bought, once it has: it keeps its place and the focus, does nothing, and fades. */
function BoughtButton({ children }: { readonly children: ReactNode }) {
  return (
    <Button className="shopBought" aria-disabled style={{ animationDuration: `${BOUGHT_MS}ms` }}>
      {children}
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      </svg>
    </Button>
  );
}

/** One button takes the place of another as the state changes: the second click of a double click is not meant for it. */
export function firstClick(action: () => void): (event: MouseEvent) => void {
  return (event) => {
    if (event.detail <= 1) action();
  };
}

/** How long a button that has just come to stand for another item does not answer. */
const REST_MS = 600;

/** What a press of the button that buys would buy. */
const soldUnderButton = ({ bought, item }: ItemOfferProps): string | undefined => (bought ? "bought" : item === null ? undefined : `${item.id} ${item.price}`);

/**
 * False for a moment after one thing took the place of another under the same button, as the next level
 * of a tile does once this one is bought: a second click so soon was meant for what is gone.
 */
function useRested(id: string | undefined): boolean {
  const [known, setKnown] = useState(id);
  useEffect(() => {
    if (known === id) return;
    const timer = setTimeout(() => setKnown(id), REST_MS);
    return () => clearTimeout(timer);
  }, [known, id]);
  return known === id;
}

/** A key held down presses its button again and again: only the first time counts. */
export function firstPress(event: KeyboardEvent): void {
  if (event.repeat && event.key === "Enter") event.preventDefault();
}

function Coin() {
  return <img className="shopCoin" src={COIN_PICTURE} alt="" draggable={false} />;
}

/** The focus is nowhere, on a button that can not be pressed, or on the row for want of a better place. */
function isLost(row: HTMLElement | null): boolean {
  const now = document.activeElement;
  return now === null || now === document.body || now === row || (now instanceof HTMLButtonElement && now.disabled);
}

/** The panel's buttons. When the one in use goes or can no longer be pressed, the focus stays here. */
function ItemButtons({ children }: { readonly children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const inUse = useRef(false);
  useLayoutEffect(() => {
    if (inUse.current && isLost(row.current)) (row.current?.querySelector<HTMLElement>("button:not(:disabled, [data-beside])") ?? row.current)?.focus({ preventScroll: true });
  });
  return (
    <div
      ref={row}
      className="shopItemButtons"
      tabIndex={-1}
      onKeyDown={firstPress}
      onFocus={() => (inUse.current = true)}
      onBlur={(event) => {
        if (event.relatedTarget !== null && !event.currentTarget.contains(event.relatedTarget)) inUse.current = false;
      }}
    >
      {children}
    </div>
  );
}
