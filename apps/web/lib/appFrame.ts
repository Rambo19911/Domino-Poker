/**
 * The part of the window the app's screens are drawn in. A bar over every
 * screen (the update's) takes room at the top instead of lying on something:
 * the pages and layers read `--app-top` (tokens.css), and the tables, which
 * scale a stage to the window, take `frameTop()` off the height they measure.
 */
let top = 0;

/** Pixels at the top of the window that are not the screens'. */
export function frameTop(): number {
  return top;
}

export function setFrameTop(px: number): void {
  if (px === top) return;
  top = px;
  document.documentElement.style.setProperty("--app-top", `${px}px`);
  // The stages already measure again when the window changes; for them this is the same.
  window.dispatchEvent(new Event("resize"));
}
