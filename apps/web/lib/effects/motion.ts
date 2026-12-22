/** The player asked the system for less motion. */
export function lessMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * Effects drawn on a canvas may run: motion is wanted, and the computer is not
 * one the themes already spare (`data-theme-motion="static"`, `lib/theme.ts`).
 */
export function effectsAllowed(): boolean {
  return typeof document !== "undefined" && !lessMotion() && document.documentElement.dataset.themeMotion !== "static";
}
