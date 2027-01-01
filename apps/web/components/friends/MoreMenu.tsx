"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useMenuInList } from "../../lib/friends/useSteadyOrder";
import { IconButton } from "../ui/IconButton";

export interface MenuItem {
  readonly label: string;
  readonly isDanger?: boolean;
  readonly onPress: () => void;
}

export interface MoreMenuProps {
  /** Whose menu it is: read aloud, for the button has only a sign. */
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly playClick: () => void;
}

/** What a menu lies over: the dialog around its button, or the panel of a layer of the lobby. */
const ROOM = '[role="dialog"], .cupPanel';

/** Three dots, and what can be chosen under them. The menu lies over all of the window around it: a list that scrolls would cut it off. */
export function MoreMenu({ label, items, playClick }: MoreMenuProps) {
  const place = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState<Element | null>(null);
  const toggle = (): void => {
    playClick();
    setRoom((now) => (now === null ? place.current!.closest(ROOM) : null));
  };
  const close = (): void => {
    setRoom(null);
    place.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  return (
    <span ref={place} className="moreMenu">
      <IconButton label={label} title={label} aria-haspopup="menu" aria-expanded={room !== null} onClick={toggle}>
        <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5.4h.01M12 12h.01M12 18.6h.01" />
        </svg>
      </IconButton>
      {room === null ? null : createPortal(<Menu label={label} items={items} room={room} place={place} playClick={playClick} onClose={close} onLeave={() => setRoom(null)} />, room)}
    </span>
  );
}

/** Between the button and the menu, and between the menu and the edge of the window. */
const GAP = 4;

interface MenuProps extends MoreMenuProps {
  readonly room: Element;
  readonly place: { readonly current: HTMLElement | null };
  /** Closes it, and the keyboard is on the button again. */
  readonly onClose: () => void;
  /** Closes it: the player has pressed something else, and the focus goes there. */
  readonly onLeave: () => void;
}

function Menu({ label, items, room, place, playClick, onClose, onLeave }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  const hasParted = useStanding(menu, { room, place });
  useMenuInList();
  useKeys(menu, onClose);
  useLeaving(menu, { room, place, hasParted, onClose, onLeave });

  return (
    <div ref={menu} className="moreMenuItems glass" role="menu" aria-label={label} data-frame="off">
      {items.map(({ label: word, isDanger, onPress }) => (
        <button
          key={word}
          type="button"
          role="menuitem"
          tabIndex={-1}
          data-danger={isDanger}
          onClick={() => {
            playClick();
            // The keyboard is on the button first: whatever opens now gives it back there.
            onClose();
            onPress();
          }}
        >
          {word}
        </button>
      ))}
    </div>
  );
}

type MenuRef = { readonly current: HTMLElement | null };

/**
 * Keeps the menu by its button, also when the window gets another size under it: a card can load while its menu is open.
 * Returns whether the button has gone from the menu since.
 */
function useStanding(menu: MenuRef, { room, place }: Pick<MenuProps, "room" | "place">): () => boolean {
  const stood = useRef({ apart: 0, height: 0 });
  const now = useCallback(() => {
    const [own, button, around] = [menu.current!, place.current!, room].map((each) => each.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
    return { apart: own.top - button.top, height: around.height };
  }, [menu, room, place]);
  const stand = useCallback((): void => {
    standBy(menu.current!, place.current!, room);
    stood.current = now();
  }, [menu, room, place, now]);
  useLayoutEffect(() => {
    stand();
    menu.current!.querySelector("button")?.focus({ preventScroll: true });
    const sizes = new ResizeObserver(stand);
    sizes.observe(room);
    return () => sizes.disconnect();
  }, [menu, room, stand]);
  return useCallback(() => {
    // The browser tells of a scroll before it tells of the new size the scroll came from.
    if (now().height !== stood.current.height) stand();
    return Math.abs(now().apart - stood.current.apart) >= 1;
  }, [now, stand]);
}

/** Under its button, or over it where the window ends. */
function standBy(menu: HTMLElement, place: HTMLElement, room: Element): void {
  // Left where it was, it could hang out of a window that is lower now, and the browser would have scrolled that to it.
  menu.style.top = "0";
  const [around, button] = [room.getBoundingClientRect(), place.getBoundingClientRect()];
  const under = button.bottom - around.top + GAP;
  const isLow = under + menu.offsetHeight + GAP > around.height;
  menu.style.top = `${isLow ? button.top - around.top - menu.offsetHeight - GAP : under}px`;
  menu.style.right = `${around.right - button.right}px`;
}

/** What the keys do while the menu is open. */
function useKeys(menu: MenuRef, onClose: () => void): void {
  const press = useLatest((event: KeyboardEvent): void => {
    if (event.key === "Tab") return onClose();
    if (event.key === "Escape") onClose();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") step(menu.current!, event.key === "ArrowDown" ? 1 : -1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  useEffect(() => {
    const hear = (event: KeyboardEvent): void => press.current(event);
    // On the page's window, for a dialog and a layer hear the keys on the document: Escape is to close the menu alone.
    window.addEventListener("keydown", hear, true);
    return () => window.removeEventListener("keydown", hear, true);
  }, [press]);
}

/** A press beside the menu closes it, and so does whatever moves its button away. */
function useLeaving(menu: MenuRef, { room, place, hasParted, onClose, onLeave }: Pick<MenuProps, "room" | "place" | "onClose" | "onLeave"> & { readonly hasParted: () => boolean }): void {
  const close = useLatest(onClose);
  const leave = useLatest(onLeave);
  useEffect(() => {
    const press = (event: Event): void => {
      const to = event.target as Node;
      if (!menu.current!.contains(to) && !place.current!.contains(to)) leave.current();
    };
    const resize = (): void => close.current();
    // A scroll is told a frame late, and also when nothing by the button has moved.
    const scroll = (): void => void (hasParted() && close.current());
    document.addEventListener("pointerdown", press, true);
    room.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      room.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [menu, room, place, hasParted, close, leave]);
}

/** What was given last, for listeners that stay. */
function useLatest<T>(value: T): { readonly current: T } {
  const latest = useRef(value);
  latest.current = value;
  return latest;
}

/** From one item to the next, and round at the end. */
function step(menu: HTMLElement, by: 1 | -1): void {
  const all = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const now = all.indexOf(document.activeElement as HTMLElement);
  all[(now + by + all.length) % all.length]?.focus();
}
