"use client";

import { useEffect, useRef, type RefObject } from "react";

const focusableSelector = [
  "[data-autofocus]",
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

export function useDialogFocus<T extends HTMLElement>(
  onEscape?: () => void
): RefObject<T | null> {
  const dialogRef = useRef<T | null>(null);
  const onEscapeRef = useRef(onEscape);

  useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initialFocus = getFocusableElements(dialog)[0] ?? dialog;
    initialFocus.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isOnTop(dialog)) return;

      // Ligzdots native `<dialog open>` (Domino Slots Rules/Auto Spin lieto `showModal()`)
      // jau pats slazdo fokusu un apstrādā Escape. Šis klausītājs ir uz `document`
      // CAPTURE fāzē, tāpēc bez šī vārta tas nostrādātu PIRMS iekšējā dialoga un
      // aizvērtu VISU ārējo dialogu, nevis tikai augšējo.
      if (dialog.querySelector("dialog[open]") !== null) return;

      if (event.key === "Tab") {
        trapTabFocus(event, dialog);
        return;
      }

      if (event.key !== "Escape") return;
      const escapeHandler = onEscapeRef.current;
      if (!escapeHandler) return;

      event.preventDefault();
      event.stopPropagation();
      escapeHandler();
    };

    open.push(dialog);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      open.splice(open.indexOf(dialog), 1);
      document.removeEventListener("keydown", handleKeyDown, true);
      if (!isFocusTaken(dialog) && previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  return dialogRef;
}

/** A dialog that came in the place of this one, or a button pressed since, has the focus already. */
function isFocusTaken(dialog: HTMLElement): boolean {
  const now = document.activeElement;
  return now !== null && now !== document.body && !dialog.contains(now);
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
    .filter((element) => element.getClientRects().length > 0 && (element.tabIndex >= 0 || element.hasAttribute("data-autofocus")));
}
