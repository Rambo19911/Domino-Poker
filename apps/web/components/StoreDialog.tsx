"use client";

import { useEffect, useState } from "react";

import { BOT_ASSISTANT_PRICE, DEFAULT_AVATAR_ID, loadoutPlace, SUPPORT_HUMAN_ITEM_ID, ownsSupportHuman, type StoreItem, type StoreItemKind } from "@domino-poker/shared";

import { CoinGif } from "./CoinGif";
import { ShopWindow } from "./shop/ShopWindow";
import type { AuthUser } from "../lib/auth/authApi";
import { avatarUrl } from "../lib/auth/avatarUrl";
import type { BuyOutcome } from "../lib/store/playerStore";
import { SHOP_ITEMS, type ShopTabId } from "../lib/store/shopTabs";
import { shopTexts } from "../lib/store/texts";
import type { UsePlayerStore } from "../lib/store/usePlayerStore";
import { formatNumber } from "../lib/text/format";
import type { AppStrings, Locale } from "../lib/i18n";
import type { AudioSettings } from "../lib/useAudioSettings";

/**
 * The store: its window (`ShopWindow`), what is bought and worn from it, and the
 * advisor's own card.
 *
 * "supportHuman" bota palīgs ir flip-card. Priekšpuse:
 * bota attēls (`/assets/store/the_sage_front.webp` — bots + "THE SAGE" iebūvēts) ar diviem
 * transparent React overlay: (1) naudas summa = pirkšanas poga (nav ielogojies → login;
 * ielogots → darījums + skaņa), (2) vertikāls "FLIP" uz apraksta pusi. Otra puse: apraksts
 * uz bronzas paneļa (`the_sage_back.webp`). Kartes palete ir FIKSĒTA (nesekojam tēmām —
 * īpašnieka lēmums); teksti no i18n (21 valoda). Serveris ir autoritatīvs: cena no kataloga,
 * debets+īpašums atomiski (`/store/buy`).
 */

/** Zīmola nosaukums (EN literāls, kā tēmu nosaukumi — netiek lokalizēts). */
const SUPPORT_HUMAN_NAME = "The Sage";

