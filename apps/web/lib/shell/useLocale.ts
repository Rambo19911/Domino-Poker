"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { RegisterInput } from "../auth/authApi";
import type { UseAuthUser } from "../auth/useAuthUser";
import { defaultLocale, getAppStrings, isLocale, type AppStrings, type Locale } from "../i18n";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { firstLocale } from "./firstLocale";

const localeStorageKey = "domino-poker-locale";

export interface ShellLocale {
  readonly locale: Locale;
  readonly labels: AppStrings;
  /** The player picks a language: kept on the device, and on the account when signed in. */
  readonly changeLocale: (next: Locale) => void;
  /** `auth.register` that gives the new account the language shown now. */
  readonly register: UseAuthUser["register"];
}

/**
 * The app's language: English as the server sends it, then the one the player is met in
 * (`firstLocale`), then the account's own when a session arrives. Sets `<html lang>`.
 */
export function useLocale(auth: Pick<UseAuthUser, "status" | "language" | "setLanguage" | "register">): ShellLocale {
  const [locale, setLocale] = useState<Locale>(defaultLocale);
  const labels = getAppStrings(locale);
  // localeRef vienmēr satur jaunāko locale (valodas-sync efekts to lasa bez `locale`
  // deps, lai changeLocale nestartētu lieku cikla atkārtojumu).
  const localeRef = useRef(locale);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    document.documentElement.lang = labels.localeCode;
  }, [labels.localeCode]);

  useEffect(() => {
    setLocale(firstLocale({ kept: readLocalStorage(localeStorageKey), page: document.referrer, origin: window.location.origin, languages: navigator.languages }));
  }, []);

  // Leaderboard fāze (F7): ielogota konta serverī saglabāto valodu pielieto UI
  // locale-am sesijas iegūšanas brīžos (mount/login → `auth.language` ielādējas).
  // NE pie `changeLocale` (tas pats raksta localStorage + PATCH) un NE pie `refresh`
  // (applyLanguage:false), tāpēc bez cikla. `localeRef` lasa pašreizējo bez deps.
  useEffect(() => {
    if (auth.status !== "authenticated" || auth.language === null) return;
    if (!isLocale(auth.language)) return;
    if (localeRef.current !== auth.language) {
      setLocale(auth.language);
      writeLocalStorage(localeStorageKey, auth.language);
    }
  }, [auth.status, auth.language]);

  const changeLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    writeLocalStorage(localeStorageKey, nextLocale);
    // Ielogotam: persistē izvēli serverī (anonīmam `setLanguage` ir no-op).
    if (auth.status === "authenticated") {
      auth.setLanguage(nextLocale);
    }
  };

  // Jaunam kontam reģistrācijas brīdī persistē PAŠREIZĒJO locale serverī — citādi
  // serveris noklusē "en", un vēlāka login/atgriešanās pārslēgtu lietotāja izvēlēto
  // valodu (F7). `AuthDialog` paliek "dumjš" — politika dzīvo šeit.
  const { register: registerAccount, setLanguage: persistLanguage } = auth;
  const register = useCallback(
    async (input: RegisterInput) => {
      const result = await registerAccount(input);
      if (result.ok) {
        persistLanguage(localeRef.current);
      }
      return result;
    },
    [registerAccount, persistLanguage]
  );

  return { locale, labels, changeLocale, register };
}
