"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface Tab {
  /** Also the address after `#`, so a link can open the page at this tab. */
  readonly key: string;
  readonly label: string;
  readonly content: ReactNode;
}

const STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowLeft: -1 };

/** One of several parts at a time. The others stay in the page, with what was typed into them. */
export function Tabs({ label, tabs }: { readonly label: string; readonly tabs: readonly Tab[] }) {
  const [asked, setAsked] = useState(() => (typeof window === "undefined" ? "" : window.location.hash.slice(1)));
  const list = useRef<HTMLDivElement>(null);
  const chosen = tabs.find(({ key }) => key === asked)?.key ?? tabs[0]?.key;

  const choose = (key: string): void => {
    setAsked(key);
    window.history.replaceState(window.history.state, "", `#${key}`);
  };
  const onKey = (event: KeyboardEvent): void => {
    const step = STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = (tabs.findIndex(({ key }) => key === chosen) + step + tabs.length) % tabs.length;
    choose(tabs[next]!.key);
    list.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };

  return (
    <div>
      <div className="tabs" role="tablist" aria-label={label} ref={list} onKeyDown={onKey}>
        {tabs.map(({ key, label: name }) => (
          <button key={key} type="button" className="secondary" role="tab" id={`tab-${key}`} aria-controls={`part-${key}`} aria-selected={key === chosen} tabIndex={key === chosen ? 0 : -1} onClick={() => choose(key)}>
            {name}
          </button>
        ))}
      </div>
      {tabs.map(({ key, content }) => (
        <div key={key} role="tabpanel" id={`part-${key}`} aria-labelledby={`tab-${key}`} hidden={key !== chosen}>
          {content}
        </div>
      ))}
    </div>
  );
}
