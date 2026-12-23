"use client";

import { getStoreItem, REWARDS, type StoreItem, type StoreItemKind } from "@domino-poker/shared";
import type { Ref } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { itemState, standardState, type ItemState, type Shopper } from "../../lib/store/itemState";
import type { PlayerStoreState } from "../../lib/store/playerStore";
import { cardPicture } from "../../lib/store/shopArt";
import type { ItemActions } from "./ItemOffer";
import { ItemPanel } from "./ItemPanel";
import type { ShopPlayer } from "./ItemPreview";
import type { SampleSound } from "./PackSample";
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
  /** What went well, said for a moment. */
  readonly notice: string | null;
  readonly actions: ItemActions;
}

/** How a section is shown in the window, and what is picked in it. */
export interface SectionPlace {
  readonly ref: Ref<HTMLDivElement>;
  readonly phone: boolean;
  readonly pickedId: string | undefined;
  readonly onPick: (id: string) => void;
  readonly onPutAway: () => void;
  /** An item of any kind was asked for from this section. */
  readonly onPickItem: (item: StoreItem) => void;
}

/**
 * The items of one kind, and the one picked: beside them, where there is always
 * one, or on a phone in a strip under them, only while one is picked.
 */
export function ShopSection({ ref, labels: t, locale, shopper, player, sound, status, buying, problem, notice, actions, kind, items, phone, pickedId, onPick, onPutAway, onPickItem }: SectionProps & SectionPlace & {
  readonly kind: StoreItemKind;
  readonly items: readonly StoreItem[];
}) {
  const cards = cardsOf(kind, items, shopper);
  const shown = cards.find(({ id }) => id === pickedId) ?? (phone ? undefined : cards.find(({ item }) => item !== null));
  const panel = shown === undefined ? null : {
    name: nameOf(shown.item),
    content: (
      <ItemPanel
        key={shown.id}
        labels={t}
        locale={locale}
        kind={kind}
        item={shown.item}
        state={shown.state}
        player={player}
        sound={sound}
        buying={buying}
        problem={problem}
        first={firstOf(shown.state, onPickItem)}
        actions={actions}
      />
    )
  };
  return (
    <ShopBody ref={ref} labels={t} phone={phone} notice={notice} panel={panel} onPutAway={onPutAway}>
      <ul
        className="shopGrid"
        data-kind={kind}
        data-pictures={kind === "sound_pack" || kind === "sticker_pack" || items.some((item) => cardPicture(kind, item) !== undefined) || undefined}
        data-millions={items.some((item) => item.price >= 1_000_000) || undefined}
        aria-busy={status === "loading"}
      >
        {status === "loading"
          ? Array.from({ length: kind === "bot_assistant" ? WAITING_LEVELS : WAITING_CARDS }, (_, at) => <li key={at} className="shopCard shopCardWaiting" aria-hidden="true" />)
          : cards.map(({ id, item, state }) => (
              <ShopCard key={id} labels={t} locale={locale} kind={kind} item={item} state={state} player={player} picked={id === shown?.id} onPick={() => onPick(id)} />
            ))}
      </ul>
    </ShopBody>
  );

  function nameOf(item: StoreItem | null): string {
    return item === null ? standardName(kind, locale) : item.name;
  }
}

/** The standard look first, where the kind has one, then the items, and last the rewards the player has. */
function cardsOf(kind: StoreItemKind, items: readonly StoreItem[], shopper: Shopper): readonly { readonly id: string; readonly item: StoreItem | null; readonly state: ItemState }[] {
  const standard = standardState(kind, shopper.loadout);
  const rewards = REWARDS.filter((reward) => reward.kind === kind && shopper.owned?.includes(reward.id) === true);
  return [
    ...(standard === undefined ? [] : [{ id: STANDARD, item: null, state: standard }]),
    ...[...items, ...rewards].map((item) => ({ id: item.id, item, state: itemState(item, shopper) }))
  ];
}

/** The item a locked one waits for, and the way to it. */
function firstOf(state: ItemState, open: (item: StoreItem) => void): { readonly name: string; readonly onPick: () => void } | null {
  const item = state.kind === "locked" ? getStoreItem(state.requires) : undefined;
  return item === undefined ? null : { name: item.name, onPick: () => open(item) };
}
