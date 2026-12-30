"use client";

import { getStoreItem, REWARDS, type SoldKind, type StoreItem, type StoreItemKind } from "@domino-poker/shared";
import type { ReactNode, Ref } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { itemState, standardState, type ItemState, type Shopper } from "../../lib/store/itemState";
import type { PlayerStoreState } from "../../lib/store/playerStore";
import { cardPicture } from "../../lib/store/shopArt";
import { toCompleteWith, type SetOnShow } from "../../lib/store/shopTabs";
import { seasonTexts } from "../../lib/store/texts";
import type { ItemActions } from "./ItemOffer";
import { ItemPanel } from "./ItemPanel";
import type { ShopPlayer } from "./ItemPreview";
import type { SampleSound } from "./PackSample";
import { PartOfSet, SeasonSetPanel } from "./SeasonSetPanel";
import { ShopBody } from "./ShopBody";
import { ShopCard, standardName } from "./ShopCard";

/** The card of the standard look, which is no item of the catalogue. */
const STANDARD = "standard";
const WAITING_CARDS = 8;
/** The levels of the Sage are one row. */
const WAITING_LEVELS = 5;

/** What the store knows of the player, and what the player can do in it. */
export interface SectionProps {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly shopper: Shopper;
  readonly player: ShopPlayer;
  readonly sound: SampleSound;
  readonly status: PlayerStoreState["status"];
  /** Id of the item being paid for. */
  readonly buying: string | null;
  /** What went wrong last, said in the panel. */
  readonly problem: string | null;
  /** Id of the item just bought, for the moment its button says so. */
  readonly bought: string | null;
  readonly actions: ItemActions;
}

/** How a section is shown in the window, and what is picked in it. */
export interface SectionPlace {
  readonly ref: Ref<HTMLDivElement>;
  readonly phone: boolean;
  readonly pickedId: string | undefined;
  /** The seasons' whole collections there are to see. */
  readonly sets: readonly SetOnShow[];
  readonly onPick: (id: string) => void;
  readonly onPutAway: () => void;
  /** An item of any kind was asked for from this section. */
  readonly onPickItem: (item: StoreItem) => void;
}

/**
 * The items of one kind, and the one picked: beside them, where there is always
 * one, or on a phone in a strip under them, only while one is picked.
 */
export function ShopSection({ ref, kind, items, phone, pickedId, onPick, onPutAway, sets, onPickItem, ...rest }: SectionProps & SectionPlace & {
  readonly kind: StoreItemKind;
  readonly items: readonly StoreItem[];
}) {
  const { labels: t, locale, player, status } = rest;
  const cards = cardsOf(kind, items, sets, rest);
  const shown = shownOf(cards, pickedId, phone);
  return (
    <ShopBody
      ref={ref}
      labels={t}
      phone={phone}
      shelf={status === "loading" || !isSold(kind) ? undefined : `store.${kind}`}
      panel={shown === undefined ? null : panelOf(kind, shown, rest, { sets, onPickItem })}
      onPutAway={onPutAway}
    >
      <ul
        className="shopGrid"
        data-kind={kind}
        data-pictures={hasPictures(kind, items) || undefined}
        data-millions={items.some((item) => item.price >= 1_000_000) || undefined}
        aria-busy={status === "loading"}
      >
        {status === "loading"
          ? waitingCards(kind === "bot_assistant" ? WAITING_LEVELS : WAITING_CARDS)
          : cards.map(({ id, item, state, whole }) => (
              <ShopCard key={id} labels={t} locale={locale} kind={kind} item={item} state={state} part={partOf(whole)} player={player} picked={id === shown?.id} onPick={() => onPick(id)} />
            ))}
      </ul>
    </ShopBody>
  );
}

/** The one picked. Beside the cards there always is one: until then the first that is no standard look. */
const shownOf = (cards: readonly ShownItem[], pickedId: string | undefined, phone: boolean): ShownItem | undefined =>
  cards.find(({ id }) => id === pickedId) ?? (phone ? undefined : cards.find(({ item }) => item !== null));

