"use client";

import type { StoreItem } from "@domino-poker/shared";
import { useState, type CSSProperties, type ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { tabArtPath } from "../../lib/store/shopArt";
import { filledTabs, type FilledSection, type ShopTabId } from "../../lib/store/shopTabs";
import { shopTexts } from "../../lib/store/texts";
import { CoinBalance } from "../CoinBalance";
import { Dialog } from "../Dialog";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { panelId, tabId, Tabs } from "../ui/Tabs";
import { ShopCard } from "./ShopCard";

const TABS_BASE = "shop";
const SECTIONS_BASE = "shop-section";

/**
 * The store's window: the balance over everything, a tab for each group of items,
 * a row of sections in a tab that has more than one kind, and the items, which
 * scroll under them. A tab or a section with nothing in it is not drawn.
 */
export function ShopWindow({
  labels: t,
  locale,
  items,
  balance,
  advisor,
  panel,
  onPick,
  onClose
}: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly items: readonly StoreItem[];
  /** Null for a guest, and until the account's balance has come. */
  readonly balance: number | null;
  /** The advisor's own card, in place of the grid's. */
  readonly advisor: ReactNode;
  /** The item picked, beside the items. Without one they have the whole width. */
  readonly panel?: ReactNode;
  /** A tab or a section was picked. */
  readonly onPick: () => void;
  readonly onClose: () => void;
}) {
  const text = shopTexts(locale);
  const tabs = filledTabs(items);
  const [pickedTab, setPickedTab] = useState(tabs[0]?.id);
  const [pickedKind, setPickedKind] = useState<FilledSection["kind"]>();

  const tab = tabs.find(({ id }) => id === pickedTab) ?? tabs[0];
  const section = tab?.sections.find(({ kind }) => kind === pickedKind) ?? tab?.sections[0];
  const named = tab?.sections.flatMap(({ kind, label }) => (label === null ? [] : [{ id: kind, label: text(label) }])) ?? [];

  const content = section === undefined ? null : (
    <div className="shopBody">
      {/* A new list starts at its top: the key gives each section a scroller of its own. */}
      <div className="shopScroll" key={section.kind}>
        {section.kind === "bot_assistant" ? (
          <div className="shopAdvisor">{advisor}</div>
        ) : (
          <ul className="shopGrid">
            {section.items.map((item) => (
              <ShopCard key={item.id} item={item} />
            ))}
          </ul>
        )}
      </div>
      {panel === undefined ? null : <aside className="shopPanel">{panel}</aside>}
    </div>
  );

  return (
    <Dialog ariaLabelledBy="store-title" className="storeDialog" onEscape={onClose}>
      <header className="shopHeader">
        <h2 id="store-title">{t.store}</h2>
        {balance === null ? null : <CoinBalance className="shopBalance" value={balance} label={t.balanceLabel} />}
        <IconButton className="shopClose" size="sm" label={t.close} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>

      {tab === undefined || section === undefined ? null : (
        <>
          <div className="shopTabsFrame" style={tabPictures(tabs)}>
            <Tabs
              base={TABS_BASE}
              className="shopTabs"
              label={t.store}
              tabs={tabs.map(({ id, label }) => ({ id, label: text(label) }))}
              selected={tab.id}
              onSelect={(id) => {
                onPick();
                setPickedTab(id);
                setPickedKind(undefined);
              }}
            />
          </div>
          <div className="shopTabPanel" id={panelId(TABS_BASE, tab.id)} role="tabpanel" aria-labelledby={tabId(TABS_BASE, tab.id)}>
            {named.length === 0 ? (
              content
            ) : (
              <>
                <Tabs
                  base={SECTIONS_BASE}
                  className="shopSections"
                  label={text(tab.label)}
                  tabs={named}
                  selected={section.kind}
                  onSelect={(kind) => {
                    onPick();
                    setPickedKind(kind);
                  }}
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

/** The tabs' pictures, for the stylesheet to put before their names: `--shop-tab-<id>`. */
function tabPictures(tabs: readonly { readonly id: ShopTabId }[]): CSSProperties {
  return Object.fromEntries(tabs.map(({ id }) => [`--shop-tab-${id}`, `url("${tabArtPath(id)}")`])) as CSSProperties;
}
