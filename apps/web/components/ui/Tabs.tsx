"use client";

import { useRef, type KeyboardEvent } from "react";

/**
 * A row of tabs as assistive technology expects it: one tab stop, the arrow
 * keys, Home and End move between tabs and select at once. The panels belong to
 * the caller, which names them with `tabId` and `panelId`.
 */
export interface TabItem<Id extends string> {
  readonly id: Id;
  readonly label: string;
}

export const tabId = (base: string, id: string): string => `${base}-tab-${id}`;
export const panelId = (base: string, id: string): string => `${base}-panel-${id}`;

export function Tabs<Id extends string>({
  base,
  label,
  tabs,
  selected,
  onSelect,
  className
}: {
  /** Prefix of the tabs' and panels' ids, unique on the page. */
  readonly base: string;
  /** What the row of tabs is, for a screen reader. */
  readonly label: string;
  readonly tabs: readonly TabItem<Id>[];
  readonly selected: Id;
  readonly onSelect: (id: Id) => void;
  readonly className?: string;
}) {
  const row = useRef<HTMLDivElement | null>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = tabs.findIndex((tab) => tab.id === selected);
    const next = nextIndex(event.key, at, tabs.length);
    const target = next === null ? undefined : tabs[next];
    if (target === undefined) return;
    event.preventDefault();
    onSelect(target.id);
    row.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(base, target.id))}`)?.focus();
  };

  return (
    <div ref={row} className={className ? `uiTabs ${className}` : "uiTabs"} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          id={tabId(base, tab.id)}
          className="uiTab"
          type="button"
          role="tab"
          aria-selected={tab.id === selected}
          aria-controls={panelId(base, tab.id)}
          tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** The tab a key moves to, wrapping at both ends; null for a key that moves nowhere. */
export function nextIndex(key: string, at: number, count: number): number | null {
  switch (key) {
    case "ArrowRight":
      return (at + 1) % count;
    case "ArrowLeft":
      return (at - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
