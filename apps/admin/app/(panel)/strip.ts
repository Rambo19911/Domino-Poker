import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

/** From here on the menu stands beside the page. The same width is in `globals.css`. */
const NARROW = "(max-width: 860px)";

const watchWidth = (onChange: () => void): (() => void) => {
  const query = matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

export const useIsNarrow = (): boolean => useSyncExternalStore(watchWidth, () => matchMedia(NARROW).matches, () => false);

/** Whether the menu is pulled out. Where the strip stands is the only truth, whatever moved it: a finger, the button or a link. */
export function useIsOut(strip: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>, isNarrow: boolean): boolean {
  const [isOut, setIsOut] = useState(false);
  useEffect(() => {
    if (!isNarrow || menu.current === null) return;
    const observer = new IntersectionObserver((entries) => setIsOut(entries.at(-1)!.intersectionRatio > 0.5), { root: strip.current, threshold: 0.5 });
    observer.observe(menu.current);
    return () => {
      observer.disconnect();
      setIsOut(false);
    };
  }, [strip, menu, isNarrow]);
  return isOut;
}

/** The section that is open, or the first. */
function focusMenu(menu: HTMLElement | null): void {
  const links = [...(menu?.querySelectorAll<HTMLElement>("a") ?? [])];
  (links.find((link) => link.ariaCurrent !== null) ?? links[0])?.focus({ preventScroll: true });
}

/** A menu pulled out with the button takes the keyboard with it, and gives it back to the button. */
export function useFocusFollows(byButton: RefObject<boolean>, isOut: boolean, menu: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!byButton.current) return;
    if (isOut) focusMenu(menu.current);
    else button.current?.focus({ preventScroll: true });
    byButton.current = isOut;
  }, [byButton, isOut, menu, button]);
}

export function useEscape(isOn: boolean, onEscape: () => void): void {
  useEffect(() => {
    if (!isOn) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onEscape();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
}
