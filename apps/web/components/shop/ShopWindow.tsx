"use client";

import type { StoreItem, StoreItemKind } from "@domino-poker/shared";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { readySeasons } from "../../lib/season/ready";
import { tabArtPath } from "../../lib/store/shopArt";
import type { SeasonNow } from "../../lib/store/season";
import { collectionOf, filledTabs, onShow, setsOnShow, type FilledSection, type ShopTabId } from "../../lib/store/shopTabs";
import { shopTexts } from "../../lib/store/texts";
import { useSwitches } from "../../lib/switches/useSwitches";
import { CoinBalance } from "../CoinBalance";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { panelId, tabId, Tabs } from "../ui/Tabs";
import { ClubSection } from "./ClubSection";
import { ShopSection, type SectionProps } from "./ShopSection";
import { usePhone } from "./usePhone";
import { VaultSection } from "./VaultSection";

const TABS_BASE = "shop";
const SECTIONS_BASE = "shop-section";

/**
 * The store's window: the balance over everything, a tab for each group of items,
 * a row of sections in a tab that has more than one kind, the items, which scroll
 * under them, and the item picked, beside the items or, on a phone, in a strip
 * under them. A tab or a section with nothing in it is not drawn.
 */
export function ShopWindow({
  items,
  season,
  initialTab,
  onRetry,
  onPick,
  onOpenArena,
  onClose,
  ...rest
}: SectionProps & {
  readonly items: readonly StoreItem[];
  /** Undefined until known, and where the server names none. */
  readonly season: SeasonNow | undefined;
  /** The tab to open on, if it is there. */
  readonly initialTab?: ShopTabId | undefined;
  readonly onRetry: () => void;
  /** A tab, a section or an item was picked, or an item put away. */
  readonly onPick: () => void;
  readonly onOpenArena: () => void;
  readonly onClose: () => void;
}) {
  const { labels: t, locale, shopper } = rest;
  const text = shopTexts(locale);
  const phone = usePhone();
  const { isOn } = useSwitches();
  const [pickedTab, setPickedTab] = useState(initialTab);
  const [pickedKind, setPickedKind] = useState<StoreItemKind>();
  const [pickedId, setPickedId] = useState<string>();
  // Until the server has answered the club is there, and waits like any tab: it does not push the others aside as it comes.
  const tabs = filledTabs(onShow(items, { season: season?.id, owned: shopper.owned, pickedId, areTeamsOn: isOn("teams") }), rest.status !== "ready" || collectionOf(items, season?.id).length > 0);
  const card = usePickedCard(phone ? pickedId : undefined);

  const tab = tabs.find(({ id }) => id === pickedTab) ?? tabs[0];
  const section = tab?.sections.find(({ kind }) => kind === pickedKind) ?? tab?.sections[0];
  const named = tab?.sections.flatMap(({ kind, label }) => (label === null ? [] : [{ id: kind, label: text(label) }])) ?? [];

  const goTo = (to: { readonly tab?: ShopTabId | undefined; readonly kind?: StoreItemKind | undefined; readonly id?: string }): void => {
    onPick();
    setPickedTab(to.tab ?? tab?.id);
    setPickedKind(to.kind);
    setPickedId(to.id);
  };
  const putAway = (): void => {
    card.focusThis();
    onPick();
    setPickedId(undefined);
  };
  const goToItem = ({ id, kind }: StoreItem): void => {
    card.focusNext();
    goTo({ tab: tabs.find(({ sections }) => sections.some((each) => each.kind === kind))?.id, kind, id });
  };

  /** In the club all of its collection can be picked, whatever the kind. */
  const goToClubItem = ({ id }: StoreItem): void => {
    card.focusNext();
    goTo({ id });
  };

  /** Without a section: the club, whose items are of many kinds. */
  const drawSection = (shownSection: FilledSection | undefined): ReactNode => {
    if (rest.status === "failed") {
      return (
        <div className="shopFailed" role="alert">
          <p>{text("loadFailed")}</p>
          <Button onClick={onRetry}>{text("tryAgain")}</Button>
        </div>
      );
    }
    const shown = {
      ...rest,
      actions: {
        ...rest.actions,
        // It stays in the panel, whatever is first there by the time the server answers: the season may have ended.
        onBuy: (item: StoreItem) => {
          if (item.season !== undefined) setPickedId(item.id);
          rest.actions.onBuy(item);
        }
      },
      ref: card.section,
      phone,
      pickedId,
      sets: setsOnShow(shopper, readySeasons(), pickedId),
      onPick: (id: string) => (phone && id === pickedId ? putAway() : goTo({ kind: shownSection?.kind, id })),
      onPutAway: putAway,
      onPickItem: goToItem
    };
    if (shownSection === undefined) return <ClubSection {...shown} season={season} items={items} onPickItem={goToClubItem} onOpenArena={onOpenArena} />;
    const { kind, items: sold } = shownSection;
    // The vault begins anew once it is known what is in it: which tile to show first follows from that.
    return kind === "vault_tier" ? <VaultSection {...shown} key={`${kind} ${rest.status}`} /> : <ShopSection {...shown} key={kind} kind={kind} items={sold} />;
  };
  const content = drawSection(section);

  return (
    <Dialog ariaLabelledBy="store-title" className="storeDialog" onEscape={phone && pickedId !== undefined ? putAway : onClose}>
      <header className="shopHeader">
        <h2 id="store-title">{t.store}</h2>
        {shopper.balance === null ? null : <CoinBalance className="shopBalance" value={shopper.balance} label={t.balanceLabel} localeCode={t.localeCode} />}
        <IconButton className="shopClose" size="sm" label={t.close} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>

      {tab === undefined ? null : (
        <>
          <div className="shopTabsFrame" style={tabPictures(tabs)}>
            <Tabs
              base={TABS_BASE}
              className="shopTabs"
              label={t.store}
              tabs={tabs.map(({ id, label }) => ({ id, label: text(label) }))}
              selected={tab.id}
              onSelect={(id) => goTo({ tab: id })}
            />
          </div>
          <div className="shopTabPanel" id={panelId(TABS_BASE, tab.id)} role="tabpanel" aria-labelledby={tabId(TABS_BASE, tab.id)}>
            {section === undefined || named.length === 0 ? (
              content
            ) : (
              <>
                <Tabs
                  base={SECTIONS_BASE}
                  className="shopSections"
                  label={text(tab.label)}
                  tabs={named}
                  selected={section.kind}
                  onSelect={(kind) => goTo({ kind })}
                />
                <div
                  className="shopTabPanel"
                  id={panelId(SECTIONS_BASE, section.kind)}
                  role="tabpanel"
                  aria-labelledby={tabId(SECTIONS_BASE, section.kind)}
                >
                  {content}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

/**
 * The card, the vault's tile or the club's line picked, kept in view as the strip on a phone takes room from the grid,
 * and given the focus when what had it in the panel goes away.
 */
function usePickedCard(pickedId: string | undefined) {
  const section = useRef<HTMLDivElement>(null);
  const toFocus = useRef<HTMLElement | "next" | null>(null);
  const find = (): HTMLElement | null => section.current?.querySelector<HTMLElement>(':is(.shopCard, .vaultPick, .setLink)[aria-pressed="true"]') ?? null;
  useEffect(() => {
    if (pickedId !== undefined) find()?.scrollIntoView({ block: "nearest" });
  }, [pickedId]);
  useEffect(() => {
    const wanted = toFocus.current;
    toFocus.current = null;
    const target = wanted === "next" ? find() : wanted;
    target?.focus({ preventScroll: true });
    if (wanted === "next") target?.scrollIntoView({ block: "nearest" });
  });
  return {
    section,
    /** The card picked now, once it is no longer picked. */
    focusThis: () => {
      toFocus.current = find();
    },
    /** The card about to be picked. */
    focusNext: () => {
      toFocus.current = "next";
    }
  };
}

/** The tabs' pictures, for the stylesheet to put before their names: `--shop-tab-<id>`. */
function tabPictures(tabs: readonly { readonly id: ShopTabId }[]): CSSProperties {
  return Object.fromEntries(tabs.map(({ id }) => [`--shop-tab-${id}`, `url("${tabArtPath(id)}")`])) as CSSProperties;
}
