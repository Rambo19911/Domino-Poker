"use client";

import { useEffect } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { apiFetchOwned } from "../store/storeApi";
import { reconcileStoredTheme, startMotionFpsProbe } from "../theme";

/**
 * The theme the page is drawn in belongs to the account: a paid theme the
 * session does not own falls back to Default. Also starts the FPS probe that
 * swaps a struggling animated theme for its still poster.
 */
export function useAccountTheme(auth: Pick<UseAuthUser, "status" | "user" | "getToken">): void {
  // Fāze 5.5 — post-paint FPS zonde: ja aktīvā animētā tēma krīt zem sliekšņa, pārslēdz uz
  // statisku posteri (papildina bootstrap pre-paint heiristikas). Vienreiz uz mount.
  useEffect(() => {
    startMotionFpsProbe();
  }, []);

  // P2 (Codex) — account-bound tēmas saskaņošana app-shell līmenī, NEatkarīgi no tā, vai
  // Personalization tabs ir atvērts. Uz katru auth identitātes maiņu (login/logout/konta
  // maiņa) pārbauda īpašumtiesības un atstata nepiederošu maksas tēmu uz Default. Pre-paint
  // bootstrap tēmu pielieto optimistiski; šis to koriģē, tiklīdz īpašumtiesības zināmas.
  const getAuthToken = auth.getToken;
  const userId = auth.user?.id;
  useEffect(() => {
    if (auth.status === "loading") return; // identitāte vēl nezināma — negaidīti neatstatām
    if (auth.status === "anonymous") {
      reconcileStoredTheme([]); // anon neko nepieder → maksas tēma atkrīt uz Default
      return;
    }
    const token = getAuthToken();
    if (!token) return;
    let cancelled = false;
    void apiFetchOwned(token).then((result) => {
      if (cancelled || !result.ok) return;
      reconcileStoredTheme(result.data.owned);
    });
    return () => {
      cancelled = true;
    };
  }, [auth.status, userId, getAuthToken]);
}