/** How long a purchase is told of. */
const NOTICE_MS = 1_500;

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
  onEarnCoins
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
}) {
  const [flipped, setFlipped] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const text = shopTexts(locale);

  const load = store.load;
  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const handleClose = () => {
    audio.play("uiClick");
    onClose();
  };

  const toggleFlip = () => {
    audio.play("uiClick");
    setFlipped((prev) => !prev);
  };

  const buy = async (itemId: string): Promise<BuyOutcome> => {
    audio.play("uiClick");
    const outcome = await store.buy(itemId);
    // Skaņa TIKAI pie reāla pirkuma (debets notika) — nevis idempotentā "jau piederēja" no-op.
    if (outcome === "bought") audio.play("coinClaim");
    return outcome;
  };

  const buyAdvisor = async (): Promise<void> => {
    if (!isAuthed) {
      onRequireLogin();
      return;
    }
    setBuyError(null);
    const outcome = await buy(SUPPORT_HUMAN_ITEM_ID);
    if (outcome === "insufficient") setBuyError(t.themeInsufficientCoins);
    if (outcome === "failed") setBuyError(t.authErrorGeneric);
  };

  const buyItem = async (item: StoreItem): Promise<void> => {
    setProblem(null);
    const outcome = await buy(item.id);
    if (outcome === "bought") setNotice(text("purchased"));
    // Too few coins needs no words of its own: the balance has come with the refusal, and the panel counts what is missing.
    if (outcome === "failed") setProblem(t.authErrorGeneric);
  };

  const wearItem = async (kind: StoreItemKind, item: StoreItem | null): Promise<void> => {
    const place = loadoutPlace(kind);
    if (place === undefined) return;
    audio.play("uiClick");
    setProblem(null);
    if (!(await store.wear(place, item?.id))) setProblem(text("saveFailed"));
  };

  const owned = ownsSupportHuman(store.owned ?? []);
  const buying = store.buying === SUPPORT_HUMAN_ITEM_ID;
  const balanceLoading = isAuthed && balance === null;
  // Neaktīvās puses vadīklas izņem no tab-secības + a11y koka (flip saglabā abas DOM-ā).
  const frontTab = flipped ? -1 : 0;
  const backTab = flipped ? 0 : -1;

  return (
    <ShopWindow
      labels={t}
      locale={locale}
      items={items}
      initialTab={initialTab}
      shopper={{ signedIn: isAuthed, balance, owned: store.owned, loadout: store.worn?.loadout ?? null }}
      player={{ name: user?.username ?? t.you, avatarSrc: avatarUrl(user?.avatar ?? DEFAULT_AVATAR_ID, user?.id, user?.avatarVersion) }}
      status={store.status}
      buying={store.buying}
      problem={problem}
      notice={notice}
      actions={{
        onBuy: (item) => void buyItem(item),
        onWear: (kind, item) => void wearItem(kind, item),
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
      onClose={handleClose}
      advisor={
        <div className={`storeCard ${flipped ? "flipped" : ""}`}>
          <div className="storeCardInner">
            {/* Priekšpuse — bota attēls (assets webp, bots + "THE SAGE" iebūvēts) + klikšķināma
                naudas summa (= pirkšana: anon → login; ielogots → darījums + skaņa) + vertikāls
                "flip" saite uz apraksta pusi. Nav atsevišķas Buy pogas. */}
            <div className="storeCardFace storeCardFront" aria-hidden={flipped}>
              <img
                className="storeFrontArt"
                src="/assets/store/the_sage_front.webp"
                alt={SUPPORT_HUMAN_NAME}
                draggable={false}
              />
              {owned ? (
                <span className="storePricePill storeOwnedPill">{t.storeOwned}</span>
              ) : (
                <button
                  type="button"
                  className="storePricePill storePriceButton"
                  tabIndex={frontTab}
                  disabled={buying || balanceLoading}
                  onClick={() => void buyAdvisor()}
                  aria-label={`${isAuthed ? t.themeBuy : t.storeLoginRequired}: ${SUPPORT_HUMAN_NAME}, ${formatNumber(locale, BOT_ASSISTANT_PRICE)}`}
                >
                  <CoinGif className="storePriceCoin" />
                  <span className="storePriceValue">{formatNumber(locale, BOT_ASSISTANT_PRICE)}</span>
                </button>
              )}
              <button
                type="button"
                className="storeFlipTab"
                tabIndex={frontTab}
                onClick={toggleFlip}
                aria-label={t.storeDetails}
              >
                FLIP
              </button>
              {buyError ? (
                <p className="storeBuyError storeCardError" role="alert">
                  {buyError}
                </p>
              ) : null}
            </div>

            {/* Otra puse — apraksts uz bronzas paneļa (assets webp) + vertikāls "flip" atpakaļ. */}
            <div className="storeCardFace storeCardBack" aria-hidden={!flipped}>
              <img
                className="storeBackArt"
                src="/assets/store/the_sage_back.webp"
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              <div className="storeBackContent">
                <div className="storeCardName">{SUPPORT_HUMAN_NAME}</div>
                <p className="storeCardDesc">{t.storeSupportHumanDesc}</p>
              </div>
              <button
                type="button"
                className="storeFlipTab"
                tabIndex={backTab}
                onClick={toggleFlip}
                aria-label={t.storeFlipBack}
              >
                FLIP
              </button>
            </div>
          </div>
        </div>
      }
    />
  );
}

/** Veikala ikona (CSS maska + `currentColor` → token-krāsojas ar tēmu, kā settings/login ikonas). */
export function StoreIcon() {
  return <span className="storeAssetIcon" aria-hidden="true" />;
}
