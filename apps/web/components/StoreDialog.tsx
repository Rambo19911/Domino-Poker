"use client";

import { useEffect, useState } from "react";

import { DEFAULT_AVATAR_ID, loadoutPlace, type StoreItem, type StoreItemKind } from "@domino-poker/shared";

import { BOUGHT_MS } from "./shop/ItemOffer";
import { ShopWindow } from "./shop/ShopWindow";
import type { AuthUser } from "../lib/auth/authApi";
import { avatarUrl } from "../lib/auth/avatarUrl";
import type { BuyOutcome } from "../lib/store/playerStore";
import { useSeason } from "../lib/store/season";
import { SHOP_ITEMS, type ShopTabId } from "../lib/store/shopTabs";
import { shopTexts } from "../lib/store/texts";
import type { UsePlayerStore } from "../lib/store/usePlayerStore";
import type { AppStrings, Locale } from "../lib/i18n";
import { itemOfTheme } from "../lib/theme";
import type { AudioSettings } from "../lib/useAudioSettings";

/** The store: its window (`ShopWindow`), and what is bought and worn from it. */
export function StoreDialog({
  audio,
  labels: t,
  locale,
  items = SHOP_ITEMS,
  initialTab,
  store,
  user,
  balance,
  isAuthed,
  onClose,
  onRequireLogin,
  onEarnCoins,
  onOpenArena
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly items?: readonly StoreItem[];
  /** The tab to open on, if it is there. */
  readonly initialTab?: ShopTabId | undefined;
  readonly store: UsePlayerStore;
  /** Whose avatar and name the items are shown on; null for a guest. */
  readonly user: AuthUser | null;
  readonly balance: number | null;
  readonly isAuthed: boolean;
  readonly onClose: () => void;
  readonly onRequireLogin: () => void;
  readonly onEarnCoins: () => void;
  /** To the Boss Arena, in place of the store. */
  readonly onOpenArena: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [bought, setBought] = useState<string | null>(null);
  const text = shopTexts(locale);
  const season = useSeason(store.season);

  const load = store.load;
  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (bought === null) return;
    const timer = setTimeout(() => setBought(null), BOUGHT_MS);
    return () => clearTimeout(timer);
  }, [bought]);

  const handleClose = () => {
    audio.play("uiClick");
    onClose();
  };

  const buyItem = async (item: StoreItem): Promise<void> => {
    audio.play("uiClick");
    setProblem(null);
    const outcome = await buy(store, item);
    // Only a real purchase is told of, not an item that was the player's already.
    if (outcome === "bought") {
      audio.play("coinClaim");
      setBought(item.id);
    }
    // Too few coins, or a season that has ended, needs no words of its own: what is known has come with the refusal, and the panel says it.
    if (outcome === "failed") setProblem(t.authErrorGeneric);
    // The new price is on the button by now.
    if (outcome === "changed") setProblem(text("setChanged"));
  };

  const wearItem = (kind: StoreItemKind, item: StoreItem | null): void => {
    const place = loadoutPlace(kind);
    if (place !== undefined) void keep(store.wear(place, item?.id));
  };

  const keep = async (saving: Promise<boolean>): Promise<void> => {
    audio.play("uiClick");
    setProblem(null);
    if (!(await saving)) setProblem(text("saveFailed"));
  };

  return (
    <ShopWindow
      labels={t}
      locale={locale}
      items={items}
      initialTab={initialTab}
      shopper={{ signedIn: isAuthed, balance, owned: store.owned, loadout: store.worn?.loadout ?? null, season: season?.id }}
      season={season}
      player={{ name: user?.username ?? t.you, avatarSrc: avatarUrl(user?.avatar ?? DEFAULT_AVATAR_ID, user?.publicKey, user?.avatarVersion) }}
      sound={audio}
      status={store.status}
      buying={store.buying}
      problem={problem}
      bought={bought}
      actions={{
        onBuy: (item) => void buyItem(item),
        onWear: wearItem,
        onWearAll: (choice) => void keep(store.wearAll(choice)),
        onRequireLogin,
        onEarnCoins
      }}
      onRetry={() => {
        audio.play("uiClick");
        void load();
      }}
      onPick={() => {
        audio.play("uiClick");
        setProblem(null);
      }}
      onOpenArena={onOpenArena}
      onClose={handleClose}
    />
  );
}

/** The look of a season stands for its whole collection: nobody can buy the look, only all that is missing of what brings it. */
function buy(store: UsePlayerStore, { id, season }: StoreItem): Promise<BuyOutcome> {
  const isWhole = season !== undefined && itemOfTheme(season)?.id === id;
  return isWhole ? store.buySet(season) : store.buy(id);
}

/** Veikala ikona (CSS maska + `currentColor` → token-krāsojas ar tēmu, kā settings/login ikonas). */
export function StoreIcon() {
  return <span className="storeAssetIcon" aria-hidden="true" />;
}