/** The names on plates are words, though a plate that the game does not draw yet is a picture among them. */
const hasPictures = (kind: StoreItemKind, items: readonly StoreItem[]): boolean =>
  kind === "sound_pack" || kind === "sticker_pack" || (kind !== "nameplate" && items.some((item) => cardPicture(kind, item) !== undefined));

/** The other two kinds are one thing each, and have no shelf of their own. */
const isSold = (kind: StoreItemKind): kind is SoldKind => kind !== "entrance" && kind !== "eye";

/** Stand where the cards will, until the server has answered. */
export function waitingCards(count: number): ReactNode {
  return Array.from({ length: count }, (_, at) => <li key={at} className="shopCard shopCardWaiting" aria-hidden="true" />);
}

interface ShownItem {
  readonly id: string;
  /** Null: the standard look. */
  readonly item: StoreItem | null;
  readonly state: ItemState;
  /** The collection that the item stands for. */
  readonly whole?: SetOnShow;
}

/** One that is not the standard look. */
type ShownGood = ShownItem & { readonly item: StoreItem };

export const shownItem = (item: StoreItem, shopper: Shopper): ShownGood => ({ id: item.id, item, state: itemState(item, shopper) });

/** A collection among the items: the look it brings, by its name in the player's language. */
export const shownSet = (set: SetOnShow, locale: Locale): ShownGood => ({
  id: set.item.id,
  item: { ...set.item, name: seasonTexts(locale, set.season).name },
  state: set.state,
  whole: set
});

/** How much the player has of a collection that is begun and not whole. */
const partOf = (whole: SetOnShow | undefined) => (whole === undefined || whole.set.have === 0 || whole.set.missing.length === 0 ? undefined : whole.set);

/** The one picked, for the panel beside the cards. */
export function panelOf(kind: StoreItemKind, { id, item, state, whole }: ShownItem, { labels, locale, player, sound, buying, bought, problem, actions }: SectionProps, { sets, onPickItem }: Pick<SectionPlace, "sets" | "onPickItem">) {
  const toComplete = toCompleteWith(item, sets);
  const offer = { labels, locale, player, buying, bought: item !== null && item.id === bought, problem, actions };
  return {
    name: item === null ? standardName(kind, locale) : item.name,
    content:
      whole === undefined ? (
        <ItemPanel key={id} {...offer} kind={kind} item={item} state={state} sound={sound} first={firstOf(state, onPickItem)} more={toComplete && { line: <PartOfSet locale={locale} shown={toComplete} onPick={() => onPickItem(toComplete.item)} /> }} />
      ) : (
        <SeasonSetPanel key={id} {...offer} shown={whole} />
      )
  };
}

/** The standard look first, where the kind has one, then the items, the seasons' collections as the looks they bring, and last the rewards the player has. */
function cardsOf(kind: StoreItemKind, items: readonly StoreItem[], sets: readonly SetOnShow[], { shopper, locale }: SectionProps): readonly ShownItem[] {
  const standard = standardState(kind, shopper.loadout);
  const looks = sets.filter(({ item }) => item.kind === kind).map((set) => shownSet(set, locale));
  // The look of a whole collection is a reward too: it has its card already.
  // So has what the crystal of a team opens, which is shown to all.
  const isThere = (id: string): boolean => looks.some((look) => look.id === id) || items.some((item) => item.id === id);
  const rewards = REWARDS.filter((reward) => reward.kind === kind && shopper.owned?.includes(reward.id) === true && !isThere(reward.id));
  const single = (item: StoreItem): ShownItem => shownItem(item, shopper);
  return [...(standard === undefined ? [] : [{ id: STANDARD, item: null, state: standard }]), ...items.map(single), ...looks, ...rewards.map(single)];
}

/** The item a locked one waits for, and the way to it. */
function firstOf(state: ItemState, open: (item: StoreItem) => void): { readonly name: string; readonly onPick: () => void } | null {
  const item = state.kind === "locked" && state.requires !== undefined ? getStoreItem(state.requires) : undefined;
  return item === undefined ? null : { name: item.name, onPick: () => open(item) };
}
