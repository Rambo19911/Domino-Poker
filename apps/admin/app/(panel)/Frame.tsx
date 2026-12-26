"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

import { sectionOf } from "@/lib/sections";

import { Menu } from "./Menu";
import { useEscape, useFocusFollows, useIsNarrow, useIsOut } from "./strip";

/**
 * The menu and the page. On a phone the two lie side by side in a strip that scrolls sideways
 * and stops at either: a swipe anywhere on the page pulls the menu out or pushes it back, and
 * it is the browser that follows the finger. What is out of sight is `inert`.
 */
export function Frame({ pathname, onSignOut, children }: { readonly pathname: string; readonly onSignOut: () => void; readonly children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const byButton = useRef(false);
  const isNarrow = useIsNarrow();
  const isOut = useIsOut(strip, menu, isNarrow);

  const showPage = (behavior: ScrollBehavior = "auto"): void => strip.current?.scrollTo({ left: menu.current!.offsetWidth, behavior });
  const showMenu = (): void => {
    byButton.current = true;
    strip.current?.scrollTo({ left: 0, behavior: "auto" });
  };

  useFocusFollows(byButton, isOut, menu, button);
  useEscape(isOut, showPage);
  // A page that opens is seen at once, from its top.
  useLayoutEffect(() => {
    byButton.current = false;
    page.current?.scrollTo({ top: 0, behavior: "instant" });
    showPage(isOut ? "auto" : "instant");
    // `isOut` is read, not followed: it changes with each swipe.
  }, [pathname, isNarrow]);

  return (
    // The page is inert while the menu is out, so a tap on it lands on the strip.
    <div className="strip" ref={strip} onClick={(event) => (isOut && event.target === strip.current ? showPage() : undefined)}>
      <Menu ref={menu} pathname={pathname} isInert={isNarrow && !isOut} onPick={() => showPage()} onSignOut={onSignOut} />
      <div className="page" ref={page} inert={isOut}>
        <div className="pageBar">
          <button type="button" className="secondary" ref={button} aria-label="Menu" aria-expanded={isOut} aria-controls="menu" onClick={showMenu}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M2 4h14M2 9h14M2 14h14" />
            </svg>
          </button>
          <span>{sectionOf(pathname)?.label}</span>
        </div>
        <main>{children}</main>
      </div>
    </div>
  );
}
