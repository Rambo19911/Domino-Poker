"use client";

import { useEffect } from "react";

import type { AuthStatus } from "../auth/useAuthUser";
import type { UsePlayerStore } from "../store/usePlayerStore";
import { showTheme, startMotionFpsProbe, themeOfItem } from "../theme";

/**
 * Draws the page in the theme the account wears, wherever it was put on; a guest has the
 * standard look. Until the account is known the page stays as the browser's own copy drew
 * it. Also starts the FPS probe that swaps a struggling theme for its still poster (`MOVES_IN_ITS_FILE`).
 */
export function useAccountTheme(auth: AuthStatus, { status, worn, load }: UsePlayerStore): void {
  useEffect(() => {
    startMotionFpsProbe();
  }, []);

  useEffect(() => void load(), [load]);

  const known = auth !== "loading" && status === "ready";
  const theme = known ? themeOfItem(worn?.loadout.theme) : undefined;
  useEffect(() => {
    if (theme !== undefined) showTheme(theme);
  }, [theme]);
}
