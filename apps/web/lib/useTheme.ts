import { useSyncExternalStore } from "react";

import { DEFAULT_THEME, drawnTheme, type ThemeId } from "./theme";

/** The theme the page is drawn in, worn or tried on, for a component that draws by it. */
export function useTheme(): ThemeId {
  return useSyncExternalStore(onThemeDrawn, drawnTheme, () => DEFAULT_THEME);
}

/** Watches the page itself, so no way of changing the theme can be missed. */
function onThemeDrawn(listener: () => void): () => void {
  const changes = new MutationObserver(listener);
  changes.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => changes.disconnect();
}
