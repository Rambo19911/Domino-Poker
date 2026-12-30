"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const focusableSelector = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])'
].join(",");

/** The dialogs on the page, the last to come at the end. */
const open: HTMLElement[] = [];
/** Only the one on top answers the keys: one under it would take the focus back to itself. One that is on its way out no longer counts. */
const isOnTop = (dialog: HTMLElement): boolean => open.filter((each) => !each.inert).at(-1) === dialog;

/** Where the keyboard was before each dialog came: one that is gone is asked too, for the next may have come from it. */
const cameFrom = new WeakMap<Element, HTMLElement | null>();

/**
 * The dialog's first focus is on its first button, or on the one marked `data-autofocus` (React's `autoFocus` too). When
 * it goes, the focus goes back to where the player came from: past the dialogs they came through, if those are gone.
 *
 * `isHolding`: Tab goes round in it. Not so for one beside which the page can be used as well.
 */
export function useDialogFocus<T extends HTMLElement>(
  onEscape?: () => void,
  isHolding = true
): RefObject<T | null> {
  const dialogRef = useRef<T | null>(null);
  const onEscapeRef = useRef(onEscape);
  const isHoldingRef = useRef(isHolding);
  // React's `autoFocus` moves the focus before any effect: after that nobody could say where it was.
  const [focusBefore] = useState(focusNow);
  /** The dialog came with the focus on something of its own. What its parts do in effects of theirs is no wish for the first focus. */
  const isChosen = useRef(false);
  useLayoutEffect(() => {
    isChosen.current = dialogRef.current?.contains(focusNow()) ?? false;
  }, []);

  useEffect(() => {
    onEscapeRef.current = onEscape;
    isHoldingRef.current = isHolding;
  }, [onEscape, isHolding]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    const now = focusNow();
    cameFrom.set(dialog, (dialog.contains(now) ? focusBefore : now) ?? wayIntoLeaving());
    if (!isChosen.current) firstFocusOf(dialog).focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => answerKey(event, dialog, onEscapeRef.current, isHoldingRef.current);
    open.push(dialog);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      open.splice(open.indexOf(dialog), 1);
      document.removeEventListener("keydown", handleKeyDown, true);
      if (!isFocusTaken(dialog)) wayBackFrom(dialog)?.focus({ preventScroll: true });
    };
  }, [focusBefore]);

  return dialogRef;
}

function answerKey(event: KeyboardEvent, dialog: HTMLElement, onEscape: (() => void) | undefined, isHolding: boolean): void {
  if (!isOnTop(dialog)) return;

  // Ligzdots native `<dialog open>` (Domino Slots Rules/Auto Spin lieto `showModal()`)
  // jau pats slazdo fokusu un apstrādā Escape. Šis klausītājs ir uz `document`
  // CAPTURE fāzē, tāpēc bez šī vārta tas nostrādātu PIRMS iekšējā dialoga un
  // aizvērtu VISU ārējo dialogu, nevis tikai augšējo.
  if (dialog.querySelector("dialog[open]") !== null) return;

  if (event.key === "Tab") {
    if (isHolding) trapTabFocus(event, dialog);
    return;
  }

  if (event.key !== "Escape" || !onEscape) return;
  event.preventDefault();
  event.stopPropagation();
  onEscape();
}

/** Null: nothing has it, which the browser calls the page's body. */
function focusNow(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const now = document.activeElement;
  return now instanceof HTMLElement && now !== document.body ? now : null;
}

/** A dialog on its way out lets go of the focus at once: whoever is led on to the next one came the way they came to that. */
function wayIntoLeaving(): HTMLElement | null {
  const leaving = open.filter((each) => each.inert).at(-1);
  return leaving === undefined ? null : (cameFrom.get(leaving) ?? null);
}

function wayBackFrom(dialog: Element): HTMLElement | null {
  const from = cameFrom.get(dialog) ?? null;
  if (from === null || (from.isConnected && from.closest("[inert]") === null)) return from;
  const through = from.closest('[role="dialog"]');
  return through === null ? null : wayBackFrom(through);
}

function firstFocusOf(dialog: HTMLElement): HTMLElement {
  const all = getFocusableElements(dialog);
  return all.find((element) => element.hasAttribute("data-autofocus")) ?? all[0] ?? dialog;
}

/** A dialog that came in the place of this one, or a button pressed since, has the focus already. */
function isFocusTaken(dialog: HTMLElement): boolean {
  const now = focusNow();
  return now !== null && !dialog.contains(now);
}

function trapTabFocus(event: KeyboardEvent, dialog: HTMLElement) {
  const focusableElements = getFocusableElements(dialog);

  if (focusableElements.length === 0) {
    event.preventDefault();
    dialog.focus({ preventScroll: true });
    return;
  }

  const first = focusableElements[0];
  const last = focusableElements[focusableElements.length - 1];
  if (!first || !last) return;
  const activeElement =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  if (!activeElement || !dialog.contains(activeElement)) {
    event.preventDefault();
    first.focus({ preventScroll: true });
    return;
  }

  if (event.shiftKey && activeElement === first) {
    event.preventDefault();
    last.focus({ preventScroll: true });
    return;
  }

  if (!event.shiftKey && activeElement === last) {
    event.preventDefault();
    first.focus({ preventScroll: true });
  }
}

function getFocusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector))
    // `tabindex="-1"` is where the keyboard does not stop: the closed tabs of a window.
    .filter((element) => element.getClientRects().length > 0 && element.tabIndex >= 0);
}
