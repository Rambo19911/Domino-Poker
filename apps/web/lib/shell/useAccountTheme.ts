"use client";

import { useEffect } from "react";

import { storedToken } from "../auth/tokenKey";
import type { AuthStatus } from "../auth/useAuthUser";
import type { UsePlayerStore } from "../store/usePlayerStore";
import { showTheme, themeOfItem } from "../theme";

/**
 * Draws the page in the theme the account wears, wherever it was put on; a guest has the
 * standard look. Until the account is known the page stays as the browser's own copy drew
 * it.
 */
export function useAccountTheme(auth: AuthStatus, { status, worn, load }: UsePlayerStore): void {
  useEffect(() => void load(), [load]);

  const known = auth !== "loading" && status === "ready";
  const theme = known ? themeOfItem(worn?.loadout.theme) : undefined;
  // A guest's page while the browser has an account, signed in in another tab: the look it keeps is that account's.
  const isGuest = auth === "anonymous";
  useEffect(() => {
    if (theme !== undefined) showTheme(theme, !isGuest || storedToken() === null);
  }, [theme, isGuest]);
}
